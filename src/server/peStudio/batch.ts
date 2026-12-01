import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { getManilaMonthBounds } from "@/server/pipeline/budget";
import { RUN_STAGES, RUN_STAGE_INFO, type QueueState, type RunStageId, type StudioSpend, type WeekState } from "@/shared/peStudio";
import { activeRuns } from "./activity";
import { runScout, type ScoutResult, sheetTopics } from "./ai/scout";
import { createFromTopic, getModel, StudioAiError } from "./ai/service";
import { ledgerUsage } from "./filmFiles";
import { filmsRoot, listFilms, readJson, readStudioState } from "./films";
import { cancelRun, RunError, startRun } from "./runner";
import { stageBlockers } from "./stagePlan";

/**
 * Phase 4: the weekly batch (the Scout proposes, you pick, the Writer makes the films one after another), the queue that
 * runs every approved film through its stages, and the month's spend line. State lives in small files in the output
 * folder, so a reload shows where a batch is.
 */

const WEEK_FILE = ".pe-studio-week.json";
const QUEUE_FILE = ".pe-studio-queue.json";

const g = globalThis as unknown as { __peStudioBatch?: { week: boolean; queue: boolean; cancel: boolean } };
const flags = () => (g.__peStudioBatch ??= { week: false, queue: false, cancel: false });

let rootOverride: string | null = null;
/** Tests point the batch at a temp folder. */
export function setBatchRootForTests(r: string | null): void {
  rootOverride = r;
}
const root = (): string => rootOverride ?? filmsRoot();

const file = (name: string) => path.join(root(), name);
const save = (name: string, v: unknown) => {
  fs.mkdirSync(root(), { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(v, null, 2), "utf8");
};

/** A state saved as running by a process that is no longer running it was cut off. */
function readLive<T extends { finishedAt?: string }>(name: string, live: boolean): T | null {
  const s = readJson<T>(file(name));
  if (s && !s.finishedAt && !live) return { ...s, finishedAt: "interrupted" };
  return s;
}

// ---------------------------------------------------------------- week

export interface WeekProposal {
  candidates: ScoutResult["candidates"];
  checked: ScoutResult["checked"];
  costUsd: number;
}

/** The Scout proposes ten topics; you pick seven (or any number) and start the week. */
export async function proposeWeek(count = 10): Promise<WeekProposal> {
  const fromSheet = await sheetTopics();
  const r = await runScout(getModel(), { count, fromSheet });
  await ledgerUsage(r.usage);
  return { candidates: r.candidates, checked: r.checked, costUsd: r.usage.reduce((n, u) => n + u.estUsd, 0) };
}

export const readWeek = (): WeekState | null => readLive<WeekState>(WEEK_FILE, flags().week);

/** Start writing the picked topics, one film after another, in the background. Each one stops at Gate 1. */
export function startWeek(topics: string[]): WeekState {
  const clean = [...new Set(topics.map((t) => t.trim()).filter((t) => t.length >= 3 && t.length <= 160))].slice(0, 21);
  if (clean.length === 0) throw new StudioAiError("Pick at least one topic.");
  if (flags().week) throw new StudioAiError("A week is already being written.", 409);
  const state: WeekState = { id: randomUUID(), startedAt: new Date().toISOString(), items: clean.map((topic) => ({ topic, status: "waiting" })) };
  flags().week = true;
  save(WEEK_FILE, state);
  void (async () => {
    try {
      for (const item of state.items) {
        item.status = "writing";
        save(WEEK_FILE, state);
        try {
          const made = await createFromTopic(item.topic, { root: root() });
          item.status = "done";
          item.film = made.name;
        } catch (e) {
          item.status = "failed";
          item.error = e instanceof Error ? e.message : String(e);
        }
        save(WEEK_FILE, state);
      }
    } finally {
      state.finishedAt = new Date().toISOString();
      flags().week = false;
      save(WEEK_FILE, state);
    }
  })();
  return state;
}

// ---------------------------------------------------------------- queue

/** Rough OpenAI cost of the AI stages, for the confirm dialog only (the real cost is counted per call). */
export const ROUGH_USD: Record<RunStageId, number> = { voice: 0, draw: 0.3, sound: 0, render: 0, qc: 0.02, thumb: 0.04 };

export interface QueuePlan {
  films: { name: string; title: string; nextStage: RunStageId; voiceChars: number; roughUsd: number }[];
  skipped: { name: string; why: string }[];
  elevenLabsChars: number;
  roughOpenAiUsd: number;
}

/** Films that can move: approved at Gate 1, not parked, not logged, with a next stage whose files are there. */
export function planQueue(names?: string[]): QueuePlan {
  const films: QueuePlan["films"] = [];
  const skipped: QueuePlan["skipped"] = [];
  for (const f of listFilms(root()).reverse()) {
    if (names && !names.includes(f.name)) continue;
    if (!f.gate1) continue; // older films are run by hand
    if (f.gate1.status !== "approved") {
      skipped.push({ name: f.name, why: `Gate 1 is ${f.gate1.status}` });
      continue;
    }
    if (f.gate2?.status === "rejected" || f.stage === "logged") continue;
    if (!f.nextStage) continue;
    const blockers = stageBlockers(path.join(root(), f.name), f.nextStage);
    if (blockers.length) {
      skipped.push({ name: f.name, why: `${RUN_STAGE_INFO[f.nextStage].label} needs ${blockers.join(", ")}` });
      continue;
    }
    // the run goes as far as the files allow, so count every stage from the next one on (an upper estimate)
    const roughUsd = RUN_STAGES.slice(RUN_STAGES.indexOf(f.nextStage)).reduce((n, st) => n + ROUGH_USD[st], 0);
    films.push({ name: f.name, title: f.title, nextStage: f.nextStage, voiceChars: f.nextStage === "voice" ? f.voiceChars : 0, roughUsd });
  }
  return {
    films,
    skipped,
    elevenLabsChars: films.reduce((n, f) => n + f.voiceChars, 0),
    roughOpenAiUsd: films.reduce((n, f) => n + f.roughUsd, 0),
  };
}

export const readQueue = (): QueueState | null => readLive<QueueState>(QUEUE_FILE, flags().queue);

/** Run every planned film through its stages, one at a time, in the background. The caller has confirmed the spend. */
export function startQueue(names?: string[]): QueueState {
  if (flags().queue) throw new RunError("The queue is already running.", 409);
  const plan = planQueue(names);
  if (plan.films.length === 0) throw new RunError("No approved film has a stage that can run.", 409);
  const state: QueueState = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    films: plan.films.map((f) => ({ name: f.name, status: "waiting" })),
  };
  flags().queue = true;
  flags().cancel = false;
  save(QUEUE_FILE, state);
  void (async () => {
    try {
      for (const item of state.films) {
        if (flags().cancel) {
          item.status = "skipped";
          continue;
        }
        item.status = "running";
        save(QUEUE_FILE, state);
        try {
          const dir = path.join(root(), item.name);
          // a film goes as far as its files allow; the next stages wait for the next press of the button
          startRun(item.name, dir, { allowPaid: true });
          await activeRuns().get(item.name)?.done;
          const run = readStudioState(dir).run;
          item.status = run?.status === "done" ? "done" : "failed";
          if (item.status === "failed") item.error = run?.error ?? (run?.status === "cancelled" ? "Cancelled" : "Failed");
        } catch (e) {
          item.status = "failed";
          item.error = e instanceof Error ? e.message : String(e);
        }
        save(QUEUE_FILE, state);
      }
    } finally {
      state.cancelled = flags().cancel || undefined;
      state.finishedAt = new Date().toISOString();
      flags().queue = false;
      flags().cancel = false;
      save(QUEUE_FILE, state);
    }
  })();
  return state;
}

export function cancelQueue(): boolean {
  if (!flags().queue) return false;
  flags().cancel = true;
  const current = readQueue()?.films.find((f) => f.status === "running");
  if (current) cancelRun(current.name);
  return true;
}

// ---------------------------------------------------------------- spend

/** This month's spend: OpenAI from the budget ledger (every desk), ElevenLabs characters from the films' voice logs. */
export async function studioSpend(): Promise<StudioSpend> {
  const b = getManilaMonthBounds(new Date());
  const month = new Date(b.startUtc.getTime() + 8 * 3600_000).toISOString().slice(0, 7);
  let openaiUsd = 0;
  let openaiCalls = 0;
  try {
    const rows = await prisma.ledgerEntry.findMany({
      where: { provider: "openai", status: { in: ["reserved", "committed"] }, createdAt: { gte: b.startUtc, lt: b.endUtc } },
      select: { estUsd: true },
    });
    openaiCalls = rows.length;
    openaiUsd = rows.reduce((n, r) => n + Number(r.estUsd), 0);
  } catch {
    /* no database: the line shows zero */
  }
  let elevenLabsChars = 0;
  for (const f of listFilms(root())) {
    const log = readStudioState(path.join(root(), f.name)).voiceLog ?? [];
    for (const v of log) if (new Date(v.at) >= b.startUtc && new Date(v.at) < b.endUtc) elevenLabsChars += v.chars;
  }
  return { month, openaiUsd, openaiCalls, elevenLabsChars };
}

export const usdToPhp = (usd: number): number => usd * env().FX_USD_PHP;

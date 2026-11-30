/**
 * Phase 10 - the weekly batch. Sunday: Pip proposes 10 machines, you pick 7, episode numbers are assigned in order.
 * Then every step is a batch ACTION (not a timer): "Plans" starts all seven jobs and stops each at Gate 1; approving a
 * gate for the batch (Stills, Clips, Voice + edit kit, Schedule) resumes every job waiting at it.
 *
 * Batches are stored in the Setting table (key `pe_batches`) so no migration is needed; a Batch model can replace the
 * store later without touching the orchestration, which only sees `BatchStore` and `BatchDeps`.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { generateValidated } from "@/server/pipeline/llm";
import type { LoadedSkill } from "@/server/pipeline/skills";
import type { TextProvider } from "@/server/providers/types";
import {
  assignEpisodeNumbers,
  effectiveConcurrency,
  PE_BATCH_STEPS,
  PeBatchProposalSchema,
  readyForStep,
  stepById,
  validatePicks,
  weekOfKey,
  type PeBatch,
  type PeBatchEpisode,
  type PeBatchStepId,
} from "@/shared/peBatch";
import { BriefSchema, type Brief } from "@/shared/schemas";
import { isRecentlyUsedMachine, PE_REPEAT_WINDOW_DAYS } from "./runEpisode";

/* ---------------- storage ---------------- */

export interface BatchStore {
  list(): Promise<PeBatch[]>;
  get(id: string): Promise<PeBatch | null>;
  create(batch: PeBatch): Promise<void>;
  /** atomic read-modify-write within this process */
  update(id: string, mutate: (b: PeBatch) => PeBatch | void): Promise<PeBatch>;
  lastEpisode(): Promise<number>;
  setLastEpisode(n: number): Promise<void>;
}

function withLock<T>(chain: { p: Promise<unknown> }, fn: () => Promise<T>): Promise<T> {
  const run = chain.p.then(fn, fn);
  chain.p = run.catch(() => {});
  return run;
}

export function memoryBatchStore(lastEpisode = 0): BatchStore {
  const batches = new Map<string, PeBatch>();
  let last = lastEpisode;
  const lock = { p: Promise.resolve() as Promise<unknown> };
  return {
    list: async () => [...batches.values()].map((b) => structuredClone(b)),
    get: async (id) => (batches.has(id) ? structuredClone(batches.get(id) as PeBatch) : null),
    create: async (b) => void batches.set(b.id, structuredClone(b)),
    update: (id, mutate) =>
      withLock(lock, async () => {
        const cur = batches.get(id);
        if (!cur) throw new Error(`Batch ${id} not found`);
        const draft = structuredClone(cur);
        const next = mutate(draft) ?? draft;
        batches.set(id, structuredClone(next));
        return structuredClone(next);
      }),
    lastEpisode: async () => last,
    setLastEpisode: async (n) => void (last = Math.max(last, n)),
  };
}

export function settingBatchStore(db: PrismaClient): BatchStore {
  const BATCHES = "pe_batches";
  const LAST = "pe_last_episode";
  const lock = { p: Promise.resolve() as Promise<unknown> };
  const read = async (): Promise<PeBatch[]> => {
    const row = await db.setting.findUnique({ where: { key: BATCHES } });
    try {
      return row ? (JSON.parse(row.valueJson) as PeBatch[]) : [];
    } catch {
      return [];
    }
  };
  const write = async (list: PeBatch[]) => {
    const valueJson = JSON.stringify(list);
    await db.setting.upsert({ where: { key: BATCHES }, update: { valueJson }, create: { key: BATCHES, valueJson } });
  };
  return {
    list: read,
    get: async (id) => (await read()).find((b) => b.id === id) ?? null,
    create: (b) => withLock(lock, async () => write([...(await read()), b])),
    update: (id, mutate) =>
      withLock(lock, async () => {
        const list = await read();
        const i = list.findIndex((b) => b.id === id);
        if (i < 0) throw new Error(`Batch ${id} not found`);
        const draft = structuredClone(list[i]);
        const next = mutate(draft) ?? draft;
        list[i] = next;
        await write(list);
        return next;
      }),
    lastEpisode: async () => {
      const row = await db.setting.findUnique({ where: { key: LAST } });
      const n = row ? Number(JSON.parse(row.valueJson)) : 0;
      return Number.isFinite(n) ? n : 0;
    },
    setLastEpisode: async (n) => {
      const cur = await settingBatchStore(db).lastEpisode();
      const valueJson = JSON.stringify(Math.max(cur, n));
      await db.setting.upsert({ where: { key: LAST }, update: { valueJson }, create: { key: LAST, valueJson } });
    },
  };
}

/* ---------------- the jobs behind a batch ---------------- */

export interface BatchDeps {
  /** create a job row for an episode WITHOUT starting it */
  createJob(args: { title: string; brief: Brief }): Promise<string>;
  jobStates(ids: string[]): Promise<Record<string, string>>;
  /** run or resume a job's pipeline until it stops (a gate, AWAITING_EDIT, DONE or an error); awaited */
  runJob(jobId: string): Promise<void>;
  /** record an approval for the gate (does not run anything) */
  approveGate(jobId: string, gate: string, comment: string): Promise<void>;
}

/* ---------------- Sunday: propose 10, pick 7 ---------------- */

export async function proposeBatch(args: {
  store: BatchStore;
  text: TextProvider;
  skill: Pick<LoadedSkill, "prompt" | "params">;
  /** machines/topics used in the last 60 days */
  recentMachines: string[];
  now?: Date;
}): Promise<PeBatch> {
  const { recentMachines } = args;
  const schema = PeBatchProposalSchema.superRefine((p, ctx) => {
    p.machines.forEach((m, i) => {
      const hit = isRecentlyUsedMachine(m.machine, recentMachines);
      if (hit) ctx.addIssue({ code: "custom", message: `"${m.machine}" repeats "${hit}", used in the last ${PE_REPEAT_WINDOW_DAYS} days; propose a different machine`, path: ["machines", i, "machine"] });
    });
  });
  const user = [
    "PE_MODE: pocket-engineer",
    "PE_BATCH_PROPOSAL",
    "Propose 10 different everyday machines for next week's Pocket Engineer episodes, one idea each.",
    'Return JSON: {"machines": [{"machine": string, "oneIdea": string, "thingToFollow": "water"|"heat"|"electricity"|"force", "hook": string (a question that fits in 3 seconds)}]} with exactly 10 entries, no machine twice.',
    recentMachines.length ? `Machines used in the last ${PE_REPEAT_WINDOW_DAYS} days (do NOT repeat): ${recentMachines.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const res = await generateValidated(args.text, { role: "producer", system: args.skill.prompt, user, params: args.skill.params }, schema, { maxAttempts: 3, initialDelayMs: 200 });
  const batch: PeBatch = {
    id: randomUUID(),
    weekOf: weekOfKey(args.now ?? new Date()),
    status: "proposed",
    createdAt: (args.now ?? new Date()).toISOString(),
    candidates: res.value.machines,
    episodes: [],
  };
  await args.store.create(batch);
  return batch;
}

/** Creates the seven jobs (not started) with consecutive episode numbers, in the order picked. */
export async function createBatchFromPicks(args: { store: BatchStore; deps: BatchDeps; batchId: string; picks: number[] }): Promise<PeBatch> {
  const batch = await args.store.get(args.batchId);
  if (!batch) throw new Error("Batch not found");
  if (batch.episodes.length > 0) throw new Error("This batch already has its episodes");
  const bad = validatePicks(batch.candidates.length, args.picks);
  if (bad) throw new Error(bad);

  const last = await args.store.lastEpisode();
  const numbers = assignEpisodeNumbers(last, args.picks.length);
  const episodes: PeBatchEpisode[] = [];
  for (const [i, pick] of args.picks.entries()) {
    const c = batch.candidates[pick];
    const brief = BriefSchema.parse({
      topic: c.machine,
      mode: "pocket-engineer",
      machine: c.machine,
      episodeNumber: numbers[i],
      batchId: batch.id,
      platforms: ["tiktok"],
    });
    const jobId = await args.deps.createJob({ title: `Episode ${numbers[i]}: ${c.machine}`, brief });
    episodes.push({ episodeNumber: numbers[i], machine: c.machine, oneIdea: c.oneIdea, thingToFollow: c.thingToFollow, hook: c.hook, jobId });
  }
  await args.store.setLastEpisode(numbers[numbers.length - 1]);
  return args.store.update(batch.id, (b) => {
    b.episodes = episodes;
    b.status = "running";
  });
}

/* ---------------- the week: one batch action per step ---------------- */

export interface BatchStepResult {
  step: PeBatchStepId;
  /** jobs the step ran for, in episode order */
  ran: string[];
  skipped: { jobId: string; episodeNumber: number; state: string }[];
  failed: { jobId: string; error: string }[];
}

async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i]);
    }
  });
  await Promise.all(workers);
}

/**
 * Runs one step for every job that is ready for it: "Plans" starts the jobs; every later step approves the gate the
 * previous step stopped at and resumes the job. Jobs run with the step's concurrency (Vidu clips: one at a time; the
 * schedule step: in episode order so the daily slots are in order).
 */
export async function runBatchStep(args: { store: BatchStore; deps: BatchDeps; batchId: string; step: PeBatchStepId; maxInFlight?: number }): Promise<BatchStepResult> {
  const step = stepById(args.step);
  if (!step) throw new Error(`Unknown step ${args.step}`);
  const batch = await args.store.get(args.batchId);
  if (!batch) throw new Error("Batch not found");
  if (batch.episodes.length === 0) throw new Error("Pick the seven machines first");
  if (batch.activeStep) throw new Error(`The "${batch.activeStep}" step is still running`);

  const episodes = [...batch.episodes].sort((a, b) => a.episodeNumber - b.episodeNumber);
  const states = await args.deps.jobStates(episodes.map((e) => e.jobId));
  const ready = episodes.filter((e) => readyForStep(step, states[e.jobId] ?? ""));
  const result: BatchStepResult = {
    step: step.id,
    ran: [],
    skipped: episodes.filter((e) => !ready.includes(e)).map((e) => ({ jobId: e.jobId, episodeNumber: e.episodeNumber, state: states[e.jobId] ?? "?" })),
    failed: [],
  };

  await args.store.update(batch.id, (b) => void (b.activeStep = step.id));
  try {
    await pool(ready, effectiveConcurrency(step, args.maxInFlight ?? 1), async (e) => {
      try {
        if (step.approves) await args.deps.approveGate(e.jobId, step.approves, `Batch: approved at ${step.label} (week of ${batch.weekOf})`);
        await args.deps.runJob(e.jobId);
        result.ran.push(e.jobId);
      } catch (err) {
        result.failed.push({ jobId: e.jobId, error: err instanceof Error ? err.message : String(err) });
      }
    });
  } finally {
    const finalStates = await args.deps.jobStates(episodes.map((e) => e.jobId)).catch(() => states);
    await args.store.update(batch.id, (b) => {
      b.activeStep = undefined;
      if (episodes.every((e) => finalStates[e.jobId] === "DONE")) b.status = "done";
    });
  }
  result.ran.sort((a, b) => (episodes.findIndex((e) => e.jobId === a) - episodes.findIndex((e) => e.jobId === b)));
  return result;
}

export { PE_BATCH_STEPS };

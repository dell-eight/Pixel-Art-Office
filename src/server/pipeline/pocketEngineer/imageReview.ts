/**
 * Phase 5 - automated review of the stills before any clip credits are spent. Flags, not hard stops: everything is
 * shown at Gate 2 and can be overridden with a note. Code-only checks are free; vision checks use the text provider.
 *
 *  code:   one orange part | start/end differs enough | pair changes only one place | framing drift
 *          | resolution ceiling | empty top/bottom caption space
 *  vision: accuracy vs the parts sheet | close-ups inside the machine | no text | pair change matches the plan
 *          | the same part sits in the same place across shots
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { runFfmpeg } from "@/server/ffmpeg";
import { GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { readRgbaScaled } from "@/server/pipeline/imagePixels";
import { generateValidated } from "@/server/pipeline/llm";
import type { Recorder } from "@/server/pipeline/recorder";
import type { TextProvider } from "@/server/providers/types";
import type { PeEpisodePlan, PePartsSheet } from "@/shared/schemas";
import { ANALYSIS_H, ANALYSIS_W, captionBandEdgeDensity, frameShift, orangeRegions, pairDiff } from "./pixels";
import type { PeStillEntry, PeStillsManifest } from "./stills";

export type PeFlagCheck =
  | "one-orange" | "pair-differs" | "pair-single-change" | "framing-drift" | "resolution" | "caption-space"
  | "accuracy" | "close-up" | "text" | "pair-matches-plan" | "parts-stay-put";

export interface PeImageFlag {
  id: string;
  check: PeFlagCheck;
  severity: "warn" | "info";
  stem?: string;
  shot?: number;
  message: string;
}

export interface PeImageStats {
  stem: string;
  width: number;
  height: number;
  orangeRegions: number;
}

export interface PeImageReview {
  generatedAt: string;
  /** hash of the images reviewed; the review is reused while it matches */
  inputsHash: string;
  vision: "done" | "skipped";
  flags: PeImageFlag[];
  stats: Record<string, PeImageStats>;
}

export const imageReviewPath = (jobDir: string) => path.join(jobDir, "image-review.json");

/** Flag ids are used as React keys: several flags can share check+stem (e.g. three misplaced parts), so repeats get a suffix. */
export function uniqueFlagIds(flags: PeImageFlag[]): PeImageFlag[] {
  const seen = new Map<string, number>();
  return flags.map((f) => {
    const n = seen.get(f.id) ?? 0;
    seen.set(f.id, n + 1);
    return n === 0 ? f : { ...f, id: `${f.id}#${n + 1}` };
  });
}

export async function loadImageReview(jobDir: string): Promise<PeImageReview | null> {
  try {
    const r = JSON.parse(await readFile(imageReviewPath(jobDir), "utf8")) as PeImageReview;
    return { ...r, flags: uniqueFlagIds(r.flags) };
  } catch {
    return null;
  }
}

/** The start/end pairs of a plan: every vidu shot and every hard-cut shot. */
export function pePairs(plan: PeEpisodePlan): { shot: number; kind: "vidu" | "hardcut"; a: string; b: string }[] {
  const out: { shot: number; kind: "vidu" | "hardcut"; a: string; b: string }[] = [];
  for (const s of plan.shots) {
    if (s.kind === "vidu") {
      const a = s.images.find((i) => i.endsWith("-start"));
      const b = s.images.find((i) => i.endsWith("-end"));
      if (a && b) out.push({ shot: s.index, kind: "vidu", a, b });
    } else if (s.kind === "hardcut" && s.images.length >= 2) {
      out.push({ shot: s.index, kind: "hardcut", a: s.images[0], b: s.images[1] });
    }
  }
  return out;
}

const shotOfStem = (stem: string) => Number(/^shot-(\d{2})/.exec(stem)?.[1] ?? 0);

export function hashManifest(manifest: PeStillsManifest): string {
  const rows = Object.values(manifest.entries)
    .map((e: PeStillEntry) => [e.stem, e.source, e.cacheKey ?? "", e.updatedAt, e.width, e.height])
    .sort((x, y) => String(x[0]).localeCompare(String(y[0])));
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

export const THRESHOLDS = {
  minChangedFraction: 0.03,
  maxChangedFraction: 0.4,
  maxClusters: 2,
  shiftPx: 2, // at ANALYSIS_W (270 px): ~8 px on a 1080 px frame
  shiftImprovement: 0.15,
  maxBandEdgeDensity: 0.04,
  minWidth: 1080,
} as const;

/* ---------------- code checks ---------------- */

export async function runCodeChecks(plan: PeEpisodePlan, manifest: PeStillsManifest): Promise<{ flags: PeImageFlag[]; stats: Record<string, PeImageStats> }> {
  const flags: PeImageFlag[] = [];
  const stats: Record<string, PeImageStats> = {};
  const rgba = new Map<string, Awaited<ReturnType<typeof readRgbaScaled>>>();
  const add = (f: Omit<PeImageFlag, "id" | "severity"> & { severity?: PeImageFlag["severity"] }) =>
    flags.push({ id: `${f.check}:${f.stem ?? f.shot}`, severity: f.severity ?? "warn", ...f });

  for (const e of Object.values(manifest.entries)) {
    const img = await readRgbaScaled(e.path, ANALYSIS_W, ANALYSIS_H);
    rgba.set(e.stem, img);
    const regions = orangeRegions(img);
    stats[e.stem] = { stem: e.stem, width: e.width, height: e.height, orangeRegions: regions.length };
    const shot = shotOfStem(e.stem);
    if (regions.length !== 1) {
      add({ check: "one-orange", stem: e.stem, shot, message: `${e.stem}: ${regions.length === 0 ? "no orange part" : `${regions.length} orange regions`} (exactly one expected)` });
    }
    if (e.width < THRESHOLDS.minWidth) {
      add({ check: "resolution", stem: e.stem, shot, message: `${e.stem} is ${e.width}x${e.height}, under ${THRESHOLDS.minWidth} px wide` });
    }
    const band = captionBandEdgeDensity(img);
    if (band.top > THRESHOLDS.maxBandEdgeDensity || band.bottom > THRESHOLDS.maxBandEdgeDensity) {
      add({ check: "caption-space", stem: e.stem, shot, message: `${e.stem}: the ${band.top > band.bottom ? "top" : "bottom"} 15% is not empty (caption space)` });
    }
  }

  for (const p of pePairs(plan)) {
    const a = rgba.get(p.a), b = rgba.get(p.b);
    if (!a || !b) continue;
    const d = pairDiff(a, b);
    const label = `${p.a} -> ${p.b}`;
    if (d.changedFraction < THRESHOLDS.minChangedFraction) {
      add({ check: "pair-differs", stem: p.b, shot: p.shot, message: `${label}: only ${(d.changedFraction * 100).toFixed(1)}% of the frame changes; it will animate as a wobble` });
    } else if (d.clusters.length > THRESHOLDS.maxClusters || d.changedFraction > THRESHOLDS.maxChangedFraction) {
      add({ check: "pair-single-change", stem: p.b, shot: p.shot, message: `${label}: changes in ${d.clusters.length} places (${(d.changedFraction * 100).toFixed(0)}% of the frame); only the planned part should change` });
    }
    const sh = frameShift(a, b);
    if ((Math.abs(sh.dx) >= THRESHOLDS.shiftPx || Math.abs(sh.dy) >= THRESHOLDS.shiftPx) && sh.improvement >= THRESHOLDS.shiftImprovement) {
      add({ check: "framing-drift", stem: p.b, shot: p.shot, message: `${label}: framing shifted by about ${Math.abs(sh.dx) * 4} x ${Math.abs(sh.dy) * 4} px; start and end must share one framing` });
    }
  }
  return { flags, stats };
}

/* ---------------- vision checks ---------------- */

const VisionImageSchema = z.object({
  visibleParts: z.array(z.string()).default([]),
  misplaced: z.array(z.object({ id: z.string(), why: z.string().default("") })).default([]),
  forbiddenSeen: z.array(z.string()).default([]),
  extraParts: z.array(z.string()).default([]),
  insideMachine: z.boolean().nullable().default(null),
  hasText: z.boolean().default(false),
});
const VisionPairSchema = z.object({
  whatChanged: z.string().default(""),
  onlyPlannedPartChanged: z.boolean().default(true),
  matchesPlan: z.boolean().default(true),
});
const VisionPartsSchema = z.object({ samePosition: z.boolean().default(true), details: z.string().default("") });

async function smallPng(file: string, width = 512): Promise<{ mimeType: string; data: string }> {
  const tmp = path.join(os.tmpdir(), `pe-review-${Date.now()}-${Math.random().toString(16).slice(2)}.png`);
  await mkdir(path.dirname(tmp), { recursive: true });
  try {
    await runFfmpeg(["-y", "-i", file, "-vf", `scale=${width}:-2`, "-frames:v", "1", tmp]);
    return { mimeType: "image/png", data: (await readFile(tmp)).toString("base64") };
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export interface VisionOptions {
  text: TextProvider;
  system: string;
  rec?: Pick<Recorder, "checkBudget" | "recordCost">;
  /** hard cap on vision calls per review (cost guard) */
  maxCalls?: number;
}

const CLOSE_UP_RE = /\b(close-?up|macro|extreme close|zoomed in)\b/i;

export async function runVisionChecks(plan: PeEpisodePlan, sheet: PePartsSheet, manifest: PeStillsManifest, v: VisionOptions): Promise<PeImageFlag[]> {
  const flags: PeImageFlag[] = [];
  let calls = 0;
  const max = v.maxCalls ?? 40;
  const add = (f: Omit<PeImageFlag, "id" | "severity">) => flags.push({ id: `${f.check}:${f.stem ?? f.shot}`, severity: "warn", ...f });
  const partsList = JSON.stringify(sheet.parts.map((p) => ({ id: p.id, name: p.name, whereItSits: p.whereItSits })));
  const prompts = new Map((plan.prompts?.gemini ?? []).map((p) => [p.stem, p]));

  const ask = async <T>(user: string, files: string[], schema: z.ZodType<T>): Promise<T | null> => {
    if (calls >= max) return null;
    calls++;
    try {
      await v.rec?.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const inlineImages = await Promise.all(files.map((f) => smallPng(f)));
      const res = await generateValidated(
        { name: v.text.name, generate: (req) => v.text.generate({ ...req, inlineImages }) },
        { role: "artDirector", system: v.system, user: `PE_MODE: pocket-engineer\n${user}`, params: { temperature: 0.1, json: true, vision: true } },
        schema,
        { maxAttempts: 2, initialDelayMs: 100 },
      );
      await v.rec?.recordCost?.({ provider: res.meta.provider, model: res.meta.model, units: res.meta.units || 1, unit: res.meta.unit || "tokens", estUsd: GEMINI_TEXT_CALL_EST_USD, actualUsd: GEMINI_TEXT_CALL_EST_USD });
      return res.value;
    } catch {
      return null; // vision is advisory; the code checks still stand
    }
  };

  for (const e of Object.values(manifest.entries)) {
    const entry = prompts.get(e.stem);
    const shot = shotOfStem(e.stem);
    const closeUp = CLOSE_UP_RE.test(entry?.shot ?? "");
    const r = await ask(
      [
        "PE_IMAGE_REVIEW_IMAGE",
        `Image ${e.stem} of a cut-open ${plan.machine}. Parts that exist: ${partsList}`,
        `Parts that must NEVER appear: ${sheet.mustNotDraw.join("; ") || "(none)"}`,
        'Return JSON: {"visibleParts": [ids], "misplaced": [{"id", "why"}] (listed parts not where whereItSits says), "forbiddenSeen": [strings], "extraParts": [anything visible that is not on the list], "insideMachine": true|false (is the subject shown inside the cut-open machine, not floating on a plain background), "hasText": true|false (any letters, numbers or labels)}.',
      ].join("\n"),
      [e.path],
      VisionImageSchema,
    );
    if (!r) continue;
    for (const m of r.misplaced) add({ check: "accuracy", stem: e.stem, shot, message: `${e.stem}: ${m.id} is not where the machine has it${m.why ? ` (${m.why})` : ""}` });
    for (const f of r.forbiddenSeen) add({ check: "accuracy", stem: e.stem, shot, message: `${e.stem}: shows something that must never be drawn: ${f}` });
    if (r.extraParts.length) add({ check: "accuracy", stem: e.stem, shot, message: `${e.stem}: parts not on the parts sheet: ${r.extraParts.join(", ")}` });
    if (closeUp && r.insideMachine === false) add({ check: "close-up", stem: e.stem, shot, message: `${e.stem}: a close-up floating outside the cut-open machine` });
    if (r.hasText) add({ check: "text", stem: e.stem, shot, message: `${e.stem}: contains text or labels` });
  }

  for (const p of pePairs(plan)) {
    const a = manifest.entries[p.a], b = manifest.entries[p.b];
    if (!a || !b) continue;
    const planned = prompts.get(p.b)?.editInstruction ?? "(not specified)";
    const r = await ask(
      `PE_IMAGE_REVIEW_PAIR\nImage 1 is ${p.a}, image 2 is ${p.b}. Planned change: ${planned}.\nReturn JSON: {"whatChanged": string, "onlyPlannedPartChanged": boolean, "matchesPlan": boolean}.`,
      [a.path, b.path],
      VisionPairSchema,
    );
    if (r && (!r.onlyPlannedPartChanged || !r.matchesPlan)) {
      add({ check: "pair-matches-plan", stem: p.b, shot: p.shot, message: `${p.a} -> ${p.b}: changed "${r.whatChanged}" but the plan says "${planned}"` });
    }
  }

  const byPart = new Map<string, string[]>();
  for (const e of Object.values(manifest.entries)) {
    const id = prompts.get(e.stem)?.partIds?.[0];
    if (id) byPart.set(id, [...(byPart.get(id) ?? []), e.stem]);
  }
  for (const [id, stems] of byPart) {
    if (stems.length < 2) continue;
    const use = stems.slice(0, 4);
    const r = await ask(
      `PE_IMAGE_REVIEW_PARTS\nThe images show the ${plan.machine}. Is the part "${id}" in the same position relative to the machine in all of them?\nReturn JSON: {"samePosition": boolean, "details": string}.`,
      use.map((s) => manifest.entries[s].path),
      VisionPartsSchema,
    );
    if (r && !r.samePosition) add({ check: "parts-stay-put", stem: use[0], shot: shotOfStem(use[0]), message: `${id} moves between ${use.join(", ")}${r.details ? `: ${r.details}` : ""}` });
  }
  return flags;
}

/* ---------------- orchestration ---------------- */

export async function reviewPeImages(
  plan: PeEpisodePlan,
  manifest: PeStillsManifest,
  jobDir: string,
  opts: { vision?: VisionOptions; force?: boolean } = {},
): Promise<PeImageReview> {
  const inputsHash = hashManifest(manifest);
  const existing = await loadImageReview(jobDir);
  const wantVision = Boolean(opts.vision && plan.partsSheet);
  if (existing && !opts.force && existing.inputsHash === inputsHash && (existing.vision === "done" || !wantVision)) return existing;

  const code = await runCodeChecks(plan, manifest);
  const vision = wantVision ? await runVisionChecks(plan, plan.partsSheet as PePartsSheet, manifest, opts.vision as VisionOptions) : [];
  const review: PeImageReview = {
    generatedAt: new Date().toISOString(),
    inputsHash,
    vision: wantVision ? "done" : "skipped",
    flags: uniqueFlagIds([...code.flags, ...vision]),
    stats: code.stats,
  };
  await mkdir(jobDir, { recursive: true });
  await writeFile(imageReviewPath(jobDir), JSON.stringify(review, null, 2));
  return review;
}

/** A visual difference overlay for a pair (bright where the two images differ). */
export async function renderDiffPng(aPath: string, bPath: string, outPath: string): Promise<void> {
  await mkdir(path.dirname(outPath), { recursive: true });
  await runFfmpeg(["-y", "-i", aPath, "-i", bPath, "-filter_complex", "[0:v][1:v]blend=all_mode=difference,eq=brightness=0.25:contrast=4[d]", "-map", "[d]", "-frames:v", "1", outPath]);
}

/**
 * Phase 6 - Kai: animate only the 3-5 hero shots (kind "vidu") with Start-End to Video, review every clip, retry ONCE
 * with a stricter prompt, and fall back to a free CapCut hard cut. No Veo, no Ken Burns, no voice/provider swapping.
 *  - kind "reverse": nothing is generated; the edit sheet says "reverse shot-NN clip in CapCut"
 *  - clips are named after their shot (shot-03.mp4) and mirrored to "<PE_OUTPUT_ROOT>\Episode N <machine>\animated clips"
 *  - 1080p is never requested without explicit approval (the credit price must be checked first)
 */
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import { GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { readRgbaScaled } from "@/server/pipeline/imagePixels";
import { generateValidated } from "@/server/pipeline/llm";
import type { Recorder } from "@/server/pipeline/recorder";
import { runCachedVideoStep } from "@/server/pipeline/videoCache";
import type { ProviderRetryOptions } from "@/server/providers/retry";
import type { TextProvider, VideoProvider } from "@/server/providers/types";
import {
  PE_CLIP_SECONDS,
  PE_VIDU_CREDITS_PER_CLIP,
  PE_VIDU_USD_PER_CREDIT,
  peClipFileName,
  peHardCutNote,
  peReverseNote,
  peStricterClipSuffix,
} from "@/shared/pocketEngineer";
import type { PeEpisodePlan, PeShot } from "@/shared/schemas";
import { ANALYSIS_H, ANALYSIS_W, frameShift, meanAbsDiff } from "./pixels";
import { peMirrorDirs, type PeStillsManifest } from "./stills";

export type PeClipResolution = "720p" | "1080p";

export interface PeClipReview {
  passed: boolean;
  issues: string[];
  vision: "done" | "skipped";
}

export interface PeClipEntry {
  shot: number;
  status: "ok" | "fallback-hardcut" | "reverse";
  /** absolute path of the clip in the job folder (absent for fallback / reverse) */
  clipPath?: string;
  attempts: number;
  /** the prompt used on each attempt */
  prompts: string[];
  reviews: PeClipReview[];
  /** Vidu credits spent on this shot (cache hits cost nothing) */
  credits: number;
  resolution: PeClipResolution;
  /** edit-sheet instruction for fallback / reverse shots */
  editNote?: string;
}

export interface PeClipsManifest {
  machine: string;
  episodeNumber: number;
  shots: Record<number, PeClipEntry>;
  /** reroll counters (part of the cache key) */
  rerolls: Record<number, number>;
}

export interface ClipReviewInput {
  shot: PeShot;
  clipPath: string;
  startPath: string;
  endPath: string;
  /** the part that is supposed to move */
  part: string;
  attempt: number;
}

export interface PeClipsDeps {
  provider: VideoProvider;
  model: string;
  cacheDir: string;
  jobDir: string;
  outputRoot: string;
  resolution: PeClipResolution;
  /** explicit approval to request 1080p (the credit price must be checked first) */
  approved1080p?: boolean;
  seconds?: number;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider" | "timeoutMs">;
  checkBudget?: (estUsd: number) => Promise<void>;
  recordCost?: Recorder["recordCost"];
  /**
   * 80% budget mode ("draft tier" in Pocket Engineer): no 1080p Vidu and no clip retries. There is no cheaper voice
   * tier any more, so this is what the draft tier means here.
   */
  draft?: boolean;
  /** extra guidance from a CLIP_REVIEW "request changes" note */
  reviewerNote?: string | null;
  /** replace the review (tests); default = reviewPeClip */
  review?: (input: ClipReviewInput) => Promise<PeClipReview>;
  /** text provider for the vision part of the default review */
  text?: TextProvider;
  visionSystem?: string;
}

export const clipsManifestPath = (jobDir: string) => path.join(jobDir, "clips.json");
export const clipsDir = (jobDir: string) => path.join(jobDir, "clips");

export async function loadClipsManifest(jobDir: string, plan: PeEpisodePlan): Promise<PeClipsManifest> {
  try {
    return JSON.parse(await readFile(clipsManifestPath(jobDir), "utf8")) as PeClipsManifest;
  } catch {
    return { machine: plan.machine, episodeNumber: plan.episodeNumber, shots: {}, rerolls: {} };
  }
}

async function saveManifest(jobDir: string, m: PeClipsManifest) {
  await mkdir(jobDir, { recursive: true });
  await writeFile(clipsManifestPath(jobDir), JSON.stringify(m, null, 2));
}

/** What a 1080p request would cost to ask about. The 1080p credit price is not known here: check Vidu first. */
export function quoteClips(plan: PeEpisodePlan, resolution: PeClipResolution) {
  const clips = plan.shots.filter((s) => s.kind === "vidu").length;
  return {
    clips,
    resolution,
    credits720p: clips * PE_VIDU_CREDITS_PER_CLIP,
    usd720p: Math.round(clips * PE_VIDU_CREDITS_PER_CLIP * PE_VIDU_USD_PER_CREDIT * 100) / 100,
    verified: resolution === "720p",
    note: resolution === "1080p" ? "1080p credit price is not verified here; check Vidu's pricing before approving" : undefined,
  };
}

/* ---------------- review ---------------- */

const VisionClipSchema = z.object({
  namedPartMoved: z.boolean().default(true),
  onlyItMoved: z.boolean().default(true),
  strayObjects: z.boolean().default(false),
  fallingOrFloating: z.boolean().default(false),
  notes: z.string().default(""),
});

async function extractFrame(clip: string, out: string, where: "first" | "mid" | "last", durationSec: number) {
  const seek = where === "first" ? ["-ss", "0"] : where === "mid" ? ["-ss", String(Math.max(0, durationSec / 2))] : ["-sseof", "-0.15"];
  await runFfmpeg(["-y", ...seek, "-i", clip, "-frames:v", "1", out]);
}

/**
 * Reviews one clip: code checks (camera drift against the start/end images, ending that undoes the point) plus an
 * optional vision pass on three sampled frames (did the named part move, and only it; stray or floating objects).
 */
export async function reviewPeClip(input: ClipReviewInput, deps: Pick<PeClipsDeps, "text" | "visionSystem" | "checkBudget" | "recordCost">): Promise<PeClipReview> {
  const issues: string[] = [];
  const dir = path.join(path.dirname(input.clipPath), ".review");
  await mkdir(dir, { recursive: true });
  const tag = `shot-${String(input.shot.index).padStart(2, "0")}-a${input.attempt}`;
  const probe = await runFfprobe(input.clipPath);
  const dur = probe.durationSec || PE_CLIP_SECONDS;
  const frames = { first: path.join(dir, `${tag}-first.png`), mid: path.join(dir, `${tag}-mid.png`), last: path.join(dir, `${tag}-last.png`) };
  await extractFrame(input.clipPath, frames.first, "first", dur);
  await extractFrame(input.clipPath, frames.mid, "mid", dur);
  await extractFrame(input.clipPath, frames.last, "last", dur);

  const [first, last, start, end] = await Promise.all([
    readRgbaScaled(frames.first, ANALYSIS_W, ANALYSIS_H),
    readRgbaScaled(frames.last, ANALYSIS_W, ANALYSIS_H),
    readRgbaScaled(input.startPath, ANALYSIS_W, ANALYSIS_H),
    readRgbaScaled(input.endPath, ANALYSIS_W, ANALYSIS_H),
  ]);

  // camera drift / zoom: the first frame must sit on the start image and the last frame on the end image
  for (const [label, a, b] of [["first frame vs start image", start, first], ["last frame vs end image", end, last]] as const) {
    const s = frameShift(a, b);
    if ((Math.abs(s.dx) >= 2 || Math.abs(s.dy) >= 2) && s.improvement >= 0.15) issues.push(`camera drift: ${label} is shifted by about ${Math.abs(s.dx) * 4} x ${Math.abs(s.dy) * 4} px`);
  }
  // the ending must not undo the point: last frame back near the first
  if (meanAbsDiff(first, last) < 0.004) issues.push("the clip ends where it started (the motion is undone)");

  let vision: PeClipReview["vision"] = "skipped";
  if (deps.text) {
    try {
      await deps.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const inlineImages = await Promise.all(
        [frames.first, frames.mid, frames.last].map(async (f) => ({ mimeType: "image/png", data: (await readFile(f)).toString("base64") })),
      );
      const res = await generateValidated(
        { name: deps.text.name, generate: (req) => (deps.text as TextProvider).generate({ ...req, inlineImages }) },
        {
          role: "animator",
          system: deps.visionSystem ?? "You review short animated clips.",
          user: [
            "PE_MODE: pocket-engineer",
            "PE_CLIP_REVIEW",
            `Three frames (start, middle, end) of a clip. The ONLY part that should move is: ${input.part}. Everything else must stay still.`,
            'Return JSON: {"namedPartMoved": boolean, "onlyItMoved": boolean, "strayObjects": boolean (objects appearing that were not in the start frame), "fallingOrFloating": boolean, "notes": string}.',
          ].join("\n"),
          params: { temperature: 0.1, json: true, vision: true },
        },
        VisionClipSchema,
        { maxAttempts: 2, initialDelayMs: 100 },
      );
      await deps.recordCost?.({ provider: res.meta.provider, model: res.meta.model, units: res.meta.units || 1, unit: res.meta.unit || "tokens", estUsd: GEMINI_TEXT_CALL_EST_USD, actualUsd: GEMINI_TEXT_CALL_EST_USD });
      vision = "done";
      const v = res.value;
      if (!v.namedPartMoved) issues.push(`the ${input.part} did not move`);
      if (!v.onlyItMoved) issues.push(`other parts moved besides the ${input.part}`);
      if (v.strayObjects) issues.push("stray objects appear in the clip");
      if (v.fallingOrFloating) issues.push("parts fall or float");
    } catch {
      // vision is advisory; the code checks stand
    }
  }
  return { passed: issues.length === 0, issues, vision };
}

/* ---------------- generation ---------------- */

const mirrorClip = async (deps: PeClipsDeps, m: PeClipsManifest, shot: number, from: string | null) => {
  const dirs = peMirrorDirs(deps.outputRoot, m.episodeNumber, m.machine);
  await mkdir(dirs.clips, { recursive: true });
  await mkdir(dirs.images, { recursive: true });
  const dest = path.join(dirs.clips, peClipFileName(shot));
  if (from) await copyFile(from, dest);
  else await rm(dest, { force: true }).catch(() => {});
};

const withResolution = (p: VideoProvider, resolution: PeClipResolution): VideoProvider => ({
  name: p.name,
  capabilities: () => p.capabilities(),
  submit: (req) => p.submit({ ...req, resolution }),
  poll: (id) => p.poll(id),
});

/** Generates one hero shot: attempt 1, review, one stricter retry, then the hard-cut fallback. */
export async function generatePeClip(plan: PeEpisodePlan, stills: PeStillsManifest, deps: PeClipsDeps, manifest: PeClipsManifest, shot: PeShot): Promise<PeClipEntry> {
  const startStem = shot.images.find((i) => i.endsWith("-start"));
  const endStem = shot.images.find((i) => i.endsWith("-end"));
  const start = startStem ? stills.entries[startStem] : undefined;
  const end = endStem ? stills.entries[endStem] : undefined;
  if (!start || !end) throw new Error(`Shot ${shot.index}: start/end stills are missing`);

  const base = plan.prompts?.vidu.find((v) => v.shot === shot.index)?.prompt ?? `${shot.orangePart} moves; everything else stays still, camera static, no zoom.`;
  const guided = deps.reviewerNote ? `${base} Reviewer note: ${deps.reviewerNote}` : base;
  const attemptsPrompts = [guided, guided + peStricterClipSuffix(shot.orangePart)];
  // Draft mode never asks for 1080p and never retries.
  const resolution: PeClipResolution = deps.draft ? "720p" : deps.resolution;
  const provider = withResolution(deps.provider, resolution);
  const outPath = path.join(clipsDir(deps.jobDir), peClipFileName(shot.index));
  const review = deps.review ?? ((i: ClipReviewInput) => reviewPeClip(i, { text: deps.text, visionSystem: deps.visionSystem, checkBudget: deps.checkBudget, recordCost: deps.recordCost }));

  const entry: PeClipEntry = { shot: shot.index, status: "ok", attempts: 0, prompts: [], reviews: [], credits: 0, resolution };
  const nonce = manifest.rerolls[shot.index] ?? 0;

  for (let attempt = 1; attempt <= (deps.draft ? 1 : 2); attempt++) {
    const prompt = attemptsPrompts[attempt - 1];
    const step = await runCachedVideoStep({
      provider,
      model: deps.model,
      cacheDir: deps.cacheDir,
      outPath,
      firstFramePath: start.path,
      lastFramePath: end.path,
      prompt,
      seconds: deps.seconds ?? PE_CLIP_SECONDS,
      // part of the cache key: resolution and rerolls must not be served from an older clip
      cameraMove: `static|${resolution}|r${nonce}`,
      timeoutMs: deps.timeoutMs,
      retry: deps.retry,
      checkBudget: deps.checkBudget,
    });
    entry.attempts = attempt;
    entry.prompts.push(prompt);
    if (!step.cached) {
      entry.credits += PE_VIDU_CREDITS_PER_CLIP;
      await deps.recordCost?.({
        provider: deps.provider.name,
        model: deps.model,
        units: PE_VIDU_CREDITS_PER_CLIP,
        unit: "credits",
        estUsd: PE_VIDU_CREDITS_PER_CLIP * PE_VIDU_USD_PER_CREDIT,
        actualUsd: PE_VIDU_CREDITS_PER_CLIP * PE_VIDU_USD_PER_CREDIT,
      });
    }
    const r = await review({ shot, clipPath: outPath, startPath: start.path, endPath: end.path, part: shot.orangePart, attempt });
    entry.reviews.push(r);
    if (r.passed) {
      entry.status = "ok";
      entry.clipPath = outPath;
      await mirrorClip(deps, manifest, shot.index, outPath);
      return entry;
    }
  }

  // Still failing after the one stricter retry: free hard-cut fallback, no more spend.
  entry.status = "fallback-hardcut";
  entry.clipPath = undefined;
  entry.editNote = peHardCutNote(shot.index);
  await rm(outPath, { force: true }).catch(() => {});
  await mirrorClip(deps, manifest, shot.index, null);
  return entry;
}

export interface GenerateClipsResult {
  manifest: PeClipsManifest;
  /** shots that went to the provider this call (cache misses included) */
  generated: number[];
  fallbacks: number[];
  reversed: number[];
  credits: number;
}

export async function generatePeClips(plan: PeEpisodePlan, stills: PeStillsManifest, deps: PeClipsDeps, only?: number[]): Promise<GenerateClipsResult> {
  const quote = quoteClips(plan, deps.resolution);
  if (deps.resolution === "1080p" && !deps.approved1080p && !deps.draft) {
    throw new Error(`1080p clips need approval first: ${quote.clips} clips. ${quote.note}. (720p estimate: ~${quote.credits720p} credits, about $${quote.usd720p}.)`);
  }
  const manifest = await loadClipsManifest(deps.jobDir, plan);
  manifest.machine = plan.machine;
  manifest.episodeNumber = plan.episodeNumber;
  const out: GenerateClipsResult = { manifest, generated: [], fallbacks: [], reversed: [], credits: 0 };

  for (const shot of plan.shots) {
    if (only && !only.includes(shot.index)) continue;
    if (shot.kind === "reverse") {
      manifest.shots[shot.index] = {
        shot: shot.index,
        status: "reverse",
        attempts: 0,
        prompts: [],
        reviews: [],
        credits: 0,
        resolution: deps.resolution,
        editNote: peReverseNote(shot.images[0]),
      };
      out.reversed.push(shot.index);
      continue;
    }
    if (shot.kind !== "vidu") continue; // stills and hard cuts are made in CapCut
    const entry = await generatePeClip(plan, stills, deps, manifest, shot);
    manifest.shots[shot.index] = entry;
    out.generated.push(shot.index);
    out.credits += entry.credits;
    if (entry.status === "fallback-hardcut") out.fallbacks.push(shot.index);
  }
  await saveManifest(deps.jobDir, manifest);
  return out;
}

/** Re-run one hero shot with a fresh attempt (a new cache key), including its review, retry and fallback. */
export async function rerollPeClip(plan: PeEpisodePlan, stills: PeStillsManifest, deps: PeClipsDeps, shot: number): Promise<GenerateClipsResult> {
  const s = plan.shots.find((x) => x.index === shot);
  if (!s || s.kind !== "vidu") throw new Error(`Shot ${shot} is not a Vidu hero shot`);
  const manifest = await loadClipsManifest(deps.jobDir, plan);
  manifest.rerolls[shot] = (manifest.rerolls[shot] ?? 0) + 1;
  await saveManifest(deps.jobDir, manifest);
  return generatePeClips(plan, stills, deps, [shot]);
}

/** A strip of evenly spaced frames from a clip, for the review gate. */
export async function makeClipStrip(clip: string, out: string, frames = 5): Promise<void> {
  const probe = await runFfprobe(clip);
  const dur = Math.max(0.5, probe.durationSec || PE_CLIP_SECONDS);
  await mkdir(path.dirname(out), { recursive: true });
  await runFfmpeg(["-y", "-i", clip, "-vf", `fps=${(frames / dur).toFixed(4)},scale=216:-2,tile=${frames}x1`, "-frames:v", "1", out]);
}

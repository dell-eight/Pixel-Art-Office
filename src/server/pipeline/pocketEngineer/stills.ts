/**
 * Phase 4 - Mia: generate the ~16 playbook stills.
 *  1. shot 1 first (text-to-image): it is the episode reference
 *  2. every later image attaches shot 1 ("same <machine>, same style and same background as the first image");
 *     close-ups also attach the nearest earlier approved wide shot
 *  3. a -end image is an EDIT of its -start image, never a fresh generation
 *  4. content-addressed cache: re-running only re-renders what changed; a reroll of a -start therefore re-renders its -end
 *  5. any slot can instead be filled by uploading a file (e.g. made in the Gemini app)
 * Files: shot-01.png, shot-05b-start.png ... in <jobDir>/images, mirrored to <PE_OUTPUT_ROOT>\Episode N <machine>\images.
 */
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { computeGeminiImageActualUsd, estimateImageCostUsd } from "@/server/pipeline/budget";
import { sha256FileBytes } from "@/server/pipeline/imageCache";
import { runFfmpeg } from "@/server/ffmpeg";
import { pngSize } from "@/server/providers/mock";
import { withProviderRetry, type ProviderRetryOptions } from "@/server/providers/retry";
import type { ImageProvider, ImageResult, ImageSize } from "@/server/providers/types";
import { peClipsDir, peEpisodeFolderName, peImagesDir } from "@/shared/pocketEngineer";
import { peImagesUsedText } from "@/shared/peEpisode";
import type { PeEpisodePlan } from "@/shared/schemas";
import { writeEpisodePlanFiles } from "./episodePlan";

const CLOSE_UP_RE = /\b(close-?up|macro|extreme close|zoomed in)\b/i;

export interface PeStillSlot {
  stem: string;
  shot: number;
  mode: "t2i" | "edit";
  /** the stored, assembled prompt (copy-paste ready for the Gemini app) */
  prompt: string;
  editInstruction?: string;
  /** -end images: the -start stem this is an edit of */
  editOf?: string;
  /** stems whose approved images are attached as references */
  refStems: string[];
}

export interface PeStillEntry {
  stem: string;
  /** absolute path in the job folder */
  path: string;
  source: "generated" | "uploaded";
  cacheKey?: string;
  width: number;
  height: number;
  updatedAt: string;
}

export interface PeStillsManifest {
  machine: string;
  episodeNumber: number;
  entries: Record<string, PeStillEntry>;
  /** reroll counters; part of the cache key so a reroll always re-renders */
  rerolls: Record<string, number>;
}

export interface PeStillsDeps {
  provider: ImageProvider;
  model: string;
  cacheDir: string;
  jobDir: string;
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  /** Gemini imageConfig.imageSize, e.g. "2K" */
  imageSize: string;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider" | "timeoutMs">;
  checkBudget?: (estUsd: number) => Promise<void>;
  recordCost?: (entry: { provider: string; model: string; units: number; unit: string; estUsd: number; actualUsd: number }) => Promise<void>;
}

/** Aspect-ratio hint only: the provider keeps its native output size. */
const ASPECT: ImageSize = { width: 1080, height: 1920 };

const sha = (v: unknown) => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex");

export const stillsManifestPath = (jobDir: string) => path.join(jobDir, "stills.json");
export const stillsDir = (jobDir: string) => path.join(jobDir, "images");

/* ---------------- planning ---------------- */

/** Ordered generation slots: reference first, then every image in plan order. */
export function planPeStills(plan: PeEpisodePlan): PeStillSlot[] {
  const prompts = plan.prompts?.gemini ?? [];
  if (prompts.length === 0) throw new Error("Plan has no Gemini prompts yet (run ART_PLANNING first)");
  const byStem = new Map(prompts.map((p) => [p.stem, p]));
  const stems = plan.shots.filter((s) => s.kind !== "reverse").flatMap((s) => s.images.map((stem) => ({ stem, shot: s.index })));
  const reference = stems[0].stem;
  const slots: PeStillSlot[] = [];
  for (const { stem, shot } of stems) {
    const p = byStem.get(stem);
    if (!p) throw new Error(`No Gemini prompt for ${stem}`);
    const isEnd = stem.endsWith("-end");
    const refStems: string[] = [];
    if (!isEnd && stem !== reference) {
      refStems.push(reference);
      if (CLOSE_UP_RE.test(p.shot ?? p.prompt)) {
        const wide = [...slots].reverse().find((s) => !s.stem.endsWith("-end") && s.stem !== reference && !CLOSE_UP_RE.test(byStem.get(s.stem)?.shot ?? ""));
        if (wide) refStems.push(wide.stem);
      }
    }
    slots.push({
      stem,
      shot,
      mode: isEnd ? "edit" : "t2i",
      prompt: p.prompt,
      editInstruction: p.editInstruction,
      editOf: isEnd ? (p.editOf ?? stem.replace(/-end$/, "-start")) : undefined,
      refStems,
    });
  }
  return slots;
}

/** The generation prompt: the stored prompt with the "same machine/style/background" sentence before the avoid line. */
export function withReferenceSentence(prompt: string, machine: string): string {
  const sentence = `Same ${machine}, same style and same background as the first image.`;
  const i = prompt.lastIndexOf("Avoid:");
  return i < 0 ? `${prompt} ${sentence}` : `${prompt.slice(0, i).trimEnd()} ${sentence} ${prompt.slice(i)}`;
}

/* ---------------- manifest + folders ---------------- */

export async function loadStillsManifest(jobDir: string, plan: PeEpisodePlan): Promise<PeStillsManifest> {
  try {
    return JSON.parse(await readFile(stillsManifestPath(jobDir), "utf8")) as PeStillsManifest;
  } catch {
    return { machine: plan.machine, episodeNumber: plan.episodeNumber, entries: {}, rerolls: {} };
  }
}

async function saveManifest(jobDir: string, m: PeStillsManifest) {
  await mkdir(jobDir, { recursive: true });
  await writeFile(stillsManifestPath(jobDir), JSON.stringify(m, null, 2));
}

/** "<root>\Episode N <machine>\images" on Windows (the playbook layout); the same layout with the host separator elsewhere. */
export function peMirrorDirs(outputRoot: string, episodeNumber: number, machine: string): { images: string; clips: string } {
  if (process.platform === "win32") {
    return { images: peImagesDir(outputRoot, episodeNumber, machine), clips: peClipsDir(outputRoot, episodeNumber, machine) };
  }
  const base = path.join(outputRoot, peEpisodeFolderName(episodeNumber, machine));
  return { images: path.join(base, "images"), clips: path.join(base, "animated clips") };
}

async function mirror(deps: PeStillsDeps, m: PeStillsManifest, stem: string, from: string) {
  const dirs = peMirrorDirs(deps.outputRoot, m.episodeNumber, m.machine);
  await mkdir(dirs.images, { recursive: true });
  await mkdir(dirs.clips, { recursive: true });
  await copyFile(from, path.join(dirs.images, `${stem}.png`));
}

/* ---------------- generation ---------------- */

export interface GenerateStillResult {
  entry: PeStillEntry;
  cached: boolean;
}

async function runCachedPeImage(
  deps: PeStillsDeps,
  slot: PeStillSlot,
  opts: { outPath: string; machine: string; nonce: number; refPaths: string[]; inputPath?: string },
): Promise<{ cached: boolean; cacheKey: string; size: ImageSize }> {
  await mkdir(path.dirname(opts.outPath), { recursive: true });
  await mkdir(deps.cacheDir, { recursive: true });
  const refShas = await Promise.all(opts.refPaths.map(sha256FileBytes));
  const inputSha = opts.inputPath ? await sha256FileBytes(opts.inputPath) : null;
  const text = slot.mode === "edit" ? (slot.editInstruction ?? "") : slot.refStems.length ? withReferenceSentence(slot.prompt, opts.machine) : slot.prompt;
  const cacheKey = sha({ op: slot.mode, provider: deps.provider.name, model: deps.model, text, refShas, inputSha, imageSize: deps.imageSize, nonce: opts.nonce });
  const cachedPath = path.join(deps.cacheDir, `${cacheKey}.png`);
  try {
    const size = await pngSize(cachedPath);
    await copyFile(cachedPath, opts.outPath);
    return { cached: true, cacheKey, size };
  } catch {
    // miss
  }

  const estUsd = estimateImageCostUsd(deps.provider.name, deps.model);
  await deps.checkBudget?.(estUsd);
  const { result } = await withProviderRetry<ImageResult>(
    async (signal) => {
      if (slot.mode === "t2i") {
        return deps.provider.textToImage({
          prompt: text,
          size: ASPECT,
          outPath: opts.outPath,
          seed: opts.nonce > 0 ? 1000 + opts.nonce : undefined,
          referencePaths: opts.refPaths,
          imageSize: deps.imageSize,
          keepNativeSize: true,
          signal,
        });
      }
      return deps.provider.editImage({
        inputPath: opts.inputPath as string,
        instruction: text,
        outPath: opts.outPath,
        size: ASPECT,
        seed: opts.nonce > 0 ? 1000 + opts.nonce : undefined,
        imageSize: deps.imageSize,
        keepNativeSize: true,
        signal,
      });
    },
    {
      provider: deps.provider.name,
      timeoutMs: deps.timeoutMs ?? 120_000,
      maxAttempts: deps.retry?.maxAttempts ?? 3,
      initialDelayMs: deps.retry?.initialDelayMs ?? 1000,
      backoffFactor: deps.retry?.backoffFactor ?? 2,
      maxDelayMs: deps.retry?.maxDelayMs,
      onRetry: deps.retry?.onRetry,
    },
  );
  const size = await pngSize(result.path);
  const tmp = `${cachedPath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await copyFile(result.path, tmp);
  await rm(cachedPath, { force: true }).catch(() => {});
  await rename(tmp, cachedPath);
  await deps.recordCost?.({
    provider: result.meta.provider,
    model: result.meta.model,
    units: result.meta.units || 1,
    unit: result.meta.unit || "images",
    estUsd,
    actualUsd: computeGeminiImageActualUsd(result.meta, estUsd),
  });
  return { cached: false, cacheKey, size };
}

export interface GenerateStillsResult {
  manifest: PeStillsManifest;
  /** stems that were actually rendered this call (cache misses) */
  generated: string[];
  /** stems served from the cache */
  cached: string[];
  /** stems left alone because they were uploaded */
  uploaded: string[];
}

/**
 * Generates (or re-uses from cache) every still in dependency order. Uploaded slots are kept as they are.
 * Because the cache key includes the content of the reference and start images, changing one image re-renders
 * exactly the images that depend on it.
 */
export async function generatePeStills(plan: PeEpisodePlan, deps: PeStillsDeps): Promise<GenerateStillsResult> {
  const slots = planPeStills(plan);
  const manifest = await loadStillsManifest(deps.jobDir, plan);
  manifest.machine = plan.machine;
  manifest.episodeNumber = plan.episodeNumber;
  const out: GenerateStillsResult = { manifest, generated: [], cached: [], uploaded: [] };
  const dir = stillsDir(deps.jobDir);
  const pathOf = (stem: string) => path.join(dir, `${stem}.png`);

  for (const slot of slots) {
    const existing = manifest.entries[slot.stem];
    if (existing?.source === "uploaded") {
      out.uploaded.push(slot.stem);
      await mirror(deps, manifest, slot.stem, existing.path);
      continue;
    }
    const refPaths = slot.refStems.map((s) => manifest.entries[s]?.path).filter((p): p is string => Boolean(p));
    const inputPath = slot.editOf ? manifest.entries[slot.editOf]?.path : undefined;
    if (slot.mode === "edit" && !inputPath) throw new Error(`${slot.stem} is an edit of ${slot.editOf}, which has not been generated`);
    const r = await runCachedPeImage(deps, slot, {
      outPath: pathOf(slot.stem),
      machine: plan.machine,
      nonce: manifest.rerolls[slot.stem] ?? 0,
      refPaths,
      inputPath,
    });
    manifest.entries[slot.stem] = {
      stem: slot.stem,
      path: pathOf(slot.stem),
      source: "generated",
      cacheKey: r.cacheKey,
      width: r.size.width,
      height: r.size.height,
      updatedAt: new Date().toISOString(),
    };
    (r.cached ? out.cached : out.generated).push(slot.stem);
    await mirror(deps, manifest, slot.stem, pathOf(slot.stem));
  }
  await saveManifest(deps.jobDir, manifest);
  return out;
}

/** Reroll one image: bump its nonce so it re-renders, then re-render whatever depends on it (a -start's -end). */
export async function rerollPeStill(plan: PeEpisodePlan, deps: PeStillsDeps, stem: string): Promise<GenerateStillsResult> {
  const slots = planPeStills(plan);
  if (!slots.some((s) => s.stem === stem)) throw new Error(`Unknown image ${stem}`);
  const manifest = await loadStillsManifest(deps.jobDir, plan);
  manifest.rerolls[stem] = (manifest.rerolls[stem] ?? 0) + 1;
  // A rerolled slot is regenerated even if it was uploaded.
  if (manifest.entries[stem]?.source === "uploaded") manifest.entries[stem].source = "generated";
  await saveManifest(deps.jobDir, manifest);
  return generatePeStills(plan, deps);
}

/* ---------------- uploads ---------------- */

const isPng = (b: Buffer) => b.length > 8 && b.subarray(1, 4).toString("ascii") === "PNG";
const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;

/** Marks uploaded stems in each shot's "Images used" column. */
export function applyUploadedLabels(plan: PeEpisodePlan, uploaded: ReadonlySet<string>): PeEpisodePlan {
  return {
    ...plan,
    shots: plan.shots.map((s) => ({ ...s, imagesUsed: peImagesUsedText(s, uploaded) })),
  };
}

/**
 * Fills an image slot with a user-supplied file (PNG or JPEG), keeping the playbook file name. A replaced -start
 * re-renders its generated -end. Updates "Images used" and rewrites episode-plan.md/json.
 */
export async function uploadPeStill(
  plan: PeEpisodePlan,
  deps: PeStillsDeps,
  stem: string,
  bytes: Buffer,
): Promise<{ plan: PeEpisodePlan; result: GenerateStillsResult }> {
  const slots = planPeStills(plan);
  if (!slots.some((s) => s.stem === stem)) throw new Error(`Unknown image ${stem}`);
  if (!isPng(bytes) && !isJpeg(bytes)) throw new Error("Upload must be a PNG or JPEG image");

  const dest = path.join(stillsDir(deps.jobDir), `${stem}.png`);
  await mkdir(path.dirname(dest), { recursive: true });
  if (isPng(bytes)) {
    await writeFile(dest, bytes);
  } else {
    const tmp = `${dest}.upload.jpg`;
    await writeFile(tmp, bytes);
    try {
      await runFfmpeg(["-y", "-i", tmp, "-frames:v", "1", dest]);
    } finally {
      await rm(tmp, { force: true }).catch(() => {});
    }
  }
  const size = await pngSize(dest);
  const manifest = await loadStillsManifest(deps.jobDir, plan);
  manifest.entries[stem] = { stem, path: dest, source: "uploaded", width: size.width, height: size.height, updatedAt: new Date().toISOString() };
  await saveManifest(deps.jobDir, manifest);

  const result = await generatePeStills(plan, deps); // re-renders a generated -end whose -start changed
  const uploaded = new Set(Object.values(result.manifest.entries).filter((e) => e.source === "uploaded").map((e) => e.stem));
  const nextPlan = applyUploadedLabels(plan, uploaded);
  await writeEpisodePlanFiles(deps.jobDir, nextPlan);
  return { plan: nextPlan, result };
}

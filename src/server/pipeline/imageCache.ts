import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { pngSize } from "@/server/providers/mock";
import { withProviderRetry, type ProviderRetryOptions } from "@/server/providers/retry";
import type { ImageProvider, ImageResult, ImageSize } from "@/server/providers/types";
import { assembleFinalImagePrompt, STYLE_REF_IMAGE_PATH } from "@/shared/styleLock";
import { computeGeminiImageActualUsd, estimateImageCostUsd } from "./budget";

export async function sha256FileBytes(filePath: string): Promise<string> {
  const bytes = await readFile(filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256Json(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export interface CachedImageStepOptions {
  provider: ImageProvider;
  model: string;
  cacheDir: string;
  outPath: string;
  size: ImageSize;
  mode: "t2i" | "edit";
  promptOrInstruction: string;
  inputPath?: string;
  neighborAfterPath?: string;
  seed?: number;
  negativePrompt?: string;
  styleBibleSummary?: string;
  styleReferencePath?: string | null;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider" | "timeoutMs">;
  checkBudget?: (estUsd: number) => Promise<void>;
  recordCost?: (entry: {
    provider: string;
    model: string;
    units: number;
    unit: string;
    estUsd: number;
    actualUsd: number;
  }) => Promise<void>;
}

export interface CachedImageStepResult {
  path: string;
  size: ImageSize;
  cached: boolean;
  cacheKey: string;
  provider: string;
  model: string;
  estUsd: number;
  actualUsd: number;
  attempts: number;
  latencyMs: number;
  assembledPrompt: string;
}

/**
 * Runs a single 9:16 keyframe step (`t2i` or chained `edit`) with:
 * 1) content-addressed prompt + reference-image cache lookup (`cacheDir/<sha256>.png`)
 * 2) pre-call budget check (`checkBudget`)
 * 3) per-frame timeout + exponential retry on 429/5xx (`withProviderRetry`)
 * 4) post-call LedgerEntry recording (`recordCost`)
 */
export async function runCachedImageStep(
  opts: CachedImageStepOptions,
): Promise<CachedImageStepResult> {
  const t0 = Date.now();
  await mkdir(path.dirname(opts.outPath), { recursive: true });
  await mkdir(opts.cacheDir, { recursive: true });

  const inputSha256 =
    opts.mode === "edit" && opts.inputPath ? await sha256FileBytes(opts.inputPath) : null;
  const neighborAfterSha256 =
    opts.mode === "edit" && opts.neighborAfterPath
      ? await sha256FileBytes(opts.neighborAfterPath)
      : null;

  const styleReferencePath =
    opts.styleReferencePath === null
      ? undefined
      : opts.styleReferencePath !== undefined
        ? opts.styleReferencePath
        : opts.mode === "edit"
          ? undefined
          : STYLE_REF_IMAGE_PATH;
  const assembledPrompt = assembleFinalImagePrompt({
    mode: opts.mode,
    promptOrInstruction: opts.promptOrInstruction,
    styleBibleSummary: opts.styleBibleSummary,
    negativePrompt: opts.negativePrompt,
    styleReferencePath,
    size: opts.size,
  });

  const cacheKey = sha256Json({
    op: opts.mode,
    provider: opts.provider.name,
    model: opts.model,
    promptOrInstruction: opts.promptOrInstruction,
    styleBibleSummary: opts.styleBibleSummary ?? null,
    negativePrompt: opts.negativePrompt ?? null,
    styleReferencePath,
    inputSha256,
    neighborAfterSha256,
    width: opts.size.width,
    height: opts.size.height,
    seed: opts.seed ?? null,
  });

  const cachedPath = path.join(opts.cacheDir, `${cacheKey}.png`);
  try {
    const dim = await pngSize(cachedPath);
    if (dim.width === opts.size.width && dim.height === opts.size.height) {
      await copyFile(cachedPath, opts.outPath);
      return {
        path: opts.outPath,
        size: opts.size,
        cached: true,
        cacheKey,
        provider: opts.provider.name,
        model: opts.model,
        estUsd: 0,
        actualUsd: 0,
        attempts: 0,
        latencyMs: Date.now() - t0,
        assembledPrompt,
      };
    }
  } catch {
    // cache miss
  }

  const estUsd = estimateImageCostUsd(opts.provider.name, opts.model);
  await opts.checkBudget?.(estUsd);

  const { result, attempts } = await withProviderRetry<ImageResult>(
    async (signal) => {
      if (opts.mode === "t2i") {
        return opts.provider.textToImage({
          prompt: opts.promptOrInstruction,
          size: opts.size,
          outPath: opts.outPath,
          seed: opts.seed,
          negativePrompt: opts.negativePrompt,
          styleBibleSummary: opts.styleBibleSummary,
          styleReferencePath,
          signal,
        });
      }
      if (!opts.inputPath) {
        throw new Error("edit mode requires inputPath");
      }
      return opts.provider.editImage({
        inputPath: opts.inputPath,
        instruction: opts.promptOrInstruction,
        outPath: opts.outPath,
        neighborAfterPath: opts.neighborAfterPath,
        size: opts.size,
        seed: opts.seed,
        negativePrompt: opts.negativePrompt,
        styleBibleSummary: opts.styleBibleSummary,
        styleReferencePath,
        signal,
      });
    },
    {
      provider: opts.provider.name,
      timeoutMs: opts.timeoutMs ?? 45_000,
      maxAttempts: opts.retry?.maxAttempts ?? 3,
      initialDelayMs: opts.retry?.initialDelayMs ?? 1000,
      backoffFactor: opts.retry?.backoffFactor ?? 2,
      maxDelayMs: opts.retry?.maxDelayMs,
      onRetry: opts.retry?.onRetry,
    },
  );

  const outDim = await pngSize(result.path);
  if (outDim.width !== opts.size.width || outDim.height !== opts.size.height) {
    throw new Error(
      `Keyframe size mismatch: expected ${opts.size.width}x${opts.size.height}, got ${outDim.width}x${outDim.height}`,
    );
  }

  const tmpCache = `${cachedPath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await copyFile(result.path, tmpCache);
  await rm(cachedPath, { force: true }).catch(() => {});
  await rename(tmpCache, cachedPath);

  const actualUsd = computeGeminiImageActualUsd(result.meta, estUsd);
  await opts.recordCost?.({
    provider: result.meta.provider,
    model: result.meta.model,
    units: result.meta.units || 1,
    unit: result.meta.unit || "images",
    estUsd,
    actualUsd,
  });

  return {
    path: result.path,
    size: result.size,
    cached: false,
    cacheKey,
    provider: result.meta.provider,
    model: result.meta.model,
    estUsd,
    actualUsd,
    attempts,
    latencyMs: Date.now() - t0,
    assembledPrompt,
  };
}

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { withProviderRetry, type ProviderRetryOptions } from "@/server/providers/retry";
import { waitForVideo, type VideoProvider } from "@/server/providers/types";
import { snapViduDuration } from "@/server/pricing";
import { computeVideoActualUsd, estimateVideoCostUsd } from "./budget";

export async function sha256FileBytes(filePath: string): Promise<string> {
  const bytes = await readFile(/*turbopackIgnore: true*/ filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256Json(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export interface CachedVideoStepOptions {
  provider: VideoProvider;
  model: string;
  cacheDir: string;
  outPath: string;
  firstFramePath: string;
  lastFramePath: string;
  prompt: string;
  seconds: number;
  cameraMove?: string;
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

export interface CachedVideoStepResult {
  path: string;
  durationSec: number;
  cached: boolean;
  cacheKey: string;
  provider: string;
  model: string;
  estUsd: number;
  actualUsd: number;
  latencyMs: number;
}

interface CacheVideoMetaFile {
  durationSec: number;
  units: number;
  unit: string;
}

/**
 * Runs a single video shot generation step with:
 * 1) content-addressed first+last frame + prompt + cameraMove cache lookup
 * 2) pre-call budget check (checkBudget)
 * 3) async submit + poll with timeout (waitForVideo)
 * 4) post-call LedgerEntry recording (recordCost)
 */
export async function runCachedVideoStep(
  opts: CachedVideoStepOptions,
): Promise<CachedVideoStepResult> {
  const t0 = Date.now();
  await mkdir(path.dirname(opts.outPath), { recursive: true });
  await mkdir(opts.cacheDir, { recursive: true });

  const [firstSha256, lastSha256] = await Promise.all([
    sha256FileBytes(opts.firstFramePath),
    sha256FileBytes(opts.lastFramePath),
  ]);

  const cacheKey = sha256Json({
    provider: opts.provider.name,
    model: opts.model,
    firstSha256,
    lastSha256,
    prompt: opts.prompt.trim(),
    seconds: Math.round(opts.seconds * 10) / 10,
    cameraMove: opts.cameraMove ?? null,
  });

  const cachedVideoPath = path.join(/*turbopackIgnore: true*/ opts.cacheDir, `${cacheKey}.mp4`);
  const cachedMetaPath = path.join(/*turbopackIgnore: true*/ opts.cacheDir, `${cacheKey}.json`);

  try {
    const [metaRaw] = await Promise.all([
      readFile(/*turbopackIgnore: true*/ cachedMetaPath, "utf-8"),
      readFile(/*turbopackIgnore: true*/ cachedVideoPath),
    ]);
    const parsedMeta = JSON.parse(metaRaw) as CacheVideoMetaFile;
    await copyFile(cachedVideoPath, opts.outPath);

    if (opts.recordCost) {
      await opts.recordCost({
        provider: opts.provider.name,
        model: opts.model,
        units: 0,
        unit: parsedMeta.unit || "seconds",
        estUsd: 0,
        actualUsd: 0,
      });
    }

    return {
      path: opts.outPath,
      durationSec: parsedMeta.durationSec,
      cached: true,
      cacheKey,
      provider: opts.provider.name,
      model: opts.model,
      estUsd: 0,
      actualUsd: 0,
      latencyMs: Date.now() - t0,
    };
  } catch {
    // Cache miss: proceed to provider call
  }

  const billableSeconds =
    opts.provider.name === "vidu"
      ? snapViduDuration(opts.model, opts.seconds)
      : opts.seconds;
  const estUsd = estimateVideoCostUsd(opts.provider.name, billableSeconds);
  if (opts.checkBudget) {
    await opts.checkBudget(estUsd);
  }

  const timeoutMs = opts.timeoutMs ?? 300000;
  const executeGeneration = async (signal: AbortSignal) => {
    const jobId = await opts.provider.submit({
      prompt: opts.prompt,
      firstFramePath: opts.firstFramePath,
      lastFramePath: opts.lastFramePath,
      seconds: opts.seconds,
      outPath: opts.outPath,
      cameraMove: opts.cameraMove,
      signal,
    });
    return waitForVideo(opts.provider, jobId, { timeoutMs, intervalMs: 1500 });
  };

  const { result } = await withProviderRetry(
    (signal) => executeGeneration(signal),
    {
      provider: opts.provider.name,
      maxAttempts: opts.retry?.maxAttempts ?? 3,
      initialDelayMs: opts.retry?.initialDelayMs ?? 1500,
      backoffFactor: opts.retry?.backoffFactor ?? 2,
      timeoutMs,
    },
  );

  const actualUsd = computeVideoActualUsd(result.meta, billableSeconds);

  try {
    await copyFile(result.path, cachedVideoPath);
    const metaPayload: CacheVideoMetaFile = {
      durationSec: opts.seconds,
      units: result.meta.units ?? billableSeconds,
      unit: result.meta.unit,
    };
    await writeFile(/*turbopackIgnore: true*/ cachedMetaPath, JSON.stringify(metaPayload, null, 2), "utf-8");
  } catch {
    // Non-fatal if cache write fails
  }

  if (opts.recordCost) {
    await opts.recordCost({
      provider: opts.provider.name,
      model: opts.model,
      units: result.meta.units ?? billableSeconds,
      unit: result.meta.unit,
      estUsd,
      actualUsd,
    });
  }

  return {
    path: result.path,
    durationSec: opts.seconds,
    cached: false,
    cacheKey,
    provider: opts.provider.name,
    model: opts.model,
    estUsd,
    actualUsd,
    latencyMs: Date.now() - t0,
  };
}

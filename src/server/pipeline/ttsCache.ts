import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { withProviderRetry, type ProviderRetryOptions } from "@/server/providers/retry";
import type { TtsProvider, TtsResult, TtsSynthesizeRequest, WordTimestamp } from "@/server/providers/types";
import type { VoiceSpec } from "@/shared/schemas";
import { resolveVoiceId } from "@/server/providers/elevenlabs";
import { computeTtsActualUsd, estimateTtsCostUsd } from "./budget";

function sha256Json(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export interface CachedTtsStepOptions {
  provider: TtsProvider;
  model: string;
  cacheDir: string;
  outPath: string;
  text: string;
  previousText?: string;
  nextText?: string;
  voiceSpec?: VoiceSpec;
  voiceId?: string;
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
    voiceId?: string;
  }) => Promise<void>;
}

export interface CachedTtsStepResult {
  path: string;
  durationSec: number;
  words: WordTimestamp[];
  cached: boolean;
  cacheKey: string;
  provider: string;
  model: string;
  voiceId?: string;
  estUsd: number;
  actualUsd: number;
  latencyMs: number;
}

interface CacheMetaFile {
  durationSec: number;
  words: WordTimestamp[];
  units: number;
  unit: string;
}

/**
 * Runs a single TTS narration step with:
 * 1) content-addressed prompt + voice settings cache lookup (<cacheDir>/<sha256>.audio)
 * 2) pre-call budget check (checkBudget)
 * 3) per-call timeout + exponential retry on 429/5xx (withProviderRetry)
 * 4) post-call LedgerEntry recording (recordCost)
 */
export async function runCachedTtsStep(
  opts: CachedTtsStepOptions,
): Promise<CachedTtsStepResult> {
  const t0 = Date.now();
  await mkdir(path.dirname(opts.outPath), { recursive: true });
  await mkdir(opts.cacheDir, { recursive: true });

  const resolvedVoiceId = resolveVoiceId({ voiceId: opts.voiceId, voiceSpec: opts.voiceSpec });

  const cacheKey = sha256Json({
    provider: opts.provider.name,
    model: opts.model,
    text: opts.text.trim(),
    voiceId: resolvedVoiceId,
    stability: opts.voiceSpec?.stability ?? null,
    similarity: opts.voiceSpec?.similarity ?? null,
    style: opts.voiceSpec?.style ?? null,
    speakingRate: opts.voiceSpec?.speakingRate ?? null,
    speed: opts.voiceSpec?.speed ?? null,
    previousText: opts.previousText?.trim() ?? null,
    nextText: opts.nextText?.trim() ?? null,
    pronunciationHints: opts.voiceSpec?.pronunciationHints ?? null,
  });

  const ext = path.extname(opts.outPath) || ".wav";
  const cachedAudioPath = path.join(/*turbopackIgnore: true*/ opts.cacheDir, `${cacheKey}${ext}`);
  const cachedMetaPath = path.join(/*turbopackIgnore: true*/ opts.cacheDir, `${cacheKey}.json`);

  try {
    const [metaRaw] = await Promise.all([
      readFile(/*turbopackIgnore: true*/ cachedMetaPath, "utf-8"),
      readFile(/*turbopackIgnore: true*/ cachedAudioPath),
    ]);
    const parsedMeta = JSON.parse(metaRaw) as CacheMetaFile;
    await copyFile(cachedAudioPath, opts.outPath);

    if (opts.recordCost) {
      await opts.recordCost({
        provider: opts.provider.name,
        model: opts.model,
        units: 0,
        unit: parsedMeta.unit || "characters",
        estUsd: 0,
        actualUsd: 0,
        voiceId: resolvedVoiceId,
      });
    }

    return {
      path: opts.outPath,
      durationSec: parsedMeta.durationSec,
      words: parsedMeta.words,
      cached: true,
      cacheKey,
      provider: opts.provider.name,
      model: opts.model,
      voiceId: resolvedVoiceId,
      estUsd: 0,
      actualUsd: 0,
      latencyMs: Date.now() - t0,
    };
  } catch {
    // Cache miss: proceed to provider call
  }

  const estUsd = estimateTtsCostUsd(opts.provider.name, opts.text);
  if (opts.checkBudget) {
    await opts.checkBudget(estUsd);
  }

  const synthesizeOp = async (signal: AbortSignal): Promise<TtsResult> => {
    return opts.provider.synthesize({
      text: opts.text,
      voiceSpec: opts.voiceSpec,
      voiceId: opts.voiceId || resolvedVoiceId,
      previousText: opts.previousText,
      nextText: opts.nextText,
      outPath: opts.outPath,
      signal,
    });
  };

  const { result } = await withProviderRetry(synthesizeOp, {
    provider: opts.provider.name,
    maxAttempts: opts.retry?.maxAttempts ?? 3,
    initialDelayMs: opts.retry?.initialDelayMs ?? 1000,
    backoffFactor: opts.retry?.backoffFactor ?? 2,
    timeoutMs: opts.timeoutMs ?? 60000,
  });

  const actualUsd = computeTtsActualUsd(result.meta, opts.text.length);

  try {
    await copyFile(result.path, cachedAudioPath);
    const metaPayload: CacheMetaFile = {
      durationSec: result.durationSec,
      words: result.words,
      units: result.meta.units,
      unit: result.meta.unit,
    };
    await writeFile(cachedMetaPath, JSON.stringify(metaPayload, null, 2), "utf-8");
  } catch {
    // Non-fatal if cache write fails
  }

  if (opts.recordCost) {
    await opts.recordCost({
      provider: opts.provider.name,
      model: opts.model,
      units: result.meta.units,
      unit: result.meta.unit,
      estUsd,
      actualUsd,
      voiceId: result.meta.voiceId || resolvedVoiceId,
    });
  }

  return {
    path: result.path,
    durationSec: result.durationSec,
    words: result.words,
    cached: false,
    cacheKey,
    provider: opts.provider.name,
    model: opts.model,
    voiceId: result.meta.voiceId || resolvedVoiceId,
    estUsd,
    actualUsd,
    latencyMs: Date.now() - t0,
  };
}

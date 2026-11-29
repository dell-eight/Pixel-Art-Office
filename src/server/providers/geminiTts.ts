import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { GEMINI_TTS_CALL_EST_USD, GEMINI_TTS_MODEL_DEFAULT } from "@/server/pipeline/budget";
import {
  ProviderHttpError,
  redactSecret,
  withProviderRetry,
  type ProviderRetryOptions,
} from "./retry";
import type { TtsProvider, TtsResult, TtsSynthesizeRequest, WordTimestamp } from "./types";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiTtsClientOptions {
  apiKey?: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider">;
}

/** Distributes a given audio duration evenly/proportionally across words in text */
export function estimateWordTimestamps(text: string, durationSec: number): WordTimestamp[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (durationSec <= 0) durationSec = 1;

  // Assign weight per word based on characters + punctuation bonus
  const weights = words.map((w) => {
    let wt = Math.max(1, w.length);
    if (/[.,!?;:]$/.test(w)) wt += 2;
    return wt;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  const out: WordTimestamp[] = [];
  let currentStart = 0.05;
  const usableDuration = Math.max(0.2, durationSec - 0.1);

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const fraction = weights[i] / totalWeight;
    const wordDur = Math.max(0.12, fraction * usableDuration);
    const end = Math.min(durationSec, currentStart + wordDur);
    out.push({
      word,
      start: Math.round(currentStart * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
    });
    currentStart = end + 0.03;
  }

  return out;
}

function resolveApiKey(explicit?: string): string {
  const key = explicit ?? env().GEMINI_API_KEY;
  if (!key) {
    throw new Error("GEMINI_API_KEY is not set in .env (required for Gemini TTS fallback)");
  }
  return key;
}

export class GeminiTTSProvider implements TtsProvider {
  readonly name = "gemini";

  constructor(private readonly opts: GeminiTtsClientOptions = {}) {}

  async synthesize(req: TtsSynthesizeRequest): Promise<TtsResult> {
    const t0 = Date.now();
    const e = env();
    const apiKey = resolveApiKey(this.opts.apiKey);
    const model = this.opts.model || GEMINI_TTS_MODEL_DEFAULT;
    const fetchFn = this.opts.fetchFn ?? fetch;
    const timeoutMs = this.opts.timeoutMs ?? e.AUDIO_TIMEOUT_MS;

    const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
    const body = {
      contents: [{ role: "user", parts: [{ text: req.text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: "Puck",
            },
          },
        },
      },
    };

    const executeOnce = async (signal: AbortSignal): Promise<{ data: string; mimeType: string }> => {
      let res: Response;
      try {
        res = await fetchFn(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (networkErr) {
        throw new Error(redactSecret(networkErr instanceof Error ? networkErr.message : String(networkErr), apiKey));
      }

      if (!res.ok) {
        const raw = await res.text().catch(() => "");
        let errMsg = raw.slice(0, 500) || res.statusText || "Gemini TTS request failed";
        try {
          const parsed = JSON.parse(raw);
          if (parsed?.error?.message) errMsg = parsed.error.message;
        } catch {
          // keep snippet
        }
        throw new ProviderHttpError("gemini", res.status, redactSecret(errMsg, apiKey));
      }

      const json = await res.json();
      const part = json?.candidates?.[0]?.content?.parts?.[0];
      const inline = part?.inlineData || part?.inline_data;
      if (!inline?.data) {
        throw new Error("Gemini TTS response missing inline audio data");
      }

      return { data: inline.data, mimeType: inline.mimeType || inline.mime_type || "audio/mp3" };
    };

    const callPromise = req.signal
      ? executeOnce(req.signal)
      : (
          await withProviderRetry((signal) => executeOnce(signal), {
            provider: "gemini",
            maxAttempts: this.opts.retry?.maxAttempts ?? 3,
            initialDelayMs: this.opts.retry?.initialDelayMs ?? 1000,
            backoffFactor: this.opts.retry?.backoffFactor ?? 2,
            timeoutMs,
          })
        ).result;

    const { data: base64Data } = await callPromise;
    const audioBuffer = Buffer.from(base64Data, "base64");
    await mkdir(path.dirname(req.outPath), { recursive: true });
    await writeFile(req.outPath, audioBuffer);

    // Estimate duration: ~150 words per minute => ~2.5 words per sec, or approx bytes-based
    const wordCount = req.text.split(/\s+/).filter(Boolean).length;
    const estimatedDuration = Math.max(1.0, Math.round((wordCount / 2.5) * 10) / 10);
    const words = estimateWordTimestamps(req.text, estimatedDuration);

    return {
      path: req.outPath,
      durationSec: estimatedDuration,
      words,
      meta: {
        provider: "gemini",
        model,
        units: Math.ceil(req.text.length / 4),
        unit: "tokens",
        latencyMs: Date.now() - t0,
        estUsd: GEMINI_TTS_CALL_EST_USD,
      },
    };
  }
}

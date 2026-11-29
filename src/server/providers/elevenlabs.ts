import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { ELEVENLABS_MODEL_DEFAULT, estimateTtsCostUsd } from "@/server/pipeline/budget";
import {
  ProviderHttpError,
  redactSecret,
  withProviderRetry,
  type ProviderRetryOptions,
} from "./retry";
import type { TtsProvider, TtsResult, TtsSynthesizeRequest, WordTimestamp } from "./types";

const ELEVENLABS_API_BASE = "https://api.elevenlabs.io/v1/text-to-speech";
export const DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"; // Rachel

export function resolveVoiceId(req?: { voiceId?: string; voiceSpec?: { voiceId?: string } } | string): string {
  const explicit = typeof req === "string" ? req : (req?.voiceId || req?.voiceSpec?.voiceId);
  if (explicit && explicit.trim().length > 0) {
    return explicit.trim();
  }
  const envVoice =
    "ELEVENLABS_VOICE_ID" in process.env
      ? process.env.ELEVENLABS_VOICE_ID
      : env().ELEVENLABS_VOICE_ID;
  if (envVoice && envVoice.trim().length > 0) {
    return envVoice.trim();
  }
  return DEFAULT_VOICE_ID;
}

export interface ElevenLabsClientOptions {
  apiKey?: string;
  model?: string;
  voiceId?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider">;
}

interface ElevenLabsWithTimestampsResponse {
  audio_base64?: string;
  alignment?: {
    characters?: string[];
    character_start_times_seconds?: number[];
    character_end_times_seconds?: number[];
  };
  detail?: { message?: string } | string;
}

/** Converts ElevenLabs character-level timestamp arrays into grouped WordTimestamp[] */
export function parseCharacterAlignmentToWords(
  characters: string[] = [],
  startTimes: number[] = [],
  endTimes: number[] = [],
): WordTimestamp[] {
  const words: WordTimestamp[] = [];
  let currentWord = "";
  let currentStart = 0;
  let currentEnd = 0;
  let inWord = false;

  for (let i = 0; i < characters.length; i++) {
    const char = characters[i];
    const s = startTimes[i] ?? 0;
    const e = endTimes[i] ?? s;

    if (/\s/.test(char)) {
      if (inWord) {
        words.push({
          word: currentWord,
          start: Math.round(currentStart * 1000) / 1000,
          end: Math.round(currentEnd * 1000) / 1000,
        });
        currentWord = "";
        inWord = false;
      }
    } else {
      if (!inWord) {
        inWord = true;
        currentStart = s;
        currentWord = char;
      } else {
        currentWord += char;
      }
      currentEnd = e;
    }
  }

  if (inWord && currentWord.length > 0) {
    words.push({
      word: currentWord,
      start: Math.round(currentStart * 1000) / 1000,
      end: Math.round(currentEnd * 1000) / 1000,
    });
  }

  return words;
}

function resolveApiKey(explicit?: string): string {
  const key = explicit ?? env().ELEVENLABS_API_KEY;
  if (!key) {
    throw new Error("ELEVENLABS_API_KEY is not set in .env (required when using ElevenLabs live)");
  }
  return key;
}

export class ElevenLabsTTSProvider implements TtsProvider {
  readonly name = "elevenlabs";

  constructor(private readonly opts: ElevenLabsClientOptions = {}) {}

  async synthesize(req: TtsSynthesizeRequest): Promise<TtsResult> {
    const t0 = Date.now();
    const e = env();
    const apiKey = resolveApiKey(this.opts.apiKey);
    const model = this.opts.model || e.ELEVENLABS_MODEL || ELEVENLABS_MODEL_DEFAULT;
    const voiceId = resolveVoiceId({
      voiceId: req.voiceId || this.opts.voiceId,
      voiceSpec: req.voiceSpec,
    });
    const fetchFn = this.opts.fetchFn ?? fetch;
    const timeoutMs = this.opts.timeoutMs ?? e.AUDIO_TIMEOUT_MS;

    const url = `${ELEVENLABS_API_BASE}/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`;
    const speed = req.voiceSpec?.speed ?? req.voiceSpec?.speakingRate ?? 1.0;
    const body: Record<string, unknown> = {
      text: req.text,
      model_id: model,
      voice_settings: {
        stability: req.voiceSpec?.stability ?? 0.5,
        similarity_boost: req.voiceSpec?.similarity ?? 0.75,
        style: req.voiceSpec?.style ?? 0.05,
        use_speaker_boost: true,
        speed,
      },
      pronunciation_dictionary_locators: [],
    };
    if (req.previousText) body.previous_text = req.previousText;
    if (req.nextText) body.next_text = req.nextText;

    const executeOnce = async (signal: AbortSignal): Promise<ElevenLabsWithTimestampsResponse> => {
      let res: Response;
      try {
        res = await fetchFn(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "xi-api-key": apiKey,
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch (networkErr) {
        throw new Error(redactSecret(networkErr instanceof Error ? networkErr.message : String(networkErr), apiKey));
      }

      if (!res.ok) {
        const raw = await res.text().catch(() => "");
        let errMsg = raw.slice(0, 500) || res.statusText || "ElevenLabs request failed";
        try {
          const parsed = JSON.parse(raw);
          if (typeof parsed?.detail === "string") errMsg = parsed.detail;
          else if (parsed?.detail?.message) errMsg = parsed.detail.message;
          else if (parsed?.message) errMsg = parsed.message;
        } catch {
          // keep snippet
        }
        throw new ProviderHttpError("elevenlabs", res.status, redactSecret(errMsg, apiKey));
      }

      return (await res.json()) as ElevenLabsWithTimestampsResponse;
    };

    const callPromise = req.signal
      ? executeOnce(req.signal)
      : (
          await withProviderRetry((signal) => executeOnce(signal), {
            provider: "elevenlabs",
            maxAttempts: this.opts.retry?.maxAttempts ?? 3,
            initialDelayMs: this.opts.retry?.initialDelayMs ?? 1000,
            backoffFactor: this.opts.retry?.backoffFactor ?? 2,
            timeoutMs,
          })
        ).result;

    const json = await callPromise;
    if (!json.audio_base64) {
      throw new Error("ElevenLabs returned empty audio data");
    }

    const audioBuffer = Buffer.from(json.audio_base64, "base64");
    await mkdir(path.dirname(req.outPath), { recursive: true });
    await writeFile(req.outPath, audioBuffer);

    const alignment = json.alignment ?? {};
    const words = parseCharacterAlignmentToWords(
      alignment.characters,
      alignment.character_start_times_seconds,
      alignment.character_end_times_seconds,
    );

    const lastEnd = alignment.character_end_times_seconds?.at(-1) ?? words.at(-1)?.end ?? 0;
    const durationSec = Math.max(0.5, Math.round(lastEnd * 1000) / 1000);
    const estUsd = estimateTtsCostUsd("elevenlabs", req.text.length);

    return {
      path: req.outPath,
      durationSec,
      words,
      meta: {
        provider: "elevenlabs",
        model,
        units: req.text.length,
        unit: "characters",
        latencyMs: Date.now() - t0,
        estUsd,
        voiceId,
      },
    };
  }
}

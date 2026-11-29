import { env } from "@/server/env";
import { ElevenLabsTTSProvider } from "./elevenlabs";
import { GeminiTTSProvider } from "./geminiTts";
import { MockTtsProvider } from "./mock";
import type { TtsProvider } from "./types";

export interface ResolveTtsOptions {
  mockMode?: boolean;
  elevenlabsKey?: string;
  geminiKey?: string;
  explicitProvider?: "elevenlabs" | "gemini" | "mock";
  elevenlabsProvider?: TtsProvider;
  geminiProvider?: TtsProvider;
  mockProvider?: TtsProvider;
}

/**
 * Resolves the TTS provider according to the Phase 5 priority:
 * 1. If mockMode=true (or explicit mock): MockTTSProvider (ffmpeg sine wave, ₱0)
 * 2. If ELEVENLABS_API_KEY present: ElevenLabsTTSProvider (with-timestamps)
 * 3. Fallback: if GEMINI_API_KEY present: GeminiTTSProvider (gemini-2.5-flash-preview-tts)
 * 4. Fallback: MockTTSProvider
 */
export function resolveTtsProvider(opts: ResolveTtsOptions = {}): TtsProvider {
  const e = env();
  const mockMode = opts.mockMode !== undefined ? opts.mockMode : e.MOCK_MODE;
  if (mockMode || opts.explicitProvider === "mock") {
    return opts.mockProvider ?? new MockTtsProvider();
  }

  if (opts.explicitProvider === "elevenlabs") {
    return opts.elevenlabsProvider ?? new ElevenLabsTTSProvider();
  }
  if (opts.explicitProvider === "gemini") {
    return opts.geminiProvider ?? new GeminiTTSProvider();
  }

  const elevenlabsKey = opts.elevenlabsKey !== undefined ? opts.elevenlabsKey : e.ELEVENLABS_API_KEY;
  if (elevenlabsKey && elevenlabsKey.trim().length > 0) {
    return opts.elevenlabsProvider ?? new ElevenLabsTTSProvider();
  }

  const geminiKey = opts.geminiKey !== undefined ? opts.geminiKey : e.GEMINI_API_KEY;
  if (geminiKey && geminiKey.trim().length > 0) {
    return opts.geminiProvider ?? new GeminiTTSProvider();
  }

  return opts.mockProvider ?? new MockTtsProvider();
}

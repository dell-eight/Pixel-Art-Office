import { env } from "@/server/env";
import { KenBurnsProvider } from "./kenBurns";
import type { VideoProvider } from "./types";
import { VeoVideoProvider } from "./veo";
import { ViduStartEndVideoProvider } from "./vidu";

export interface ResolveVideoOptions {
  mockMode?: boolean;
  viduKey?: string;
  geminiKey?: string;
  explicitProvider?: "vidu" | "veo" | "kling" | "mock";
  viduProvider?: VideoProvider;
  veoProvider?: VideoProvider;
  mockProvider?: VideoProvider;
}

/**
 * Resolves the Video provider according to Phase 6 priority:
 * 1. If mockMode=true (or explicit mock): KenBurnsProvider (ffmpeg-static 1080x1920 30fps zoompan crossfade, ₱0)
 * 2. If VIDU_API_KEY present: ViduStartEndVideoProvider (start-frame + end-frame to video)
 * 3. Fallback: if GEMINI_API_KEY present: VeoVideoProvider
 * 4. Fallback: KenBurnsProvider
 */
export function resolveVideoProvider(opts: ResolveVideoOptions = {}): VideoProvider {
  const e = env();
  const mockMode = opts.mockMode !== undefined ? opts.mockMode : e.MOCK_MODE;
  if (mockMode || opts.explicitProvider === "mock") {
    return opts.mockProvider ?? new KenBurnsProvider();
  }

  if (opts.explicitProvider === "vidu") {
    return opts.viduProvider ?? new ViduStartEndVideoProvider();
  }
  if (opts.explicitProvider === "veo") {
    return opts.veoProvider ?? new VeoVideoProvider();
  }

  const viduKey = opts.viduKey !== undefined ? opts.viduKey : e.VIDU_API_KEY;
  if (viduKey && viduKey.trim().length > 0) {
    return opts.viduProvider ?? new ViduStartEndVideoProvider();
  }

  const geminiKey = opts.geminiKey !== undefined ? opts.geminiKey : e.GEMINI_API_KEY;
  if (geminiKey && geminiKey.trim().length > 0) {
    return opts.veoProvider ?? new VeoVideoProvider();
  }

  return opts.mockProvider ?? new KenBurnsProvider();
}

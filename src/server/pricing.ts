/**
 * Centralized Provider Pricing Table (USD & PHP)
 * Every pricing entry records provider, model, unit, unit price in USD, and a 'last verified' date.
 */

export interface PricingEntry {
  provider: string;
  model: string;
  unit: "tokens" | "images" | "chars" | "seconds" | "calls" | "credits";
  unitPriceUsd: number;
  lastVerified: string; // ISO date string YYYY-MM-DD
  description: string;
  /** false = not yet checked against the provider's current price page (an estimate, not a fact) */
  verified?: boolean;
}

export const PRICING_TABLE: Record<string, PricingEntry> = {
  // 1. Text Generation (Scriptwriter & Social Manager: Gemini 3.8 Flash)
  "gemini-text-input": {
    provider: "gemini",
    model: "gemini-3.8-flash",
    unit: "tokens",
    unitPriceUsd: 0.075 / 1_000_000, // $0.075 per 1M input tokens
    lastVerified: "2026-11-25",
    description: "Gemini 3.8 Flash text prompt input",
  },
  "gemini-text-output": {
    provider: "gemini",
    model: "gemini-3.8-flash",
    unit: "tokens",
    unitPriceUsd: 0.30 / 1_000_000, // $0.30 per 1M output tokens
    lastVerified: "2026-11-25",
    description: "Gemini 3.8 Flash completion output",
  },
  "gemini-text-call-est": {
    provider: "gemini",
    model: "gemini-3.8-flash",
    unit: "calls",
    unitPriceUsd: 0.0015,
    lastVerified: "2026-11-25",
    description: "Blended estimate per script/social generation call",
  },

  // 2. Image Generation (Illustrator: Gemini 2.5 Flash Image)
  "gemini-image": {
    provider: "gemini",
    model: "gemini-2.5-flash-image",
    unit: "images",
    unitPriceUsd: 0.039, // ~$0.039 per 1080x1920 image
    lastVerified: "2026-11-20",
    description: "Gemini 2.5 Flash 1080x1920 9:16 vertical keyframe",
  },

  // 3. Voice / TTS (Voice Actor: ElevenLabs Multilingual v2)
  "elevenlabs-tts": {
    provider: "elevenlabs",
    model: "eleven_multilingual_v2",
    unit: "chars",
    unitPriceUsd: 0.00018, // ~$0.18 per 1,000 characters
    lastVerified: "2026-11-20",
    description: "ElevenLabs standard Creator/Turbo multilingual tier with timestamps",
  },

  // 4. Voice / TTS Draft Tier (Voice Actor: Gemini TTS)
  "gemini-tts": {
    provider: "gemini",
    model: "gemini-2.5-flash-preview-tts",
    unit: "calls",
    unitPriceUsd: 0.0015, // ~$0.0015 per beat line
    lastVerified: "2026-11-20",
    description: "Gemini Flash TTS preview (draft fallback tier)",
  },

  // 5. Video Generation Premium (Animator: Vidu start-end2video)
  "vidu-video": {
    provider: "vidu",
    model: "viduq1",
    unit: "seconds",
    unitPriceUsd: 0.08, // ~$0.08 per second
    lastVerified: "2026-11-20",
    description: "Vidu Start-End frame 1080x1920 video generation",
  },

  // 6. Video Generation Secondary (Animator: Veo image2video)
  "veo-video": {
    provider: "veo",
    model: "gemini-video",
    unit: "seconds",
    unitPriceUsd: 0.15, // ~$0.15 per second
    lastVerified: "2026-11-20",
    description: "Google Veo Image-to-Video generation",
  },

  // 7. Video Draft Tier (Ken Burns / ffmpeg)
  "ken-burns-video": {
    provider: "ken-burns",
    model: "ken-burns-v1",
    unit: "seconds",
    unitPriceUsd: 0.0,
    lastVerified: "2026-11-20",
    description: "Local ffmpeg zoompan & crossfade draft tier (Free)",
  },

  // 8. Mock Offline Fixtures
  "mock-stage": {
    provider: "mock",
    model: "mock-v1",
    unit: "calls",
    unitPriceUsd: 0.0,
    lastVerified: "2026-11-20",
    description: "Deterministic local test fixtures (₱0)",
  },

  // 10. Pocket Engineer (playbook): all unverified until checked against the current price pages
  "gemini-image-2k": {
    provider: "gemini",
    model: "gemini-2.5-flash-image",
    unit: "images",
    unitPriceUsd: 0.039, // TODO(pocket-engineer): verify the 2K price; this reuses the 1K figure
    lastVerified: "2026-11-30",
    description: "Gemini image at 2K (Pocket Engineer stills)",
    verified: false,
  },
  "vidu-credit": {
    provider: "vidu",
    model: "vidu-credits",
    unit: "credits",
    unitPriceUsd: 0.005, // ~USD 0.005 per credit on the API
    lastVerified: "2026-11-30",
    description: "Vidu API credit",
    verified: false,
  },
  "vidu-q2-pro-fast-clip": {
    provider: "vidu",
    model: "vidu-q2-pro-fast",
    unit: "calls",
    unitPriceUsd: 18 * 0.005, // ~18 credits per 720p 5 s clip
    lastVerified: "2026-11-30",
    description: "Vidu Q2-pro-fast Start-End clip, 720p, 5 s (~18 credits); verify the model id and price",
    verified: false,
  },

  // 9. 3D Model Generation (fal.ai Trellis)
  "fal-3d": {
    provider: "fal",
    model: "fal-ai/trellis",
    unit: "calls",
    unitPriceUsd: 0.02,
    lastVerified: "2026-11-27",
    description: "fal.ai Trellis image-to-3D GLB generator ($0.02 per mesh)",
  },
};

/**
 * Vidu API model constraints: allowed durations and resolutions per model.
 * Vidu only accepts specific integer durations per model (e.g. viduq1 is fixed at 5s).
 */
export interface ViduModelConfig {
  allowedDurations: number[];
  defaultDuration: number;
  allowedResolutions: string[];
  defaultResolution: string;
}

export const VIDU_MODEL_CONFIGS: Record<string, ViduModelConfig> = {
  viduq1: {
    allowedDurations: [5],
    defaultDuration: 5,
    allowedResolutions: ["1080p"],
    defaultResolution: "1080p",
  },
  "vidu-v1": {
    allowedDurations: [5],
    defaultDuration: 5,
    allowedResolutions: ["1080p"],
    defaultResolution: "1080p",
  },
  "vidu2.0": {
    allowedDurations: [4, 8],
    defaultDuration: 4,
    allowedResolutions: ["1080p", "720p", "360p"],
    defaultResolution: "1080p",
  },
  viduq2: {
    allowedDurations: [4, 8],
    defaultDuration: 4,
    allowedResolutions: ["1080p", "720p"],
    defaultResolution: "1080p",
  },
  "viduq3-turbo": {
    allowedDurations: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    defaultDuration: 5,
    allowedResolutions: ["1080p", "720p", "540p"],
    defaultResolution: "720p",
  },
  "viduq3-pro": {
    allowedDurations: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    defaultDuration: 5,
    allowedResolutions: ["1080p", "720p"],
    defaultResolution: "1080p",
  },
};

/**
 * Snaps a target shot duration (often fractional from narration beats)
 * UP to the nearest allowed integer duration for the specified Vidu model.
 * Never returns a duration below target unless target exceeds the model's maximum allowed duration.
 */
export function snapViduDuration(model?: string, targetDurationSec: number = 5): number {
  const normModel = (model || "viduq1").toLowerCase();
  const cfg = VIDU_MODEL_CONFIGS[normModel] ?? VIDU_MODEL_CONFIGS["viduq1"];
  const sorted = [...cfg.allowedDurations].sort((a, b) => a - b);
  for (const d of sorted) {
    if (d >= targetDurationSec) {
      return d;
    }
  }
  return sorted[sorted.length - 1];
}

/**
 * Validates and returns an allowed resolution for the specified Vidu model.
 */
export function getViduResolution(model?: string, requestedResolution: string = "1080p"): string {
  const normModel = (model || "viduq1").toLowerCase();
  const cfg = VIDU_MODEL_CONFIGS[normModel] ?? VIDU_MODEL_CONFIGS["viduq1"];
  if (cfg.allowedResolutions.includes(requestedResolution)) {
    return requestedResolution;
  }
  return cfg.defaultResolution;
}

export interface StageCostEstimate {
  stage: "script" | "keyframes" | "voice" | "video" | "social";
  provider: string;
  model: string;
  unit: string;
  units: number;
  estUsd: number;
  estPhp: number;
  isDraftTier: boolean;
}

export interface PreflightEstimate {
  stages: StageCostEstimate[];
  breakdown: {
    text: { provider: string; model: string; estUsd: number; estPhp: number };
    images: { provider: string; model: string; estUsd: number; estPhp: number; units: number };
    voice: { provider: string; model: string; estUsd: number; estPhp: number };
    video: { provider: string; model: string; estUsd: number; estPhp: number };
    social: { provider: string; model: string; estUsd: number; estPhp: number };
  };
  totalEstUsd: number;
  totalEstPhp: number;
  isDraftTier: boolean;
  fxUsdPhp: number;
  numKeyframes: number;
  videoDurationSec: number;
}

/**
 * Calculates pre-flight stage-by-stage estimates in USD & PHP.
 */
export function calculatePreflightEstimate(params: {
  numKeyframes?: number;
  videoDurationSec?: number;
  voiceChars?: number;
  fxUsdPhp?: number;
  forceDraftTier?: boolean;
}): PreflightEstimate {
  const numKeyframes = params.numKeyframes ?? 5;
  const videoDurationSec = params.videoDurationSec ?? 25;
  const voiceChars = params.voiceChars ?? 500;
  const fxUsdPhp = params.fxUsdPhp ?? 58;
  const isDraftTier = Boolean(params.forceDraftTier);

  // 1. Scriptwriter (Text)
  const scriptEstUsd = PRICING_TABLE["gemini-text-call-est"].unitPriceUsd;

  // 2. Keyframes (Images)
  const imageUnitPrice = PRICING_TABLE["gemini-image"].unitPriceUsd;
  const keyframesEstUsd = numKeyframes * imageUnitPrice;

  // 3. Voice (ElevenLabs or Draft Gemini TTS)
  const voiceProvider = isDraftTier ? "gemini" : "elevenlabs";
  const voiceModel = isDraftTier
    ? PRICING_TABLE["gemini-tts"].model
    : PRICING_TABLE["elevenlabs-tts"].model;
  const voiceEstUsd = isDraftTier
    ? numKeyframes * PRICING_TABLE["gemini-tts"].unitPriceUsd
    : voiceChars * PRICING_TABLE["elevenlabs-tts"].unitPriceUsd;

  // 4. Video (Vidu or Draft Ken Burns)
  const videoProvider = isDraftTier ? "ken-burns" : "vidu";
  const videoModel = isDraftTier
    ? PRICING_TABLE["ken-burns-video"].model
    : PRICING_TABLE["vidu-video"].model;
  const videoEstUsd = isDraftTier
    ? 0
    : videoDurationSec * PRICING_TABLE["vidu-video"].unitPriceUsd;

  // 5. Social Manager (Text)
  const socialEstUsd = PRICING_TABLE["gemini-text-call-est"].unitPriceUsd;

  const toPhp = (usd: number) => Math.round(usd * fxUsdPhp * 100) / 100;

  const stages: StageCostEstimate[] = [
    {
      stage: "script",
      provider: "gemini",
      model: PRICING_TABLE["gemini-text-input"].model,
      unit: "call",
      units: 1,
      estUsd: scriptEstUsd,
      estPhp: toPhp(scriptEstUsd),
      isDraftTier: false,
    },
    {
      stage: "keyframes",
      provider: "gemini",
      model: PRICING_TABLE["gemini-image"].model,
      unit: "images",
      units: numKeyframes,
      estUsd: keyframesEstUsd,
      estPhp: toPhp(keyframesEstUsd),
      isDraftTier: false,
    },
    {
      stage: "voice",
      provider: voiceProvider,
      model: voiceModel,
      unit: isDraftTier ? "beats" : "chars",
      units: isDraftTier ? numKeyframes : voiceChars,
      estUsd: voiceEstUsd,
      estPhp: toPhp(voiceEstUsd),
      isDraftTier,
    },
    {
      stage: "video",
      provider: videoProvider,
      model: videoModel,
      unit: "seconds",
      units: videoDurationSec,
      estUsd: videoEstUsd,
      estPhp: toPhp(videoEstUsd),
      isDraftTier,
    },
    {
      stage: "social",
      provider: "gemini",
      model: PRICING_TABLE["gemini-text-output"].model,
      unit: "call",
      units: 1,
      estUsd: socialEstUsd,
      estPhp: toPhp(socialEstUsd),
      isDraftTier: false,
    },
  ];

  const totalEstUsd = stages.reduce((acc, s) => acc + s.estUsd, 0);
  const totalEstPhp = toPhp(totalEstUsd);

  const breakdown = {
    text: { provider: "gemini", model: PRICING_TABLE["gemini-text-input"].model, estUsd: scriptEstUsd, estPhp: toPhp(scriptEstUsd) },
    images: { provider: "gemini", model: PRICING_TABLE["gemini-image"].model, estUsd: keyframesEstUsd, estPhp: toPhp(keyframesEstUsd), units: numKeyframes },
    voice: { provider: voiceProvider, model: voiceModel, estUsd: voiceEstUsd, estPhp: toPhp(voiceEstUsd) },
    video: { provider: videoProvider, model: videoModel, estUsd: videoEstUsd, estPhp: toPhp(videoEstUsd) },
    social: { provider: "gemini", model: PRICING_TABLE["gemini-text-output"].model, estUsd: socialEstUsd, estPhp: toPhp(socialEstUsd) },
  };

  return {
    stages,
    breakdown,
    totalEstUsd: Number(totalEstUsd.toFixed(4)),
    totalEstPhp,
    isDraftTier,
    fxUsdPhp,
    numKeyframes,
    videoDurationSec,
  };
}

export function calculateStageCost(
  tableKey: string,
  units: number,
  fxUsdPhp: number = 58,
  cached: boolean = false,
): { usd: number; php: number } {
  if (cached) return { usd: 0, php: 0 };
  const entry = PRICING_TABLE[tableKey];
  const unitPrice = entry?.unitPriceUsd ?? 0;
  const usd = Number((units * unitPrice).toFixed(4));
  const php = Math.round(usd * fxUsdPhp * 100) / 100;
  return { usd, php };
}

/* ---------------- Pocket Engineer estimates ---------------- */

export const PE_EST_DEFAULTS = {
  /** stills per episode (the plan's "about 20", rerolls included) */
  images: 20,
  /** hero clips per episode */
  clips: 5,
  /** share of clips that need the one stricter retry (an assumption; tune it from real runs) */
  retryRate: 0.2,
  /** the single voice take: ~130 words */
  voiceChars: 900,
  /** plan, sync check, anatomy, art plan, vision reviews, post */
  textCalls: 30,
  creditsPerClip: 18,
} as const;

export interface PeEpisodeEstimate {
  images: { count: number; usd: number; php: number };
  clips: { count: number; retryRate: number; credits: number; usd: number; php: number };
  voice: { chars: number; usd: number; php: number };
  text: { calls: number; usd: number; php: number };
  totalUsd: number;
  totalPhp: number;
  /** 80% "draft" mode in Pocket Engineer: 720p only and no clip retries */
  draft: boolean;
  fxUsdPhp: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Per-episode estimate: images + clips x (1 + retry rate) x 18 credits + one voice take + text calls.
 * Subscriptions (CapCut, ElevenLabs plan) are fixed monthly lines and are NOT included here.
 */
export function calculatePeEpisodeEstimate(params: {
  images?: number;
  clips?: number;
  retryRate?: number;
  voiceChars?: number;
  textCalls?: number;
  fxUsdPhp?: number;
  /** draft = no clip retries (and 720p, which is already the default) */
  draft?: boolean;
} = {}): PeEpisodeEstimate {
  const fx = params.fxUsdPhp ?? 58;
  const draft = Boolean(params.draft);
  const images = params.images ?? PE_EST_DEFAULTS.images;
  const clips = params.clips ?? PE_EST_DEFAULTS.clips;
  const retryRate = draft ? 0 : (params.retryRate ?? PE_EST_DEFAULTS.retryRate);
  const voiceChars = params.voiceChars ?? PE_EST_DEFAULTS.voiceChars;
  const textCalls = params.textCalls ?? PE_EST_DEFAULTS.textCalls;

  const imagesUsd = images * PRICING_TABLE["gemini-image-2k"].unitPriceUsd;
  const credits = clips * (1 + retryRate) * PE_EST_DEFAULTS.creditsPerClip;
  const clipsUsd = credits * PRICING_TABLE["vidu-credit"].unitPriceUsd;
  const voiceUsd = voiceChars * PRICING_TABLE["elevenlabs-tts"].unitPriceUsd;
  const textUsd = textCalls * PRICING_TABLE["gemini-text-call-est"].unitPriceUsd;
  const totalUsd = imagesUsd + clipsUsd + voiceUsd + textUsd;
  const php = (usd: number) => round2(usd * fx);
  return {
    images: { count: images, usd: round2(imagesUsd), php: php(imagesUsd) },
    clips: { count: clips, retryRate, credits: round2(credits), usd: round2(clipsUsd), php: php(clipsUsd) },
    voice: { chars: voiceChars, usd: round2(voiceUsd), php: php(voiceUsd) },
    text: { calls: textCalls, usd: round2(textUsd), php: php(textUsd) },
    totalUsd: round2(totalUsd),
    totalPhp: php(totalUsd),
    draft,
    fxUsdPhp: fx,
  };
}

/** A weekly batch is `episodes` (default 7) episodes. */
export function calculatePeBatchEstimate(params: Parameters<typeof calculatePeEpisodeEstimate>[0] & { episodes?: number } = {}) {
  const episodes = params.episodes ?? 7;
  const one = calculatePeEpisodeEstimate(params);
  return {
    episodes,
    perEpisode: one,
    totalUsd: round2(one.totalUsd * episodes),
    totalPhp: round2(one.totalPhp * episodes),
    clipCredits: round2(one.clips.credits * episodes),
    /** the clips step alone (shown before Tuesday's batch action) */
    clipsStepPhp: round2(one.clips.php * episodes),
  };
}

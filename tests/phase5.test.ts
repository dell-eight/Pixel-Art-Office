import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assembleVoiceAndCaptions,
  type VoiceTakeInput,
} from "@/server/pipeline/audioAssembly";
import {
  assertWithinBudget,
  BudgetExceededError,
  computeTtsActualUsd,
  ELEVENLABS_PRICE_PER_CHAR_USD,
  estimateTtsCostUsd,
  FIVE_BEAT_ELEVENLABS_EST_USD,
  FIVE_BEAT_GEMINI_TTS_EST_USD,
  GEMINI_TTS_CALL_EST_USD,
} from "@/server/pipeline/budget";
import {
  chunkWordTimestamps,
  formatAssTime,
  formatSrtTime,
  generateAss,
  generateSrt,
} from "@/server/pipeline/captions";
import { runCachedTtsStep } from "@/server/pipeline/ttsCache";
import { parseCharacterAlignmentToWords, resolveVoiceId, DEFAULT_VOICE_ID } from "@/server/providers/elevenlabs";
import { estimateWordTimestamps } from "@/server/providers/geminiTts";
import { MockTtsProvider } from "@/server/providers/mock";
import { redactSecret } from "@/server/providers/retry";
import { resolveTtsProvider } from "@/server/providers/ttsResolver";
import type { TtsProvider, TtsResult, WordTimestamp } from "@/server/providers/types";
import {
  prepareNarrationLines,
  REEL,
  VoiceSpecSchema,
  type Script,
} from "@/shared/schemas";

const SAMPLE_SCRIPT: Script = {
  title: "Balcony Herb Garden Setup",
  hook: "Turn any tiny balcony into a continuous fresh herb supply.",
  beats: [
    {
      index: 0,
      you_do: "You place three terracotta pots in the sunniest corner",
      problem: "Wind knocks them over and dries out the fragile topsoil",
      so_you_add: "A sturdy cedar railing planter box with anchored brackets",
      narration: "Start with three clay pots in your brightest corner.",
      seconds: 5,
    },
    {
      index: 1,
      you_do: "You plant basil, mint, and rosemary seedlings together",
      problem: "Aggressive mint roots choke out the delicate sweet basil",
      so_you_add: "Individual divider root barriers inside the planter",
      narration: "Plant basil, rosemary, and mint with root barrier dividers.",
      seconds: 6,
    },
    {
      index: 2,
      you_do: "You hand-water daily with a kitchen measuring cup",
      problem: "Afternoon scorch dries the shallow containers before dusk",
      so_you_add: "A terracotta watering spike with an inverted glass bottle",
      narration: "Add a terracotta olla spike for steady sub-surface hydration.",
      seconds: 5,
    },
    {
      index: 3,
      you_do: "Pests arrive on the young tender sweet basil leaves",
      problem: "Chemical pesticide sprays ruin kitchen-ready edible herbs",
      so_you_add: "Companion marigolds and a mild cold-pressed neem wash",
      narration: "Tuck companion marigolds alongside for natural pest defense.",
      seconds: 5,
    },
    {
      index: 4,
      you_do: "You harvest mature sprigs for dinner recipes every night",
      problem: "Stem tips get woody without proper pruning technique",
      so_you_add: "Sharp bonsai snips trimming right above leaf nodes",
      narration: "Snip top leaf pairs weekly for lush multi-branch growth.",
      seconds: 5,
    },
  ],
};

describe("Phase 5 Voice & Captions (Vox TTS, Captions, Audio Assembly & Cache)", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "pao-p5-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("1. splits approved script into narration lines with durations and validates VoiceSpec schema", () => {
    const lines = prepareNarrationLines(SAMPLE_SCRIPT);
    expect(lines).toHaveLength(SAMPLE_SCRIPT.beats.length);

    // Sum of target durations matches total beat seconds
    const totalTargetSec = lines.reduce((acc, l) => acc + l.targetSeconds, 0);
    expect(totalTargetSec).toBe(26);
    expect(totalTargetSec).toBeGreaterThanOrEqual(REEL.minSeconds);
    expect(totalTargetSec).toBeLessThanOrEqual(REEL.maxSeconds);

    lines.forEach((line, idx) => {
      expect(line.beatIndex).toBe(idx);
      expect(line.text).toBe(SAMPLE_SCRIPT.beats[idx].narration);
      expect(line.targetSeconds).toBe(SAMPLE_SCRIPT.beats[idx].seconds);
      expect(line.voiceSpec?.voiceId).toBeUndefined();
      expect(line.voiceSpec?.stability).toBe(0.5);
      expect(line.voiceSpec?.similarity).toBe(0.75);
    });

    // Custom VoiceSpec validation
    const customSpec = VoiceSpecSchema.parse({
      voiceId: "custom-val-voice",
      stability: 0.8,
      similarity: 0.9,
      style: 0.2,
      speakingRate: 1.15,
      pronunciationHints: { neem: "NEEM", olla: "OY-yah" },
    });
    expect(customSpec.voiceId).toBe("custom-val-voice");
    expect(customSpec.pronunciationHints?.olla).toBe("OY-yah");
  });

  it("2. chunks word-level timestamps (1–3 words, ≤18 chars) and formats standard SRT and 9:16 safe ASS", () => {
    const words: WordTimestamp[] = [
      { word: "Start", start: 0.1, end: 0.4 },
      { word: "with", start: 0.45, end: 0.7 },
      { word: "three", start: 0.75, end: 1.05 },
      { word: "clay", start: 1.1, end: 1.4 },
      { word: "pots", start: 1.45, end: 1.8 },
      { word: "in", start: 1.85, end: 2.0 },
      { word: "your", start: 2.05, end: 2.3 },
      { word: "brightest", start: 2.35, end: 2.9 },
      { word: "corner.", start: 2.95, end: 3.5 },
    ];

    const chunks = chunkWordTimestamps(words, { maxWordsPerChunk: 3, maxCharsPerChunk: 18 });
    expect(chunks.length).toBeGreaterThanOrEqual(3);

    for (const chunk of chunks) {
      expect(chunk.words.length).toBeLessThanOrEqual(3);
      expect(chunk.text.length).toBeLessThanOrEqual(18);
      expect(chunk.start).toBeLessThan(chunk.end);
    }

    // SRT generation
    const srt = generateSrt(chunks);
    expect(srt).toContain("00:00:00,100 -->");
    expect(srt).toContain("START WITH THREE");
    expect(srt).toContain("CLAY POTS IN");

    // ASS generation (1080x1920 safe-area lower-third with active word highlight)
    const ass = generateAss(chunks, { marginV: 320, accentBgr: "&HA3DE4E&" });
    expect(ass).toContain("ScriptType: v4.00+");
    expect(ass).toContain("PlayResX: 1080");
    expect(ass).toContain("PlayResY: 1920");
    expect(ass).toContain("Style: HormoziBold");
    expect(ass).toContain(",320,1"); // MarginV 320
    expect(ass).toContain("{\\c&HA3DE4E&}START{\\c&HFFFFFF&}"); // Active word highlight
  });

  it("3. parses ElevenLabs character alignments and estimates Gemini word timings accurately", () => {
    // ElevenLabs character alignment grouping
    const chars = ["H", "e", "y", " ", "t", "h", "e", "r", "e"];
    const starts = [0.0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4];
    const ends = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45];
    const elWords = parseCharacterAlignmentToWords(chars, starts, ends);
    expect(elWords).toEqual([
      { word: "Hey", start: 0, end: 0.15 },
      { word: "there", start: 0.2, end: 0.45 },
    ]);

    // Gemini proportional word estimation from total duration
    const geminiWords = estimateWordTimestamps("Plant basil, rosemary, and mint.", 3.0);
    expect(geminiWords).toHaveLength(5);
    expect(geminiWords[0].word).toBe("Plant");
    expect(geminiWords[geminiWords.length - 1].word).toBe("mint.");
    expect(geminiWords[0].start).toBeGreaterThanOrEqual(0);
    expect(geminiWords[geminiWords.length - 1].end).toBeLessThanOrEqual(3.0);
  });

  it("4. content-addressed TTS cache returns cached audio at ₱0 and skips provider calls", async () => {
    const mockTts = new MockTtsProvider();
    const cacheDir = path.join(tmpDir, ".tts-cache");
    const out1 = path.join(tmpDir, "take1.wav");
    const out2 = path.join(tmpDir, "take2.wav");
    const text = "Turn any tiny balcony into a continuous fresh herb supply.";

    let recordedCosts: { estUsd: number; actualUsd: number }[] = [];
    const recordCost = async (entry: { estUsd: number; actualUsd: number }) => {
      recordedCosts.push(entry);
    };

    // First call: cache miss, executes synthesis
    const res1 = await runCachedTtsStep({
      provider: mockTts,
      model: "mock-v1",
      cacheDir,
      outPath: out1,
      text,
      recordCost,
    });
    expect(res1.cached).toBe(false);
    expect(res1.words.length).toBeGreaterThan(0);
    expect(recordedCosts).toHaveLength(1);

    // Second call: identical text + model + settings -> cache hit at ₱0
    const res2 = await runCachedTtsStep({
      provider: mockTts,
      model: "mock-v1",
      cacheDir,
      outPath: out2,
      text,
      recordCost,
    });
    expect(res2.cached).toBe(true);
    expect(res2.cacheKey).toBe(res1.cacheKey);
    expect(res2.actualUsd).toBe(0);
    expect(res2.estUsd).toBe(0);
    expect(recordedCosts).toHaveLength(2);
    expect(recordedCosts[1].actualUsd).toBe(0);

    const b1 = await readFile(out1);
    const b2 = await readFile(out2);
    expect(b1.length).toBe(b2.length);
  });

  it("5. asserts budget hard-stop before exceeding monthly ₱6,000 cap", () => {
    const fx = 58;
    const capPhp = 6000;

    // Normal call under cap passes cleanly
    expect(() =>
      assertWithinBudget({
        mtdUsd: 10, // ₱580
        nextEstUsd: 0.05, // ₱2.90
        fxUsdPhp: fx,
        budgetCapPhp: capPhp,
      }),
    ).not.toThrow();

    // Call that would push spend over ₱6,000 throws BudgetExceededError
    expect(() =>
      assertWithinBudget({
        mtdUsd: 103.44, // ₱5,999.52
        nextEstUsd: 0.02, // +₱1.16 => ₱6,000.68 > ₱6,000 cap
        fxUsdPhp: fx,
        budgetCapPhp: capPhp,
      }),
    ).toThrowError(BudgetExceededError);
  });

  it("6. resolves provider fallback order (ElevenLabs → Gemini TTS → Mock)", () => {
    const mockProvider: TtsProvider = { name: "mock", synthesize: async () => ({} as TtsResult) };
    const elevenlabsProvider: TtsProvider = { name: "elevenlabs", synthesize: async () => ({} as TtsResult) };
    const geminiProvider: TtsProvider = { name: "gemini", synthesize: async () => ({} as TtsResult) };

    // 1. MOCK_MODE=true always returns Mock
    const p1 = resolveTtsProvider({
      mockMode: true,
      elevenlabsKey: "el_key_123",
      geminiKey: "gem_key_123",
      mockProvider,
      elevenlabsProvider,
      geminiProvider,
    });
    expect(p1.name).toBe("mock");

    // 2. LIVE with ElevenLabs key present selects ElevenLabs
    const p2 = resolveTtsProvider({
      mockMode: false,
      elevenlabsKey: "el_key_123",
      geminiKey: "gem_key_123",
      mockProvider,
      elevenlabsProvider,
      geminiProvider,
    });
    expect(p2.name).toBe("elevenlabs");

    // 3. LIVE with only Gemini key present falls back to Gemini TTS
    const p3 = resolveTtsProvider({
      mockMode: false,
      elevenlabsKey: "",
      geminiKey: "gem_key_123",
      mockProvider,
      elevenlabsProvider,
      geminiProvider,
    });
    expect(p3.name).toBe("gemini");

    // 4. LIVE with neither key present falls back to Mock
    const p4 = resolveTtsProvider({
      mockMode: false,
      elevenlabsKey: "",
      geminiKey: "",
      mockProvider,
      elevenlabsProvider,
      geminiProvider,
    });
    expect(p4.name).toBe("mock");
  });

  it("7. redacts API secrets cleanly from error messages and URLs", () => {
    const elSecret = "xi-key-super-secret-123456789";
    const geminiSecret = "AIzaSy_FAKE_TEST_KEY_000000000000000000";

    const err1 = `Failed request to https://api.elevenlabs.io/v1/tts?key=${elSecret}: status 401 unauthorized with ${elSecret}`;
    const clean1 = redactSecret(err1, elSecret);
    expect(clean1).not.toContain(elSecret);
    expect(clean1).toContain("[REDACTED]");

    const err2 = `Gemini call failed with key=${geminiSecret}&model=preview`;
    const clean2 = redactSecret(err2, geminiSecret);
    expect(clean2).not.toContain(geminiSecret);
    expect(clean2).toContain("[REDACTED]");
  });

  it("8. concatenates beat takes into 44.1kHz -16 LUFS voiceover.mp3 and generates matching captions", async () => {
    const mockTts = new MockTtsProvider();
    const take1Path = path.join(tmpDir, "beat0.wav");
    const take2Path = path.join(tmpDir, "beat1.wav");

    const r1 = await mockTts.synthesize({ text: "Start with three clay pots in the corner.", outPath: take1Path });
    const r2 = await mockTts.synthesize({ text: "Add cedar planter boxes for wind stability.", outPath: take2Path });

    const takes: VoiceTakeInput[] = [
      { beat: 0, path: r1.path, durationSec: r1.durationSec, words: r1.words },
      { beat: 1, path: r2.path, durationSec: r2.durationSec, words: r2.words },
    ];

    const audioDir = path.join(tmpDir, "audio");
    const assembly = await assembleVoiceAndCaptions({
      jobAudioDir: audioDir,
      takes,
    });

    expect(assembly.takes).toHaveLength(2);
    expect(assembly.totalDurationSec).toBeCloseTo(r1.durationSec + r2.durationSec, 1);
    expect(assembly.chunks.length).toBeGreaterThan(0);

    const srtText = await readFile(assembly.srtPath, "utf-8");
    expect(srtText).toContain("START WITH THREE");
    expect(srtText).toContain("-->");

    const assText = await readFile(assembly.assPath, "utf-8");
    expect(assText).toContain("ScriptType: v4.00+");
    expect(assText).toContain("PlayResX: 1080");
    expect(assText).toContain("PlayResY: 1920");

    const mp3Bytes = await readFile(assembly.voiceoverMp3Path);
    expect(mp3Bytes.length).toBeGreaterThan(1000);
  });

  it("9. estimates per-reel voice costs accurately for ElevenLabs and Gemini TTS", () => {
    // 500 characters average for 5 beats
    const chars = 500;
    const fx = 58;

    // ElevenLabs: $0.18 / 1,000 characters
    const elEstUsd = estimateTtsCostUsd("elevenlabs", chars);
    expect(elEstUsd).toBeCloseTo(0.09, 4);
    const elEstPhp = elEstUsd * fx;
    expect(elEstPhp).toBeCloseTo(5.22, 2);

    // Gemini TTS: ~$0.0015 per beat * 5 beats
    const gemEstUsd = 5 * estimateTtsCostUsd("gemini", chars);
    expect(gemEstUsd).toBeCloseTo(0.0075, 4);
    const gemEstPhp = gemEstUsd * fx;
    expect(gemEstPhp).toBeCloseTo(0.435, 3);

    // Pre-computed constants
    expect(FIVE_BEAT_ELEVENLABS_EST_USD).toBe(0.09);
    expect(FIVE_BEAT_GEMINI_TTS_EST_USD).toBe(0.0075);
  });

  it("10. honors ELEVENLABS_VOICE_ID over schema default, with per-job override and manifest recording", async () => {
    // 1. Schema default does NOT hard-code voiceId
    const parsedSpec = VoiceSpecSchema.parse({});
    expect(parsedSpec.voiceId).toBeUndefined();

    // 2. Env voice is honored when no per-job voice is set
    const oldEnvVoice = process.env.ELEVENLABS_VOICE_ID;
    try {
      process.env.ELEVENLABS_VOICE_ID = "custom_env_voice_abc123";
      expect(resolveVoiceId()).toBe("custom_env_voice_abc123");
      expect(resolveVoiceId({})).toBe("custom_env_voice_abc123");
      expect(resolveVoiceId({ voiceSpec: {} })).toBe("custom_env_voice_abc123");

      // 3. Explicit per-job voice overrides env voice
      expect(resolveVoiceId({ voiceId: "explicit_job_voice_xyz999" })).toBe("explicit_job_voice_xyz999");
      expect(resolveVoiceId({ voiceSpec: { voiceId: "spec_job_voice_456" } })).toBe("spec_job_voice_456");

      // 4. Default voice when env is not set (or empty)
      process.env.ELEVENLABS_VOICE_ID = "";
      expect(resolveVoiceId()).toBe(DEFAULT_VOICE_ID);
    } finally {
      if (oldEnvVoice !== undefined) {
        process.env.ELEVENLABS_VOICE_ID = oldEnvVoice;
      } else {
        delete process.env.ELEVENLABS_VOICE_ID;
      }
    }

    // 5. Manifest records the resolved voiceId
    const tDir = await mkdtemp(path.join(os.tmpdir(), "voice-manifest-test-"));
    try {
      const mockTts = new MockTtsProvider();
      const takeAudioPath = path.join(tDir, "b0.wav");
      const synth = await mockTts.synthesize({ text: "Testing resolved voice manifest.", outPath: takeAudioPath });
      const take: VoiceTakeInput = {
        beat: 0,
        path: synth.path,
        durationSec: synth.durationSec,
        words: synth.words,
      };

      const res = await assembleVoiceAndCaptions({
        jobAudioDir: tDir,
        takes: [take],
        voiceId: "test_resolved_voice_id",
      });

      expect(res.voiceId).toBe("test_resolved_voice_id");
      const manifestRaw = await readFile(res.manifestPath, "utf-8");
      const parsedManifest = JSON.parse(manifestRaw);
      expect(parsedManifest.voiceId).toBe("test_resolved_voice_id");
    } finally {
      await rm(tDir, { recursive: true, force: true });
    }
  });
});

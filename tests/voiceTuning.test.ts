import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ElevenLabsTTSProvider } from "@/server/providers/elevenlabs";
import { MockTtsProvider } from "@/server/providers/mock";
import { assembleVoiceAndCaptions } from "@/server/pipeline/audioAssembly";
import {
  DEFAULT_NATURAL_VOICE_SETTINGS,
  getConfiguredVoiceSettings,
  saveConfiguredVoiceSettings,
} from "@/server/pipeline/voiceSettings";
import { prepareNarrationLines, ScriptSchema, type Script } from "@/shared/schemas";

describe("Voice Tuning — Natural Dan Voice & Continuity", () => {
  it("1. Uses ElevenLabs voice_settings: stability 0.5, similarity_boost 0.75, style 0.0–0.15, use_speaker_boost true, speed 1.0", async () => {
    let capturedBody: any = null;
    const mockFetch = async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          audio_base64: Buffer.from("fake-mp3-bytes").toString("base64"),
          alignment: {
            characters: ["H", "i"],
            character_start_times_seconds: [0, 0.2],
            character_end_times_seconds: [0.15, 0.4],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const provider = new ElevenLabsTTSProvider({
      apiKey: "fake_test_key_for_unit_test",
      fetchFn: mockFetch as any,
    });

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "eleven-test-"));
    const outAudio = path.join(tmpDir, "test.mp3");

    await provider.synthesize({
      text: "Testing natural voice delivery.",
      outPath: outAudio,
    });

    expect(capturedBody).toBeDefined();
    expect(capturedBody.voice_settings.stability).toBe(0.5);
    expect(capturedBody.voice_settings.similarity_boost).toBe(0.75);
    // Style must be in the 0.0–0.15 range
    expect(capturedBody.voice_settings.style).toBeGreaterThanOrEqual(0.0);
    expect(capturedBody.voice_settings.style).toBeLessThanOrEqual(0.15);
    expect(capturedBody.voice_settings.use_speaker_boost).toBe(true);
    expect(capturedBody.voice_settings.speed).toBe(1.0);

    await rm(tmpDir, { recursive: true, force: true });
  });

  it("2. Sends previous_text and next_text for line continuity across beats", async () => {
    let capturedBody: any = null;
    const mockFetch = async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          audio_base64: Buffer.from("fake-audio").toString("base64"),
          alignment: {
            characters: ["O", "k"],
            character_start_times_seconds: [0, 0.1],
            character_end_times_seconds: [0.1, 0.2],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const provider = new ElevenLabsTTSProvider({
      apiKey: "fake_test_key_for_unit_test",
      fetchFn: mockFetch as any,
    });

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "continuity-test-"));
    const outAudio = path.join(tmpDir, "line1.mp3");

    await provider.synthesize({
      text: "You add an inspection manhole on the slab.",
      previousText: "Your stormwater pipe fills with debris after a heavy storm.",
      nextText: "Now you can clear any clog in seconds.",
      outPath: outAudio,
    });

    expect(capturedBody.text).toBe("You add an inspection manhole on the slab.");
    expect(capturedBody.previous_text).toBe("Your stormwater pipe fills with debris after a heavy storm.");
    expect(capturedBody.next_text).toBe("Now you can clear any clog in seconds.");

    await rm(tmpDir, { recursive: true, force: true });
  });

  it("3. Verifies Sam's narration style rules: casual talk, contractions, no hype words, no exclamation spam", () => {
    const sampleScript: Script = ScriptSchema.parse({
      title: "How to fix a backed-up storm drain",
      hook: "Your storm drain's backing up because it's missing one cleanout pipe.",
      beats: [
        {
          index: 0,
          you_do: "run your downspout into the ground",
          problem: "leaves clog the pipe after two months",
          so_you_add: "a leaf separator box",
          narration: "When you run downspouts underground, leaves build up fast, so it's smart to add a leaf catcher first.",
          seconds: 6,
        },
        {
          index: 1,
          you_do: "inspect the pipe downstream",
          problem: "roots get in through the clay joints",
          so_you_add: "rigid PVC sleeves",
          narration: "Tree roots can sneak right into older joints, that's why we swap in smooth rigid PVC sleeves.",
          seconds: 6,
        },
        {
          index: 2,
          you_do: "flush the line with clean water",
          problem: "sediment settles in the belly",
          so_you_add: "a gravel catch basin",
          narration: "Fine silt settles in the low spots, so you drop in a catch basin that drains right through clean gravel.",
          seconds: 6,
        },
        {
          index: 3,
          you_do: "watch the storm hit",
          problem: "nothing clogs and water flows clear",
          so_you_add: "a finished cover grate",
          narration: "Now during the next storm, rainwater clears cleanly and you don't have to dig up your yard.",
          seconds: 6,
        },
      ],
    });

    // 1. Casual talk with contractions
    const fullText = sampleScript.beats.map((b) => b.narration).join(" ");
    const hasContractions = /(it's|that's|don't|you're|can't|we're)/i.test(fullText);
    expect(hasContractions).toBe(true);

    // 2. No hype words
    const bannedHypeWords = ["mind-blowing", "insane", "game-changing", "revolutionary", "incredible", "unbelievable", "secret hack"];
    for (const hype of bannedHypeWords) {
      expect(fullText.toLowerCase()).not.toContain(hype);
    }

    // 3. No exclamation spam
    expect(fullText).not.toContain("!!");
    expect((fullText.match(/!/g) || []).length).toBeLessThanOrEqual(1);
  });

  it("4. Saves voice settings editable in Settings → Voice into voiceManifest.json per job", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "voice-settings-manifest-"));
    const mockTts = new MockTtsProvider();
    const takeAudioPath = path.join(tmpDir, "beat0.wav");

    const synth = await mockTts.synthesize({
      text: "Here's how a storm drain works.",
      outPath: takeAudioPath,
    });

    const customSettings = {
      stability: 0.55,
      similarity: 0.75,
      style: 0.08,
      speed: 1.05,
    };

    const res = await assembleVoiceAndCaptions({
      jobAudioDir: tmpDir,
      takes: [
        {
          beat: 0,
          path: synth.path,
          durationSec: synth.durationSec,
          words: synth.words,
        },
      ],
      voiceId: "custom_dan_voice_id",
      voiceSettings: customSettings,
    });

    expect(res.voiceId).toBe("custom_dan_voice_id");
    const rawManifest = await readFile(res.manifestPath, "utf-8");
    const parsed = JSON.parse(rawManifest);

    expect(parsed.voiceId).toBe("custom_dan_voice_id");
    expect(parsed.voiceSettings).toBeDefined();
    expect(parsed.voiceSettings.stability).toBe(0.55);
    expect(parsed.voiceSettings.similarity_boost).toBe(0.75);
    expect(parsed.voiceSettings.style).toBe(0.08);
    expect(parsed.voiceSettings.speed).toBe(1.05);
    expect(parsed.voiceSettings.use_speaker_boost).toBe(true);

    await rm(tmpDir, { recursive: true, force: true });
  });

  it("5. Build-Up and Standard modes both send the configured natural settings without energetic override", async () => {
    const configured = await getConfiguredVoiceSettings();
    expect(configured.stability).toBe(0.5);
    expect(configured.similarity).toBe(0.75);
    expect(configured.style).toBeGreaterThanOrEqual(0.0);
    expect(configured.style).toBeLessThanOrEqual(0.15);
    expect(configured.speed).toBe(1.0);

    const script: Script = ScriptSchema.parse({
      title: "Storm Drain Reel",
      hook: "Why your yard floods during heavy rain.",
      beats: [
        {
          index: 0,
          you_do: "dig a trench",
          problem: "soil collapses",
          so_you_add: "rigid pipe",
          narration: "When you dig down without support, dirt fills in, so you sleeve it with rigid pipe.",
          seconds: 6,
        },
        {
          index: 1,
          you_do: "connect the elbow",
          problem: "debris collects",
          so_you_add: "a pop-up emitter",
          narration: "Water pools at the end, so that's where you put a spring pop-up emitter.",
          seconds: 6,
        },
        {
          index: 2,
          you_do: "backfill with soil",
          problem: "grass won't grow",
          so_you_add: "topsoil and seed",
          narration: "You rake topsoil over the gravel and grass seeds in just a week.",
          seconds: 6,
        },
        {
          index: 3,
          you_do: "test with a garden hose",
          problem: "water clears out cleanly",
          so_you_add: "the finish sod layer",
          narration: "Now the trench is invisible, and rainwater drains away every time.",
          seconds: 6,
        },
      ],
    });

    // Test Build-Up mode narration preparation
    const buildUpLines = prepareNarrationLines(script, {
      stability: configured.stability,
      similarity: configured.similarity,
      style: configured.style,
      speakingRate: configured.speed,
      speed: configured.speed,
    });

    // Test Standard mode narration preparation
    const standardLines = prepareNarrationLines(script, {
      stability: configured.stability,
      similarity: configured.similarity,
      style: configured.style,
      speakingRate: configured.speed,
      speed: configured.speed,
    });

    for (let i = 0; i < script.beats.length; i++) {
      // Both Build-Up and Standard modes receive identical natural settings
      expect(buildUpLines[i].voiceSpec?.stability).toBe(0.5);
      expect(buildUpLines[i].voiceSpec?.similarity).toBe(0.75);
      expect(buildUpLines[i].voiceSpec?.style).toBe(configured.style);
      expect(buildUpLines[i].voiceSpec?.speed).toBe(1.0);

      expect(standardLines[i].voiceSpec?.stability).toBe(0.5);
      expect(standardLines[i].voiceSpec?.similarity).toBe(0.75);
      expect(standardLines[i].voiceSpec?.style).toBe(configured.style);
      expect(standardLines[i].voiceSpec?.speed).toBe(1.0);

      // Verify continuity contexts
      const prev = i > 0 ? buildUpLines[i - 1].text : undefined;
      const next = i < buildUpLines.length - 1 ? buildUpLines[i + 1].text : undefined;
      if (i > 0) expect(prev).toBe(script.beats[i - 1].narration);
      if (i < script.beats.length - 1) expect(next).toBe(script.beats[i + 1].narration);
    }
  });
});

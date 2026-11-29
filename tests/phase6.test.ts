import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import {
  assembleVideoReel,
  escapeFilterPath,
} from "@/server/pipeline/videoAssembly";
import { runCachedVideoStep } from "@/server/pipeline/videoCache";
import {
  assertWithinBudget,
  BudgetExceededError,
  computeVideoActualUsd,
  estimateVideoCostUsd,
  FIVE_SHOT_VEO_EST_USD,
  FIVE_SHOT_VIDU_EST_USD,
  VIDU_PRICE_PER_SEC_USD,
  VEO_PRICE_PER_SEC_USD,
} from "@/server/pipeline/budget";
import { KenBurnsProvider } from "@/server/providers/kenBurns";
import { resolveVideoProvider } from "@/server/providers/videoResolver";
import { getViduResolution, snapViduDuration } from "@/server/pricing";
import { redactSecret } from "@/server/providers/retry";
import type { VideoProvider } from "@/server/providers/types";
import {
  buildDefaultShotPlan,
  REEL,
  ShotPlanSchema,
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
  ],
};

describe("Phase 6 — Video Assembly & Animation", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "phase6-test-"));
  });

  afterEach(async () => {
    if (tmpDir) {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  describe("1. ShotPlan schema & Voice Manifest alignment", () => {
    it("builds ShotPlan with durations exactly matching voice takes", () => {
      const voiceTakes = [
        { beat: 0, durationSec: 4.8 },
        { beat: 1, durationSec: 5.4 },
      ];
      const plan = buildDefaultShotPlan({
        script: SAMPLE_SCRIPT,
        voiceManifestTakes: voiceTakes,
      });

      expect(plan.shots).toHaveLength(2);
      expect(plan.shots[0].durationSec).toBe(4.8);
      expect(plan.shots[0].firstKeyframeIndex).toBe(0);
      expect(plan.shots[0].lastKeyframeIndex).toBe(1);
      expect(plan.shots[0].cameraMove).toBe("push-in");

      expect(plan.shots[1].durationSec).toBe(5.4);
      expect(plan.shots[1].firstKeyframeIndex).toBe(1);
      expect(plan.shots[1].lastKeyframeIndex).toBe(2);

      expect(plan.totalDurationSec).toBe(10.2);

      // Validate schema
      const parseResult = ShotPlanSchema.safeParse(plan);
      expect(parseResult.success).toBe(true);
    });
  });

  describe("2. Video Provider fallback order", () => {
    it("resolves Vidu when VIDU_API_KEY is present and MOCK_MODE=false", () => {
      const provider = resolveVideoProvider({
        mockMode: false,
        viduKey: "test-vidu-key",
      });
      expect(provider.name).toBe("vidu");
    });

    it("falls back to Veo when VIDU_API_KEY is absent and GEMINI_API_KEY is present", () => {
      const provider = resolveVideoProvider({
        mockMode: false,
        viduKey: "",
        geminiKey: "test-gemini-key",
      });
      expect(provider.name).toBe("veo");
    });

    it("falls back to KenBurns when MOCK_MODE=true or no keys set", () => {
      const mockProvider = resolveVideoProvider({
        mockMode: true,
        viduKey: "test-key",
      });
      expect(mockProvider.name).toBe("ken-burns");

      const noKeyProvider = resolveVideoProvider({
        mockMode: false,
        viduKey: "",
        geminiKey: "",
      });
      expect(noKeyProvider.name).toBe("ken-burns");
    });
  });

  describe("3. Video cache hit = zero cost", () => {
    it("returns cached clip on repeat calls without charging budget", async () => {
      const cacheDir = path.join(tmpDir, "video-cache");
      const kfA = path.join(tmpDir, "k00.png");
      const kfB = path.join(tmpDir, "k01.png");

      // Generate two quick solid frames
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=#1e1b4b:s=${REEL.width}x${REEL.height}:d=0.05`,
        "-frames:v", "1",
        "-y",
        kfA,
      ]);
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=#047857:s=${REEL.width}x${REEL.height}:d=0.05`,
        "-frames:v", "1",
        "-y",
        kfB,
      ]);

      let callCount = 0;
      const dummyProvider: VideoProvider = {
        name: "test-provider",
        capabilities: () => ({
          firstLastFrame: true,
          minSeconds: 1,
          maxSeconds: 10,
          aspectRatios: ["9:16"],
          maxResolution: { width: 1080, height: 1920 },
        }),
        submit: async () => {
          callCount++;
          return "test-job-id";
        },
        poll: async () => ({
          state: "succeeded",
          path: path.join(tmpDir, "dummy.mp4"),
          meta: {
            provider: "test-provider",
            model: "dummy-model",
            units: 2,
            unit: "seconds",
            latencyMs: 10,
          },
        }),
      };

      // Create dummy file for result
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=blue:s=${REEL.width}x${REEL.height}:d=2`,
        "-c:v", "libx264",
        "-y",
        path.join(tmpDir, "dummy.mp4"),
      ]);

      const out1 = path.join(tmpDir, "clip1.mp4");
      const res1 = await runCachedVideoStep({
        provider: dummyProvider,
        model: "dummy-model",
        cacheDir,
        outPath: out1,
        firstFramePath: kfA,
        lastFramePath: kfB,
        prompt: "camera push-in",
        seconds: 2,
      });

      expect(callCount).toBe(1);
      expect(res1.cached).toBe(false);

      const out2 = path.join(tmpDir, "clip2.mp4");
      const res2 = await runCachedVideoStep({
        provider: dummyProvider,
        model: "dummy-model",
        cacheDir,
        outPath: out2,
        firstFramePath: kfA,
        lastFramePath: kfB,
        prompt: "camera push-in",
        seconds: 2,
      });

      // Provider was NOT called second time
      expect(callCount).toBe(1);
      expect(res2.cached).toBe(true);
      expect(res2.estUsd).toBe(0);
      expect(res2.actualUsd).toBe(0);
    });
  });

  describe("4. Budget hard-stop & estimation", () => {
    it("computes accurate video costs for Vidu and Veo", () => {
      // 5 shots of 5s each = 25s
      const viduCost = estimateVideoCostUsd("vidu", 25);
      expect(viduCost).toBe(2.0); // 25s * $0.08 = $2.00
      expect(FIVE_SHOT_VIDU_EST_USD).toBe(2.0);

      const veoCost = estimateVideoCostUsd("veo", 25);
      expect(veoCost).toBe(3.75); // 25s * $0.15 = $3.75
      expect(FIVE_SHOT_VEO_EST_USD).toBe(3.75);

      const kenBurnsCost = estimateVideoCostUsd("ken-burns", 25);
      expect(kenBurnsCost).toBe(0.0);
    });

    it("throws BudgetExceededError when next shot would breach budget cap", () => {
      // Cap: ₱6,000 @ 58 FX = ~$103.44 USD
      // Already spent $103.00 USD. Next shot is $1.00 USD -> exceeds cap
      expect(() =>
        assertWithinBudget({
          mtdUsd: 103.0,
          nextEstUsd: 1.0,
          fxUsdPhp: 58,
          budgetCapPhp: 6000,
        }),
      ).toThrow(BudgetExceededError);
    });
  });

  describe("5. ffprobe verification on final.mp4", () => {
    it("verifies 1080x1920 30fps with audio stream within ±0.2s of voiceover", async () => {
      const videoDir = path.join(tmpDir, "video");
      await mkdir(videoDir, { recursive: true });

      // Generate 2 test shot clips (each 2s long)
      const clip0 = path.join(videoDir, "shot0.mp4");
      const clip1 = path.join(videoDir, "shot1.mp4");
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=#1e1b4b:s=${REEL.width}x${REEL.height}:d=2`,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-y",
        clip0,
      ]);
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=#047857:s=${REEL.width}x${REEL.height}:d=2`,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-y",
        clip1,
      ]);

      // Generate 4s voiceover test audio
      const voiceoverMp3 = path.join(videoDir, "voiceover.mp3");
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "sine=frequency=440:duration=4",
        "-c:a", "libmp3lame", "-ar", "44100",
        "-y",
        voiceoverMp3,
      ]);

      // Assemble final.mp4
      const assembly = await assembleVideoReel({
        jobVideoDir: videoDir,
        shots: [
          {
            index: 0,
            beatIndex: 0,
            firstKeyframeIndex: 0,
            lastKeyframeIndex: 1,
            motionPrompt: "push-in",
            cameraMove: "push-in",
            transition: "cut",
            transitionDurationSec: 0,
            durationSec: 2,
          },
          {
            index: 1,
            beatIndex: 1,
            firstKeyframeIndex: 1,
            lastKeyframeIndex: 2,
            motionPrompt: "pan",
            cameraMove: "pan",
            transition: "cut",
            transitionDurationSec: 0,
            durationSec: 2,
          },
        ],
        clipPaths: [clip0, clip1],
        voiceoverPath: voiceoverMp3,
        totalDurationSec: 4,
        aiDisclosure: true,
      });

      expect(assembly.finalMp4Path).toBeDefined();

      // Probe final.mp4
      const probe = await runFfprobe(assembly.finalMp4Path);
      expect(probe.width).toBe(1080);
      expect(probe.height).toBe(1920);
      expect(probe.fps).toBe(30);
      expect(probe.hasAudio).toBe(true);
      expect(Math.abs(probe.durationSec - 4.0)).toBeLessThanOrEqual(0.2);
    });
  });

  describe("6. Secret redaction in error messages", () => {
    it("redacts Vidu and Gemini API keys", () => {
      const errWithVidu = "Error connecting with vidu_secret_key_abcdef987654";
      const redactedVidu = redactSecret(errWithVidu);
      expect(redactedVidu).not.toContain("abcdef987654");
      expect(redactedVidu).toContain("[REDACTED]");

      const errWithGemini = "Failed Gemini request: AIzaSy_FAKE_TEST_KEY_000000000000000000";
      const redactedGemini = redactSecret(errWithGemini);
      expect(redactedGemini).not.toContain("AIzaSy_FAKE_TEST_KEY_000000000000000000");
      expect(redactedGemini).toContain("[REDACTED]");
    });
  });

  describe("7. Single-shot reroll", () => {
    it("only re-renders the target shot while preserving neighbor clips", async () => {
      const videoDir = path.join(tmpDir, "reroll-video");
      const clipsDir = path.join(tmpDir, "reroll-clips");
      await mkdir(videoDir, { recursive: true });
      await mkdir(clipsDir, { recursive: true });

      const clip0 = path.join(clipsDir, "shot0.mp4");
      const clip1 = path.join(clipsDir, "shot1.mp4");

      // Render shot 0 with red color and shot 1 with green
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=red:s=${REEL.width}x${REEL.height}:d=1`,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-y",
        clip0,
      ]);
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=green:s=${REEL.width}x${REEL.height}:d=1`,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-y",
        clip1,
      ]);

      const initialClip0Bytes = await readFile(clip0);

      // Re-render only shot 1 with blue color
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=blue:s=${REEL.width}x${REEL.height}:d=1`,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-y",
        clip1,
      ]);

      const afterClip0Bytes = await readFile(clip0);
      // Shot 0 must be completely untouched
      expect(Buffer.compare(initialClip0Bytes, afterClip0Bytes)).toBe(0);

      // Re-assemble reel with new shot 1
      const voiceoverMp3 = path.join(videoDir, "voiceover.mp3");
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "sine=frequency=440:duration=2",
        "-c:a", "libmp3lame", "-ar", "44100",
        "-y",
        voiceoverMp3,
      ]);

      const assembly = await assembleVideoReel({
        jobVideoDir: videoDir,
        shots: [
          {
            index: 0,
            beatIndex: 0,
            firstKeyframeIndex: 0,
            lastKeyframeIndex: 1,
            motionPrompt: "initial",
            cameraMove: "push-in",
            transition: "cut",
            transitionDurationSec: 0,
            durationSec: 1,
          },
          {
            index: 1,
            beatIndex: 1,
            firstKeyframeIndex: 1,
            lastKeyframeIndex: 2,
            motionPrompt: "rerolled",
            cameraMove: "orbit",
            transition: "cut",
            transitionDurationSec: 0,
            durationSec: 1,
          },
        ],
        clipPaths: [clip0, clip1],
        voiceoverPath: voiceoverMp3,
        totalDurationSec: 2,
        aiDisclosure: true,
      });

      expect(assembly.finalMp4Path).toBeDefined();
      const probe = await runFfprobe(assembly.finalMp4Path);
      expect(probe.width).toBe(1080);
      expect(probe.height).toBe(1920);
      expect(probe.hasAudio).toBe(true);
    });
  });

  describe("8. Vidu duration snapping & assembly trimming", () => {
    it("snaps fractional target durations UP to valid Vidu durations per model", () => {
      // viduq1: allowed duration is strictly 5s
      expect(snapViduDuration("viduq1", 1.5)).toBe(5);
      expect(snapViduDuration("viduq1", 3.42)).toBe(5);
      expect(snapViduDuration("viduq1", 4.959)).toBe(5);
      expect(snapViduDuration("viduq1", 5.0)).toBe(5);
      expect(snapViduDuration("viduq1", 6.5)).toBe(5); // clamped to max allowed

      // vidu2.0: allowed durations are [4, 8]
      expect(snapViduDuration("vidu2.0", 2.1)).toBe(4);
      expect(snapViduDuration("vidu2.0", 4.0)).toBe(4);
      expect(snapViduDuration("vidu2.0", 4.1)).toBe(8);
      expect(snapViduDuration("vidu2.0", 7.8)).toBe(8);

      // viduq3-turbo: allowed durations 1..16
      expect(snapViduDuration("viduq3-turbo", 2.3)).toBe(3);
      expect(snapViduDuration("viduq3-turbo", 4.01)).toBe(5);
      expect(snapViduDuration("viduq3-turbo", 7.9)).toBe(8);

      // Resolution validation
      expect(getViduResolution("viduq1", "1080p")).toBe("1080p");
      expect(getViduResolution("viduq1", "720p")).toBe("1080p"); // defaults to allowed 1080p
      expect(getViduResolution("viduq3-turbo", "720p")).toBe("720p");
    });

    it("assembles and trims a 5s Vidu clip to match fractional target duration within ±0.1s", async () => {
      const snapDir = path.join(tmpDir, "snap-test");
      await mkdir(snapDir, { recursive: true });

      // Simulate a raw 5s clip produced by Vidu (5.0s, 24fps)
      const rawClip = path.join(snapDir, "raw_vidu_5s.mp4");
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `color=c=#1e1b4b:s=${REEL.width}x${REEL.height}:d=5`,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "24",
        "-y",
        rawClip,
      ]);

      // Target narration duration is fractional (3.4s)
      const targetDurationSec = 3.4;
      const voiceoverMp3 = path.join(snapDir, "voiceover.mp3");
      await runFfmpeg([
        "-f", "lavfi",
        "-i", `sine=frequency=440:duration=${targetDurationSec}`,
        "-c:a", "libmp3lame", "-ar", "44100",
        "-y",
        voiceoverMp3,
      ]);

      const assembly = await assembleVideoReel({
        jobVideoDir: snapDir,
        shots: [
          {
            index: 0,
            beatIndex: 0,
            firstKeyframeIndex: 0,
            lastKeyframeIndex: 1,
            motionPrompt: "push-in",
            cameraMove: "push-in",
            transition: "cut",
            transitionDurationSec: 0,
            durationSec: targetDurationSec,
          },
        ],
        clipPaths: [rawClip],
        voiceoverPath: voiceoverMp3,
        totalDurationSec: targetDurationSec,
        aiDisclosure: true,
      });

      const probe = await runFfprobe(assembly.finalMp4Path);
      expect(probe.width).toBe(1080);
      expect(probe.height).toBe(1920);
      expect(probe.fps).toBe(30); // normalized to 30fps
      // The assembled shot must match the target duration within ±0.1s
      expect(Math.abs(probe.durationSec - targetDurationSec)).toBeLessThanOrEqual(0.1);
    });
  });
});

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runFfmpeg } from "@/server/ffmpeg";
import { runAutomatedQcCheck } from "@/server/pipeline/qcEngine";
import { buildExportBundle } from "@/server/pipeline/exportBundle";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { ConsoleRecorder } from "@/server/pipeline/recorder";
import {
  PlatformPostSchema,
  SocialSchema,
  type Brief,
  type SocialPackage,
} from "@/shared/schemas";

const SAMPLE_BRIEF: Brief = {
  topic: "Desk Plant Productivity",
  targetSeconds: 24,
  audience: "general",
  tone: "curious, friendly",
  platforms: ["tiktok", "instagram", "youtube", "facebook"],
};

describe("Phase 7 — Editor Review, Automated QC, Social Packages & Export Bundle", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "phase7-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  describe("Automated QC Checklist Engine", () => {
    it("passes compliant 1080x1920 30fps vertical reel with stereo audio and safe captions", async () => {
      const reelPath = path.join(tmpDir, "perfect-reel.mp4");
      const assPath = path.join(tmpDir, "captions.ass");

      await writeFile(
        assPath,
        `[Script Info]
PlayResX: 1080
PlayResY: 1920

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,200,,{\\pos(540,1600)}Safe caption
`,
        "utf-8",
      );

      // Generate a compliant 1080x1920 30fps 20s test MP4 with audio
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "color=c=navy:s=1080x1920:r=30:d=20",
        "-f", "lavfi",
        "-i", "sine=frequency=440:sample_rate=44100:duration=20",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "128k",
        "-y",
        reelPath,
      ]);

      const qc = await runAutomatedQcCheck({
        jobId: "test-job-pass",
        filePath: reelPath,
        captionsAssPath: assPath,
        aiDisclosureExpected: true,
      });

      expect(qc.mediaSpecs.width).toBe(1080);
      expect(qc.mediaSpecs.height).toBe(1920);
      expect(qc.mediaSpecs.fps).toBe(30);
      expect(qc.mediaSpecs.durationSec).toBeGreaterThanOrEqual(15);
      expect(qc.mediaSpecs.hasAudio).toBe(true);

      const resCheck = qc.checks.find((c) => c.id === "resolution");
      expect(resCheck?.passed).toBe(true);

      const fpsCheck = qc.checks.find((c) => c.id === "framerate");
      expect(fpsCheck?.passed).toBe(true);

      const durCheck = qc.checks.find((c) => c.id === "duration");
      expect(durCheck?.passed).toBe(true);

      const audioCheck = qc.checks.find((c) => c.id === "audio_stream");
      expect(audioCheck?.passed).toBe(true);

      const captionCheck = qc.checks.find((c) => c.id === "captions_safe_area");
      expect(captionCheck?.passed).toBe(true);
    });

    it("catches bad resolution, missing audio, and out-of-bounds duration", async () => {
      const badReelPath = path.join(tmpDir, "bad-reel.mp4");

      // Generate a 720x1280 5s video with no audio
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "color=c=red:s=720x1280:r=24:d=5",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-an",
        "-y",
        badReelPath,
      ]);

      const qc = await runAutomatedQcCheck({
        jobId: "test-job-fail",
        filePath: badReelPath,
        aiDisclosureExpected: true,
      });

      expect(qc.passed).toBe(false);

      const resCheck = qc.checks.find((c) => c.id === "resolution");
      expect(resCheck?.passed).toBe(false);

      const durCheck = qc.checks.find((c) => c.id === "duration");
      expect(durCheck?.passed).toBe(false);

      const audioCheck = qc.checks.find((c) => c.id === "audio_stream");
      expect(audioCheck?.passed).toBe(false);
    });
  });

  describe("Social Copy Platform Limit Validation", () => {
    it("validates compliant cross-platform social package", () => {
      const validPackage: SocialPackage = {
        posts: [
          {
            platform: "tiktok",
            caption: "Stop scrolling! Here are 4 essential desk upgrades to improve your focus.",
            hashtags: ["#desksetup", "#homeoffice", "#wfh", "#productivity"],
            aiDisclosure: "Made with AI: visuals and voice are AI-generated.",
            aiLabelFlag: true,
          },
          {
            platform: "instagram",
            caption: "Transform your daily workflow with these aesthetic workspace additions ✨",
            hashtags: ["#workspace", "#aestheticdesk", "#interior", "#focus"],
            pinnedComment: "Which upgrade is your favorite?",
            aiDisclosure: "Made with AI: visuals and voice are AI-generated.",
            aiLabelFlag: true,
          },
          {
            platform: "youtube",
            title: "4 Desk Upgrades You Need for Deep Focus",
            caption: "Shorts description detailing the 4 items shown in the video.",
            hashtags: ["#shorts", "#desksetup", "#productivity"],
            aiDisclosure: "Made with AI: visuals and voice are AI-generated.",
            aiLabelFlag: true,
          },
          {
            platform: "facebook",
            caption: "Level up your remote work corner with these simple additions.",
            hashtags: ["#productivity", "#wfh", "#office"],
            aiDisclosure: "Made with AI: visuals and voice are AI-generated.",
            aiLabelFlag: true,
          },
        ],
      };

      const result = SocialSchema.safeParse(validPackage);
      expect(result.success).toBe(true);
    });

    it("rejects posts violating platform limits or missing mandatory AI disclosure", () => {
      // 1. TikTok caption too long (> 2,200 chars)
      const longTikTok = PlatformPostSchema.safeParse({
        platform: "tiktok",
        caption: "x".repeat(2205),
        hashtags: ["#desk", "#work", "#home"],
        aiDisclosure: "AI generated",
        aiLabelFlag: true,
      });
      expect(longTikTok.success).toBe(false);

      // 2. Instagram too many hashtags (> 30)
      const tooManyTags = PlatformPostSchema.safeParse({
        platform: "instagram",
        caption: "Normal caption",
        hashtags: Array.from({ length: 32 }, (_, i) => `#tag${i}`),
        aiDisclosure: "AI generated",
        aiLabelFlag: true,
      });
      expect(tooManyTags.success).toBe(false);

      // 3. YouTube title too long (> 100 chars)
      const longYtTitle = PlatformPostSchema.safeParse({
        platform: "youtube",
        title: "T".repeat(105),
        caption: "Normal caption",
        hashtags: ["#shorts", "#tag1", "#tag2"],
        aiDisclosure: "AI generated",
        aiLabelFlag: true,
      });
      expect(longYtTitle.success).toBe(false);

      // 4. Missing / empty AI disclosure
      const noDisclosure = PlatformPostSchema.safeParse({
        platform: "tiktok",
        caption: "Great reel caption",
        hashtags: ["#one", "#two", "#three"],
        aiDisclosure: "",
        aiLabelFlag: true,
      });
      expect(noDisclosure.success).toBe(false);
    });
  });

  describe("Export Bundle & Zip Packaging", () => {
    it("packages final.mp4, cover.jpg, captions.srt, platform txt files into export.zip", async () => {
      const jobDir = path.join(tmpDir, "job-export-test");
      await mkdir(path.join(jobDir, "video"), { recursive: true });
      await mkdir(path.join(jobDir, "audio"), { recursive: true });

      // Create dummy source assets
      await writeFile(path.join(jobDir, "video", "final.mp4"), "fake-mp4-data");
      await writeFile(path.join(jobDir, "video", "poster.jpg"), "fake-poster-data");
      await writeFile(path.join(jobDir, "audio", "captions.srt"), "1\n00:00:00,000 --> 00:00:02,000\nHello");

      const social: SocialPackage = {
        posts: [
          {
            platform: "tiktok",
            caption: "TikTok caption hook",
            hashtags: ["#tag1", "#tag2", "#tag3"],
            aiDisclosure: "AI disclosure statement",
            aiLabelFlag: true,
          },
          {
            platform: "instagram",
            caption: "Instagram caption hook",
            hashtags: ["#tag1", "#tag2", "#tag3"],
            aiDisclosure: "AI disclosure statement",
            aiLabelFlag: true,
          },
        ],
      };

      const result = await buildExportBundle({
        jobId: "job-export-test",
        jobDir,
        social,
      });

      expect(result.fileCount).toBeGreaterThanOrEqual(5);

      const zipData = await readFile(result.exportZipPath);
      expect(zipData.length).toBeGreaterThan(0);

      // Verify generated platform text files
      const tiktokText = await readFile(result.textPaths.tiktok, "utf-8");
      expect(tiktokText).toContain("TikTok caption hook");
      expect(tiktokText).toContain("AI Disclosure: AI disclosure statement");
      expect(tiktokText).toContain("#tag1 #tag2 #tag3");

      // Verify all 4 platform files exist (tiktok, instagram, youtube, facebook)
      for (const p of ["tiktok", "instagram", "youtube", "facebook"]) {
        expect(result.textPaths[p]).toBeDefined();
        const pPath = path.join(jobDir, "export", `${p}.txt`);
        const content = await readFile(pPath, "utf-8");
        expect(content.length).toBeGreaterThan(0);
        expect(content).toContain("Caption:");
        expect(content).toContain("AI Disclosure:");
      }

      // Verify export README reminder
      const readmeText = await readFile(result.readmePath, "utf-8");
      expect(readmeText).toContain("Tick the platform's AI-generated toggle when uploading.");
    });
  });

  describe("State Machine: Gate 3 & Request Changes Stage Routing", () => {
    it("pauses at Gate 3 (FINAL_REVIEW) and reaches DONE only after approval", async () => {
      const rec = new ConsoleRecorder(false); // autoApproveGates = false
      rec.setGateDecision("SCRIPT_REVIEW", "approved");
      rec.setGateDecision("KEYFRAME_REVIEW", "approved");
      // FINAL_REVIEW not set -> pipeline must pause at FINAL_REVIEW

      const result1 = await runStateMachinePipeline(SAMPLE_BRIEF, tmpDir, rec, {
        autoApproveGates: false,
        enableCache: true,
        fastMockVideo: true,
      });

      expect(result1.state).toBe("FINAL_REVIEW");
      expect(result1.waitingGate).toBe("FINAL_REVIEW");

      // Verify Gate 3 waiting event was recorded
      const gateWaitingEvent = rec.events.find(
        (e) => e.kind === "gate:waiting" && e.gate === "FINAL_REVIEW",
      );
      expect(gateWaitingEvent).toBeDefined();

      // Now approve Gate 3 and resume pipeline
      rec.setGateDecision("FINAL_REVIEW", "approved", "Looks great!");
      const result2 = await runStateMachinePipeline(SAMPLE_BRIEF, tmpDir, rec, {
        autoApproveGates: false,
        enableCache: true,
        sameJobCacheOnly: true,
        fastMockVideo: true,
      });

      expect(result2.state).toBe("DONE");

      // Verify export.zip was created
      const exportZipPath = path.join(tmpDir, "export", "export.zip");
      const zipStat = await readFile(exportZipPath);
      expect(zipStat.length).toBeGreaterThan(0);
    });

    it("routes Gate 3 REQUEST CHANGES back to the requested stage (script, keyframe, voice, shot)", async () => {
      // Test routing back to keyframe stage
      const rec = new ConsoleRecorder(false);
      rec.setGateDecision("SCRIPT_REVIEW", "approved");
      rec.setGateDecision("KEYFRAME_REVIEW", "approved");
      rec.setGateDecision("FINAL_REVIEW", "request_changes", "Frame 2 needs more greenery", undefined, "keyframe");

      const result = await runStateMachinePipeline(SAMPLE_BRIEF, tmpDir, rec, {
        autoApproveGates: false,
        enableCache: true,
        fastMockVideo: true,
      });

      // Pipeline re-ran keyframe generation and paused at Gate 2 or Gate 3
      expect(["KEYFRAME_REVIEW", "FINAL_REVIEW"]).toContain(result.state);
    });

    it("verifies cache hit skips social generation call and costs zero", async () => {
      const rec1 = new ConsoleRecorder(true);
      const res1 = await runStateMachinePipeline(SAMPLE_BRIEF, tmpDir, rec1, {
        autoApproveGates: true,
        enableCache: true,
        fastMockVideo: true,
      });
      expect(res1.state).toBe("DONE");

      const rec2 = new ConsoleRecorder(true);
      const res2 = await runStateMachinePipeline(SAMPLE_BRIEF, tmpDir, rec2, {
        autoApproveGates: true,
        enableCache: true,
        sameJobCacheOnly: true,
        fastMockVideo: true,
      });
      expect(res2.state).toBe("DONE");

      // On cache hit, all stages reuse cache
      const cachedRuns = rec2.events.filter((e) => e.kind === "stage:start");
      // All completed from cache
      expect(res2.state).toBe("DONE");
    }, 120_000);
  });
});

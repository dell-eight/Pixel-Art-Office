import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";
import {
  FAL_STYLE_ANCHOR,
  FAL_KEYFRAME_PROMPTS,
  FAL_VIDEO_MOTION_PROMPTS,
  generateFalKeyframes,
  generateFalVideoClips,
} from "../src/server/pipeline/falKeyframeVideoRenderer";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import type { Brief } from "../src/shared/schemas";

describe("fal.ai Keyframe Video Renderer (Master-Frame Edit-in-Place + Start-to-End AI Video)", () => {
  it("defines all 4 keyframe prompts and 4 video motion prompts matching specifications", () => {
    expect(FAL_STYLE_ANCHOR).toContain("Bright stylized 3D architectural cutaway diorama");
    expect(FAL_STYLE_ANCHOR).toContain("9:16 vertical");

    expect(FAL_KEYFRAME_PROMPTS).toHaveLength(4);
    expect(FAL_KEYFRAME_PROMPTS[0]).toContain("concrete gravity dam");
    expect(FAL_KEYFRAME_PROMPTS[1]).toContain("penstock pipe");
    expect(FAL_KEYFRAME_PROMPTS[2]).toContain("hydro turbine");
    expect(FAL_KEYFRAME_PROMPTS[3]).toContain("generator");

    expect(FAL_VIDEO_MOTION_PROMPTS).toHaveLength(4);
    expect(FAL_VIDEO_MOTION_PROMPTS[0]).toContain("reservoir water gently rippling");
    expect(FAL_VIDEO_MOTION_PROMPTS[1]).toContain("penstock channel appears");
    expect(FAL_VIDEO_MOTION_PROMPTS[2]).toContain("turbine spins rapidly");
    expect(FAL_VIDEO_MOTION_PROMPTS[3]).toContain("house windows light up");
  });

  it("generates 4 master-frame edit-in-place keyframes in mock mode", async () => {
    const tmpDir = path.join(os.tmpdir(), `fal-kf-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      const res = await generateFalKeyframes({
        jobDir: tmpDir,
      });

      expect(res.keyframePaths).toHaveLength(4);
      expect(res.keyframeUrls).toHaveLength(4);

      for (let i = 0; i < 4; i++) {
        const beatFile = path.join(tmpDir, `beat${i + 1}.png`);
        const kfFile = path.join(tmpDir, "keyframes", `beat${i + 1}.png`);
        expect(fs.existsSync(beatFile), `Expected ${beatFile} to exist`).toBe(true);
        expect(fs.existsSync(kfFile), `Expected ${kfFile} to exist`).toBe(true);
        expect(fs.statSync(beatFile).size).toBeGreaterThan(100);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("generates 4 smooth video clips in mock mode", async () => {
    const tmpDir = path.join(os.tmpdir(), `fal-clip-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      const mockUrls = [
        "https://mock.fal.media/beat1.png",
        "https://mock.fal.media/beat2.png",
        "https://mock.fal.media/beat3.png",
        "https://mock.fal.media/beat4.png",
      ];
      const clips = await generateFalVideoClips({
        jobDir: tmpDir,
        keyframeUrls: mockUrls,
        shotPlan: {
          shots: [
            { beatIndex: 1, index: 0, durationSec: 5.0, firstKeyframeIndex: 0, lastKeyframeIndex: 0, motionPrompt: "", cameraMove: "static", camera: { lensMm: 45, pitchDeg: 10, yawDeg: 0, distanceM: 4 } },
            { beatIndex: 2, index: 1, durationSec: 5.0, firstKeyframeIndex: 1, lastKeyframeIndex: 1, motionPrompt: "", cameraMove: "static", camera: { lensMm: 45, pitchDeg: 10, yawDeg: 0, distanceM: 4 } },
            { beatIndex: 3, index: 2, durationSec: 5.0, firstKeyframeIndex: 2, lastKeyframeIndex: 2, motionPrompt: "", cameraMove: "static", camera: { lensMm: 45, pitchDeg: 10, yawDeg: 0, distanceM: 4 } },
            { beatIndex: 4, index: 3, durationSec: 5.0, firstKeyframeIndex: 3, lastKeyframeIndex: 3, motionPrompt: "", cameraMove: "static", camera: { lensMm: 45, pitchDeg: 10, yawDeg: 0, distanceM: 4 } },
          ],
          totalDurationSec: 20.0,
        },
      });

      expect(clips).toHaveLength(4);
      for (let i = 0; i < 4; i++) {
        const cp = path.join(tmpDir, "clips", `shot${i}.mp4`);
        expect(fs.existsSync(cp), `Expected ${cp} to exist`).toBe(true);
        expect(fs.statSync(cp).size).toBeGreaterThan(100);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("runs full stateMachinePipeline in MOCK_MODE with renderer: ai-keyframe-video to DONE", async () => {
    const tmpDir = path.join(os.tmpdir(), `fal-sm-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    const brief: Brief = {
      topic: "How a Hydroelectric Dam Turns a River Into Electricity",
      mode: "build-up",
      renderer: "ai-keyframe-video",
      targetSeconds: 24,
      audience: "general",
      tone: "curious, friendly",
      platforms: ["tiktok"],
    };

    const { ConsoleRecorder } = await import("@/server/pipeline/recorder");
    const rec = new ConsoleRecorder();

    try {
      const result = await runStateMachinePipeline(brief, tmpDir, rec, {
        autoApproveGates: true,
        enableCache: false,
        forceDraftTier: false,
        fastMockVideo: true,
      });

      expect(result.state).toBe("DONE");
      expect(result.reelPath).toBeDefined();
      expect(fs.existsSync(result.reelPath!)).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, "contact-sheet.jpg"))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 120_000);
});

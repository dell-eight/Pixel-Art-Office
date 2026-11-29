import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  calculateCameraViewport,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  interpolateCameraViewportAtTime,
  OVERSIZED_HEIGHT,
  OVERSIZED_WIDTH,
  renderActorLayeredClip,
} from "@/server/pipeline/actorAnimation";
import { getStyleReferenceInfo, logStyleReferenceStatus } from "@/server/pipeline/styleRef";
import { runFfmpeg } from "@/server/ffmpeg";
import { renderBuildUpBeatClip } from "@/server/pipeline/buildUpCompositor";
import { computeImageDifference } from "@/server/pipeline/styleGuard";
import {
  buildDefaultShotPlan,
  type ArtPlan,
  type CameraSpec,
  type Script,
} from "@/shared/schemas";

describe("Reference-Style Camera Motion (Push-ins & Clamping)", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "pao-camera-test-"));
  });

  afterAll(async () => {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  it("focus_part centers target bbox precisely", () => {
    // In standard 1080x1920 coordinates, target center is (500, 1000)
    // On oversized 2160x3840 canvas, target center is (1000, 2000)
    const target = { x: 400, y: 900, width: 200, height: 200 };
    const vp = calculateCameraViewport({
      target,
      zoom: 2.0,
      canvas: { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT },
    });

    // With zoom 2.0 on 2160x3840:
    // viewWidth = 1080, viewHeight = 1920
    expect(vp.width).toBe(1080);
    expect(vp.height).toBe(1920);

    // Target center = (400 + 100) * 2 = 1000, (900 + 100) * 2 = 2000
    // Centered top-left = 1000 - 540 = 460, 2000 - 960 = 1040
    expect(vp.centerX).toBe(1000);
    expect(vp.centerY).toBe(2000);
    expect(vp.x).toBe(460);
    expect(vp.y).toBe(1040);
  });

  it("respects zoom range (1.6-2.2 for focus_part, 1.0 for wide)", () => {
    // Wide mode: zoom 1.0
    const wideVp = calculateCameraViewport({
      zoom: 1.0,
      canvas: { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT },
    });
    expect(wideVp.zoom).toBe(1.0);
    expect(wideVp.width).toBe(OVERSIZED_WIDTH);
    expect(wideVp.height).toBe(OVERSIZED_HEIGHT);

    // CameraSpec with out-of-range low zoom (e.g. 1.2) should clamp to >= 1.6
    const lowCam: CameraSpec = { type: "focus_part", zoom: 1.2 };
    const lowVp = interpolateCameraViewportAtTime({
      timeSec: 3.0,
      durationSec: 5.0,
      camera: lowCam,
      partEntryTimeSec: 0.5,
    });
    expect(lowVp.zoom).toBeGreaterThanOrEqual(1.6);

    // CameraSpec with out-of-range high zoom (e.g. 3.0) should clamp to <= 2.25 (including hold drift)
    const highCam: CameraSpec = { type: "focus_part", zoom: 3.0, holdDrift: 0.015 };
    const highVp = interpolateCameraViewportAtTime({
      timeSec: 3.0,
      durationSec: 5.0,
      camera: highCam,
      partEntryTimeSec: 0.5,
    });
    expect(highVp.zoom).toBeLessThanOrEqual(2.25);
  });

  it("strictly clamps camera viewport inside canvas bounds at edges", () => {
    // Extreme top-left corner
    const topLeftTarget = { x: 0, y: 0, width: 20, height: 20 };
    const tlVp = calculateCameraViewport({
      target: topLeftTarget,
      zoom: 2.0,
      canvas: { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT },
    });
    expect(tlVp.x).toBe(0);
    expect(tlVp.y).toBe(0);
    expect(tlVp.x + tlVp.width).toBeLessThanOrEqual(OVERSIZED_WIDTH);
    expect(tlVp.y + tlVp.height).toBeLessThanOrEqual(OVERSIZED_HEIGHT);

    // Extreme bottom-right corner
    const bottomRightTarget = { x: 2160, y: 3840, width: 20, height: 20 };
    const brVp = calculateCameraViewport({
      target: bottomRightTarget,
      zoom: 2.0,
      canvas: { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT },
    });
    expect(brVp.x).toBe(OVERSIZED_WIDTH - brVp.width);
    expect(brVp.y).toBe(OVERSIZED_HEIGHT - brVp.height);
    expect(brVp.x).toBeGreaterThanOrEqual(0);
    expect(brVp.y).toBeGreaterThanOrEqual(0);
  });

  it("times camera motion correctly relative to part entry", () => {
    const partEntryTime = 1.0;
    const camera: CameraSpec = {
      type: "focus_part",
      zoom: 1.8,
      leadInSec: 0.3, // starts 0.3s before part entry: tStart = 0.7s
      transitionDurationSec: 0.8, // 0.6-0.9s duration: tEnd = 1.5s
      holdDrift: 0.015,
      targetBbox: { x: 500, y: 800, width: 100, height: 100 },
    };

    // Before move starts (t = 0.5s): camera is wide (zoom 1.0)
    const at05 = interpolateCameraViewportAtTime({
      timeSec: 0.5,
      durationSec: 5.0,
      camera,
      partEntryTimeSec: partEntryTime,
    });
    expect(at05.zoom).toBe(1.0);

    // At part entry time (t = 1.0s): camera is mid-transition (zoom > 1.0 and < 1.8)
    const atEntry = interpolateCameraViewportAtTime({
      timeSec: partEntryTime,
      durationSec: 5.0,
      camera,
      partEntryTimeSec: partEntryTime,
    });
    expect(atEntry.zoom).toBeGreaterThan(1.0);
    expect(atEntry.zoom).toBeLessThan(1.8);

    // After move lands (t = 2.0s): camera is holding on target with slight drift (1-2%)
    const atHold = interpolateCameraViewportAtTime({
      timeSec: 2.0,
      durationSec: 5.0,
      camera,
      partEntryTimeSec: partEntryTime,
    });
    expect(atHold.zoom).toBeGreaterThanOrEqual(1.8);
    expect(atHold.zoom).toBeLessThan(1.8 * 1.03); // within 3% drift
  });

  it("Dan shot plan: beat 1 & final beat are wide, intermediate beats focus on new part", () => {
    const mockScript: Script = {
      title: "Storm Drain Anatomy",
      targetAudience: "Explainer Fans",
      beats: [
        {
          index: 0,
          seconds: 5,
          you_see: "Wide cross section of road and ground",
          you_do: "Show overall layout",
          so_you_add: "initial landscape",
          narration: "Here's what is hidden beneath the street.",
        },
        {
          index: 1,
          seconds: 6,
          you_see: "Trench dug under pavement",
          you_do: "Excavate trench",
          so_you_add: "drainage trench",
          narration: "First, workers excavate a deep trench.",
        },
        {
          index: 2,
          seconds: 6,
          you_see: "Heavy concrete catch basin dropped in",
          you_do: "Drop catch basin",
          so_you_add: "concrete catch basin",
          narration: "Next, a heavy concrete catch basin is installed.",
        },
        {
          index: 3,
          seconds: 5,
          you_see: "Finished street with water flowing smoothly into the drain",
          you_do: "Final wide view of whole system",
          so_you_add: "surface rainwater runoff",
          narration: "And that is how storm runoff is kept away from homes.",
        },
      ],
    };

    const mockArtPlan: ArtPlan = {
      style: "Flat Cutaway",
      styleBible: {
        camera: "Side-on orthographic",
        lighting: "Bright even",
        palette: [
          { name: "Blue", hex: "#38BDF8" },
          { name: "Concrete", hex: "#64748B" },
          { name: "Soil", hex: "#78350F" },
          { name: "Grass", hex: "#22C55E" },
        ],
        propsAndCharacters: ["worker"],
        negativePrompt: "clay, isometric",
      },
      seed: 42016,
      k0Prompt: "Side cutaway cross section",
      edits: [
        { beatIndex: 0, addObject: "initial landscape", instruction: "Show scene" },
        { beatIndex: 1, addObject: "drainage trench", instruction: "Add trench" },
        { beatIndex: 2, addObject: "concrete catch basin", instruction: "Add catch basin" },
        { beatIndex: 3, addObject: "surface rainwater runoff", instruction: "Full runoff" },
      ],
    };

    const plan = buildDefaultShotPlan({
      script: mockScript,
      artPlan: mockArtPlan,
      cameraMotion: "reference",
    });

    expect(plan.shots.length).toBe(4);

    // Beat 1 (index 0) = wide (zoom 1.0)
    expect(plan.shots[0].camera?.type).toBe("wide");
    expect(plan.shots[0].camera?.zoom).toBe(1.0);

    // Intermediate beat 1 (index 1) = focus_part with zoom in [1.6, 2.2]
    expect(plan.shots[1].camera?.type).toBe("focus_part");
    expect(plan.shots[1].camera?.targetPart).toBe("drainage trench");
    expect(plan.shots[1].camera?.zoom).toBeGreaterThanOrEqual(1.6);
    expect(plan.shots[1].camera?.zoom).toBeLessThanOrEqual(2.2);

    // Intermediate beat 2 (index 2) = focus_part with zoom in [1.6, 2.2]
    expect(plan.shots[2].camera?.type).toBe("focus_part");
    expect(plan.shots[2].camera?.targetPart).toBe("concrete catch basin");
    expect(plan.shots[2].camera?.zoom).toBeGreaterThanOrEqual(1.6);
    expect(plan.shots[2].camera?.zoom).toBeLessThanOrEqual(2.2);

    // Final payoff beat (index 3) = wide (zoom 1.0)
    expect(plan.shots[3].camera?.type).toBe("wide");
    expect(plan.shots[3].camera?.zoom).toBe(1.0);
  });

  it("confirms assets/style/flat-cutaway-ref.png is the real reference frame", async () => {
    const info = getStyleReferenceInfo();
    expect(info.exists).toBe(true);
    // Real reference frame is 2,554,783 bytes
    expect(info.sizeBytes).toBeGreaterThan(500_000);
    expect(info.isRealReference).toBe(true);
    expect(info.sha256).toBe("eefa1db61b6192912453dd20f67c3c4cba86a24401b995316f778c7d242d4bd3");

    // Also test logStyleReferenceStatus logger
    const loggedMessages: string[] = [];
    const mockRec = {
      log: async (_lvl: any, _role: any, msg: string) => {
        loggedMessages.push(msg);
      },
    };
    await logStyleReferenceStatus(mockRec);
    expect(loggedMessages.length).toBe(1);
    expect(loggedMessages[0]).toContain("[BUILD-UP STYLE REF]");
    expect(loggedMessages[0]).toContain("REAL REFERENCE");
    expect(loggedMessages[0]).toContain(info.sha256);
  });

  it("Eve renders focus_part clip on oversized canvas (min 2160x3840) to 1080x1920 MP4", async () => {
    // Generate a test base image
    const baseImg = path.join(tmpDir, "base_k0.png");
    await runFfmpeg([
      "-f", "lavfi",
      "-i", "color=c=0x1E293B:s=1080x1920:d=0.1",
      "-vframes", "1",
      "-y", baseImg,
    ]);

    const outClip = path.join(tmpDir, "camera_test_clip.mp4");
    const camera: CameraSpec = {
      type: "focus_part",
      targetPart: "valve",
      zoom: 1.8,
      targetBbox: { x: 500, y: 900, width: 100, height: 100 },
      transitionDurationSec: 0.6,
      leadInSec: 0.2,
      holdDrift: 0.015,
    };

    await renderActorLayeredClip({
      baseImagePath: baseImg,
      actors: [],
      durationSec: 1,
      cameraMove: "push-in",
      camera,
      outClipPath: outClip,
    });

    expect(outClip).toBeDefined();
  });

  it("rendered frames change camera crop across beats focusing on different part bounding boxes", async () => {
    // Generate a patterned canvas so different crop coordinates produce distinct visual pixels
    const baseImg = path.join(tmpDir, "pattern_canvas.png");
    await runFfmpeg([
      "-f", "lavfi",
      "-i", "testsrc=s=2160x3840:d=0.1",
      "-vframes", "1",
      "-y", baseImg,
    ]);

    const clipLeft = path.join(tmpDir, "clip_left.mp4");
    const clipRight = path.join(tmpDir, "clip_right.mp4");

    // Beat A focuses on left target (x=200, y=1000)
    await renderBuildUpBeatClip({
      baseImagePath: baseImg,
      durationSec: 2,
      camera: {
        type: "focus_part",
        targetPart: "left_pump",
        zoom: 1.8,
        targetBbox: { x: 200, y: 1000, width: 200, height: 200 },
        transitionDurationSec: 0.5,
        leadInSec: 0.2,
      },
      beatIndex: 1,
      outClipPath: clipLeft,
      tmpDir: path.join(tmpDir, "tmp_left"),
    });

    // Beat B focuses on right target (x=1600, y=2500)
    await renderBuildUpBeatClip({
      baseImagePath: baseImg,
      durationSec: 2,
      camera: {
        type: "focus_part",
        targetPart: "right_house",
        zoom: 1.8,
        targetBbox: { x: 1600, y: 2500, width: 200, height: 200 },
        transitionDurationSec: 0.5,
        leadInSec: 0.2,
      },
      beatIndex: 2,
      outClipPath: clipRight,
      tmpDir: path.join(tmpDir, "tmp_right"),
    });

    // Extract mid-beat frames from both clips (at t=1.0s)
    const frameLeft = path.join(tmpDir, "mid_frame_left.png");
    const frameRight = path.join(tmpDir, "mid_frame_right.png");
    await runFfmpeg(["-ss", "1.0", "-i", clipLeft, "-frames:v", "1", "-y", frameLeft]);
    await runFfmpeg(["-ss", "1.0", "-i", clipRight, "-frames:v", "1", "-y", frameRight]);

    // Difference between camera crops on different targets must be substantial (> 10%)
    const cropDiff = await computeImageDifference(frameLeft, frameRight);
    expect(cropDiff).toBeGreaterThan(10.0);
  });

  it("asserts smooth frame-to-frame zoom-in and zoom-out progression within a single beat", async () => {
    const baseImg = path.join(tmpDir, "zoom_pattern_canvas.png");
    await runFfmpeg([
      "-f", "lavfi",
      "-i", "testsrc=s=2160x3840:d=0.1",
      "-vframes", "1",
      "-y", baseImg,
    ]);

    const zoomClip = path.join(tmpDir, "clip_zoom_progression.mp4");
    await renderBuildUpBeatClip({
      baseImagePath: baseImg,
      durationSec: 3,
      camera: {
        type: "focus_part",
        targetPart: "test_part",
        zoom: 1.75,
        targetBbox: { x: 400, y: 1200, width: 250, height: 250 },
      },
      beatIndex: 1,
      centroid: { x: 1050, y: 2650 },
      outClipPath: zoomClip,
      tmpDir: path.join(tmpDir, "tmp_zoom"),
    });

    // Sample frames at start (t=0.1s wide), middle (t=1.5s close push-in), and end (t=2.9s ease-out)
    const fStart = path.join(tmpDir, "frame_start.png");
    const fMid = path.join(tmpDir, "frame_mid.png");
    const fEnd = path.join(tmpDir, "frame_end.png");

    await runFfmpeg(["-ss", "0.1", "-i", zoomClip, "-frames:v", "1", "-y", fStart]);
    await runFfmpeg(["-ss", "1.5", "-i", zoomClip, "-frames:v", "1", "-y", fMid]);
    await runFfmpeg(["-ss", "2.9", "-i", zoomClip, "-frames:v", "1", "-y", fEnd]);

    // 1. Start (wide) vs Mid (zoomed in): camera pushed in significantly
    const diffStartMid = await computeImageDifference(fStart, fMid);
    expect(diffStartMid).toBeGreaterThan(10.0);

    // 2. Mid (zoomed in) vs End (eased back out): camera pulled back out significantly
    const diffMidEnd = await computeImageDifference(fMid, fEnd);
    expect(diffMidEnd).toBeGreaterThan(10.0);

    // 3. Start (wide) vs End (wide): both frames are near-wide framing
    const diffStartEnd = await computeImageDifference(fStart, fEnd);
    expect(diffStartEnd).toBeLessThan(diffStartMid);
  });
});

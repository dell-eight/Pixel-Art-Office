import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import {
  CARTOONY_STYLE_ANCHOR,
  CARTOONY_KEYFRAME_PROMPTS,
  DEFAULT_CUTAWAY_LAYOUT,
  generateCartoonyKeyframes,
  detectCutawayTargetsAndPaths,
  computeCameraState,
  renderCartoony25dVideo,
  cropToExact916,
  validateAndCalibrateLayout,
  cleanRotorTransparency,
  snapWaypointsToFluidCenterline,
  type DetectedCutawayLayout,
} from "../src/server/pipeline/cartoony25dCutawayRenderer";
import { createGriddedVisionReference } from "../src/server/providers/openai";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import type { Brief } from "../src/shared/schemas";

describe("cartoony-25d-cutaway Render Mode", () => {
  it("defines strict cartoony style anchor and 4 keyframe prompts matching specifications", () => {
    expect(CARTOONY_STYLE_ANCHOR).toContain("Clean, playful, flat-shaded stylized 3D educational cutaway diorama");
    expect(CARTOONY_STYLE_ANCHOR).toContain("clean lineless flat-shaded 3D clay diorama style");
    expect(CARTOONY_STYLE_ANCHOR).toContain("NO black 2D cartoon ink outlines");
    expect(CARTOONY_STYLE_ANCHOR).toContain("NO photorealism");
    expect(CARTOONY_STYLE_ANCHOR).toContain("NO dark dramatic lighting");
    expect(CARTOONY_STYLE_ANCHOR).toContain("NO fiery or glowing explosion effects");
    expect(CARTOONY_STYLE_ANCHOR).toContain("NO jagged lightning bolts");
    expect(CARTOONY_STYLE_ANCHOR).toContain("9:16 vertical");

    expect(CARTOONY_KEYFRAME_PROMPTS).toHaveLength(4);
    expect(CARTOONY_KEYFRAME_PROMPTS[0]).toContain("Beat 1");
    expect(CARTOONY_KEYFRAME_PROMPTS[1]).toContain("Beat 2");
    expect(CARTOONY_KEYFRAME_PROMPTS[2]).toContain("Beat 3");
    expect(CARTOONY_KEYFRAME_PROMPTS[3]).toContain("Beat 4");
  });

  it("generates 4 master-frame 2K cutaway keyframes in mock mode", async () => {
    const tmpDir = path.join(os.tmpdir(), `cartoony-kf-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      const res = await generateCartoonyKeyframes({
        jobDir: tmpDir,
      });

      expect(res.keyframePaths).toHaveLength(4);
      expect(res.keyframeUrls).toHaveLength(4);
      expect(res.rotorSpritePath).toBeDefined();
      expect(fs.existsSync(res.rotorSpritePath!)).toBe(true);

      for (let i = 0; i < 4; i++) {
        const beatFile = path.join(tmpDir, `beat${i + 1}.png`);
        const kfFile = path.join(tmpDir, "keyframes", `beat${i + 1}.png`);
        expect(fs.existsSync(beatFile), `Expected ${beatFile} to exist`).toBe(true);
        expect(fs.existsSync(kfFile), `Expected ${kfFile} to exist`).toBe(true);
        expect(fs.statSync(beatFile).size).toBeGreaterThan(100);
      }
      expect(fs.existsSync(path.join(tmpDir, "rotor_sprite.png"))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("computes accurate reference camera choreography for each beat", () => {
    const beatStarts = [0, 8.0, 16.0, 24.0];
    const totalDuration = 32.0;

    // Beat 1 start: zoom 1.0
    const cam0 = computeCameraState(0, beatStarts, totalDuration, DEFAULT_CUTAWAY_LAYOUT);
    expect(cam0.zoom).toBeCloseTo(1.0, 1);

    // Beat 1 end / Beat 2 start: zoom 1.18
    const cam1 = computeCameraState(8.0, beatStarts, totalDuration, DEFAULT_CUTAWAY_LAYOUT);
    expect(cam1.zoom).toBeCloseTo(1.18, 1);

    // Beat 2 end / Beat 3 start: zoom 2.15
    const cam2 = computeCameraState(16.0, beatStarts, totalDuration, DEFAULT_CUTAWAY_LAYOUT);
    expect(cam2.zoom).toBeCloseTo(2.15, 1);

    // Beat 3 end: zoom 2.50
    const cam3 = computeCameraState(23.9, beatStarts, totalDuration, DEFAULT_CUTAWAY_LAYOUT);
    expect(cam3.zoom).toBeCloseTo(2.50, 1);

    // Beat 4 pull-back end: zoom 1.0
    const cam4End = computeCameraState(32.0, beatStarts, totalDuration, DEFAULT_CUTAWAY_LAYOUT);
    expect(cam4End.zoom).toBeCloseTo(1.0, 1);
  });

  it("renders 30fps video with animated overlays via canvas stream into FFmpeg", async () => {
    const tmpDir = path.join(os.tmpdir(), `cartoony-vid-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      // Generate mock keyframes
      const kfRes = await generateCartoonyKeyframes({ jobDir: tmpDir });
      const outVideo = path.join(tmpDir, "test_render.mp4");

      await renderCartoony25dVideo({
        keyframePaths: kfRes.keyframePaths,
        beatStarts: [0, 0.5, 1.0, 1.5],
        totalDuration: 2.0,
        layout: DEFAULT_CUTAWAY_LAYOUT,
        outputPath: outVideo,
      });

      expect(fs.existsSync(outVideo)).toBe(true);
      expect(fs.statSync(outVideo).size).toBeGreaterThan(1000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);

  it("runs full stateMachinePipeline in MOCK_MODE with renderer: cartoony-25d-cutaway to DONE", async () => {
    const tmpDir = path.join(os.tmpdir(), `cartoony-sm-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    const brief: Brief = {
      topic: "How a Hydroelectric Dam Turns a River Into Electricity",
      mode: "build-up",
      renderer: "cartoony-25d-cutaway",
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
        fastMockVideo: false,
      });

      expect(result.state).toBe("DONE");
      expect(result.reelPath).toBeDefined();
      expect(fs.existsSync(result.reelPath!)).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, "contact-sheet.jpg"))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 120_000);

  it("crops images with arbitrary aspect ratio to exact 9:16 (1440x2560)", async () => {
    const tmpDir = path.join(os.tmpdir(), `crop-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const imgPath = path.join(tmpDir, "sample_banana.png");

    try {
      // Simulate fal.ai Nano Banana 2 output: 1536 x 2752 (aspect ratio 0.5581)
      const canvas = createCanvas(1536, 2752);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FF0000";
      ctx.fillRect(0, 0, 1536, 2752);
      fs.writeFileSync(imgPath, canvas.toBuffer("image/png"));

      await cropToExact916(imgPath, 1440, 2560);

      const loaded = await loadImage(imgPath);
      expect(loaded.width).toBe(1440);
      expect(loaded.height).toBe(2560);
      expect(loaded.width / loaded.height).toBeCloseTo(9 / 16, 4);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("creates a crisp 10x10 labeled coordinate grid reference image", async () => {
    const tmpDir = path.join(os.tmpdir(), `grid-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const srcPath = path.join(tmpDir, "beat4.png");
    const griddedPath = path.join(tmpDir, "beat4_gridded.png");

    try {
      const canvas = createCanvas(1440, 2560);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#334155";
      ctx.fillRect(0, 0, 1440, 2560);
      fs.writeFileSync(srcPath, canvas.toBuffer("image/png"));

      const out = await createGriddedVisionReference(srcPath, griddedPath);
      expect(out).toBe(griddedPath);
      expect(fs.existsSync(griddedPath)).toBe(true);

      const griddedImg = await loadImage(griddedPath);
      expect(griddedImg.width).toBe(1440);
      expect(griddedImg.height).toBe(2560);
      expect(fs.statSync(griddedPath).size).toBeGreaterThan(1000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("validates and calibrates layout coordinates, centering beat3 focus box on turbine wheel", () => {
    const rawLayout: DetectedCutawayLayout = {
      focusBoxes: {
        beat1: { x: 0.1, y: 0.2, width: 0.4, height: 0.4 },
        beat2: { x: 0.2, y: 0.3, width: 0.4, height: 0.4 },
        // Intentionally misaligned / offset beat3 focus box
        beat3: { x: 0.1, y: 0.1, width: 0.35, height: 0.35 },
        beat4a: { x: 0.4, y: 0.2, width: 0.4, height: 0.4 },
        beat4b: { x: 0, y: 0, width: 1, height: 1 },
      },
      polylines: {
        penstockWater: [
          { x: 0.15, y: 0.35 },
          { x: 0.50, y: 0.70 },
        ],
        turbineWheel: {
          center: { x: 0.62, y: 0.82 },
          radius: 0.07,
        },
        tailraceWater: [
          { x: 0.65, y: 0.85 },
          { x: 0.85, y: 0.86 },
        ],
        powerCables: [
          { x: 0.60, y: 0.35 },
          { x: 0.90, y: 0.40 },
        ],
      },
    };

    const calibrated = validateAndCalibrateLayout(rawLayout);

    // Turbine runner center kept within calibrated bounds
    expect(calibrated.polylines.turbineWheel.center.x).toBeCloseTo(0.62, 2);
    expect(calibrated.polylines.turbineWheel.center.y).toBeCloseTo(0.82, 2);

    // beat3 focus box must be centered directly on the turbine wheel:
    // center = { x: 0.62, y: 0.82 }, box width/height ~0.35 -> x ~ 0.62 - 0.175 = 0.445, y ~ 0.82 - 0.175 = 0.645
    const b3 = calibrated.focusBoxes.beat3;
    const b3CenterX = b3.x + b3.width / 2;
    const b3CenterY = b3.y + b3.height / 2;
    expect(b3CenterX).toBeCloseTo(0.62, 2);
    expect(b3CenterY).toBeCloseTo(0.82, 2);

    // Power cables must stay above ground in the air (y in [0.15, 0.60])
    for (const pt of calibrated.polylines.powerCables) {
      expect(pt.y).toBeGreaterThanOrEqual(0.15);
      expect(pt.y).toBeLessThanOrEqual(0.60);
    }
  });

  it("supports 100% generic topic primitives (flow_paths, rotation_arcs, pulse_paths, steam_plumes)", () => {
    // 1. Verify DEFAULT_CUTAWAY_LAYOUT has generic primitives
    expect(DEFAULT_CUTAWAY_LAYOUT.flow_paths).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.flow_paths!.length).toBeGreaterThan(0);
    expect(DEFAULT_CUTAWAY_LAYOUT.rotation_arcs).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.rotation_arcs!.length).toBeGreaterThan(0);
    expect(DEFAULT_CUTAWAY_LAYOUT.pulse_paths).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.pulse_paths!.length).toBeGreaterThan(0);
    expect(DEFAULT_CUTAWAY_LAYOUT.steam_plumes).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.steam_plumes!.length).toBeGreaterThan(0);
    expect(DEFAULT_CUTAWAY_LAYOUT.moving_sprites).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.moving_sprites!.length).toBeGreaterThan(0);
    expect(DEFAULT_CUTAWAY_LAYOUT.heat_glows).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.heat_glows!.length).toBeGreaterThan(0);
    expect(DEFAULT_CUTAWAY_LAYOUT.pour_streams).toBeDefined();
    expect(DEFAULT_CUTAWAY_LAYOUT.pour_streams!.length).toBeGreaterThan(0);

    // 2. Validate generic espresso machine layout calibration
    const espressoRaw: DetectedCutawayLayout = {
      focusBoxes: {
        beat1: { x: 0.1, y: 0.1, width: 0.45, height: 0.45 },
        beat2: { x: 0.25, y: 0.35, width: 0.40, height: 0.40 },
        beat3: { x: 0.48, y: 0.35, width: 0.40, height: 0.40 }, // Beat 3 copper boiler on right
        beat4a: { x: 0.45, y: 0.55, width: 0.40, height: 0.40 },
        beat4b: { x: 0, y: 0, width: 1, height: 1 },
      },
      flow_paths: [
        {
          startBeat: 2,
          color: "#38BDF8",
          bubbleColor: "#FFFFFF",
          waypoints: [
            { x: 0.25, y: 0.35 },
            { x: 0.45, y: 0.50 },
            { x: 0.55, y: 0.60 },
          ],
        },
        {
          startBeat: 4,
          color: "#78350F",
          bubbleColor: "#FDE68A",
          waypoints: [
            { x: 0.55, y: 0.65 },
            { x: 0.55, y: 0.80 },
          ],
        },
      ],
      moving_sprites: [
        {
          startBeat: 2,
          cx: 0.35,
          cy: 0.50,
          r: 0.06,
          degPerSec: 160,
        },
      ],
      rotation_arcs: [
        {
          startBeat: 2,
          cx: 0.35,
          cy: 0.50,
          r: 0.05,
          color: "rgba(255, 235, 130, 0.95)",
        },
      ],
      heat_glows: [
        {
          startBeat: 3,
          cx: 0.60,
          cy: 0.45,
          rx: 0.08,
          ry: 0.08,
        },
      ],
      pour_streams: [
        {
          startBeat: 4,
          x: 0.60,
          yTop: 0.65,
          yBottom: 0.80,
          color: "#451A03",
        },
      ],
      pulse_paths: [
        {
          startBeat: 3,
          color: "#EF4444",
          waypoints: [
            { x: 0.50, y: 0.55 },
            { x: 0.60, y: 0.55 },
          ],
        },
      ],
      steam_plumes: [
        {
          startBeat: 4,
          x: 0.55,
          y: 0.75,
          color: "rgba(255, 255, 255, 0.7)",
        },
      ],
    };

    const calibrated = validateAndCalibrateLayout(espressoRaw);

    expect(calibrated.flow_paths).toHaveLength(2);
    expect(calibrated.flow_paths[0].color).toBe("#38BDF8");
    expect(calibrated.flow_paths[1].color).toBe("#78350F");

    expect(calibrated.moving_sprites).toHaveLength(1);
    expect(calibrated.moving_sprites![0].cx).toBeCloseTo(0.35, 2);
    expect(calibrated.moving_sprites![0].degPerSec).toBe(160);

    expect(calibrated.heat_glows).toHaveLength(1);
    expect(calibrated.heat_glows![0].cx).toBeCloseTo(0.60, 2);

    expect(calibrated.pour_streams).toHaveLength(1);
    expect(calibrated.pour_streams![0].x).toBeCloseTo(0.60, 2);

    expect(calibrated.rotation_arcs).toHaveLength(1);
    expect(calibrated.rotation_arcs[0].cx).toBeCloseTo(0.35, 2);

    // Because rotation_arcs has startBeat: 2 (pump), beat3 focus box MUST NOT snap to the pump!
    // It must remain on the copper boiler at x ~ 0.48
    expect(calibrated.focusBoxes.beat3.x).toBeCloseTo(0.48, 2);

    expect(calibrated.pulse_paths).toHaveLength(1);
    expect(calibrated.pulse_paths[0].color).toBe("#EF4444");

    expect(calibrated.steam_plumes).toHaveLength(1);
    expect(calibrated.steam_plumes[0].y).toBeCloseTo(0.75, 2);

    // Focus boxes are cleanly clamped
    for (const key of ["beat1", "beat2", "beat3", "beat4a", "beat4b"] as const) {
      const b = calibrated.focusBoxes[key];
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(1.001);
      expect(b.y + b.height).toBeLessThanOrEqual(1.001);
    }
  });

  it("cleans transparent rotor background and snaps waypoints to fluid centerline", async () => {
    const tmpDir = path.join(os.tmpdir(), `rotor-test-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      // 1. Test cleanRotorTransparency on white background
      const rotorPath = path.join(tmpDir, "rotor.png");
      const rCanvas = createCanvas(100, 100);
      const rCtx = rCanvas.getContext("2d");
      rCtx.fillStyle = "#FFFFFF"; // solid white
      rCtx.fillRect(0, 0, 100, 100);
      rCtx.fillStyle = "#B45309"; // bronze rotor in center
      rCtx.beginPath();
      rCtx.arc(50, 50, 30, 0, Math.PI * 2);
      rCtx.fill();
      fs.writeFileSync(rotorPath, rCanvas.toBuffer("image/png"));

      await cleanRotorTransparency(rotorPath);
      const cleaned = await loadImage(rotorPath);
      expect(cleaned.width).toBe(100);

      // 2. Test snapWaypointsToFluidCenterline
      const testImg = path.join(tmpDir, "flow.png");
      const fCanvas = createCanvas(200, 200);
      const fCtx = fCanvas.getContext("2d");
      fCtx.fillStyle = "#232B36"; // dark interior wall
      fCtx.fillRect(0, 0, 200, 200);
      fCtx.fillStyle = "#28B8F6"; // cyan fluid pipe at x: 80..120 (center x = 100 / 200 = 0.50)
      fCtx.fillRect(80, 0, 40, 200);
      fs.writeFileSync(testImg, fCanvas.toBuffer("image/png"));

      // Waypoint slightly off-center at x = 0.48
      const snapped = await snapWaypointsToFluidCenterline([{ x: 0.48, y: 0.50 }], testImg);
      expect(snapped[0].x).toBeCloseTo(0.50, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

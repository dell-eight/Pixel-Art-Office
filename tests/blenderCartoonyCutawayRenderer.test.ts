import { describe, expect, it, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  generateBlenderCartoonyScenePlan,
  generateBlenderCartoonyPythonScript,
  renderPreviewAndAutoFixWithVision,
  renderFullBlenderCartoonyVideo,
  normalizeAndEnforceBeatTiming,
} from "../src/server/pipeline/blenderCartoonyCutawayRenderer";
import { runStateMachinePipeline, ensureHookInBeatZeroNarration } from "../src/server/pipeline/stateMachine";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import type { Brief, Script } from "../src/shared/schemas";

describe("blender-cartoony-cutaway Render Mode", () => {
  const prevMock = process.env.MOCK_MODE;
  let tmpDir: string;

  beforeAll(() => {
    process.env.MOCK_MODE = "true";
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "blender-cartoony-test-"));
  });

  afterAll(() => {
    process.env.MOCK_MODE = prevMock;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("generates a structured 3D scene plan and runnable cartoony_kit bpy script", async () => {
    const mockScript: Script = {
      title: "How an Espresso Machine Works",
      hook: "Press one button and cold water becomes crema.",
      beats: [
        { index: 0, you_do: "Fill tank", problem: "Water sits cold", so_you_add: "Water Reservoir", narration: "Cold water sits in the water reservoir.", seconds: 6 },
        { index: 1, you_do: "Turn on pump", problem: "Needs pressure", so_you_add: "Rotary Pump", narration: "This is the rotary pump pushing water forward.", seconds: 6 },
        { index: 2, you_do: "Heat water", problem: "Needs heat", so_you_add: "Copper Boiler", narration: "This is the copper boiler heating it fast.", seconds: 6 },
        { index: 3, you_do: "Extract shot", problem: "Needs coffee", so_you_add: "Portafilter", narration: "The portafilter pours rich espresso.", seconds: 6 },
      ],
    };

    const plan = await generateBlenderCartoonyScenePlan({
      topic: "Espresso Machine",
      script: mockScript,
    });
    expect(plan.parts.length).toBeGreaterThanOrEqual(4);
    expect(plan.pipes.length).toBeGreaterThanOrEqual(3);
    expect(plan.cameras.length).toBe(4);

    const pyCode = await generateBlenderCartoonyPythonScript({
      plan,
      beatStartFrames: [1, 181, 361, 541],
      beatEndFrames: [180, 360, 540, 720],
      totalFrames: 720,
      kitDir: path.resolve(process.cwd(), "scripts", "blender"),
    });
    expect(pyCode).toContain("import cartoony_kit as ck");
    expect(pyCode).toContain("BEAT_STARTS = [1,181,361,541]");
    expect(pyCode).toContain("add_open_cutaway_pipe");
    expect(pyCode).toContain("add_flow_beads");
    expect(pyCode).toContain("setup_camera_choreography");
  });

  it("renders 4 mock preview stills and 2x2 preview_grid.jpg", async () => {
    const jobDir = path.join(tmpDir, "preview-test");
    const plan = await generateBlenderCartoonyScenePlan({
      topic: "Espresso Machine",
      script: { title: "Espresso", hook: "Hook", beats: [] } as unknown as Script,
    });
    const pyCode = await generateBlenderCartoonyPythonScript({
      plan,
      beatStartFrames: [1, 181, 361, 541],
      beatEndFrames: [180, 360, 540, 720],
      totalFrames: 720,
      kitDir: path.resolve(process.cwd(), "scripts", "blender"),
    });
    const res = await renderPreviewAndAutoFixWithVision({
      jobDir,
      plan,
      initialScenePy: pyCode,
    });
    expect(res.previewPaths).toHaveLength(4);
    for (const p of res.previewPaths) {
      expect(fs.existsSync(p)).toBe(true);
    }
    expect(fs.existsSync(res.previewGridPath)).toBe(true);
    expect(res.visionPassed).toBe(true);
  });

  it("runs full stateMachinePipeline in MOCK_MODE with renderer: blender-cartoony-cutaway to DONE", async () => {
    const jobDir = path.join(tmpDir, "sm-blender-cartoony");
    const rec = new ConsoleRecorder();
    const brief: Brief = {
      topic: "How an Espresso Machine Turns Cold Water Into Crema-Topped Espresso",
      mode: "build-up",
      renderer: "blender-cartoony-cutaway",
      targetSeconds: 28,
      audience: "general",
      tone: "curious, friendly",
      platforms: ["tiktok", "instagram", "youtube", "facebook"],
    };

    const res = await runStateMachinePipeline(brief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: false,
    });

    expect(res.state).toBe("DONE");
    expect(fs.existsSync(path.join(jobDir, "video", "final.mp4"))).toBe(true);
    expect(fs.existsSync(path.join(jobDir, "preview_grid.jpg"))).toBe(true);
    expect(fs.existsSync(path.join(jobDir, "contact-sheet.jpg"))).toBe(true);
    expect(fs.existsSync(path.join(jobDir, "scene.py"))).toBe(true);
  }, 60000);

  it("never duplicates the opening hook in Beat 0 narration", () => {
    const hook = "Press one button and cold water becomes crema.";
    const alreadyPresent = "Press one button and cold water becomes crema—here is the reservoir.";
    expect(ensureHookInBeatZeroNarration(hook, alreadyPresent)).toBe(alreadyPresent);

    const keywordOverlap = "One button turns cold water into rich crema inside this tank.";
    expect(ensureHookInBeatZeroNarration(hook, keywordOverlap)).toBe(keywordOverlap);

    const missing = "First, cold water sits inside the reservoir.";
    expect(ensureHookInBeatZeroNarration(hook, missing)).toBe(`${hook} ${missing}`);
  });

  it("keeps Beat 3 camera zoomed in on mug/portafilter until >=65% into Beat 3 before pulling back", () => {
    const kitSrc = fs.readFileSync(path.resolve(process.cwd(), "scripts", "blender", "cartoony_kit.py"), "utf-8");
    expect(kitSrc).toContain("sf + int((ef - sf) * 0.70)");
    expect(kitSrc).toContain("ef - 45");
  });

  it("enforces tight close-up distances for Beat 2 & Beat 3 (< wide Beat 0) and 1:1 beat timing", async () => {
    const mockPlan = await generateBlenderCartoonyScenePlan({
      topic: "Espresso Machine",
      script: { title: "Espresso", hook: "Hook", beats: [] } as unknown as Script,
    });
    // Simulate a Vision patch trying to zoom Beats 2 and 3 all the way back to wide (10.2)
    mockPlan.cameras[2].distance = 10.2;
    mockPlan.cameras[3].distance = 10.5;
    const normalized = normalizeAndEnforceBeatTiming(mockPlan);
    expect(normalized.cameras[0].distance).toBeGreaterThanOrEqual(9.2);
    expect(normalized.cameras[2].distance).toBeLessThan(normalized.cameras[0].distance * 0.65);
    expect(normalized.cameras[3].distance).toBeLessThan(normalized.cameras[0].distance * 0.65);
  });
});

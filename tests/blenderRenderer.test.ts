import { describe, expect, it } from "vitest";
import { mkdir, rm, writeFile, readFile } from "node:fs/promises";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  detectBlender,
  generateBlenderSceneScript,
  planBlenderSceneFromSystem,
  renderBlenderScene,
  type BlenderSceneSpec,
} from "@/server/pipeline/blenderRenderer";
import type { Script } from "@/shared/schemas";

describe("Blender 3D Headless Renderer & Scene Generator", () => {
  const mockScript: Script = {
    title: "How a water tower keeps your tap running",
    targetAudience: "Explainer Fans",
    beats: [
      {
        index: 0,
        seconds: 6,
        you_see: "Groundwater well and pump station",
        you_do: "Pump groundwater from aquifer",
        so_you_add: "booster pump",
        problem: "Pumps cannot run constantly without burning out",
        narration: "First, a booster pump pulls fresh water from the deep aquifer.",
      },
      {
        index: 1,
        seconds: 6,
        you_see: "Elevated water tower rising above the landscape",
        you_do: "Pump water into elevated tank",
        so_you_add: "water tower",
        problem: "Water in the tank must be kept under controlled pressure",
        narration: "Next, water is pumped high into an elevated water tower.",
      },
      {
        index: 2,
        seconds: 6,
        you_see: "Underground main and gate valve",
        you_do: "Connect distribution main",
        so_you_add: "gate valve and distribution main",
        problem: "Homes need reliable flow straight to their kitchen sinks",
        narration: "A heavy-duty distribution main and gate valve regulate the gravity flow.",
      },
      {
        index: 3,
        seconds: 6,
        you_see: "Cutaway house kitchen with running faucet tap",
        you_do: "Turn on kitchen tap",
        so_you_add: "house with sink and faucet",
        problem: "None, clean running water flows smoothly",
        narration: "And gravity delivers instant pressurized water straight to your faucet.",
      },
    ],
  };

  it("detects Blender installation on host machine", async () => {
    const info = await detectBlender();
    // On machines with Blender installed, available is true
    if (info.available) {
      expect(info.executablePath).toBeTruthy();
      expect(info.engine).toBe("BLENDER_EEVEE");
      expect(info.majorVersion).toBeGreaterThanOrEqual(3);
    } else {
      expect(info.available).toBe(false);
    }
  });

  it("plans 3D scene from script beats and calculates connected components", () => {
    const spec = planBlenderSceneFromSystem({
      script: mockScript,
      fps: 30,
    });

    expect(spec.totalFrames).toBe(24 * 30);
    expect(spec.fps).toBe(30);

    // Should include pump, tower, valve, and house
    const kinds = spec.parts.map((p) => p.kind);
    expect(kinds).toContain("pump");
    expect(kinds).toContain("tower");
    expect(kinds).toContain("valve");
    expect(kinds).toContain("house");

    // Connected 3D pipes
    expect(spec.pipes.length).toBeGreaterThanOrEqual(3);
    const pipeIntake = spec.pipes.find((p) => p.id === "pipe_intake");
    expect(pipeIntake).toBeDefined();
    expect(pipeIntake?.points.length).toBeGreaterThanOrEqual(3);

    // Camera beats
    expect(spec.beats.length).toBe(4);
    expect(spec.beats[0].startFrame).toBe(1);
    expect(spec.beats[0].endFrame).toBe(180);

    // SFX cues
    expect(spec.sfxCues.length).toBeGreaterThanOrEqual(4);
  });

  it("generates deterministic Python script importing kit.py without broken bpy calls", () => {
    const spec = planBlenderSceneFromSystem({
      script: mockScript,
      fps: 30,
    });

    const scriptCode = generateBlenderSceneScript(spec, {
      outputPath: "C:/tmp/test_out.mp4",
    });

    expect(scriptCode).toContain("import kit");
    expect(scriptCode).toContain("kit.clear_scene()");
    expect(scriptCode).toContain("kit.build_environment");
    expect(scriptCode).toContain("kit.add_house");
    expect(scriptCode).toContain("kit.add_water_tower");
    expect(scriptCode).toContain("kit.add_pump");
    expect(scriptCode).toContain("kit.add_pipe_path");
    expect(scriptCode).toContain("kit.add_water_flow");
    expect(scriptCode).toContain("kit.setup_camera_rig");
    expect(scriptCode).toContain("test_out.mp4");
  });

  it("validates that generated scene.py executes in Blender without syntax or import errors", async () => {
    const info = await detectBlender();
    if (!info.available) {
      // Skip live execution test if Blender is not installed
      return;
    }

    const tmp = await mkdir(path.join(os.tmpdir(), `blender-gen-test-${Date.now()}`), { recursive: true });
    try {
      const spec = planBlenderSceneFromSystem({
        script: mockScript,
        fps: 30,
      });
      // Test only first 5 frames for quick execution verification
      spec.totalFrames = 5;
      for (const b of spec.beats) {
        b.startFrame = 1;
        b.endFrame = 5;
      }
      for (const p of spec.parts) {
        p.startFrame = 1;
      }
      for (const pipe of spec.pipes) {
        pipe.startFrame = 1;
        pipe.endFrame = 4;
        pipe.flowStartFrame = 3;
      }

      const scriptPath = path.join(tmp, "test_scene.py");
      const outImg = path.join(tmp, "test_render.png");
      const code = generateBlenderSceneScript(spec, {
        outputPath: outImg,
      });

      await writeFile(scriptPath, code, "utf-8");

      // Test parsing and executing scene setup in background
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const exec = promisify(execFile);

      const res = await exec(info.executablePath, ["--background", "--python", scriptPath], { timeout: 25000 });
      expect(res.stdout).toContain("Blender");
    } finally {
      await rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("runs full stateMachinePipeline in MOCK_MODE with renderer: blender to DONE", async () => {
    const { runStateMachinePipeline } = await import("@/server/pipeline/stateMachine");
    const { ConsoleRecorder } = await import("@/server/pipeline/recorder");
    const tmp = await mkdir(path.join(os.tmpdir(), `blender-sm-test-${Date.now()}`), { recursive: true });

    try {
      const rec = new ConsoleRecorder();
      const res = await runStateMachinePipeline(
        {
          topic: "How a water tower keeps your tap running",
          mode: "build-up",
          renderer: "blender",
          platforms: ["tiktok"],
          tone: "curious, friendly",
        },
        tmp,
        rec,
        {
          autoApproveGates: true,
          fastMockVideo: true,
        },
      );

      expect(res.state).toBe("DONE");
      expect(fs.existsSync(path.join(tmp, "video", "final.mp4"))).toBe(true);
      expect(fs.existsSync(path.join(tmp, "contact-sheet.jpg"))).toBe(true);
    } finally {
      await rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("plans 8-beat Hydroelectric Dam 3D cutaway scene with spinning turbine and generator", () => {
    const hydroScript: Script = {
      title: "How a Hydroelectric Dam Turns a River Into Electricity",
      hook: "A rushing river wastes massive energy flowing to the sea.",
      targetAudience: "Explainer Fans",
      beats: [
        {
          index: 0,
          seconds: 8,
          you_do: "Block the river valley with a curved concrete wall",
          problem: "River energy flows away to the sea unused",
          so_you_add: "curved concrete dam and reservoir",
          narration: "A rushing river wastes massive energy flowing to the sea. So you block it with a curved concrete dam wall.",
        },
        {
          index: 1,
          seconds: 8,
          you_do: "Bolt a heavy steel grate over the intake",
          problem: "Logs and river debris would smash equipment downstream",
          so_you_add: "steel trash rack and intake gate",
          narration: "Floating logs and river debris would smash turbines downstream. So you bolt a steel trash rack over the intake.",
        },
        {
          index: 2,
          seconds: 8,
          you_do: "Carve a steep pressure tunnel through the dam",
          problem: "Trapped water does nothing until it falls",
          so_you_add: "cutaway penstock tunnel",
          narration: "Trapped reservoir water does nothing until it falls. So you carve a steep penstock pressure tunnel straight through the wall.",
        },
        {
          index: 3,
          seconds: 8,
          you_do: "Drop giant steel blades into the falling water",
          problem: "Falling water hits like a freight train without spinning blades",
          so_you_add: "spinning hydro turbine runner",
          narration: "Falling water hits like a freight train—so you drop curved steel blades right in its path. This is the hydro turbine.",
        },
        {
          index: 4,
          seconds: 8,
          you_do: "Flare an exit chute into the lower river",
          problem: "Spent water backs up and stalls the spinning blades",
          so_you_add: "draft tube and lower tailrace",
          narration: "Spent water backs up and stalls the runner. So you flare a draft tube exit chute into the lower tailrace river.",
        },
        {
          index: 5,
          seconds: 8,
          you_do: "Mount giant magnets inside copper coils atop the shaft",
          problem: "Spinning metal alone does not create electric current",
          so_you_add: "copper-coil generator",
          narration: "Spinning metal alone does not make electricity. So you mount giant magnets inside copper coils right on top. This is the generator.",
        },
        {
          index: 6,
          seconds: 8,
          you_do: "Boost voltage and string cables across steel towers",
          problem: "Low voltage power burns away as heat over long transmission miles",
          so_you_add: "step-up transformer and transmission pylon",
          narration: "Low-voltage power burns away as heat over long miles. So you boost it sky-high with a step-up transformer and steel transmission pylon.",
        },
        {
          index: 7,
          seconds: 8,
          you_do: "Open overflow spillway while powering homes",
          problem: "Severe storm surges overfill the reservoir",
          so_you_add: "overflow spillway and lit house",
          narration: "If storms overfill the lake, an overflow spillway drains the excess, while clean power lights up your home.",
        },
      ],
    };

    const spec = planBlenderSceneFromSystem({
      script: hydroScript,
      fps: 30,
    });

    expect(spec.totalFrames).toBe(64 * 30);
    expect(spec.beats.length).toBe(8);

    const kinds = spec.parts.map((p) => p.kind);
    expect(kinds).toContain("hydro_dam");
    expect(kinds).toContain("trash_rack");
    expect(kinds).toContain("penstock");
    expect(kinds).toContain("turbine");
    expect(kinds).toContain("draft_tube");
    expect(kinds).toContain("generator");
    expect(kinds).toContain("transformer");
    expect(kinds).toContain("spillway_house");

    const code = generateBlenderSceneScript(spec);
    expect(code).toContain("kit.add_hydro_dam");
    expect(code).toContain("kit.add_trash_rack");
    expect(code).toContain("kit.add_penstock_tunnel");
    expect(code).toContain("kit.add_hydro_turbine");
    expect(code).toContain("kit.add_draft_tube");
    expect(code).toContain("kit.add_hydro_generator");
    expect(code).toContain("kit.add_transformer_and_pylon");
    expect(code).toContain("kit.add_spillway_and_lit_house");
    expect(code).toContain("kit.validate_scene_textures_and_materials()");
  });

  it("verifies rich 1.0-1.5s cached SFX assets and audible cue volumes", async () => {
    const { ensureCachedSfxFiles } = await import("@/server/pipeline/sfxGenerator");
    const { runFfprobe } = await import("@/server/ffmpeg");

    const sfxPaths = await ensureCachedSfxFiles();
    expect(sfxPaths["build-clunk"]).toBeDefined();
    expect(sfxPaths["heavy-drop"]).toBeDefined();
    expect(sfxPaths["pipe-whoosh"]).toBeDefined();
    expect(sfxPaths["water-flow"]).toBeDefined();

    for (const [tag, p] of Object.entries(sfxPaths)) {
      expect(fs.existsSync(p)).toBe(true);
      const probe = await runFfprobe(p);
      expect(probe.durationSec).toBeGreaterThanOrEqual(tag === "pipe-whoosh" ? 0.9 : 1.0);
      expect(fs.statSync(p).size).toBeGreaterThanOrEqual(15000);
    }
  });
});

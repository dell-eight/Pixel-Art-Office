import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import type { Recorder } from "./types";
import type { Script } from "@/shared/schemas";
import { createOpenAiClient } from "@/server/providers/openai";
import { detectBlender, renderBlenderScene, BLENDER_BPY_SYSTEM_PROMPT } from "./blenderRenderer";

const execFileAsync = promisify(execFile);

export class MissingKitPartError extends Error {
  readonly code = "MISSING_KIT_PART";
  readonly missingPart: string;
  constructor(missingPart: string, message?: string) {
    super(message ?? `MISSING_KIT_PART: ${missingPart}`);
    this.name = "MissingKitPartError";
    this.missingPart = missingPart;
  }
}

export interface BlenderCartoonyPartSpec {
  id: string;
  name: string;
  beatIndex: number;
  shape:
    | "tank"
    | "impeller"
    | "coil"
    | "portafilter"
    | "cup"
    | "toilet_bowl_cutaway"
    | "siphon_trapway_bend"
    | "flush_tank_cutaway"
    | "box"
    | "cylinder"
    | "sphere"
    | "cone"
    | "torus";
  location: [number, number, number];
  size: [number, number, number];
  colorHex: string;
  roughness?: number;
  metallic?: number;
  alpha?: number;
  inlet: [number, number, number];
  outlet: [number, number, number];
  animation?: "scale_in" | "spin_rotor" | "heat_glow" | "pour_stream";
}

export interface BlenderCartoonyPipeSpec {
  id: string;
  beatIndex: number;
  fromPartId: string;
  toPartId: string;
  points: [number, number, number][];
  radius?: number;
  fluidColorHex: string;
  beadCount?: number;
  style?: "pipe" | "water_rush_flow";
}

export interface BlenderCartoonyCameraSpec {
  beatIndex: number;
  target: [number, number, number];
  distance: number;
  elevDeg?: number;
  azimDeg?: number;
}

export interface BlenderCartoonyScenePlan {
  topic: string;
  plinth: { center: [number, number, number]; size: [number, number, number]; colorHex: string };
  housing: {
    center: [number, number, number];
    size: [number, number, number];
    shellHex: string;
    rimHex: string;
    interiorHex: string;
  };
  parts: BlenderCartoonyPartSpec[];
  pipes: BlenderCartoonyPipeSpec[];
  heatGlows: { location: [number, number, number]; radius: number; colorHex: string; beatIndex: number }[];
  pourStreams: { topPos: [number, number, number]; bottomPos: [number, number, number]; colorHex: string; beatIndex: number }[];
  steamPlumes: { origin: [number, number, number]; beatIndex: number }[];
  cameras: BlenderCartoonyCameraSpec[];
}

export interface BlenderVisionCritique {
  passed: boolean;
  objectsRecognizable: boolean;
  pipesConnected: boolean;
  cameraFramingOk: boolean;
  issues: string[];
  patchInstructions: string;
}

export interface BlenderCartoonyPreviewResult {
  scenePlan: BlenderCartoonyScenePlan;
  scenePyPath: string;
  previewPaths: string[];
  previewGridPath: string;
  repairRoundsUsed: number;
  visionPassed: boolean;
}

/**
 * Step 1: OpenAI gpt-4.1 generates a structured 3D scene plan with exact coordinates,
 * inlet/outlet ports, per-object animations, and per-scene camera targets.
 */
export async function generateBlenderCartoonyScenePlan(params: {
  topic: string;
  script: Script;
  rec?: Recorder;
  stageRunId?: string;
  criticFeedback?: string | null;
}): Promise<BlenderCartoonyScenePlan> {
  const { topic, script, rec, stageRunId, criticFeedback } = params;
  const e = env();

  if (e.MOCK_MODE || (!e.OPENAI_API_KEY && !process.env.OPENAI_API_KEY)) {
    return buildFallbackScenePlan(topic);
  }

  const client = createOpenAiClient();
  const systemPrompt = `You are the 3D Technical Director for **Pocket Engineer** ("Everyday machines, sliced open in 30 seconds").
Design a physically accurate, clean 3D cutaway scene plan in Blender world coordinates (X=left/right, Y=depth where -Y is front toward camera, Z=up/down) for: "${topic}".

COORDINATE SYSTEM & MULTI-PART LEGO KIT (TALL 9:16 APPLIANCE SILHOUETTE):
- Countertop plinth at Z = -0.75 (size [18.0, 8.0, 1.5], colorHex "#D8C0A0") so the lower frame is always grounded.
- Main cutaway housing centered at [0, 0.25, 2.0], size [3.8, 1.5, 4.0], shellHex "#C83E3B" (colorful matte shell—NEVER plain gray!), rimHex "#E2E6EC", interiorHex "#232B36".
- Use the rich multi-part Lego Kit shapes whenever appropriate:
  - "tank": translucent glass/acrylic reservoir with lid & vibrant cyan-blue liquid (#22C6FF) — great for water tanks, reservoirs
  - "impeller": bolted metallic rotary pump/valve housing with 6-blade spinning rotor
  - "coil": cutaway brushed-copper chamber/coil — great for boilers, heat exchangers, pressure chambers
  - "portafilter": flared metallic espresso group head + portafilter basket + coffee puck (ONLY for coffee/espresso!)
  - "cup": beveled ceramic coffee mug with handle (ONLY for mugs/cups — NEVER use for a toilet bowl!)
  - "flush_tank_cutaway": porcelain/acrylic toilet cistern with animated flush lever, hinged flapper valve (opens/closes), fill valve, and float ball
  - "toilet_bowl_cutaway": sliced porcelain toilet bowl showing rim jets, standing water pool, and bottom-back trapway opening
  - "siphon_trapway_bend": S/U-shaped cutaway trapway pipe behind the bowl with animatable water fill that rises and kicks the siphon
  - Plus "box", "cylinder", "sphere", "cone", "torus" for simple geometric links.
- NO-SUBSTITUTION RULE (CRITICAL):
  - NEVER substitute an unrelated specialized kit part (e.g. NEVER use "cup" for a toilet bowl, NEVER use "portafilter" for a plumbing valve or showerhead).
  - If the topic requires a specialized mechanism that has NO fitting Lego Kit part above, return ONLY: {"error": "MISSING_KIT_PART", "missingPart": "<exact_part_needed>"} instead of faking it with an unrelated part.
- For pipes, set "style": "water_rush_flow" whenever animating pressurized/rushing water (e.g. tank -> rim -> bowl -> trapway -> drain) so directional 3D water arrows + flow beads appear.
- Choose housing shellHex & part colors that fit "${topic}" naturally (e.g. crisp white/porcelain #F1F5F9 or slate #475569 for bathroom/plumbing, warm red #C83E3B for espresso, teal #0D9488 for waterworks—NEVER gloomy plain gray), while ALWAYS keeping rimHex "#E2E6EC" and interiorHex "#232B36".
- TIGHT 75–80% INTERIOR FILL & LEFT-TO-RIGHT ZONES (zero empty black void, zero overlapping):
  - Place parts cleanly inside or mounted to the housing ([-1.6..+1.6] X, [-0.5..+0.4] Y, [0.3..3.5] Z) with clear separation and zero clipping.
  - Every part needs accurate \`inlet\` and \`outlet\` ports so connecting pipes snap cleanly without floating.
- STRICT 1:1 NARRATION-TO-3D BEAT LOCK (CRITICAL — ZERO 1-BEAT LAG):
  - Read the 4-Beat Script in the user prompt carefully. Every 3D part narrated in \`beats[i]\` MUST have \`beatIndex: i\`!
  - Example: If \`beats[0]\` talks about the Hook + Tank + Pump, then Tank AND Pump AND Tank->Pump pipe ALL have \`beatIndex: 0\`. If \`beats[1]\` talks about the Boiler, Boiler + Pump->Boiler pipe have \`beatIndex: 1\`. If \`beats[2]\` talks about the Portafilter/Puck, Portafilter + Boiler->Portafilter pipe have \`beatIndex: 2\`. If \`beats[3]\` talks about Espresso pouring into the Cup/Crema/Steam, Mug + \`pourStreams\` + \`steamPlumes\` have \`beatIndex: 3\`.
  - Every pipe's \`beatIndex\` MUST equal \`Math.max(fromPart.beatIndex, toPart.beatIndex)\` and its points[] MUST start at \`fromPart.outlet\` and end at \`toPart.inlet\`. Zero gaps, zero floating pipes!
- CAMERA TARGETS (32mm lens, 9:16 portrait):
  - Beat 0 (beatIndex 0): wide establishing shot (target [0.0, 0.0, 1.85], distance 10.2, azimDeg -4)
  - Beat 1 (beatIndex 1): tight close-up (~50% wide distance, distance 5.2) centered squarely on Beat 1's newly revealed part!
  - Beat 2 (beatIndex 2): tight close-up (~50% wide distance, distance 5.2) centered squarely on Beat 2's newly revealed part!
  - Beat 3 (beatIndex 3): tight close-up (~48% wide distance, distance 5.0) centered squarely on Beat 3's pouring mug + portafilter!

Return JSON ONLY matching this exact schema:
{
  "topic": string,
  "plinth": { "center": [x,y,z], "size": [w,d,h], "colorHex": "#HEX" },
  "housing": { "center": [x,y,z], "size": [w,d,h], "shellHex": "#HEX", "rimHex": "#E2E6EC", "interiorHex": "#232B36" },
  "parts": [
    {
      "id": string,
      "name": string,
      "beatIndex": number (0..3),
      "shape": "tank" | "impeller" | "coil" | "portafilter" | "cup" | "box" | "cylinder" | "sphere" | "cone" | "torus",
      "location": [x,y,z],
      "size": [sx,sy,sz],
      "colorHex": "#HEX",
      "roughness": number,
      "metallic": number,
      "alpha": number,
      "inlet": [x,y,z],
      "outlet": [x,y,z],
      "animation": "scale_in" | "spin_rotor" | "heat_glow" | "pour_stream"
    }
  ],
  "pipes": [
    {
      "id": string,
      "beatIndex": number (1..3),
      "fromPartId": string,
      "toPartId": string,
      "points": [[x,y,z], ...],
      "radius": number (0.05..0.08),
      "fluidColorHex": "#HEX",
      "beadCount": number (6..10)
    }
  ],
  "heatGlows": [{ "location": [x,y,z], "radius": number, "colorHex": "#F97316", "beatIndex": number }],
  "pourStreams": [{ "topPos": [x,y,z], "bottomPos": [x,y,z], "colorHex": "#HEX", "beatIndex": number }],
  "steamPlumes": [{ "origin": [x,y,z], "beatIndex": number }],
  "cameras": [{ "beatIndex": number (0..3), "target": [x,y,z], "distance": number, "elevDeg": 10, "azimDeg": number }]
}`;

  const userPrompt = `Topic: ${topic}
4-Beat Script:
${script.beats.map((b) => `Beat ${b.index} (Scene ${b.index + 1}): [add: ${b.so_you_add}] ${b.narration}`).join("\n")}
${criticFeedback ? `\nPrevious attempt feedback (FIX ALL OF THESE):\n${criticFeedback}\n` : ""}
Generate the exact 3D scene plan JSON now.`;

  const res = await client.chat.completions.create({
    model: "gpt-4.1",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.2,
  });

  const usage = res.usage;
  if (rec?.recordCost && stageRunId && usage) {
    const usd = (usage.prompt_tokens || 0) * 0.000002 + (usage.completion_tokens || 0) * 0.000008;
    await rec.recordCost({
      stageRunId,
      provider: "openai",
      model: "gpt-4.1",
      units: usage.total_tokens || 1,
      unit: "tokens",
      estUsd: usd,
      actualUsd: usd,
    });
  }

  const parsed = JSON.parse(res.choices[0]?.message?.content || "{}");
  validateScenePlanNoSubstitution(topic, parsed);
  if (!Array.isArray(parsed.parts) || parsed.parts.length === 0) {
    return buildFallbackScenePlan(topic);
  }
  return normalizeAndEnforceBeatTiming(parsed as BlenderCartoonyScenePlan);
}

/**
 * Enforces the no-substitution rule: throws MissingKitPartError if the planner
 * reported MISSING_KIT_PART or substituted an unrelated part (e.g., cup for toilet bowl).
 */
export function validateScenePlanNoSubstitution(topic: string, parsed: Record<string, any>): void {
  if (parsed?.error === "MISSING_KIT_PART") {
    throw new MissingKitPartError(String(parsed.missingPart || "unknown_part"));
  }
  const parts: Array<{ shape?: string; name?: string }> = Array.isArray(parsed?.parts) ? parsed.parts : [];
  const isToiletTopic = /\b(toilet|siphon|flush|commode|cistern)\b/i.test(topic);
  if (isToiletTopic) {
    const badCup = parts.find((p) => p.shape === "cup" || p.shape === "portafilter");
    if (badCup) {
      throw new MissingKitPartError(
        "toilet_bowl_cutaway",
        `MISSING_KIT_PART: toilet_bowl_cutaway (planner attempted to substitute "${badCup.shape}" for "${badCup.name || topic}")`,
      );
    }
  }
}

/**
 * Deterministically enforces exact beat reveal timing and port-to-port pipe snapping
 * so no pipe or effect ever lags 1 beat behind or sits disconnected.
 */
export function normalizeAndEnforceBeatTiming(plan: BlenderCartoonyScenePlan): BlenderCartoonyScenePlan {
  const partMap = new Map<string, BlenderCartoonyPartSpec>();
  for (const p of plan.parts) {
    partMap.set(p.id, p);
  }

  for (const pipe of plan.pipes) {
    const fromPart = partMap.get(pipe.fromPartId);
    const toPart = partMap.get(pipe.toPartId);
    if (fromPart && toPart) {
      pipe.beatIndex = Math.max(fromPart.beatIndex, toPart.beatIndex);
      if (Array.isArray(pipe.points) && pipe.points.length >= 2) {
        pipe.points[0] = [...fromPart.outlet];
        pipe.points[pipe.points.length - 1] = [...toPart.inlet];
      } else {
        pipe.points = [[...fromPart.outlet], [...toPart.inlet]];
      }
    }
  }

  // Ensure Beat 0 -> Beat 1 intake pipe exists when using tank+impeller or no pipes were supplied
  const tankPart = plan.parts.find((p) => p.shape === "tank") || plan.parts[0];
  const pumpPart = plan.parts.find((p) => p.shape === "impeller") || (plan.pipes.length === 0 ? plan.parts[1] : undefined);
  if (tankPart && pumpPart && tankPart.id !== pumpPart.id && !plan.pipes.some((p) => p.fromPartId === tankPart.id && p.toPartId === pumpPart.id)) {
    plan.pipes.unshift({
      id: `${tankPart.id}_to_${pumpPart.id}`,
      beatIndex: Math.max(tankPart.beatIndex, pumpPart.beatIndex),
      fromPartId: tankPart.id,
      toPartId: pumpPart.id,
      points: [
        [...tankPart.outlet],
        [tankPart.outlet[0], tankPart.outlet[1], pumpPart.inlet[2]],
        [...pumpPart.inlet],
      ],
      radius: 0.07,
      fluidColorHex: "#00B8FF",
      beadCount: 10,
    });
  }

  // Sync heatGlows to boiler beat and pourStreams/steamPlumes to mug/final beat
  const boilerPart = plan.parts.find((p) => p.shape === "coil");
  if (boilerPart && Array.isArray(plan.heatGlows)) {
    for (const hg of plan.heatGlows) {
      hg.beatIndex = boilerPart.beatIndex;
    }
  }
  const cupPart = plan.parts.find((p) => p.shape === "cup");
  const finalBeatIdx = cupPart ? cupPart.beatIndex : 3;
  for (const ps of plan.pourStreams || []) ps.beatIndex = finalBeatIdx;
  for (const sp of plan.steamPlumes || []) sp.beatIndex = finalBeatIdx;

  // Enforce tight close-up camera distances for Beats 1, 2, 3 (~50% of wide) so Vision patches never leave Beats 2-3 stuck at wide
  if (Array.isArray(plan.cameras)) {
    for (const cam of plan.cameras) {
      if (cam.beatIndex === 0) {
        cam.distance = Math.max(9.2, Math.min(11.0, cam.distance || 10.2));
      } else {
        cam.distance = Math.max(4.6, Math.min(5.6, cam.distance || 5.2));
        const beatParts = plan.parts.filter((p) => p.beatIndex === cam.beatIndex);
        if (beatParts.length > 0 && (!cam.target || cam.target.length !== 3)) {
          cam.target = [...beatParts[0].location];
        }
      }
    }
  }

  return plan;
}

function buildFallbackScenePlan(topic: string): BlenderCartoonyScenePlan {
  return {
    topic,
    plinth: { center: [0, 0, -0.75], size: [18.0, 8.0, 1.5], colorHex: "#D8C0A0" },
    housing: { center: [0, 0.25, 2.0], size: [3.8, 1.5, 4.0], shellHex: "#C83E3B", rimHex: "#E2E6EC", interiorHex: "#232B36" },
    parts: [
      {
        id: "reservoir",
        name: "Water Reservoir",
        beatIndex: 0,
        shape: "tank",
        location: [-1.18, 0.1, 2.55],
        size: [0.92, 0.85, 1.65],
        colorHex: "#22C6FF",
        roughness: 0.15,
        alpha: 0.9,
        inlet: [-1.18, 0.05, 3.35],
        outlet: [-1.18, 0.05, 1.72],
        animation: "scale_in",
      },
      {
        id: "pump_impeller",
        name: "Rotary Pump",
        beatIndex: 1,
        shape: "impeller",
        location: [-0.55, 0.05, 1.05],
        size: [0.85, 0.5, 0.85],
        colorHex: "#F59E0B",
        metallic: 0.65,
        inlet: [-0.98, 0.05, 1.05],
        outlet: [-0.12, 0.05, 1.05],
        animation: "spin_rotor",
      },
      {
        id: "heating_boiler",
        name: "Copper Boiler",
        beatIndex: 2,
        shape: "coil",
        location: [0.35, 0.1, 2.35],
        size: [0.95, 0.82, 1.35],
        colorHex: "#B86B35",
        metallic: 0.75,
        inlet: [0.35, 0.05, 1.65],
        outlet: [0.82, 0.05, 2.25],
        animation: "heat_glow",
      },
      {
        id: "portafilter_head",
        name: "Group Head & Portafilter",
        beatIndex: 3,
        shape: "portafilter",
        location: [1.03, -0.35, 1.48],
        size: [0.75, 0.75, 0.55],
        colorHex: "#94A3B8",
        metallic: 0.8,
        inlet: [0.82, -0.1, 1.65],
        outlet: [1.03, -0.35, 1.24],
        animation: "pour_stream",
      },
      {
        id: "espresso_cup",
        name: "Ceramic Mug",
        beatIndex: 3,
        shape: "cup",
        location: [1.03, -0.35, 0.45],
        size: [0.62, 0.62, 0.56],
        colorHex: "#F8FAFC",
        roughness: 0.22,
        inlet: [1.03, -0.35, 0.73],
        outlet: [1.03, -0.35, 0.17],
        animation: "scale_in",
      },
    ],
    pipes: [
      {
        id: "intake_pipe",
        beatIndex: 1,
        fromPartId: "reservoir",
        toPartId: "pump_impeller",
        points: [[-1.18, 0.05, 1.72], [-1.18, 0.05, 1.05], [-0.98, 0.05, 1.05]],
        radius: 0.07,
        fluidColorHex: "#00B8FF",
        beadCount: 10,
      },
      {
        id: "boiler_feed_pipe",
        beatIndex: 2,
        fromPartId: "pump_impeller",
        toPartId: "heating_boiler",
        points: [[-0.12, 0.05, 1.05], [0.35, 0.05, 1.05], [0.35, 0.05, 1.65]],
        radius: 0.07,
        fluidColorHex: "#F97316",
        beadCount: 10,
      },
      {
        id: "extraction_pipe",
        beatIndex: 3,
        fromPartId: "heating_boiler",
        toPartId: "portafilter_head",
        points: [[0.82, 0.05, 2.25], [0.82, -0.02, 1.65], [0.82, -0.1, 1.65]],
        radius: 0.065,
        fluidColorHex: "#EF4444",
        beadCount: 8,
      },
    ],
    heatGlows: [{ location: [0.35, 0.05, 2.35], radius: 0.42, colorHex: "#F97316", beatIndex: 2 }],
    pourStreams: [{ topPos: [1.03, -0.35, 1.24], bottomPos: [1.03, -0.35, 0.65], colorHex: "#4A2511", beatIndex: 3 }],
    steamPlumes: [{ origin: [1.03, -0.35, 0.78], beatIndex: 3 }],
    cameras: [
      { beatIndex: 0, target: [0.0, 0.0, 1.85], distance: 10.2, elevDeg: 10, azimDeg: -4 },
      { beatIndex: 1, target: [-0.75, 0.05, 1.25], distance: 5.4, elevDeg: 10, azimDeg: 6 },
      { beatIndex: 2, target: [0.35, 0.08, 2.15], distance: 5.4, elevDeg: 10, azimDeg: -6 },
      { beatIndex: 3, target: [1.0, -0.3, 0.95], distance: 5.2, elevDeg: 10, azimDeg: 8 },
    ],
  };
}

/**
 * Step 2: Generates runnable Blender Python (scene.py) powered by cartoony_kit.py
 * from the OpenAI-directed 3D Scene Plan.
 */
export async function generateBlenderCartoonyPythonScript(params: {
  plan: BlenderCartoonyScenePlan;
  beatStartFrames: number[];
  beatEndFrames: number[];
  totalFrames: number;
  kitDir: string;
  rec?: Recorder;
  stageRunId?: string;
}): Promise<string> {
  const { plan, beatStartFrames, beatEndFrames, totalFrames, kitDir } = params;
  return buildDeterministicScenePy(plan, beatStartFrames, beatEndFrames, totalFrames, kitDir);
}

export function buildDeterministicScenePy(
  plan: BlenderCartoonyScenePlan,
  beatStartFrames: number[],
  beatEndFrames: number[],
  totalFrames: number,
  kitDir: string,
): string {
  const previewFrames = beatStartFrames.map((sf, i) => Math.round((sf + (beatEndFrames[i] ?? sf + 60)) / 2));
  const camScenes = plan.cameras.map((c, i) => ({
    start_frame: beatStartFrames[c.beatIndex] ?? beatStartFrames[i] ?? 1,
    end_frame: beatEndFrames[c.beatIndex] ?? beatEndFrames[i] ?? totalFrames,
    target: c.target,
    distance: c.distance,
    elev_deg: c.elevDeg ?? 10.0,
    azim_deg: c.azimDeg ?? (i % 2 === 0 ? -8.0 : 8.0),
  }));

  const lines: string[] = [
    `# Auto-generated Pocket Engineer Blender 3D Cutaway Scene`,
    `import sys, os, math, bpy`,
    `sys.path.insert(0, r"${kitDir.replace(/\\/g, "/")}")`,
    `import cartoony_kit as ck`,
    ``,
    `BEAT_STARTS = ${JSON.stringify(beatStartFrames)}`,
    `BEAT_ENDS = ${JSON.stringify(beatEndFrames)}`,
    `TOTAL_FRAMES = ${totalFrames}`,
    `PREVIEW_FRAMES = ${JSON.stringify(previewFrames)}`,
    ``,
    `def build_scene():`,
    `    ck.clear_scene()`,
    `    ck.setup_studio_world_and_lights(total_frames=TOTAL_FRAMES, samples=8, res_x=1080, res_y=1920)`,
    `    ck.add_plinth(center=${JSON.stringify(plan.plinth.center)}, size=${JSON.stringify(plan.plinth.size)}, color_hex=${JSON.stringify(plan.plinth.colorHex)})`,
    `    ck.add_cutaway_housing(center=${JSON.stringify(plan.housing.center)}, size=${JSON.stringify(plan.housing.size)}, shell_hex=${JSON.stringify(plan.housing.shellHex)}, rim_hex=${JSON.stringify(plan.housing.rimHex)}, interior_hex=${JSON.stringify(plan.housing.interiorHex)}, start_frame=1)`,
  ];

  for (const p of plan.parts) {
    const sfExpr = `BEAT_STARTS[${Math.min(p.beatIndex, beatStartFrames.length - 1)}]`;
    const varName = `part_${p.id.replace(/[^a-zA-Z0-9_]/g, "_")}`;
    lines.push(
      `    ${varName} = ck.add_beveled_part(${JSON.stringify(p.id)}, shape=${JSON.stringify(p.shape)}, location=${JSON.stringify(p.location)}, size=${JSON.stringify(p.size)}, color_hex=${JSON.stringify(p.colorHex)}, roughness=${p.roughness ?? 0.45}, metallic=${p.metallic ?? 0.05}, alpha=${p.alpha ?? 1.0}, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES)`,
    );
    if (p.animation === "spin_rotor" && p.shape !== "impeller") {
      lines.push(`    ck.add_rotor_spin(${varName}, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES, deg_per_sec=180.0, axis='Y')`);
    }
  }

  const isWaterFlowTopic = /\b(toilet|siphon|flush|plumbing|water)\b/i.test(plan.topic);
  for (const pipe of plan.pipes) {
    const sfExpr = `BEAT_STARTS[${Math.min(pipe.beatIndex, beatStartFrames.length - 1)}]`;
    if (pipe.style === "water_rush_flow" || isWaterFlowTopic) {
      lines.push(
        `    ck.water_rush_flow(${JSON.stringify(pipe.id)}, points=${JSON.stringify(pipe.points)}, color_hex=${JSON.stringify(pipe.fluidColorHex)}, radius=${pipe.radius ?? 0.07}, count=${pipe.beadCount ?? 10}, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES)`,
      );
    } else {
      lines.push(
        `    ck.add_open_cutaway_pipe(${JSON.stringify(pipe.id)}, ${JSON.stringify(pipe.points)}, radius=${pipe.radius ?? 0.065}, start_frame=${sfExpr})`,
        `    ck.add_flow_beads(${JSON.stringify(pipe.id + "_flow")}, ${JSON.stringify(pipe.points)}, color_hex=${JSON.stringify(pipe.fluidColorHex)}, radius=${(pipe.radius ?? 0.065) * 0.65}, count=${pipe.beadCount ?? 8}, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES)`,
      );
    }
  }

  for (let i = 0; i < (plan.heatGlows || []).length; i++) {
    const hg = plan.heatGlows[i];
    const sfExpr = `BEAT_STARTS[${Math.min(hg.beatIndex, beatStartFrames.length - 1)}]`;
    lines.push(`    ck.add_heat_glow("heat_glow_${i}", ${JSON.stringify(hg.location)}, radius=${hg.radius}, color_hex=${JSON.stringify(hg.colorHex)}, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES)`);
  }

  for (let i = 0; i < (plan.pourStreams || []).length; i++) {
    const ps = plan.pourStreams[i];
    const sfExpr = `BEAT_STARTS[${Math.min(ps.beatIndex, beatStartFrames.length - 1)}]`;
    lines.push(`    ck.add_pour_stream("pour_${i}", ${JSON.stringify(ps.topPos)}, ${JSON.stringify(ps.bottomPos)}, color_hex=${JSON.stringify(ps.colorHex)}, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES)`);
  }

  for (let i = 0; i < (plan.steamPlumes || []).length; i++) {
    const sp = plan.steamPlumes[i];
    const sfExpr = `BEAT_STARTS[${Math.min(sp.beatIndex, beatStartFrames.length - 1)}]`;
    lines.push(`    ck.add_steam_plumes("steam_${i}", ${JSON.stringify(sp.origin)}, count=5, start_frame=${sfExpr}, end_frame=TOTAL_FRAMES)`);
  }

  lines.push(
    `    ck.setup_camera_choreography(${JSON.stringify(camScenes)}, total_frames=TOTAL_FRAMES)`,
    ``,
    `build_scene()`,
    `argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []`,
    `if "--preview" in argv:`,
    `    out_dir = argv[argv.index("--preview") + 1]`,
    `    ck.render_preview_stills(PREVIEW_FRAMES, out_dir, res_x=540, res_y=960, samples=4)`,
    `elif "--frames-prefix" in argv:`,
    `    prefix = argv[argv.index("--frames-prefix") + 1]`,
    `    os.makedirs(os.path.dirname(prefix), exist_ok=True)`,
    `    scene = bpy.context.scene`,
    `    scene.render.image_settings.file_format = 'PNG'`,
    `    scene.render.image_settings.color_mode = 'RGB'`,
    `    scene.render.filepath = os.path.abspath(prefix)`,
  );

  return lines.join("\n");
}

/** Combines 4 preview stills into a labeled 2x2 preview_grid.jpg */
export async function buildPreviewGrid2x2(previewPaths: string[], outGridPath: string): Promise<string> {
  const cellW = 540;
  const cellH = 960;
  const canvas = createCanvas(cellW * 2, cellH * 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#1E293B";
  ctx.fillRect(0, 0, cellW * 2, cellH * 2);

  for (let i = 0; i < Math.min(4, previewPaths.length); i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = col * cellW;
    const y = row * cellH;
    if (fs.existsSync(previewPaths[i])) {
      const img = await loadImage(previewPaths[i]);
      ctx.drawImage(img, x, y, cellW, cellH);
    }
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(x + 16, y + 16, 170, 44);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(`SCENE ${i + 1}`, x + 32, y + 46);
  }

  await mkdir(path.dirname(outGridPath), { recursive: true });
  await writeFile(outGridPath, canvas.toBuffer("image/jpeg", 90));
  return outGridPath;
}

/**
 * Step 3: Closed-Loop Visual Critique & Auto-Fix (up to 2 rounds).
 * Renders 4 quick EEVEE stills -> 2x2 grid -> OpenAI gpt-4.1 Vision critique -> patches scene.py if needed.
 */
export async function renderPreviewAndAutoFixWithVision(params: {
  jobDir: string;
  plan: BlenderCartoonyScenePlan;
  initialScenePy: string;
  rec?: Recorder;
  stageRunId?: string;
  maxRepairRounds?: number;
}): Promise<BlenderCartoonyPreviewResult> {
  const { jobDir, plan, rec, stageRunId } = params;
  const maxRounds = params.maxRepairRounds ?? 2;
  const e = env();
  const bInfo = await detectBlender();
  const previewDir = path.join(jobDir, "preview");
  const scenePyPath = path.join(jobDir, "scene.py");
  const previewGridPath = path.join(jobDir, "preview_grid.jpg");

  let currentPlan = plan;
  let currentPy = params.initialScenePy;
  await mkdir(previewDir, { recursive: true });
  await writeFile(scenePyPath, currentPy, "utf-8");

  const previewPaths = [1, 2, 3, 4].map((n) => path.join(previewDir, `preview_scene${n}.png`));
  let repairRoundsUsed = 0;
  let visionPassed = true;

  for (let round = 0; round <= maxRounds; round++) {
    if (bInfo.available && !e.MOCK_MODE) {
      await execFileAsync(
        bInfo.executablePath,
        ["--background", "--python-exit-code", "1", "--python", scenePyPath, "--", "--preview", previewDir],
        { timeout: 90000 },
      );
    } else {
      for (let i = 0; i < 4; i++) {
        await runFfmpeg([
          "-f", "lavfi",
          "-i", `color=c=0x232B36:s=540x960:d=0.1`,
          "-vframes", "1",
          "-y", previewPaths[i],
        ]);
      }
    }

    await buildPreviewGrid2x2(previewPaths, previewGridPath);

    if (e.MOCK_MODE || (!e.OPENAI_API_KEY && !process.env.OPENAI_API_KEY)) {
      visionPassed = true;
      break;
    }

    const critique = await critiquePreviewGridWithOpenAi({
      previewGridPath,
      topic: currentPlan.topic,
      rec,
      stageRunId,
    });

    if (critique.passed) {
      visionPassed = true;
      await rec?.log?.("info", "illustrator", `[BLENDER VISION QA] Passed on round ${round + 1}`);
      break;
    }

    visionPassed = false;
    await rec?.log?.(
      "warn",
      "illustrator",
      `[BLENDER VISION QA] Round ${round + 1} flagged issues: ${critique.issues.join("; ")}`,
    );

    if (round >= maxRounds) {
      break;
    }

    repairRoundsUsed++;
    currentPlan = await patchScenePlanWithOpenAi({
      currentPlan,
      critique,
      rec,
      stageRunId,
    });
    await writeFile(path.join(jobDir, "blender_scene_plan.json"), JSON.stringify(currentPlan, null, 2), "utf-8");
    const beatStartsMatch = currentPy.match(/^BEAT_STARTS\s*=\s*(\[.*\])/m);
    const beatEndsMatch = currentPy.match(/^BEAT_ENDS\s*=\s*(\[.*\])/m);
    const totalFramesMatch = currentPy.match(/^TOTAL_FRAMES\s*=\s*(\d+)/m);
    const beatStarts = beatStartsMatch ? JSON.parse(beatStartsMatch[1]) : [1, 181, 361, 541];
    const beatEnds = beatEndsMatch ? JSON.parse(beatEndsMatch[1]) : [180, 360, 540, 720];
    const totalFrames = totalFramesMatch ? parseInt(totalFramesMatch[1], 10) : 720;
    const kitDir = path.resolve(process.cwd(), "scripts", "blender").replace(/\\/g, "/");
    currentPy = buildDeterministicScenePy(currentPlan, beatStarts, beatEnds, totalFrames, kitDir);
    await writeFile(scenePyPath, currentPy, "utf-8");
  }

  return {
    scenePlan: plan,
    scenePyPath,
    previewPaths,
    previewGridPath,
    repairRoundsUsed,
    visionPassed,
  };
}

async function critiquePreviewGridWithOpenAi(params: {
  previewGridPath: string;
  topic: string;
  rec?: Recorder;
  stageRunId?: string;
}): Promise<BlenderVisionCritique> {
  const client = createOpenAiClient();
  const b64 = fs.readFileSync(params.previewGridPath).toString("base64");

  const prompt = `You are the Vision QA Critic for **Pocket Engineer** inspecting a 2x2 preview grid (SCENE 1, SCENE 2, SCENE 3, SCENE 4) of a Blender 3D cutaway for: "${params.topic}".
Audit strictly against these 3 criteria:
1. OBJECTS RECOGNIZABLE & CLEAN: Are all 3D parts clearly recognizable, cleanly styled, and free of awkward overlap/clipping?
2. PORT-TO-PORT PIPE CONNECTIVITY: Does every pipe connect cleanly inlet-to-outlet with zero floating or disconnected parts?
3. CAMERA FRAMING: Does each scene's camera frame the newly revealed mechanism cleanly with nothing awkwardly cut off?

Return JSON ONLY:
{
  "passed": boolean,
  "objectsRecognizable": boolean,
  "pipesConnected": boolean,
  "cameraFramingOk": boolean,
  "issues": ["specific issue 1", "..."],
  "patchInstructions": "Concrete coordinate, geometry, or camera target fixes for scene.py"
}`;

  const res = await client.chat.completions.create({
    model: "gpt-4.1",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}`, detail: "high" } },
        ],
      },
    ],
    response_format: { type: "json_object" },
    temperature: 0.1,
  });

  const usage = res.usage;
  if (params.rec?.recordCost && params.stageRunId && usage) {
    const usd = (usage.prompt_tokens || 0) * 0.000002 + (usage.completion_tokens || 0) * 0.000008;
    await params.rec.recordCost({
      stageRunId: params.stageRunId,
      provider: "openai",
      model: "gpt-4.1",
      units: usage.total_tokens || 1,
      unit: "tokens",
      estUsd: usd,
      actualUsd: usd,
    });
  }

  const parsed = JSON.parse(res.choices[0]?.message?.content || "{}");
  return {
    passed: Boolean(parsed.passed ?? (parsed.objectsRecognizable && parsed.pipesConnected && parsed.cameraFramingOk)),
    objectsRecognizable: parsed.objectsRecognizable ?? true,
    pipesConnected: parsed.pipesConnected ?? true,
    cameraFramingOk: parsed.cameraFramingOk ?? true,
    issues: Array.isArray(parsed.issues) ? parsed.issues : [],
    patchInstructions: parsed.patchInstructions || "",
  };
}

async function patchScenePlanWithOpenAi(params: {
  currentPlan: BlenderCartoonyScenePlan;
  critique: BlenderVisionCritique;
  rec?: Recorder;
  stageRunId?: string;
}): Promise<BlenderCartoonyScenePlan> {
  const client = createOpenAiClient();
  const res = await client.chat.completions.create({
    model: "gpt-4.1",
    messages: [
      {
        role: "system",
        content:
          "You are a senior 3D Technical Director for Pocket Engineer. Patch the provided BlenderCartoonyScenePlan JSON to fix ONLY the Vision QA issues (part coordinates, sizes, inlet/outlet ports, pipe points, or camera targets/distances). Return ONLY valid JSON matching the exact same schema.",
      },
      {
        role: "user",
        content: `Vision QA Issues:\n${params.critique.issues.join("\n")}\nPatch Instructions:\n${params.critique.patchInstructions}\n\nCurrent Scene Plan JSON:\n${JSON.stringify(params.currentPlan, null, 2)}`,
      },
    ],
    response_format: { type: "json_object" },
    temperature: 0.15,
  });

  const usage = res.usage;
  if (params.rec?.recordCost && params.stageRunId && usage) {
    const usd = (usage.prompt_tokens || 0) * 0.000002 + (usage.completion_tokens || 0) * 0.000008;
    await params.rec.recordCost({
      stageRunId: params.stageRunId,
      provider: "openai",
      model: "gpt-4.1",
      units: usage.total_tokens || 1,
      unit: "tokens",
      estUsd: usd,
      actualUsd: usd,
    });
  }

  try {
    const parsed = JSON.parse(res.choices[0]?.message?.content || "{}");
    if (Array.isArray(parsed.parts) && parsed.parts.length > 0) {
      return normalizeAndEnforceBeatTiming(parsed as BlenderCartoonyScenePlan);
    }
  } catch {}
  return params.currentPlan;
}

/**
 * Updates BEAT_STARTS, BEAT_ENDS, TOTAL_FRAMES in scene.py to match actual ElevenLabs voiceTakes,
 * then renders the full 1080x1920 @ 30fps animation via headless Blender EEVEE + FFmpeg.
 */
export async function renderFullBlenderCartoonyVideo(params: {
  scenePyPath: string;
  outVideoPath: string;
  beatDurationsSec: number[];
  fps?: number;
}): Promise<{ videoPath: string; renderTimeSec: number; totalFrames: number }> {
  const fps = params.fps ?? 30;
  const beatStartFrames: number[] = [];
  const beatEndFrames: number[] = [];
  let cursor = 1;
  for (const dur of params.beatDurationsSec) {
    const frames = Math.max(15, Math.round(dur * fps));
    beatStartFrames.push(cursor);
    beatEndFrames.push(cursor + frames - 1);
    cursor += frames;
  }
  const totalFrames = Math.max(30, cursor - 1);
  const previewFrames = beatStartFrames.map((sf, i) => Math.round((sf + beatEndFrames[i]) / 2));

  console.log(`[blender-cartoony] BEAT_STARTS=${JSON.stringify(beatStartFrames)} BEAT_ENDS=${JSON.stringify(beatEndFrames)} TOTAL_FRAMES=${totalFrames}`);
  let code = fs.readFileSync(params.scenePyPath, "utf-8");
  code = code
    .replace(/^BEAT_STARTS\s*=.*$/m, `BEAT_STARTS = ${JSON.stringify(beatStartFrames)}`)
    .replace(/^BEAT_ENDS\s*=.*$/m, `BEAT_ENDS = ${JSON.stringify(beatEndFrames)}`)
    .replace(/^TOTAL_FRAMES\s*=.*$/m, `TOTAL_FRAMES = ${totalFrames}`)
    .replace(/^PREVIEW_FRAMES\s*=.*$/m, `PREVIEW_FRAMES = ${JSON.stringify(previewFrames)}`);
  await writeFile(params.scenePyPath, code, "utf-8");

  const e = env();
  const bInfo = await detectBlender();
  if (e.MOCK_MODE || !bInfo.available) {
    const durSec = totalFrames / fps;
    await mkdir(path.dirname(params.outVideoPath), { recursive: true });
    await runFfmpeg([
      "-f", "lavfi",
      "-i", `color=c=0x232B36:s=1080x1920:r=${fps}:d=${durSec.toFixed(2)}`,
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-y", params.outVideoPath,
    ]);
    return { videoPath: params.outVideoPath, renderTimeSec: 0.1, totalFrames };
  }

  const framesDir = path.join(path.dirname(params.outVideoPath), "blender_frames");
  await mkdir(framesDir, { recursive: true });
  const framePrefix = path.join(framesDir, "frame_").replace(/\\/g, "/");

  const tStart = Date.now();
  await execFileAsync(
    bInfo.executablePath,
    ["--background", "--python-exit-code", "1", "--python", params.scenePyPath, "--render-anim", "--", "--frames-prefix", framePrefix],
    { timeout: 600000, maxBuffer: 10 * 1024 * 1024 },
  );
  const framePattern = path.join(framesDir, "frame_%04d.png");
  await runFfmpeg([
    "-framerate", String(fps),
    "-i", framePattern,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "18",
    "-pix_fmt", "yuv420p",
    "-y", params.outVideoPath,
  ]);

  const renderTimeSec = (Date.now() - tStart) / 1000;
  return { videoPath: params.outVideoPath, renderTimeSec, totalFrames };
}

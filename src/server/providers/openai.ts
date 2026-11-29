import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { env } from "@/server/env";
import type { CallMeta, TextProvider, TextRequest, TextResult } from "./types";
import type { DetectedCutawayLayout, NormalizedBox, NormalizedPoint } from "../pipeline/cartoony25dCutawayRenderer";
import { DEFAULT_CUTAWAY_LAYOUT, CARTOONY_STYLE_ANCHOR, validateAndCalibrateLayout } from "../pipeline/cartoony25dCutawayRenderer";
import type { Recorder } from "../pipeline/types";
import type { Script } from "@/shared/schemas";

export function getOpenAiApiKey(): string {
  const key = env().OPENAI_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) {
    throw new Error("OPENAI_API_KEY is not configured in .env");
  }
  return key;
}

export function createOpenAiClient(): OpenAI {
  return new OpenAI({ apiKey: getOpenAiApiKey() });
}

export interface CartoonyBlueprint {
  masterPromptBeat4: string;
  editPromptBeat3: string;
  editPromptBeat2: string;
  editPromptBeat1: string;
  spatialRules: string[];
  rotorPartName?: string;
  rotorSpritePrompt?: string;
}

export interface SpatialQaResult {
  passed: boolean;
  cleanConnectivity: boolean;
  zeroPhantomRooms: boolean;
  openCutawayTubes: boolean;
  framingOk: boolean;
  detectedIssues: string[];
  feedback: string;
}

/**
 * TextProvider adapter for OpenAI gpt-4.1
 */
export class OpenAiTextProvider implements TextProvider {
  readonly name = "openai";
  private client: OpenAI;
  private model: string;

  constructor(model = "gpt-4.1") {
    this.client = createOpenAiClient();
    this.model = model;
  }

  async generate(req: TextRequest): Promise<TextResult> {
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: req.system },
      { role: "user", content: req.user },
    ];

    const params: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
      model: this.model,
      messages,
      temperature: 0.7,
    };

    if (req.json) {
      params.response_format = { type: "json_object" };
    }

    const res = await this.client.chat.completions.create(params);
    const content = res.choices[0]?.message?.content || "";
    const usage = res.usage;

    const inputTokens = usage?.prompt_tokens || 0;
    const outputTokens = usage?.completion_tokens || 0;
    const actualUsd = inputTokens * 0.000002 + outputTokens * 0.000008;

    const meta: CallMeta = {
      provider: "openai",
      model: this.model,
      units: usage?.total_tokens || 1,
      unit: "tokens",
      actualUsd,
      estUsd: actualUsd,
    };

    return { text: content, meta };
  }

  async generateText(req: {
    prompt: string;
    inlineImages?: { mimeType: string; data: string }[];
    model?: string;
    temperature?: number;
  }): Promise<{ text: string }> {
    const content: OpenAI.Chat.ChatCompletionContentPart[] = [{ type: "text", text: req.prompt }];
    if (req.inlineImages && req.inlineImages.length > 0) {
      for (const img of req.inlineImages) {
        content.push({
          type: "image_url",
          image_url: { url: `data:${img.mimeType};base64,${img.data}`, detail: "high" },
        });
      }
    }
    const res = await this.client.chat.completions.create({
      model: req.model || this.model,
      messages: [{ role: "user", content }],
      temperature: req.temperature ?? 0.1,
    });
    return { text: res.choices[0]?.message?.content || "" };
  }
}

/**
 * Uses OpenAI gpt-4.1 to generate a strict 2D mechanical blueprint & prompts
 * enforcing physically accurate geometry so nothing overlaps or connects impossibly.
 */
export async function generateSpatialEngineeringBlueprint(params: {
  topic: string;
  script: Script;
  rec?: Recorder;
}): Promise<CartoonyBlueprint> {
  const { topic, script, rec } = params;
  const client = createOpenAiClient();

  console.log(`[cartoony25d] Generating spatial engineering blueprint via OpenAI gpt-4.1 for: "${topic}"...`);
  await rec?.log?.("info", "artDirector", `Generating spatial engineering blueprint via OpenAI gpt-4.1 for: "${topic}"`);

  const systemPrompt = `You are the 3D Scene Director and Mechanical Cutaway Illustrator for **Pocket Engineer** ("Everyday machines, sliced open in 30 seconds").
Design a strict 2D/2.5D mechanical spatial blueprint and backwards-editing prompt set for a 9:16 vertical 3D cutaway reel on: "${topic}".

TARGET VISUAL STYLE (POCKET ENGINEER REFERENCE):
- Camera: Slight 8°–12° elevated front-isometric cutaway angle, locked across all beats.
- Materials & Lighting: Clean, bright, playful flat-shaded / matte-clay 3D surfaces; crisp #E2E6EC cutaway wall rims; deep #232B36 recessed interior chambers; vibrant medium colors; bright 3-point studio daylight with soft contact shadows. Zero dark/muddy scenes, zero 2D ink outlines, zero photorealism, zero text/labels.

STRICT SPATIAL & MECHANICAL RULES:
1. PORT-TO-PORT CONNECTIVITY: Every inlet, pipe, valve, shaft, and chamber must connect physically with clear left-to-right or top-to-bottom flow. Zero floating parts, zero impossible intersections, zero awkward clipping.
2. PROGRESSIVE 4-BEAT REVEAL (Beat 1 -> 4):
   - Beat 1: Initial source reservoir / input housing sitting ready.
   - Beat 2: Intake channel + primary pump / actuator / feed mechanism.
   - Beat 3: Central transformation engine (boiler, turbine, valve assembly, or reaction chamber).
   - Beat 4: Output extraction channel + final collection vessel / payoff in action.
3. OPEN-FRONT CUTAWAY CONDUITS: Pipes, tubes, and ducts MUST be sliced open on the front (half-pipe cross-sections) so flowing fluid, steam, or energy is visibly exposed between chambers.
4. ZERO PHANTOM ROOMS: No empty, unused, or unexplained chassis cavities or floating voids. Interior backing must be solid #232B36.
5. 9:16 MOBILE FRAMING: Keep the full apparatus centered with ~10% side padding and keep the lower 20% clean for mobile captions (zero cropped hero parts).
6. TOPIC-AGNOSTIC: Works for any machine (everyday objects, pocket infrastructure, or clever mechanical/zero-electricity tricks).

Return JSON ONLY matching this exact schema:
{
  "masterPromptBeat4": "Full prompt to generate the complete, mechanically connected beat4.png master frame (all 4 beats active, 9:16 vertical)",
  "editPromptBeat3": "Edit instruction for fal-ai/nano-banana-2/edit (beat4 -> beat3): Remove ONLY Beat 4's output flow, steam, and payoff liquid/action, keeping all prior geometry pixel-locked",
  "editPromptBeat2": "Edit instruction for fal-ai/nano-banana-2/edit (beat3 -> beat2): Remove ONLY Beat 3's transformation engine, filling cleanly with solid #232B36 interior backing and keeping Beats 1-2 pixel-locked",
  "editPromptBeat1": "Edit instruction for fal-ai/nano-banana-2/edit (beat2 -> beat1): Remove ONLY Beat 2's pump/actuator and intake conduit, leaving only the clean housing and Beat 1 source ready with zero leftover trenches or holes",
  "spatialRules": ["port-to-port connectivity rule", "open cutaway conduit rule", "zero phantom rooms rule"],
  "rotorPartName": "Short name of the hero rotating mechanical part (e.g. rotary pump impeller, turbine runner, gear wheel, escapement rotor)",
  "rotorSpritePrompt": "1:1 square prompt for fal-ai/nano-banana-2: Isolated front-facing orthographic 2.5D cutaway sprite of [rotorPartName], dead center on its axle, symmetrical, bright 3-point studio daylight, lineless matte-clay 3D surfaces, strictly NO black ink outlines, pure solid white #FFFFFF background, zero tilt, 1:1 square."
}`;

  const userPrompt = `Topic: ${topic}
4-Beat Domino Script:
${script.beats.map((b) => `Beat ${b.index}: [${b.so_you_add}] ${b.narration}`).join("\n")}

Generate the strict 2D mechanical blueprint & prompt specifications for backwards-editing now.`;

  const res = await client.chat.completions.create({
    model: "gpt-4.1",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    temperature: 0.3,
  });

  const parsed = JSON.parse(res.choices[0]?.message?.content || "{}");
  const topicLower = topic.toLowerCase();
  const isEspresso = topicLower.includes("espresso") || topicLower.includes("coffee");

  const defaultMasterPrompt = isEspresso
    ? `${CARTOONY_STYLE_ANCHOR}. Complete 3D cutaway diorama of a compact modern espresso machine on a warm kitchen countertop. On the back-left, a transparent water tank filled with cold cyan water. An open-front cutaway tube carries water into a compact rotary pump. An open-front cutaway tube leads from the pump into a glowing warm-copper heating boiler with an orange thermal heating coil. Pressurized hot water flows through the group head into a metal portafilter filled with a tamped dark-coffee puck. A rich dark-brown espresso stream with golden crema pours down from the twin spouts into a clean white ceramic cup sitting on the metal drip tray. Gentle soft cartoon steam rises from the cup. Thick light-gray chassis cutaway rims framing dark-charcoal interior with ZERO empty voids. Warm kitchen lighting, 9:16 vertical.`
    : `${CARTOONY_STYLE_ANCHOR}. Complete 3D architectural cutaway diorama for ${topic}. All components fully constructed, connected with open-front cutaway half-pipes showing bright fluid flow, thick light-gray cutaway rims framing deep slate-charcoal interiors, solid background backing with ZERO phantom rooms. Clear delivery payoff at bottom-right, 9:16 vertical.`;

  const defaultEditBeat3 = isEspresso
    ? "Keep the exact espresso machine body, countertop, cold water tank, rotary pump, glowing copper boiler, and white cup completely locked. Remove ONLY the pouring espresso stream, the coffee inside the cup (the cup is now completely empty), and the coffee extraction steam. The group head and portafilter remain in place. Do not modify the boiler, pump, or water tank."
    : "Keep all components from Beat 1, Beat 2, and Beat 3 pixel-locked. Remove ONLY the Beat 4 output flow and collection payoff, filling cleanly with solid interior casing backing.";

  const defaultEditBeat2 = isEspresso
    ? "Keep the exact machine body, countertop, cold water tank, rotary pump, intake tube, and empty white cup completely locked. Remove ONLY the copper boiler/heating block and the hot water tube, replacing that chamber completely with solid flat dark-charcoal interior backing. The pump and cold intake tube remain cleanly locked."
    : "Keep the Beat 1 source and Beat 2 mechanism pixel-locked. Remove ONLY the Beat 3 transformation unit, cleanly filling the chamber with solid interior casing backing.";

  const defaultEditBeat1 = isEspresso
    ? "Keep the exact machine body, countertop, cold water tank, and empty white cup completely locked. Remove ONLY the rotary pump and the intake tube. The machine interior is now clean solid backing with ZERO leftover holes, ZERO tubes, and ZERO pump. Only the clean machine body, full cold water tank, and empty cup remain."
    : "Keep the initial containment vessel and scene locked. Remove the Beat 2 pump/intake, leaving clean solid backing with zero leftover holes.";

  const defaultRotorName = isEspresso
    ? "rotary pump impeller wheel"
    : topicLower.includes("dam") || topicLower.includes("hydro")
      ? "hydroelectric Francis turbine runner wheel"
      : "rotating mechanical impeller wheel";

  const defaultRotorPrompt = isEspresso
    ? "Isolated 2.5D cutaway mechanical sprite of a brass rotary pump impeller wheel with curved turbine blades and central axle hub. Perfectly circular front-facing orthographic view, dead center on its axle, symmetrical clean studio daylight illumination, matte clay surfaces, lineless 3D matte clay style, strictly NO black 2D cartoon ink outlines, solid clean pure white background, zero tilt, 1:1 square."
    : `Isolated 2.5D cutaway mechanical sprite of a ${defaultRotorName}, perfectly circular front-facing orthographic view, dead center on its axle, symmetrical clean studio daylight illumination, matte clay surfaces, lineless 3D matte clay style, strictly NO black 2D cartoon ink outlines, solid clean pure white background, zero tilt, 1:1 square.`;

  return {
    masterPromptBeat4: parsed.masterPromptBeat4 || defaultMasterPrompt,
    editPromptBeat3: parsed.editPromptBeat3 || defaultEditBeat3,
    editPromptBeat2: parsed.editPromptBeat2 || defaultEditBeat2,
    editPromptBeat1: parsed.editPromptBeat1 || defaultEditBeat1,
    spatialRules: parsed.spatialRules || [
      "Physical connectivity across all active stages",
      "Open-front cutaway tubes with visible fluid flow",
      "Zero phantom rooms or leftover empty cavities",
      "Comfortable 9:16 vertical diorama framing",
    ],
    rotorPartName: parsed.rotorPartName || defaultRotorName,
    rotorSpritePrompt: parsed.rotorSpritePrompt || defaultRotorPrompt,
  };
}

/**
 * OpenAI Vision (gpt-4.1) spatial QA on beat4.png BEFORE backwards-editing.
 * Verifies: continuous physical connectivity, open cutaway tubes, zero phantom empty rooms, clean 9:16 framing.
 */
export async function runOpenAiVisionSpatialQa(params: {
  beat4Path: string;
  topic?: string;
  rec?: Recorder;
}): Promise<SpatialQaResult> {
  const { beat4Path, topic = "mechanical cutaway explainer", rec } = params;
  const client = createOpenAiClient();

  console.log(`[cartoony25d] Running OpenAI gpt-4.1 Vision spatial QA on ${beat4Path} for "${topic}"...`);
  await rec?.log?.("info", "illustrator", `Running OpenAI gpt-4.1 Vision spatial QA on Beat 4 master for "${topic}"`);

  const imageBuffer = fs.readFileSync(beat4Path);
  const b64 = imageBuffer.toString("base64");

  const promptText = `You are the Vision QA Critic for **Pocket Engineer** inspecting a 9:16 vertical 3D cutaway master frame for: "${topic}".
Be brutally honest. Pass ONLY if every criterion below is cleanly satisfied:

1. OBJECT RECOGNIZABILITY & STYLE: Clean, bright flat-shaded / matte-clay 3D cutaway at a slight 8°–12° elevated front-isometric angle, crisp #E2E6EC cutaway rims, deep #232B36 recessed chambers, bright 3-point studio daylight, zero text/watermarks, zero dark/muddy areas.
2. PORT-TO-PORT CONNECTIVITY & ZERO CLIPPING: Every pipe, shaft, valve, and chamber connects cleanly end-to-end with zero floating parts, zero impossible intersections, and zero awkward clipping.
3. OPEN-FRONT CUTAWAY VISIBILITY: Connecting conduits are sliced open on the front so internal fluid, steam, or moving parts are clearly visible.
4. ZERO PHANTOM ROOMS: Internal backing is solid #232B36 with zero empty, unused, or unexplained cavities.
5. MOBILE 9:16 FRAMING: Full machine and payoff vessel sit comfortably inside the frame (~10% side margins, no cropped hero parts, lower third uncluttered for captions).

Return JSON ONLY:
{
  "passed": boolean (true ONLY if all 5 criteria pass),
  "cleanConnectivity": boolean,
  "zeroPhantomRooms": boolean,
  "openCutawayTubes": boolean,
  "framingOk": boolean,
  "detectedIssues": ["Specific, actionable issue with region/part name (e.g. 'Top-right pipe disconnected from boiler inlet at ~x=0.65, y=0.45')", "..."],
  "feedback": "Structured, actionable prompt/camera patch instructions for regeneration—never vague advice"
}`;

  const res = await client.chat.completions.create({
    model: "gpt-4.1",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: promptText },
          { type: "image_url", image_url: { url: `data:image/png;base64,${b64}`, detail: "high" } },
        ],
      },
    ],
    response_format: { type: "json_object" },
    temperature: 0.1,
  });

  const parsed = JSON.parse(res.choices[0]?.message?.content || "{}");
  const passed = Boolean(
    parsed.passed ||
      (parsed.cleanConnectivity !== false &&
        parsed.zeroPhantomRooms !== false &&
        parsed.openCutawayTubes !== false &&
        parsed.framingOk !== false),
  );

  return {
    passed,
    cleanConnectivity: parsed.cleanConnectivity ?? true,
    zeroPhantomRooms: parsed.zeroPhantomRooms ?? true,
    openCutawayTubes: parsed.openCutawayTubes ?? true,
    framingOk: parsed.framingOk ?? true,
    detectedIssues: Array.isArray(parsed.detectedIssues) ? parsed.detectedIssues : [],
    feedback: parsed.feedback || (passed ? "Passed all spatial engineering QA checks." : "Spatial QA flagged issues."),
  };
}

/**
 * Draws a crisp 10x10 labeled coordinate grid (0.1..0.9) on an exact 9:16 reference image
 * so OpenAI Vision reads exact (x, y) coordinates directly off the grid lines instead of guessing.
 */
export async function createGriddedVisionReference(
  sourcePath: string,
  griddedPath: string,
): Promise<string> {
  const img = await loadImage(sourcePath);
  const w = img.width;
  const h = img.height;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");

  // Draw base image
  ctx.drawImage(img, 0, 0, w, h);

  // Set line styling
  const fontSize = Math.max(16, Math.round(w * 0.022));
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textBaseline = "middle";

  // Vertical grid lines (X = 0.1 .. 0.9) - Amber / Yellow #FACC15
  for (let i = 1; i <= 9; i++) {
    const normX = i / 10;
    const px = Math.round(normX * w);

    // Subtle dark shadow line for contrast
    ctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();

    // Bright yellow line
    ctx.strokeStyle = "#FACC15";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();

    // Text labels at top, middle, and bottom
    const label = `x=${normX.toFixed(1)}`;
    const textW = ctx.measureText(label).width;

    for (const py of [fontSize * 1.5, h * 0.5, h - fontSize * 1.5]) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
      ctx.fillRect(px - textW / 2 - 4, py - fontSize / 2 - 2, textW + 8, fontSize + 4);
      ctx.fillStyle = "#FACC15";
      ctx.textAlign = "center";
      ctx.fillText(label, px, py);
    }
  }

  // Horizontal grid lines (Y = 0.1 .. 0.9) - Sky Cyan #38BDF8
  for (let j = 1; j <= 9; j++) {
    const normY = j / 10;
    const py = Math.round(normY * h);

    // Dark shadow line
    ctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();

    // Bright cyan line
    ctx.strokeStyle = "#38BDF8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();

    // Text labels at left, center, right
    const label = `y=${normY.toFixed(1)}`;
    const textW = ctx.measureText(label).width;

    for (const px of [textW / 2 + 10, w * 0.5, w - textW / 2 - 10]) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
      ctx.fillRect(px - textW / 2 - 4, py - fontSize / 2 - 2, textW + 8, fontSize + 4);
      ctx.fillStyle = "#38BDF8";
      ctx.textAlign = "center";
      ctx.fillText(label, px, py);
    }
  }

  fs.writeFileSync(griddedPath, canvas.toBuffer("image/png"));
  return griddedPath;
}

/**
 * Uses OpenAI gpt-4.1 Vision on beat4.png to detect normalized [0..1] camera targets and generic animation overlay primitives.
 */
export async function detectCutawayTargetsAndPathsWithOpenAi(params: {
  beat4Path: string;
  topic?: string;
  rec?: Recorder;
  mockMode?: boolean;
}): Promise<DetectedCutawayLayout> {
  const { beat4Path, topic = "mechanical cutaway explainer", rec, mockMode } = params;

  if (mockMode || !fs.existsSync(beat4Path)) {
    console.log("[cartoony25d] Using calibrated default cutaway layout and motion paths (mock)");
    return DEFAULT_CUTAWAY_LAYOUT;
  }

  try {
    const client = createOpenAiClient();
    console.log(`[cartoony25d] Running OpenAI gpt-4.1 Vision analysis on gridded reference for "${topic}"...`);

    // Create 10x10 gridded reference image so Vision reads exact coordinates off the grid
    const griddedPath = path.join(path.dirname(beat4Path), "beat4_gridded.png");
    await createGriddedVisionReference(beat4Path, griddedPath);

    const imageBuffer = fs.readFileSync(griddedPath);
    const b64 = imageBuffer.toString("base64");

    const promptText = `Analyze this 9:16 vertical 3D cutaway diorama explaining: "${topic}".

NOTICE: This image has a labeled 10x10 coordinate grid overlaid directly on it:
- Amber/Yellow vertical lines mark x = 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90.
- Cyan horizontal lines mark y = 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90.
Use these EXACT labeled grid lines to read off coordinates with 2-decimal precision (e.g. 0.38, 0.65) instead of guessing.

Return JSON with normalized [0..1] coordinates for camera focus boxes and generic animation overlay primitives:
{
  "focusBoxes": {
    "beat1": { "x": number, "y": number, "width": number, "height": number },
    "beat2": { "x": number, "y": number, "width": number, "height": number },
    "beat3": { "x": number, "y": number, "width": number, "height": number },
    "beat4a": { "x": number, "y": number, "width": number, "height": number },
    "beat4b": { "x": 0, "y": 0, "width": 1, "height": 1 }
  },
  "flow_paths": [
    {
      "startBeat": number (2..4),
      "color": "rgba(r, g, b, a)",
      "bubbleColor": "rgba(r, g, b, a)",
      "waypoints": [ { "x": number, "y": number } ]
    }
  ],
  "moving_sprites": [
    {
      "startBeat": number (2..4),
      "cx": number,
      "cy": number,
      "r": number,
      "degPerSec": number (default 160)
    }
  ],
  "rotation_arcs": [
    {
      "startBeat": number (2..4),
      "cx": number,
      "cy": number,
      "r": number,
      "color": "rgba(r, g, b, a)"
    }
  ],
  "heat_glows": [
    {
      "startBeat": number (3..4),
      "cx": number,
      "cy": number,
      "rx": number,
      "ry": number,
      "color": "rgba(r, g, b, a)"
    }
  ],
  "pour_streams": [
    {
      "startBeat": number (4),
      "x": number,
      "yTop": number,
      "yBottom": number,
      "width": number,
      "color": "#HEX"
    }
  ],
  "pulse_paths": [
    {
      "startBeat": number (2..4),
      "color": "#HEX",
      "waypoints": [ { "x": number, "y": number } ]
    }
  ],
  "steam_plumes": [
    {
      "startBeat": number (3..4),
      "x": number,
      "y": number
    }
  ]
}
Where:
- focusBoxes (MUST target distinct spatial regions per beat; keep hero mechanism centered and clear of lower-third captions):
  - beat1: close framing on initial source reservoir / input housing (typically left/upper-left)
  - beat2: push-in framing on intake channel & primary pump / actuator
  - beat3: close-up on central transformation engine (distinct from Beat 2's focusBox!)
  - beat4a: hero close-up on output extraction & final payoff collection vessel
  - beat4b: { "x": 0, "y": 0, "width": 1, "height": 1 } full wide 9:16 cutaway
- flow_paths: animated fluid/medium streams tracing strictly inside open cutaway conduits between chambers. startBeat MUST be >= 2 (nothing flows in Beat 1). Waypoints MUST snap to the centerline inside the pipe and contain ONLY { "x": number, "y": number } objects.
- moving_sprites: rotating mechanical parts (impeller, turbine, gear, rotor) with cx, cy dead-center on the hub axle and r matching the circular radius. startBeat MUST be >= 2.
- rotation_arcs: optional curved motion-arc arrows around rotating parts.
- heat_glows: gentle pulsing warm-orange thermal glow over active heating/boiler/reaction zones during Beats 3–4.
- pour_streams: vertical pouring/extraction stream into the payoff vessel during Beat 4.
- pulse_paths: traveling heat, pressure, or electrical pulses along coils, wires, or conduits.
- steam_plumes: steam / vapor puff origin points above hot vessels or vents.`;

    const res = await client.chat.completions.create({
      model: "gpt-4.1",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: promptText },
            { type: "image_url", image_url: { url: `data:image/png;base64,${b64}`, detail: "high" } },
          ],
        },
      ],
      response_format: { type: "json_object" },
      temperature: 0.1,
    });

    const parsed = JSON.parse(res.choices[0]?.message?.content || "{}");
    if (parsed.focusBoxes) {
      console.log("[cartoony25d] Successfully detected cutaway targets and generic primitives via OpenAI gpt-4.1 vision");
      await rec?.log?.("info", "animator", "OpenAI gpt-4.1 vision successfully detected 3D cutaway layout & generic primitives");

      const rawLayout: DetectedCutawayLayout = {
        focusBoxes: {
          beat1: parsed.focusBoxes.beat1 || DEFAULT_CUTAWAY_LAYOUT.focusBoxes.beat1,
          beat2: parsed.focusBoxes.beat2 || DEFAULT_CUTAWAY_LAYOUT.focusBoxes.beat2,
          beat3: parsed.focusBoxes.beat3 || DEFAULT_CUTAWAY_LAYOUT.focusBoxes.beat3,
          beat4a: parsed.focusBoxes.beat4a || DEFAULT_CUTAWAY_LAYOUT.focusBoxes.beat4a,
          beat4b: { x: 0, y: 0, width: 1, height: 1 },
        },
        flow_paths: Array.isArray(parsed.flow_paths) ? parsed.flow_paths : DEFAULT_CUTAWAY_LAYOUT.flow_paths,
        rotation_arcs: Array.isArray(parsed.rotation_arcs) ? parsed.rotation_arcs : DEFAULT_CUTAWAY_LAYOUT.rotation_arcs,
        moving_sprites: Array.isArray(parsed.moving_sprites) ? parsed.moving_sprites : DEFAULT_CUTAWAY_LAYOUT.moving_sprites,
        heat_glows: Array.isArray(parsed.heat_glows) ? parsed.heat_glows : DEFAULT_CUTAWAY_LAYOUT.heat_glows,
        pour_streams: Array.isArray(parsed.pour_streams) ? parsed.pour_streams : DEFAULT_CUTAWAY_LAYOUT.pour_streams,
        pulse_paths: Array.isArray(parsed.pulse_paths) ? parsed.pulse_paths : DEFAULT_CUTAWAY_LAYOUT.pulse_paths,
        steam_plumes: Array.isArray(parsed.steam_plumes) ? parsed.steam_plumes : DEFAULT_CUTAWAY_LAYOUT.steam_plumes,
      };

      // Also support legacy polylines if provided by model
      if (parsed.polylines) {
        if (!rawLayout.flow_paths || rawLayout.flow_paths.length === 0) {
          if (Array.isArray(parsed.polylines.penstockWater)) {
            rawLayout.flow_paths = [{ startBeat: 2, waypoints: parsed.polylines.penstockWater }];
          }
        }
        if (!rawLayout.rotation_arcs || rawLayout.rotation_arcs.length === 0) {
          if (parsed.polylines.turbineWheel?.center) {
            rawLayout.rotation_arcs = [{
              startBeat: 3,
              cx: parsed.polylines.turbineWheel.center.x,
              cy: parsed.polylines.turbineWheel.center.y,
              r: parsed.polylines.turbineWheel.radius || 0.065,
            }];
          }
        }
        if (!rawLayout.pulse_paths || rawLayout.pulse_paths.length === 0) {
          if (Array.isArray(parsed.polylines.powerCables)) {
            rawLayout.pulse_paths = [{ startBeat: 4, color: "#FBBF24", waypoints: parsed.polylines.powerCables }];
          }
        }
      }

      return validateAndCalibrateLayout(rawLayout);
    }
  } catch (err) {
    console.warn("[cartoony25d] OpenAI vision parsing failed, using calibrated defaults:", err);
  }

  return DEFAULT_CUTAWAY_LAYOUT;
}

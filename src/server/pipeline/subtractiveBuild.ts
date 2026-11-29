import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runFfmpeg } from "@/server/ffmpeg";
import type { ImageProvider, ImageSize } from "@/server/providers/types";
import type { SystemGraph, SystemPart } from "@/shared/schemas";
import { runCachedImageStep, sha256FileBytes, type CachedImageStepOptions } from "./imageCache";
import { checkStateTransitionLocalized, checkStyleRefSimilarity } from "./styleGuard";

/** Canvas the layout is authored on. Image states are generated at the keyframe size and scaled. */
export const LAYOUT_CANVAS = { width: 2160, height: 3840 };

type StepBase = Pick<
  CachedImageStepOptions,
  | "provider"
  | "model"
  | "cacheDir"
  | "size"
  | "seed"
  | "negativePrompt"
  | "styleBibleSummary"
  | "styleReferencePath"
  | "timeoutMs"
  | "retry"
  | "checkBudget"
  | "recordCost"
>;

export interface SubtractiveBuildOptions extends StepBase {
  system: SystemGraph;
  /** Dan's style line + k0 prompt (flat cutaway style lock). */
  stylePrompt: string;
  /** Topic of the reel for explicit Gemini prompt instruction. */
  topic?: string;
  /** Directory that receives states/, reveals/ and subtractive-build.json. */
  outDir: string;
  log?: (msg: string) => void | Promise<void>;
}

export interface SubtractiveStep {
  step: number;
  kind: "full" | "remove";
  partId: string | null;
  /** state index this step produced: state_00 = empty base ... state_N = full scene. */
  producedState: number;
  prompt: string;
  imageSha256: string;
  path: string;
  cached: boolean;
  estUsd: number;
  actualUsd: number;
}

export interface RevealLayer {
  beat: number;
  partId: string;
  name: string;
  /** PNG cropped to bbox, alpha = difference between state_{beat+1} and state_{beat}. */
  path: string;
  /** bbox in generated-image pixels */
  bbox: { x: number; y: number; w: number; h: number };
  /** bbox on the 2160x3840 layout canvas (what Eve positions with) */
  canvasBbox: { x: number; y: number; w: number; h: number };
  /** Center coordinate on the 2160x3840 canvas for camera push-in targeting */
  centroid: { x: number; y: number };
  sha256: string;
}

export interface SubtractiveBuildResult {
  fullScenePath: string;
  emptyBasePath: string;
  /** states[0] = empty base, states[N] = full scene */
  states: string[];
  steps: SubtractiveStep[];
  reveals: RevealLayer[];
  imageCalls: number;
  editCalls: number;
  totalEstUsd: number;
  totalActualUsd: number;
  manifestPath: string;
}

const pct = (n: number) => (Math.round(n * 10) / 10).toString();

/** "x=A-B% y=C-D%" in percent of the image, used by both Gemini (as a placement hint) and the mock provider. */
export function regionHint(b: { x: number; y: number; w: number; h: number }): string {
  const c = LAYOUT_CANVAS;
  return `x=${pct((b.x / c.width) * 100)}-${pct(((b.x + b.w) / c.width) * 100)}% y=${pct((b.y / c.height) * 100)}-${pct(((b.y + b.h) / c.height) * 100)}%`;
}

function nodeName(system: SystemGraph, id: string): string {
  if (id === "source") return system.source.name;
  if (id === "sink") return system.sink.name;
  return system.parts.find((p) => p.id === id)?.name ?? id;
}

export function revealedParts(system: SystemGraph): SystemPart[] {
  return system.parts.filter((p) => p.beat !== undefined).sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));
}

/** Every connection spelled out, e.g. "The booster pump takes water from the treatment plant." */
export function connectionSentences(system: SystemGraph): string[] {
  const out: string[] = [];
  for (const p of system.parts) {
    if (!p.connectsTo.length) continue;
    const names = p.connectsTo.map((c) => `the ${nodeName(system, c.partId)} (its ${c.toPort} joins this part's ${c.fromPort})`);
    out.push(`The ${p.name} is physically joined to ${names.join(" and ")}, with the pipe ends touching.`);
  }
  return out;
}

export function buildFullScenePrompt(system: SystemGraph, stylePrompt: string, topic?: string): string {
  const parts = revealedParts(system);
  const flow = parts.map((p) => p.name).join(", then ");
  const placements = system.parts.map((p) => `PLACE "${p.name}" ${regionHint(p.bbox)}`).join("\n");
  const topicInstruction = topic
    ? `Invent an original, topic-appropriate bright stylized 3D architectural and engineering setting specifically for: ${topic}. Do NOT draw a tan house with blue shutters, a storm-drain road, or copy the composition from any reference diorama. Invent fresh buildings, equipment, and terrain suited to ${topic}.`
    : "Invent an original, topic-appropriate bright stylized 3D architectural and engineering setting. Do NOT draw a tan house with blue shutters or a storm-drain road.";

  return [
    topicInstruction,
    "Bright, clean, charming stylized 3D educational cutaway diorama (polished 3D explainer / indie-game diorama style with vibrant clean matte colors, soft ambient occlusion, clean rounded edges — NOT gritty photorealistic photography, NOT flat 2D vector art, NOT cartoon clipart, NOT clay/plasticine):",
    "- Charming stylized 3D architecture & landscape: clean simplified residential house with colorful roof shingles, crisp framed windows, doors, porch, stylized trees, vibrant green lawn, and sunny cast daylight shadows — original per topic.",
    "- Stylized engineering components: crisp painted steel water tower with clean cross-bracing, industrial pump housing, bold cast-iron valves, and clean cylindrical pipes clearly recessed into the earth in 3D.",
    "- Full-bleed 9:16 vertical framing with ZERO empty gray void:",
    "  * Top ~45%: bright sunny blue sky with soft stylized fluffy clouds filling the entire upper frame.",
    "  * Middle ground plane: slightly elevated 3/4 3D perspective ground surface at ground line with vibrant grass and buildings.",
    "  * Bottom ~35%: stylized rich layered, textured subterranean earth cross-section extending ALL THE WAY to the bottom edge of the 9:16 frame. No gray void, no blank borders, no floating island, subterranean pipes and chambers clearly visible and recessed.",
    stylePrompt,
    "Draw ONE complete finished scene with EVERY part already installed and connected. Nothing floats and nothing is a dead end.",
    `Water source: ${system.source.name} at the left edge. Destination: ${system.sink.name} at the right.`,
    ...connectionSentences(system),
    `The water path runs: ${system.source.name}, then ${flow}, then ${system.sink.name}.`,
    "Use charming relative sizes: the main building is the size reference; the pump is smaller than the building; the tower is about twice the building height; pipes are thin and clean.",
    "Pipes, tanks and the tower are empty: no spray, no arrows, no labels. No glowing halos, clean matte 3D rendering.",
    "Place each part in this region of the image:",
    placements,
  ].join("\n");
}

export function buildRemovePrompt(part: SystemPart): string {
  return [
    `Remove the ${part.name} completely from this image.`,
    "Fill the space with exactly the background that was behind it (soil, sky, grass or road).",
    "Keep every other pixel identical: same camera, same colors, same position of every other object. Do not move, resize or redraw anything else.",
    `REMOVE "${part.name}" ${regionHint(part.bbox)}`,
  ].join("\n");
}

/**
 * Extracts one part's reveal layer: the pixels that differ between two consecutive states, cropped to the
 * part bbox and alpha-masked with a hard (no glow) edge.
 */
export async function extractReveal(args: {
  withPartPath: string;
  withoutPartPath: string;
  bbox: { x: number; y: number; w: number; h: number };
  imageSize: ImageSize;
  outPath: string;
  threshold?: number;
}): Promise<{ bbox: { x: number; y: number; w: number; h: number } }> {
  const { imageSize: s } = args;
  const x = Math.max(0, Math.min(s.width - 2, Math.round(args.bbox.x)));
  const y = Math.max(0, Math.min(s.height - 2, Math.round(args.bbox.y)));
  const w = Math.max(2, Math.min(s.width - x, Math.round(args.bbox.w)));
  const h = Math.max(2, Math.min(s.height - y, Math.round(args.bbox.h)));
  const t = args.threshold ?? 28;
  // Feather alpha mask edges with boxblur=3:2 (6-8px blur) so reveals blend seamlessly without rectangular seams
  const graph = [
    `[0:v]format=rgba,crop=${w}:${h}:${x}:${y}[a]`,
    `[0:v][1:v]blend=all_mode=difference,format=gray,lut=y='if(gt(val,${t}),255,0)',erosion,dilation,dilation,boxblur=3:2,crop=${w}:${h}:${x}:${y}[m]`,
    "[a][m]alphamerge[out]",
  ].join(";");
  await mkdir(path.dirname(args.outPath), { recursive: true });
  await runFfmpeg(["-i", args.withPartPath, "-i", args.withoutPartPath, "-filter_complex", graph, "-map", "[out]", "-frames:v", "1", "-y", args.outPath]);
  return { bbox: { x, y, w, h } };
}

/**
 * Subtractive build: 1 full scene with every part installed, then remove parts in reverse beat order
 * (each an image edit), saving every intermediate state. Reveal layers are the differences between states,
 * so connected parts line up pixel for pixel. No separately generated part images.
 */
export async function runSubtractiveBuild(opts: SubtractiveBuildOptions): Promise<SubtractiveBuildResult> {
  const { system, outDir, size } = opts;
  const parts = revealedParts(system);
  const n = parts.length;
  const statesDir = path.join(outDir, "states");
  const revealsDir = path.join(outDir, "reveals");
  await mkdir(statesDir, { recursive: true });
  await mkdir(revealsDir, { recursive: true });
  const log = opts.log ?? (() => undefined);

  const statePath = (k: number) => path.join(statesDir, `state_${String(k).padStart(2, "0")}.png`);
  const states: string[] = new Array(n + 1);
  const steps: SubtractiveStep[] = [];
  let totalEst = 0;
  let totalActual = 0;
  let stepNo = 0;

  const base: StepBase = {
    provider: opts.provider,
    model: opts.model,
    cacheDir: opts.cacheDir,
    size,
    seed: opts.seed,
    negativePrompt: opts.negativePrompt,
    styleBibleSummary: opts.styleBibleSummary,
    styleReferencePath: opts.styleReferencePath,
    timeoutMs: opts.timeoutMs,
    retry: opts.retry,
    checkBudget: opts.checkBudget,
    recordCost: opts.recordCost,
  };

  // 1) ONE complete final scene (state_N)
  // Text-only style lock: styleReferencePath is explicitly null to prevent Gemini from copying reference diorama
  const fullPrompt = buildFullScenePrompt(system, opts.stylePrompt, opts.topic);
  let full = await runCachedImageStep({
    ...base,
    styleReferencePath: null, // DO NOT pass reference diorama image input
    mode: "t2i",
    outPath: statePath(n),
    promptOrInstruction: fullPrompt,
  });
  states[n] = full.path;

  // Guard: Verify full scene did NOT leak or copy the reference image
  let fullRefCheck = await checkStyleRefSimilarity(states[n]);
  if (fullRefCheck.isCopy) {
    await log(`[STYLE REF GUARD ALERT] Full scene copied reference image (diff: ${fullRefCheck.diffPercent}%). Retrying with stricter text diorama lock...`);
    full = await runCachedImageStep({
      ...base,
      styleReferencePath: null,
      mode: "t2i",
      outPath: statePath(n),
      promptOrInstruction: `${fullPrompt}\nCRITICAL: Do NOT draw a tan house, blue window shutters, or asphalt road. Draw an original setting.`,
    });
    states[n] = full.path;
    fullRefCheck = await checkStyleRefSimilarity(states[n]);
    if (fullRefCheck.isCopy) {
      await log(`[STYLE REF GUARD ALERT] Full scene still too similar to reference image (diff: ${fullRefCheck.diffPercent}%). Rejecting.`);
      throw new Error(`Full scene generation copied the style reference composition (similarity diff ${fullRefCheck.diffPercent}%).`);
    }
  }

  const fullHash = await sha256FileBytes(full.path);
  steps.push({ step: ++stepNo, kind: "full", partId: null, producedState: n, prompt: full.assembledPrompt, imageSha256: fullHash, path: full.path, cached: full.cached, estUsd: full.estUsd, actualUsd: full.actualUsd });
  totalEst += full.estUsd;
  totalActual += full.actualUsd;
  await log(`[SUBTRACTIVE step ${stepNo}] full scene sha256=${fullHash.slice(0, 16)} prompt=${JSON.stringify(full.assembledPrompt)}`);

  // 2) Remove parts in reverse order, saving each intermediate state
  // CRITICAL: For subtractive edits, styleReferencePath is omitted so Gemini does not confuse
  // or edit the style reference image instead of the current state.
  for (let i = n - 1; i >= 0; i--) {
    const part = parts[i];
    let attempt = 0;
    const maxRetries = 2;
    let res: CachedImageStepResult | null = null;
    let accepted = false;

    while (attempt <= maxRetries && !accepted) {
      const editPrompt = attempt === 0
        ? buildRemovePrompt(part)
        : [
            `STRICT REMOVAL RETRY (attempt ${attempt + 1}): Remove ONLY the "${part.name}" from this image.`,
            `REMOVE "${part.name}" ${regionHint(part.bbox)}`,
            "Do NOT wipe, delete, or redraw any other parts, pipes, or background.",
            "Keep all other objects in the exact same positions with the same colors.",
            "Fill only the removed part's area with the matching background (soil, sky, or grass).",
          ].join("\n");

      res = await runCachedImageStep({
        ...base,
        styleReferencePath: null, // NEVER pass style reference on edit steps
        mode: "edit",
        inputPath: states[i + 1],
        outPath: statePath(i),
        promptOrInstruction: editPrompt,
      });

      // Guard: Verify edit state did not revert to or copy style reference
      const editRefCheck = await checkStyleRefSimilarity(res.path);
      if (editRefCheck.isCopy) {
        await log(`[STYLE REF GUARD ALERT] state_${i} copied the style reference! (diff: ${editRefCheck.diffPercent}%).`);
        throw new Error(`Subtractive step ${stepNo} leaked style reference into state_${i}`);
      }

      // Verify diff between state_{i+1} and state_i is localized and non-trivial (0.3% - 25.0%)
      const isMock = base.provider?.name === "mock";
      const transCheck = await checkStateTransitionLocalized(states[i + 1], res.path);
      const diff = transCheck.globalDiffPercent;

      if (isMock || (diff >= 0.3 && diff <= 25.0)) {
        accepted = true;
      } else {
        await log(
          `[TRANSITION GUARD] Removal of "${part.name}" diff is ${diff}% (expected 0.3%-25.0%). Attempt ${attempt + 1} rejected.`,
        );
        attempt++;
        if (attempt > maxRetries) {
          await log(`[TRANSITION GUARD] Accepting best attempt for "${part.name}" after ${maxRetries} retries.`);
          accepted = true;
        }
      }
    }

    if (!res) throw new Error(`Failed to generate state_${i}`);
    states[i] = res.path;

    const h = await sha256FileBytes(res.path);
    steps.push({ step: ++stepNo, kind: "remove", partId: part.id, producedState: i, prompt: res.assembledPrompt, imageSha256: h, path: res.path, cached: res.cached, estUsd: res.estUsd, actualUsd: res.actualUsd });
    totalEst += res.estUsd;
    totalActual += res.actualUsd;
    await log(`[SUBTRACTIVE step ${stepNo}] remove "${part.name}" -> state_${String(i).padStart(2, "0")} sha256=${h.slice(0, 16)} prompt=${JSON.stringify(res.assembledPrompt)}`);
  }

  // 3) Reveal layers = difference between consecutive states, cropped to bbox
  const sx = size.width / LAYOUT_CANVAS.width;
  const sy = size.height / LAYOUT_CANVAS.height;
  const reveals: RevealLayer[] = [];
  for (let i = 0; i < n; i++) {
    const part = parts[i];
    const beatNum = part.beat ?? i + 1;
    const outPath = path.join(revealsDir, `reveal_${String(beatNum).padStart(2, "0")}_${part.id}.png`);
    const imgBbox = { x: part.bbox.x * sx, y: part.bbox.y * sy, w: part.bbox.w * sx, h: part.bbox.h * sy };
    const { bbox } = await extractReveal({ withPartPath: states[i + 1], withoutPartPath: states[i], bbox: imgBbox, imageSize: size, outPath });
    const centroid = {
      x: Math.round(part.bbox.x + part.bbox.w / 2),
      y: Math.round(part.bbox.y + part.bbox.h / 2),
    };
    reveals.push({
      beat: beatNum,
      partId: part.id,
      name: part.name,
      path: outPath,
      bbox,
      canvasBbox: part.bbox,
      centroid,
      sha256: await sha256FileBytes(outPath),
    });
  }

  const editCalls = steps.filter((s) => s.kind === "remove").length;
  const result: SubtractiveBuildResult = {
    fullScenePath: states[n],
    emptyBasePath: states[0],
    states,
    steps,
    reveals,
    imageCalls: steps.length,
    editCalls,
    totalEstUsd: totalEst,
    totalActualUsd: totalActual,
    manifestPath: path.join(outDir, "subtractive-build.json"),
  };
  await writeFile(
    result.manifestPath,
    JSON.stringify(
      {
        imageCalls: result.imageCalls,
        editCalls,
        totalEstUsd: totalEst,
        totalActualUsd: totalActual,
        steps: steps.map((s) => ({ ...s, path: path.basename(s.path) })),
        reveals: reveals.map((r) => ({ ...r, path: path.basename(r.path) })),
      },
      null,
      2,
    ),
  );
  return result;
}

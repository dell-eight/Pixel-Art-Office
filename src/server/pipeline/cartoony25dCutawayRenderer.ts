import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import ffmpegStatic from "ffmpeg-static";
import { fal } from "@fal-ai/client";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import type { Recorder } from "./types";
import type { Script } from "@/shared/schemas";
import {
  generateSpatialEngineeringBlueprint,
  runOpenAiVisionSpatialQa,
  detectCutawayTargetsAndPathsWithOpenAi,
  type CartoonyBlueprint,
} from "@/server/providers/openai";

export const CARTOONY_STYLE_ANCHOR =
  "Pocket Engineer style: Clean, playful, flat-shaded stylized 3D educational cutaway diorama—slight 8°–12° elevated front-isometric camera angle, simple matte-clay surfaces, bold readable silhouettes, crisp thick light-gray cutaway wall rims (#E2E6EC), deep slate-charcoal recessed interior chambers (#232B36), vibrant clean fluid and material colors, bright 3-point studio daylight with soft contact shadows, clean lineless flat-shaded 3D clay diorama style (strictly NO black 2D cartoon ink outlines, NO sketch lines, NO hand-drawn borders, pure 3D matte rendering). Strictly NO photorealism, NO dark dramatic lighting, NO fiery or glowing explosion effects, NO jagged lightning bolts, NO floating or clipped parts, NO text or labels, 9:16 vertical";

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface FlowPathPrimitive {
  startBeat: number;
  color?: string;
  bubbleColor?: string;
  waypoints: NormalizedPoint[];
}

export interface RotationArcPrimitive {
  startBeat: number;
  cx: number;
  cy: number;
  r: number;
  color?: string;
}

export interface PulsePathPrimitive {
  startBeat: number;
  color?: string;
  waypoints: NormalizedPoint[];
}

export interface SteamPlumePrimitive {
  startBeat: number;
  x: number;
  y: number;
}

export interface MovingSpritePrimitive {
  startBeat: number;
  cx: number;
  cy: number;
  r: number;
  degPerSec?: number;
  spritePath?: string;
}

export interface HeatGlowPrimitive {
  startBeat: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  color?: string;
}

export interface PourStreamPrimitive {
  startBeat: number;
  x: number;
  yTop: number;
  yBottom: number;
  width?: number;
  color?: string;
}

export interface DetectedCutawayLayout {
  focusBoxes: {
    beat1: NormalizedBox;
    beat2: NormalizedBox;
    beat3: NormalizedBox;
    beat4a: NormalizedBox;
    beat4b: NormalizedBox;
  };
  flow_paths: FlowPathPrimitive[];
  rotation_arcs: RotationArcPrimitive[];
  moving_sprites?: MovingSpritePrimitive[];
  heat_glows?: HeatGlowPrimitive[];
  pour_streams?: PourStreamPrimitive[];
  pulse_paths: PulsePathPrimitive[];
  steam_plumes: SteamPlumePrimitive[];

  // Backward compatibility alias for older callers/tests
  polylines?: {
    penstockWater?: NormalizedPoint[];
    turbineWheel?: { center: NormalizedPoint; radius: number };
    tailraceWater?: NormalizedPoint[];
    powerCables?: NormalizedPoint[];
  };
}

export const DEFAULT_CUTAWAY_LAYOUT: DetectedCutawayLayout = {
  focusBoxes: {
    beat1: { x: 0.08, y: 0.18, width: 0.44, height: 0.44 },
    beat2: { x: 0.18, y: 0.42, width: 0.42, height: 0.42 },
    beat3: { x: 0.45, y: 0.35, width: 0.44, height: 0.44 },
    beat4a: { x: 0.48, y: 0.55, width: 0.44, height: 0.44 },
    beat4b: { x: 0.0, y: 0.0, width: 1.0, height: 1.0 },
  },
  flow_paths: [
    {
      startBeat: 2,
      color: "rgba(40, 184, 246, 0.45)",
      bubbleColor: "rgba(255, 255, 255, 0.85)",
      waypoints: [
        { x: 0.16, y: 0.32 },
        { x: 0.24, y: 0.37 },
        { x: 0.33, y: 0.46 },
        { x: 0.43, y: 0.57 },
        { x: 0.52, y: 0.67 },
      ],
    },
    {
      startBeat: 3,
      color: "rgba(40, 184, 246, 0.35)",
      bubbleColor: "rgba(255, 255, 255, 0.65)",
      waypoints: [
        { x: 0.58, y: 0.75 },
        { x: 0.68, y: 0.77 },
        { x: 0.82, y: 0.78 },
      ],
    },
  ],
  rotation_arcs: [
    {
      startBeat: 3,
      cx: 0.56,
      cy: 0.72,
      r: 0.065,
      color: "rgba(255, 235, 130, 0.95)",
    },
  ],
  moving_sprites: [
    {
      startBeat: 2,
      cx: 0.36,
      cy: 0.60,
      r: 0.065,
      degPerSec: 160,
    },
  ],
  heat_glows: [
    {
      startBeat: 3,
      cx: 0.62,
      cy: 0.52,
      rx: 0.09,
      ry: 0.09,
      color: "rgba(249, 115, 22, 0.45)",
    },
  ],
  pour_streams: [
    {
      startBeat: 4,
      x: 0.62,
      yTop: 0.68,
      yBottom: 0.82,
      width: 0.018,
      color: "#451A03",
    },
  ],
  pulse_paths: [
    {
      startBeat: 4,
      color: "#FBBF24",
      waypoints: [
        { x: 0.58, y: 0.40 },
        { x: 0.66, y: 0.34 },
        { x: 0.78, y: 0.26 },
        { x: 0.88, y: 0.48 },
      ],
    },
  ],
  steam_plumes: [
    {
      startBeat: 4,
      x: 0.62,
      y: 0.78,
    },
  ],
  polylines: {
    penstockWater: [
      { x: 0.16, y: 0.32 },
      { x: 0.24, y: 0.37 },
      { x: 0.33, y: 0.46 },
      { x: 0.43, y: 0.57 },
      { x: 0.52, y: 0.67 },
    ],
    turbineWheel: { center: { x: 0.56, y: 0.72 }, radius: 0.065 },
    tailraceWater: [
      { x: 0.58, y: 0.75 },
      { x: 0.68, y: 0.77 },
      { x: 0.82, y: 0.78 },
    ],
    powerCables: [
      { x: 0.58, y: 0.40 },
      { x: 0.66, y: 0.34 },
      { x: 0.78, y: 0.26 },
      { x: 0.88, y: 0.48 },
    ],
  },
};

// Generic topic-agnostic fallback keyframe prompts
export const CARTOONY_KEYFRAME_PROMPTS = [
  `${CARTOONY_STYLE_ANCHOR}. Beat 1: Initial source reservoir and clean cutaway housing sit ready on a tidy surface, zero phantom cavities.`,
  "Beat 2: Connect open-front cutaway intake conduit and primary pump/actuator moving the medium smoothly into the mechanism.",
  "Beat 3: Add the central transformation chamber/engine with active internal motion or thermal energy bringing the medium to working state.",
  "Beat 4: Full output extraction channel delivering the finished result into the payoff vessel with clear visible flow and steam/motion.",
];

/**
 * Crops and scales an image to exact 9:16 aspect ratio (target 1440x2560 by default),
 * eliminating aspect-ratio mismatch between fal.ai output (e.g. 1536x2752) and canvas (9:16).
 */
export async function cropToExact916(
  imagePath: string,
  targetWidth = 1440,
  targetHeight = 2560,
): Promise<void> {
  const img = await loadImage(imagePath);
  const srcW = img.width;
  const srcH = img.height;
  const targetRatio = 9 / 16;
  const srcRatio = srcW / srcH;

  let cropW = srcW;
  let cropH = srcH;
  let cropX = 0;
  let cropY = 0;

  if (srcRatio > targetRatio) {
    // Image is wider than 9:16 -> center crop horizontally
    cropW = Math.round(srcH * targetRatio);
    cropX = Math.round((srcW - cropW) / 2);
  } else if (srcRatio < targetRatio) {
    // Image is taller than 9:16 -> center crop vertically
    cropH = Math.round(srcW / targetRatio);
    cropY = Math.round((srcH - cropH) / 2);
  }

  const canvas = createCanvas(targetWidth, targetHeight);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, targetWidth, targetHeight);
  fs.writeFileSync(imagePath, canvas.toBuffer("image/png"));
}

/**
 * Ensures clean RGBA transparency for rotor_sprite.png by zeroing out white background pixels.
 */
export async function cleanRotorTransparency(spritePath: string): Promise<void> {
  if (!fs.existsSync(spritePath)) return;
  try {
    const img = await loadImage(spritePath);
    const w = img.width;
    const h = img.height;
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);

    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.min(cx, cy) * 0.98;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        const dist = Math.hypot(x - cx, y - cy);

        // Circular boundary mask: anything outside circular radius is fully transparent
        if (dist > maxR) {
          d[idx + 3] = 0;
          continue;
        }

        // Chroma-key white or near-white background pixels
        if (r > 240 && g > 240 && b > 240) {
          d[idx + 3] = 0;
        } else if (r > 225 && g > 225 && b > 225) {
          const fade = Math.max(0, (240 - Math.max(r, g, b)) / 15);
          d[idx + 3] = Math.round(d[idx + 3] * fade);
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    fs.writeFileSync(spritePath, canvas.toBuffer("image/png"));
  } catch (err) {
    console.warn("[cartoony25d] Error cleaning rotor transparency:", err);
  }
}

/**
 * Snaps flow path waypoints horizontally to the fluid color centerline inside the open cutaway tube.
 */
export async function snapWaypointsToFluidCenterline(
  waypoints: NormalizedPoint[],
  imagePath?: string,
): Promise<NormalizedPoint[]> {
  if (!imagePath || !fs.existsSync(imagePath)) {
    return waypoints;
  }
  try {
    const img = await loadImage(imagePath);
    const canvas = createCanvas(img.width, img.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);

    const isFluid = (r: number, g: number, b: number) => {
      const isCyan = b > 140 && g > 120 && b > r + 20;
      const isEspresso = r > 50 && r < 160 && g < 90 && b < 70;
      const isFluidContrast = (r + g + b > 250) && (Math.abs(r - b) > 15);
      return isCyan || isEspresso || isFluidContrast;
    };

    const maxSearchPx = Math.round(0.12 * img.width);
    const snapped: NormalizedPoint[] = [];

    for (const pt of waypoints) {
      const py = Math.max(0, Math.min(img.height - 1, Math.round(pt.y * img.height)));
      const px = Math.max(0, Math.min(img.width - 1, Math.round(pt.x * img.width)));

      // Read entire horizontal scanline at py
      const rowData = ctx.getImageData(0, py, img.width, 1).data;

      const getPixel = (x: number) => {
        const offset = Math.max(0, Math.min(img.width - 1, x)) * 4;
        return [rowData[offset], rowData[offset + 1], rowData[offset + 2]];
      };

      // Search for fluid pixel starting from px outwards
      let seedX = -1;
      for (let d = 0; d <= maxSearchPx; d++) {
        if (px + d < img.width) {
          const [r, g, b] = getPixel(px + d);
          if (isFluid(r, g, b)) { seedX = px + d; break; }
        }
        if (px - d >= 0) {
          const [r, g, b] = getPixel(px - d);
          if (isFluid(r, g, b)) { seedX = px - d; break; }
        }
      }

      if (seedX >= 0) {
        // Walk left to find left boundary of fluid pipe
        let leftEdge = seedX;
        while (leftEdge > 0) {
          const [r, g, b] = getPixel(leftEdge - 1);
          if (!isFluid(r, g, b)) break;
          leftEdge--;
        }
        // Walk right to find right boundary of fluid pipe
        let rightEdge = seedX;
        while (rightEdge < img.width - 1) {
          const [r, g, b] = getPixel(rightEdge + 1);
          if (!isFluid(r, g, b)) break;
          rightEdge++;
        }

        const pipeWidth = rightEdge - leftEdge + 1;
        if (pipeWidth >= 3) {
          const centerPx = (leftEdge + rightEdge) / 2;
          const candidateNormX = centerPx / img.width;
          if (Math.abs(candidateNormX - pt.x) <= 0.08) {
            snapped.push({ x: Number(candidateNormX.toFixed(4)), y: pt.y });
            continue;
          }
        }
      }

      snapped.push({ x: pt.x, y: pt.y });
    }
    return snapped;
  } catch {
    return waypoints;
  }
}

/**
 * Fast sanity check and calibration verifying that camera focus boxes, flow paths,
 * moving sprites, rotation arcs, pulses, and steam plumes stay within valid [0..1] normalized bounds.
 */
export function validateAndCalibrateLayout(layout: DetectedCutawayLayout): DetectedCutawayLayout {
  const result: DetectedCutawayLayout = JSON.parse(JSON.stringify(layout));

  // Initialize arrays if missing
  if (!Array.isArray(result.flow_paths)) result.flow_paths = [];
  if (!Array.isArray(result.rotation_arcs)) result.rotation_arcs = [];
  if (!Array.isArray(result.moving_sprites)) result.moving_sprites = [];
  if (!Array.isArray(result.heat_glows)) result.heat_glows = [];
  if (!Array.isArray(result.pour_streams)) result.pour_streams = [];
  if (!Array.isArray(result.pulse_paths)) result.pulse_paths = [];
  if (!Array.isArray(result.steam_plumes)) result.steam_plumes = [];

  // Backward compatibility: map old polylines if flow_paths / rotation_arcs / pulse_paths are empty
  if (result.flow_paths.length === 0 && result.polylines?.penstockWater) {
    result.flow_paths.push({
      startBeat: 2,
      color: "rgba(40, 184, 246, 0.45)",
      bubbleColor: "rgba(255, 255, 255, 0.85)",
      waypoints: result.polylines.penstockWater,
    });
  }
  if (result.rotation_arcs.length === 0 && result.polylines?.turbineWheel) {
    result.rotation_arcs.push({
      startBeat: 3,
      cx: result.polylines.turbineWheel.center.x,
      cy: result.polylines.turbineWheel.center.y,
      r: result.polylines.turbineWheel.radius || 0.065,
      color: "rgba(255, 235, 130, 0.95)",
    });
  }
  if (result.pulse_paths.length === 0 && result.polylines?.powerCables) {
    result.pulse_paths.push({
      startBeat: 4,
      color: "#FBBF24",
      waypoints: result.polylines.powerCables,
    });
  }

  // 1. Validate & clamp flow paths - ENFORCE startBeat >= 2 (zero Beat 1 early flow!)
  for (const flow of result.flow_paths) {
    flow.startBeat = Math.max(2, Math.min(4, flow.startBeat || 2));
    if (Array.isArray(flow.waypoints)) {
      flow.waypoints = flow.waypoints
        .filter((pt: any) => typeof pt === "object" && pt !== null && typeof pt.x === "number" && typeof pt.y === "number")
        .map((pt) => ({
          x: Math.max(0.02, Math.min(0.98, pt.x)),
          y: Math.max(0.02, Math.min(0.98, pt.y)),
        }));
    }
  }

  // 2. Validate & clamp moving sprites - ENFORCE startBeat >= 2
  for (const sprite of result.moving_sprites) {
    sprite.startBeat = Math.max(2, Math.min(4, sprite.startBeat || 2));
    sprite.cx = Math.max(0.05, Math.min(0.95, sprite.cx));
    sprite.cy = Math.max(0.05, Math.min(0.95, sprite.cy));
    sprite.r = Math.max(0.02, Math.min(0.20, sprite.r || 0.065));
    sprite.degPerSec = sprite.degPerSec || 160;
  }

  // 3. Validate & clamp rotation arcs
  for (const arc of result.rotation_arcs) {
    arc.startBeat = Math.max(2, Math.min(4, arc.startBeat || 2));
    arc.cx = Math.max(0.05, Math.min(0.95, arc.cx));
    arc.cy = Math.max(0.05, Math.min(0.95, arc.cy));
    arc.r = Math.max(0.02, Math.min(0.20, arc.r || 0.06));
  }

  // 4. Validate & clamp heat glows - ENFORCE startBeat >= 3 (thermal heating starts on Beat 3)
  for (const glow of result.heat_glows) {
    glow.startBeat = Math.max(3, Math.min(4, glow.startBeat || 3));
    glow.cx = Math.max(0.05, Math.min(0.95, glow.cx));
    glow.cy = Math.max(0.05, Math.min(0.95, glow.cy));
    glow.rx = Math.max(0.02, Math.min(0.25, glow.rx || 0.08));
    glow.ry = Math.max(0.02, Math.min(0.25, glow.ry || 0.08));
  }

  // 5. Validate & clamp pour streams - ENFORCE startBeat >= 4 (beverage pouring is Beat 4 payoff)
  for (const stream of result.pour_streams) {
    stream.startBeat = Math.max(4, Math.min(4, stream.startBeat || 4));
    stream.x = Math.max(0.05, Math.min(0.95, stream.x));
    stream.yTop = Math.max(0.05, Math.min(0.95, stream.yTop));
    stream.yBottom = Math.max(stream.yTop + 0.02, Math.min(0.98, stream.yBottom));
    stream.width = Math.max(0.005, Math.min(0.04, stream.width || 0.018));
  }

  // 6. Validate & clamp pulse paths
  for (const pulse of result.pulse_paths) {
    pulse.startBeat = Math.max(2, Math.min(4, pulse.startBeat || 3));
    if (Array.isArray(pulse.waypoints)) {
      pulse.waypoints = pulse.waypoints
        .filter((pt: any) => typeof pt === "object" && pt !== null && typeof pt.x === "number" && typeof pt.y === "number")
        .map((pt) => ({
          x: Math.max(0.02, Math.min(0.98, pt.x)),
          y: Math.max(0.02, Math.min(0.98, pt.y)),
        }));
    }
  }

  // 7. Validate & clamp steam plumes - ENFORCE startBeat >= 3
  for (const plume of result.steam_plumes) {
    plume.startBeat = Math.max(3, Math.min(4, plume.startBeat || 4));
    plume.x = Math.max(0.05, Math.min(0.95, plume.x));
    plume.y = Math.max(0.05, Math.min(0.95, plume.y));
  }

  // 8. Clamp all focus boxes into [0..1]
  if (!result.focusBoxes) {
    result.focusBoxes = { ...DEFAULT_CUTAWAY_LAYOUT.focusBoxes };
  }
  for (const key of ["beat1", "beat2", "beat3", "beat4a", "beat4b"] as const) {
    const box = result.focusBoxes[key];
    if (box) {
      box.width = Math.max(0.1, Math.min(1.0, box.width || 0.4));
      box.height = Math.max(0.1, Math.min(1.0, box.height || 0.4));
      box.x = Math.max(0, Math.min(1.0 - box.width, box.x || 0));
      box.y = Math.max(0, Math.min(1.0 - box.height, box.y || 0));
    } else {
      result.focusBoxes[key] = { ...DEFAULT_CUTAWAY_LAYOUT.focusBoxes[key] };
    }
  }

  // Only if rotation arc belongs to Beat 3 (e.g. hydro turbine runner wheel in lower chamber),
  // ensure beat3 frames it. If rotating part is Beat 2 (pump on the left), DO NOT snap beat3 to it!
  if (result.rotation_arcs.length > 0) {
    const heroArc = result.rotation_arcs[0];
    if (heroArc.startBeat === 3) {
      const b3 = result.focusBoxes.beat3;
      const boxW = Math.max(0.30, Math.min(0.48, b3.width || 0.38));
      const boxH = Math.max(0.30, Math.min(0.48, b3.height || 0.38));
      result.focusBoxes.beat3 = {
        x: Math.max(0, Math.min(1.0 - boxW, heroArc.cx - boxW / 2)),
        y: Math.max(0, Math.min(1.0 - boxH, heroArc.cy - boxH / 2)),
        width: boxW,
        height: boxH,
      };
    }
  }

  // Maintain backward-compat polylines for older unit tests
  result.polylines = {
    penstockWater: result.flow_paths[0]?.waypoints || DEFAULT_CUTAWAY_LAYOUT.polylines!.penstockWater,
    turbineWheel: result.rotation_arcs[0]
      ? { center: { x: result.rotation_arcs[0].cx, y: result.rotation_arcs[0].cy }, radius: result.rotation_arcs[0].r }
      : DEFAULT_CUTAWAY_LAYOUT.polylines!.turbineWheel,
    tailraceWater: result.flow_paths[1]?.waypoints || DEFAULT_CUTAWAY_LAYOUT.polylines!.tailraceWater,
    powerCables: result.pulse_paths[0]?.waypoints || DEFAULT_CUTAWAY_LAYOUT.polylines!.powerCables,
  };

  return result;
}

/**
 * Downloads a remote image or copies a local file to destPath.
 */
async function downloadFile(url: string, destPath: string): Promise<void> {
  if (url.startsWith("file://")) {
    const src = url.replace(/^file:\/\//, "");
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(src, destPath);
    return;
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buffer);
}

/**
 * Generates 4 locked 2K keyframes via Nano Banana 2 ($0.12 x 4 = $0.48 total).
 */
export async function generateCartoonyKeyframes(params: {
  jobDir: string;
  rec?: Recorder;
  script?: Script;
}): Promise<{ keyframePaths: string[]; keyframeUrls: string[] }> {
  const { jobDir, rec, script } = params;
  const keyframesDir = path.join(jobDir, "keyframes");
  fs.mkdirSync(keyframesDir, { recursive: true });

  const e = env();
  const falKey = e.FAL_KEY || process.env.FAL_KEY;
  const isMock = e.MOCK_MODE || !falKey;

  const keyframePaths: string[] = [];
  const keyframeUrls: string[] = [];

  if (isMock) {
    console.log("[cartoony25d] MOCK MODE active: generating mock 2K cutaway keyframes...");
    for (let i = 0; i < 4; i++) {
      const beatName = `beat${i + 1}.png`;
      const kp = path.join(keyframesDir, beatName);
      const rootKp = path.join(jobDir, beatName);
      // Generate clean 1440x2560 (2K 9:16) placeholder image using canvas
      const canvas = createCanvas(1440, 2560);
      const ctx = canvas.getContext("2d");
      // Sky
      ctx.fillStyle = "#38BDF8";
      ctx.fillRect(0, 0, 1440, 1000);
      // Earth cliff
      ctx.fillStyle = "#78350F";
      ctx.fillRect(0, 1000, 1440, 1560);
      // Grass
      ctx.fillStyle = "#22C55E";
      ctx.fillRect(0, 960, 1440, 60);
      // Reservoir
      ctx.fillStyle = "#28B8F6";
      ctx.fillRect(0, 500, 450, 480);
      // Dam wall
      ctx.fillStyle = "#E2E6EC";
      ctx.fillRect(450, 420, 180, 560);
      // House positioned ~10% inward from right edge
      ctx.fillStyle = "#E2E8F0";
      ctx.fillRect(1150, 800, 220, 180);
      ctx.fillStyle = i === 3 ? "#FBBF24" : "#475569";
      ctx.fillRect(1180, 840, 50, 50);

      if (i >= 1) {
        // Open intake through dam wall & sloping penstock
        ctx.fillStyle = "#28B8F6";
        ctx.fillRect(420, 780, 80, 80); // water pouring through dam wall
        ctx.fillStyle = "#1E293B";
        ctx.fillRect(500, 800, 80, 500);
        ctx.fillStyle = "#28B8F6";
        ctx.fillRect(510, 810, 60, 480);
      }
      if (i >= 2) {
        // Turbine chamber & wheel
        ctx.fillStyle = "#232B36";
        ctx.fillRect(500, 1300, 320, 320);
        ctx.fillStyle = "#F59E0B";
        ctx.beginPath();
        ctx.arc(660, 1460, 80, 0, Math.PI * 2);
        ctx.fill();
        // Tailrace
        ctx.fillStyle = "#28B8F6";
        ctx.fillRect(660, 1520, 400, 100);
      }
      if (i >= 3) {
        // Generator chamber & pylon
        ctx.fillStyle = "#232B36";
        ctx.fillRect(500, 950, 320, 320);
        ctx.fillStyle = "#F59E0B";
        ctx.fillRect(580, 1030, 160, 160);
        // Pylon line
        ctx.strokeStyle = "#0F172A";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(820, 1000);
        ctx.lineTo(1050, 750);
        ctx.lineTo(1150, 820);
        ctx.stroke();
      }

      fs.writeFileSync(kp, canvas.toBuffer("image/png"));
      fs.copyFileSync(kp, rootKp);
      keyframePaths.push(kp);
      keyframeUrls.push(`file://${kp.replace(/\\/g, "/")}`);
    }

    // Generate mock transparent-RGBA rotor_sprite.png
    const rotorPath = path.join(keyframesDir, "rotor_sprite.png");
    const rootRotor = path.join(jobDir, "rotor_sprite.png");
    const rCanvas = createCanvas(512, 512);
    const rCtx = rCanvas.getContext("2d");
    // Brass central hub
    rCtx.fillStyle = "#F59E0B";
    rCtx.beginPath();
    rCtx.arc(256, 256, 52, 0, Math.PI * 2);
    rCtx.fill();
    // 6 curved impeller blades
    rCtx.strokeStyle = "#FBBF24";
    rCtx.lineWidth = 26;
    rCtx.lineCap = "round";
    for (let b = 0; b < 6; b++) {
      const ang = (b * Math.PI * 2) / 6;
      rCtx.beginPath();
      rCtx.arc(256 + Math.cos(ang) * 90, 256 + Math.sin(ang) * 90, 95, ang, ang + Math.PI * 0.45);
      rCtx.stroke();
    }
    // Axle hub
    rCtx.fillStyle = "#E2E8F0";
    rCtx.beginPath();
    rCtx.arc(256, 256, 20, 0, Math.PI * 2);
    rCtx.fill();
    fs.writeFileSync(rotorPath, rCanvas.toBuffer("image/png"));
    fs.copyFileSync(rotorPath, rootRotor);

    return { keyframePaths, keyframeUrls, rotorSpritePath: rootRotor };
  }

  // Configure fal.ai client
  fal.config({ credentials: falKey });

  // 1. Generate spatial engineering blueprint using OpenAI gpt-4.1
  const topic = script?.title || "Mechanical Cutaway Explainer";
  let blueprint: CartoonyBlueprint;
  if (!isMock && (e.OPENAI_API_KEY || process.env.OPENAI_API_KEY)) {
    try {
      blueprint = await generateSpatialEngineeringBlueprint({
        topic,
        script: script || ({ beats: [] } as any),
        rec,
      });
    } catch (err) {
      console.warn("[cartoony25d] Blueprint generation error, using fallback blueprint:", err);
      const isEspresso = topic.toLowerCase().includes("espresso") || topic.toLowerCase().includes("coffee");
      blueprint = {
        masterPromptBeat4: isEspresso
          ? `${CARTOONY_STYLE_ANCHOR}. Complete 3D cutaway diorama of a compact espresso machine on a warm countertop. Transparent cold cyan water tank on the back-left, open-front cutaway tube leading to rotary pump, open-front tube leading to glowing copper boiler with coiled heating element, group head with tamped coffee puck in portafilter, pouring rich dark-brown espresso with golden crema into white ceramic cup on drip tray with gentle steam. Thick light-gray rims, deep slate-charcoal interior, zero phantom voids, 9:16 vertical.`
          : `${CARTOONY_STYLE_ANCHOR}. Complete 3D architectural cutaway diorama for ${topic}. All components connected with open-front cutaway tubes with visible flow, thick light-gray cutaway rims, deep slate-charcoal interiors, solid casing backing with ZERO phantom rooms, 9:16 vertical.`,
        editPromptBeat3: isEspresso
          ? "Keep machine body, cold water tank, pump, boiler, and white cup locked. Remove ONLY the pouring espresso stream, coffee inside cup (cup is empty), and portafilter extraction flow."
          : "Keep components from Beat 1, Beat 2, and Beat 3 locked. Remove ONLY the Beat 4 output flow and collection payoff, filling with solid interior backing.",
        editPromptBeat2: isEspresso
          ? "Keep machine body, cold water tank, pump, intake tube, and empty white cup locked. Remove ONLY the copper boiler/heating block and hot water tube, replacing with solid interior backing."
          : "Keep Beat 1 source and Beat 2 mechanism locked. Remove ONLY the Beat 3 transformation unit, filling with solid interior backing.",
        editPromptBeat1: isEspresso
          ? "Keep machine body, cold water tank, and empty white cup locked. Remove ONLY the pump and intake tube, leaving clean solid backing with zero leftover holes."
          : "Keep initial containment vessel locked. Remove Beat 2 mechanism, leaving clean solid backing.",
        spatialRules: ["Physical connectivity", "Open cutaway tubes", "Zero phantom rooms"],
      };
    }
  } else {
    blueprint = {
      masterPromptBeat4: `${CARTOONY_STYLE_ANCHOR}. Complete 3D cutaway diorama for ${topic}...`,
      editPromptBeat3: "Remove output extraction flow and collection payoff",
      editPromptBeat2: "Remove central heating/transformation chamber, fill with solid backing",
      editPromptBeat1: "Remove pump/intake, leaving clean initial vessel and solid backing",
      spatialRules: [],
    };
  }

  // STEP A: Generate COMPLETE Beat 4 Master Image FIRST via fal-ai/nano-banana-2 (2K)
  const kp4 = path.join(keyframesDir, "beat4.png");
  const rootKp4 = path.join(jobDir, "beat4.png");
  console.log("\n[cartoony25d] [BACKWARDS EDIT 1/4] Generating complete Beat 4 Master (2K) via Nano Banana 2...");
  await rec?.stageProgress?.("ILLUSTRATING", "illustrator", 25, "Generating Beat 4 Master (Nano Banana 2)");

  let masterResult: any = await fal.subscribe("fal-ai/nano-banana-2", {
    input: {
      prompt: blueprint.masterPromptBeat4,
      aspect_ratio: "9:16",
      resolution: "2K",
      output_format: "png",
    },
  });
  let url4 = masterResult?.data?.images?.[0]?.url || masterResult?.images?.[0]?.url;
  if (!url4) throw new Error("Nano Banana 2 returned empty image URL for Beat 4 Master");
  await downloadFile(url4, kp4);
  await cropToExact916(kp4);
  fs.copyFileSync(kp4, rootKp4);

  // STEP B: Spatial QA via OpenAI Vision (gpt-4.1) on beat4.png BEFORE backwards editing
  if (e.OPENAI_API_KEY || process.env.OPENAI_API_KEY) {
    try {
      const qa = await runOpenAiVisionSpatialQa({ beat4Path: kp4, topic, rec });
      if (!qa.passed) {
        console.warn(`[cartoony25d] Spatial QA flagged issues: ${qa.detectedIssues.join("; ")} - Retrying Beat 4 with correction...`);
        await rec?.log?.("warn", "illustrator", `Spatial QA flagged issues on Beat 4: ${qa.detectedIssues.join("; ")} - Retrying with explicit correction...`);
        const retryPrompt = `${blueprint.masterPromptBeat4}\nCRITICAL CORRECTION REQUIRED: Ensure clean physical connectivity between all stages, sliced-open cutaway tubes with visible fluid, zero phantom empty cavities, and clean 9:16 framing. ${qa.feedback}`;
        const retryResult: any = await fal.subscribe("fal-ai/nano-banana-2", {
          input: {
            prompt: retryPrompt,
            aspect_ratio: "9:16",
            resolution: "2K",
            output_format: "png",
          },
        });
        const retryUrl = retryResult?.data?.images?.[0]?.url || retryResult?.images?.[0]?.url;
        if (retryUrl) {
          url4 = retryUrl;
          await downloadFile(url4, kp4);
          await cropToExact916(kp4);
          fs.copyFileSync(kp4, rootKp4);
          await rec?.log?.("info", "illustrator", "Beat 4 Master regenerated with spatial corrections");
        }
      } else {
        console.log("[cartoony25d] Beat 4 Master passed all OpenAI Vision spatial QA checks!");
        await rec?.log?.("info", "illustrator", "Beat 4 Master passed all OpenAI Vision spatial QA checks");
      }
    } catch (qaErr) {
      console.warn("[cartoony25d] Spatial QA check error, continuing:", qaErr);
    }
  }

  // STEP C: Backwards editing with fal-ai/nano-banana-2/edit (2K)
  // Edit 1: beat4 -> beat3 (remove generator room, vertical shaft, transformer, pylon, cables, house glow)
  const kp3 = path.join(keyframesDir, "beat3.png");
  const rootKp3 = path.join(jobDir, "beat3.png");
  console.log("\n[cartoony25d] [BACKWARDS EDIT 2/4] Editing Beat 4 -> Beat 3 (remove generator) via Nano Banana 2 Edit...");
  await rec?.stageProgress?.("ILLUSTRATING", "illustrator", 50, "Editing Beat 4 -> Beat 3 (Nano Banana 2 Edit)");

  const edit3Result: any = await fal.subscribe("fal-ai/nano-banana-2/edit", {
    input: {
      prompt: blueprint.editPromptBeat3,
      image_urls: [url4],
      aspect_ratio: "9:16",
      resolution: "2K",
      output_format: "png",
    },
  });
  const url3 = edit3Result?.data?.images?.[0]?.url || edit3Result?.images?.[0]?.url;
  if (!url3) throw new Error("Nano Banana 2 Edit returned empty URL for Beat 3");
  await downloadFile(url3, kp3);
  await cropToExact916(kp3);
  fs.copyFileSync(kp3, rootKp3);

  // Edit 2: beat3 -> beat2 (remove turbine chamber and wheel, fill with solid earth)
  const kp2 = path.join(keyframesDir, "beat2.png");
  const rootKp2 = path.join(jobDir, "beat2.png");
  console.log("\n[cartoony25d] [BACKWARDS EDIT 3/4] Editing Beat 3 -> Beat 2 (remove turbine) via Nano Banana 2 Edit...");
  await rec?.stageProgress?.("ILLUSTRATING", "illustrator", 75, "Editing Beat 3 -> Beat 2 (Nano Banana 2 Edit)");

  const edit2Result: any = await fal.subscribe("fal-ai/nano-banana-2/edit", {
    input: {
      prompt: blueprint.editPromptBeat2,
      image_urls: [url3],
      aspect_ratio: "9:16",
      resolution: "2K",
      output_format: "png",
    },
  });
  const url2 = edit2Result?.data?.images?.[0]?.url || edit2Result?.images?.[0]?.url;
  if (!url2) throw new Error("Nano Banana 2 Edit returned empty URL for Beat 2");
  await downloadFile(url2, kp2);
  await cropToExact916(kp2);
  fs.copyFileSync(kp2, rootKp2);

  // Edit 3: beat2 -> beat1 (remove intake opening & penstock pipe, solid dam wall and solid earth)
  const kp1 = path.join(keyframesDir, "beat1.png");
  const rootKp1 = path.join(jobDir, "beat1.png");
  console.log("\n[cartoony25d] [BACKWARDS EDIT 4/4] Editing Beat 2 -> Beat 1 (remove intake & penstock) via Nano Banana 2 Edit...");
  await rec?.stageProgress?.("ILLUSTRATING", "illustrator", 95, "Editing Beat 2 -> Beat 1 (Nano Banana 2 Edit)");

  const edit1Result: any = await fal.subscribe("fal-ai/nano-banana-2/edit", {
    input: {
      prompt: blueprint.editPromptBeat1,
      image_urls: [url2],
      aspect_ratio: "9:16",
      resolution: "2K",
      output_format: "png",
    },
  });
  const url1 = edit1Result?.data?.images?.[0]?.url || edit1Result?.images?.[0]?.url;
  if (!url1) throw new Error("Nano Banana 2 Edit returned empty URL for Beat 1");
  await downloadFile(url1, kp1);
  await cropToExact916(kp1);
  fs.copyFileSync(kp1, rootKp1);

  // STEP D: Generate dedicated 1K isolated rotating part sprite & run fal-ai/birefnet for transparent-RGBA PNG
  const rotorSpritePath = path.join(keyframesDir, "rotor_sprite.png");
  const rootRotorSpritePath = path.join(jobDir, "rotor_sprite.png");

  if (!isMock && falKey) {
    try {
      const isEspresso = topic.toLowerCase().includes("espresso") || topic.toLowerCase().includes("coffee");
      const defaultRotorPrompt = isEspresso
        ? "Isolated 2.5D cutaway mechanical sprite of a brass rotary pump impeller wheel with curved turbine blades and central axle hub. Perfectly circular front-facing orthographic view, dead center on its axle, symmetrical clean studio daylight illumination, matte clay surfaces, lineless 3D matte clay style, strictly NO black 2D cartoon ink outlines, solid clean pure white background, zero tilt, 1:1 square."
        : `Isolated 2.5D cutaway mechanical sprite of the rotating ${blueprint.rotorPartName || "mechanical impeller wheel"}, perfectly circular front-facing orthographic view, dead center on its axle, symmetrical clean studio daylight illumination, matte clay surfaces, lineless 3D matte clay style, strictly NO black 2D cartoon ink outlines, solid clean pure white background, zero tilt, 1:1 square.`;

      const rotorPrompt = blueprint.rotorSpritePrompt || defaultRotorPrompt;

      console.log(`\n[cartoony25d] [SPRITE GENERATION] Generating 1K isolated rotating sprite via Nano Banana 2...`);
      await rec?.stageProgress?.("ILLUSTRATING", "illustrator", 96, "Generating isolated 1K rotor sprite (Nano Banana 2)");

      const rawRotorRes: any = await fal.subscribe("fal-ai/nano-banana-2", {
        input: {
          prompt: rotorPrompt,
          aspect_ratio: "1:1",
          resolution: "1K",
          output_format: "png",
        },
      });
      const rawRotorUrl = rawRotorRes?.data?.images?.[0]?.url || rawRotorRes?.images?.[0]?.url;

      if (rawRotorUrl) {
        console.log(`[cartoony25d] Running fal-ai/birefnet background removal for transparent-RGBA PNG...`);
        const rawRotorPath = path.join(keyframesDir, "rotor_raw.png");
        await downloadFile(rawRotorUrl, rawRotorPath);

        let transparentUrl = rawRotorUrl;
        try {
          const birefnetRes: any = await fal.subscribe("fal-ai/birefnet", {
            input: {
              image_url: rawRotorUrl,
            },
          });
          transparentUrl = birefnetRes?.data?.image?.url || birefnetRes?.image?.url || rawRotorUrl;
        } catch (birefnetErr) {
          console.warn("[cartoony25d] birefnet API call failed, falling back to local alpha cutout:", birefnetErr);
        }

        await downloadFile(transparentUrl, rotorSpritePath);
        await cleanRotorTransparency(rotorSpritePath);
        fs.copyFileSync(rotorSpritePath, rootRotorSpritePath);
        console.log(`[cartoony25d] True transparent-RGBA rotor sprite ready at: ${rotorSpritePath}`);
      }
    } catch (spriteErr) {
      console.warn("[cartoony25d] Error generating rotor sprite, using procedural transparent fallback:", spriteErr);
      const rCanvas = createCanvas(512, 512);
      const rCtx = rCanvas.getContext("2d");
      rCtx.fillStyle = "#F59E0B";
      rCtx.beginPath();
      rCtx.arc(256, 256, 52, 0, Math.PI * 2);
      rCtx.fill();
      rCtx.strokeStyle = "#FBBF24";
      rCtx.lineWidth = 26;
      rCtx.lineCap = "round";
      for (let b = 0; b < 6; b++) {
        const ang = (b * Math.PI * 2) / 6;
        rCtx.beginPath();
        rCtx.arc(256 + Math.cos(ang) * 90, 256 + Math.sin(ang) * 90, 95, ang, ang + Math.PI * 0.45);
        rCtx.stroke();
      }
      rCtx.fillStyle = "#E2E8F0";
      rCtx.beginPath();
      rCtx.arc(256, 256, 20, 0, Math.PI * 2);
      rCtx.fill();
      fs.writeFileSync(rotorSpritePath, rCanvas.toBuffer("image/png"));
      fs.copyFileSync(rotorSpritePath, rootRotorSpritePath);
    }
  }

  // Return in chronological order (Beat 1 -> Beat 2 -> Beat 3 -> Beat 4)
  return {
    keyframePaths: [kp1, kp2, kp3, kp4],
    keyframeUrls: [url1, url2, url3, url4],
    rotorSpritePath: fs.existsSync(rootRotorSpritePath) ? rootRotorSpritePath : undefined,
  };
}

/**
 * Detects normalized [0..1] coordinates for camera targets and animation paths via OpenAI Vision (gpt-4.1).
 */
export async function detectCutawayTargetsAndPaths(params: {
  beat4Path: string;
  topic?: string;
  rec?: Recorder;
  mockMode?: boolean;
}): Promise<DetectedCutawayLayout> {
  const { beat4Path, topic, rec, mockMode } = params;
  if (mockMode || !fs.existsSync(beat4Path)) {
    console.log("[cartoony25d] Using calibrated default cutaway layout and motion paths");
    return DEFAULT_CUTAWAY_LAYOUT;
  }
  const detected = await detectCutawayTargetsAndPathsWithOpenAi({ beat4Path, topic, rec, mockMode });
  const calibrated = validateAndCalibrateLayout(detected);

  // Snap waypoints of each flow path to fluid color centerline
  if (fs.existsSync(beat4Path) && calibrated.flow_paths) {
    for (const flow of calibrated.flow_paths) {
      if (flow.waypoints && flow.waypoints.length > 0) {
        flow.waypoints = await snapWaypointsToFluidCenterline(flow.waypoints, beat4Path);
      }
    }
  }

  return calibrated;
}

/**
 * Cubic ease-in-out curve for smooth reference-style camera glides.
 */
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Evaluates a point and tangent along a polyline at fractional distance [0..1].
 */
function getPointAlongPolyline(
  pts: NormalizedPoint[],
  fraction: number,
): { pt: NormalizedPoint; tangent: { dx: number; dy: number } } {
  if (pts.length < 2) {
    return { pt: pts[0] || { x: 0.5, y: 0.5 }, tangent: { dx: 1, dy: 0 } };
  }
  const clampedF = Math.max(0, Math.min(1, fraction));
  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    const l = Math.sqrt(dx * dx + dy * dy);
    segLengths.push(l);
    totalLength += l;
  }
  if (totalLength === 0) {
    return { pt: pts[0], tangent: { dx: 1, dy: 0 } };
  }
  const targetDist = clampedF * totalLength;
  let accumulated = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const l = segLengths[i];
    if (accumulated + l >= targetDist || i === segLengths.length - 1) {
      const segF = l > 0 ? (targetDist - accumulated) / l : 0;
      const x = pts[i].x + (pts[i + 1].x - pts[i].x) * segF;
      const y = pts[i].y + (pts[i + 1].y - pts[i].y) * segF;
      const dx = l > 0 ? (pts[i + 1].x - pts[i].x) / l : 1;
      const dy = l > 0 ? (pts[i + 1].y - pts[i].y) / l : 0;
      return { pt: { x, y }, tangent: { dx, dy } };
    }
    accumulated += l;
  }
  return { pt: pts[pts.length - 1], tangent: { dx: 1, dy: 0 } };
}

export interface CameraState {
  centerX: number;
  centerY: number;
  zoom: number;
}

/**
 * Computes the reference-style camera choreography at time t with strict viewport boundary clamping.
 */
export function computeCameraState(
  t: number,
  beatStarts: number[],
  totalDuration: number,
  layout: DetectedCutawayLayout,
): CameraState {
  const b1 = layout.focusBoxes.beat1;
  const b2 = layout.focusBoxes.beat2;
  const b3 = layout.focusBoxes.beat3;
  const b4a = layout.focusBoxes.beat4a;

  const c1 = { x: b1.x + b1.width / 2, y: b1.y + b1.height / 2 };
  const c2 = { x: b2.x + b2.width / 2, y: b2.y + b2.height / 2 };
  const c3 = { x: b3.x + b3.width / 2, y: b3.y + b3.height / 2 };
  const c4a = { x: b4a.x + b4a.width / 2, y: b4a.y + b4a.height / 2 };
  const cFull = { x: 0.5, y: 0.5 };

  const t1 = beatStarts[1] ?? 8.0;
  const t2 = beatStarts[2] ?? 16.0;
  const t3 = beatStarts[3] ?? 24.0;
  const tEnd = Math.max(t3 + 4.0, totalDuration);

  let rawX = 0.5;
  let rawY = 0.5;
  let zoom = 1.0;

  if (t < t1) {
    // Beat 1: Medium shot (1.0x -> 1.18x) centered on dam & reservoir
    const u = Math.max(0, Math.min(1, t / t1));
    const e = easeInOutCubic(u);
    rawX = cFull.x + (c1.x - cFull.x) * e * 0.5;
    rawY = cFull.y + (c1.y - cFull.y) * e * 0.5;
    zoom = 1.0 + (1.18 - 1.0) * e;
  } else if (t < t2) {
    // Beat 2: Smooth glide & push-in (1.18x -> 2.15x) tight onto penstock tunnel
    const u = Math.max(0, Math.min(1, (t - t1) / (t2 - t1)));
    const e = easeInOutCubic(u);
    rawX = c1.x + (c2.x - c1.x) * e;
    rawY = c1.y + (c2.y - c1.y) * e;
    zoom = 1.18 + (2.15 - 1.18) * e;
  } else if (t < t3) {
    // Beat 3: Extreme close-up (2.15x -> 2.50x) filling ~75% of frame with turbine chamber
    const u = Math.max(0, Math.min(1, (t - t2) / (t3 - t2)));
    const e = easeInOutCubic(u);
    rawX = c2.x + (c3.x - c2.x) * e;
    rawY = c2.y + (c3.y - c2.y) * e;
    zoom = 2.15 + (2.50 - 2.15) * e;
  } else {
    // Beat 4: Pan up to copper generator (2.10x), then smooth wide pullback (2.10x -> 1.0x) to frame entire diorama
    const dur4 = tEnd - t3;
    const u = Math.max(0, Math.min(1, (t - t3) / dur4));
    if (u <= 0.20) {
      // Phase A: pan up from turbine to generator room (2.50x -> 2.10x)
      const p = easeInOutCubic(u / 0.20);
      rawX = c3.x + (c4a.x - c3.x) * p;
      rawY = c3.y + (c4a.y - c3.y) * p;
      zoom = 2.50 + (2.10 - 2.50) * p;
    } else if (u <= 0.55) {
      // Phase B: pull back smoothly across power lines to full scene (2.10x -> 1.0x)
      const p = easeInOutCubic((u - 0.20) / 0.35);
      rawX = c4a.x + (cFull.x - c4a.x) * p;
      rawY = c4a.y + (cFull.y - c4a.y) * p;
      zoom = 2.10 + (1.0 - 2.10) * p;
    } else {
      // Phase C: steady wide diorama hold (1.0x) framing dam, penstock, turbine, generator, pylon & glowing house
      rawX = cFull.x;
      rawY = cFull.y;
      zoom = 1.0;
    }
  }

  // Strict viewport clamp: ensure camera viewport never exceeds [0..1] bounds
  const halfViewW = 0.5 / zoom;
  const halfViewH = 0.5 / zoom;
  const clampedX = Math.max(halfViewW, Math.min(1.0 - halfViewW, rawX));
  const clampedY = Math.max(halfViewH, Math.min(1.0 - halfViewH, rawY));

  return {
    centerX: clampedX,
    centerY: clampedY,
    zoom,
  };
}

/**
 * Transforms normalized image coordinate [0..1] to canvas screen pixels [1080x1920].
 */
export function toScreen(
  nx: number,
  ny: number,
  camera: CameraState,
  wScreen = 1080,
  hScreen = 1920,
): { x: number; y: number } {
  const normW = 1.0 / camera.zoom;
  const normH = 1.0 / camera.zoom;
  const halfW = normW / 2;
  const halfH = normH / 2;
  const cx = Math.max(halfW, Math.min(1.0 - halfW, camera.centerX));
  const cy = Math.max(halfH, Math.min(1.0 - halfH, camera.centerY));
  const normX = cx - halfW;
  const normY = cy - halfH;

  const x = ((nx - normX) / normW) * wScreen;
  const y = ((ny - normY) / normH) * hScreen;
  return { x, y };
}

/**
 * Renders 1080x1920 @ 30fps video using @napi-rs/canvas piped directly into FFmpeg stdin.
 */
export async function renderCartoony25dVideo(params: {
  keyframePaths: string[];
  beatStarts: number[];
  totalDuration: number;
  layout: DetectedCutawayLayout;
  outputPath: string;
  rotorSpritePath?: string;
  rec?: Recorder;
}): Promise<string> {
  const { keyframePaths, beatStarts, totalDuration, layout, outputPath, rec } = params;
  const width = 1080;
  const height = 1920;
  const fps = 30;
  const totalFrames = Math.max(30, Math.round(totalDuration * fps));

  console.log(`[cartoony25d] Rendering ${totalFrames} frames (30fps, ${totalDuration.toFixed(1)}s) to ${outputPath}...`);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  // Load all 4 keyframe images
  const images = await Promise.all(keyframePaths.map((p) => loadImage(p)));
  const [img1, img2, img3, img4] = images;

  // Attempt to load transparent rotor sprite for moving_sprites
  let rotorImg: any = null;
  const candidateRotorPaths = [
    params.rotorSpritePath,
    path.join(path.dirname(keyframePaths[0]), "rotor_sprite.png"),
    path.join(path.dirname(path.dirname(keyframePaths[0])), "rotor_sprite.png"),
  ].filter(Boolean) as string[];

  for (const cp of candidateRotorPaths) {
    if (fs.existsSync(cp)) {
      try {
        rotorImg = await loadImage(cp);
        console.log(`[cartoony25d] Loaded true transparent-RGBA rotor sprite: ${cp}`);
        break;
      } catch (err) {
        console.warn(`[cartoony25d] Failed to load rotor sprite from ${cp}:`, err);
      }
    }
  }

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  const ffmpegBin = ffmpegStatic || "ffmpeg";
  const ffmpeg = spawn(
    ffmpegBin,
    [
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${width}x${height}`,
      "-r",
      String(fps),
      "-i",
      "pipe:0",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-y",
      outputPath,
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );

  const t1 = beatStarts[1] ?? 8.0;
  const t2 = beatStarts[2] ?? 16.0;
  const t3 = beatStarts[3] ?? 24.0;
  const transitionDur = 0.3; // 0.3s crisp wipe/dissolve

  for (let f = 0; f < totalFrames; f++) {
    const t = f / fps;
    const camera = computeCameraState(t, beatStarts, totalDuration, layout);

    // Viewport bounds strictly clamped to prevent any black edge bars
    const normW = 1.0 / camera.zoom;
    const normH = 1.0 / camera.zoom;
    const halfW = normW / 2;
    const halfH = normH / 2;
    const cx = Math.max(halfW, Math.min(1.0 - halfW, camera.centerX));
    const cy = Math.max(halfH, Math.min(1.0 - halfH, camera.centerY));
    const normX = cx - halfW;
    const normY = cy - halfH;

    ctx.clearRect(0, 0, width, height);

    // 1. Draw base keyframe & transition
    let baseImg = img1;
    let nextImg: typeof img1 | null = null;
    let blendAlpha = 0;

    if (t < t1) {
      baseImg = img1;
    } else if (t < t1 + transitionDur) {
      baseImg = img1;
      nextImg = img2;
      blendAlpha = (t - t1) / transitionDur;
    } else if (t < t2) {
      baseImg = img2;
    } else if (t < t2 + transitionDur) {
      baseImg = img2;
      nextImg = img3;
      blendAlpha = (t - t2) / transitionDur;
    } else if (t < t3) {
      baseImg = img3;
    } else if (t < t3 + transitionDur) {
      baseImg = img3;
      nextImg = img4;
      blendAlpha = (t - t3) / transitionDur;
    } else {
      baseImg = img4;
    }

    // Viewport cropping in pixel coordinates strictly within source image dimensions
    const sx = Math.max(0, Math.min(baseImg.width - normW * baseImg.width, normX * baseImg.width));
    const sy = Math.max(0, Math.min(baseImg.height - normH * baseImg.height, normY * baseImg.height));
    const sw = normW * baseImg.width;
    const sh = normH * baseImg.height;

    ctx.globalAlpha = 1.0;
    ctx.drawImage(baseImg, sx, sy, sw, sh, 0, 0, width, height);

    if (nextImg && blendAlpha > 0) {
      const nsx = Math.max(0, Math.min(nextImg.width - normW * nextImg.width, normX * nextImg.width));
      const nsy = Math.max(0, Math.min(nextImg.height - normH * nextImg.height, normY * nextImg.height));
      const nsw = normW * nextImg.width;
      const nsh = normH * nextImg.height;
      ctx.globalAlpha = Math.min(1.0, Math.max(0, blendAlpha));
      ctx.drawImage(nextImg, nsx, nsy, nsw, nsh, 0, 0, width, height);
      ctx.globalAlpha = 1.0;
    }

    // 2. Generic Animated Overlays (anchored in normalized coordinates)

    // A. Flow Paths: Animated flow streaks & cartoon bubbles centered inside open cutaway tubes
    if (layout.flow_paths && layout.flow_paths.length > 0) {
      for (const flow of layout.flow_paths) {
        const startIdx = Math.max(0, (flow.startBeat || 2) - 1);
        const flowStartTime = beatStarts[startIdx] ?? 0;
        if (t >= flowStartTime && flow.waypoints && flow.waypoints.length >= 2) {
          const streakCount = 8;
          const pipeWidthNorm = 0.032;
          for (let i = 0; i < streakCount; i++) {
            const frac = ((i / streakCount + t * 0.32) % 1.0);
            const latOffsetNorm = Math.sin(i * 2.1 + t * 1.8) * (pipeWidthNorm * 0.22);

            const { pt, tangent } = getPointAlongPolyline(flow.waypoints, frac);
            const normPerpX = -tangent.dy;
            const normPerpY = tangent.dx;

            const displacedX = pt.x + normPerpX * latOffsetNorm;
            const displacedY = pt.y + normPerpY * latOffsetNorm;
            const screenPt = toScreen(displacedX, displacedY, camera, width, height);

            const prevFrac = Math.max(0, frac - 0.08);
            const { pt: prevPt } = getPointAlongPolyline(flow.waypoints, prevFrac);
            const prevDisplacedX = prevPt.x + normPerpX * latOffsetNorm;
            const prevDisplacedY = prevPt.y + normPerpY * latOffsetNorm;
            const screenPrev = toScreen(prevDisplacedX, prevDisplacedY, camera, width, height);

            const pillRadius = (6.0 + (i % 3) * 1.5) * Math.min(2.0, Math.sqrt(camera.zoom));

            // Translucent fluid stream body
            ctx.strokeStyle = flow.color || "rgba(40, 184, 246, 0.45)";
            ctx.lineWidth = pillRadius * 1.8;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(screenPrev.x, screenPrev.y);
            ctx.lineTo(screenPt.x, screenPt.y);
            ctx.stroke();

            // Soft bubble cap
            ctx.fillStyle = flow.bubbleColor || "rgba(255, 255, 255, 0.75)";
            ctx.beginPath();
            ctx.arc(screenPt.x, screenPt.y, pillRadius * 0.7, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // B. Moving Sprites: True Transparent-Layer 3D Sprite for Moving Rotors
    if (layout.moving_sprites && layout.moving_sprites.length > 0) {
      for (const sprite of layout.moving_sprites) {
        const startIdx = Math.max(0, (sprite.startBeat || 2) - 1);
        const spriteStartTime = beatStarts[startIdx] ?? 0;
        if (t >= spriteStartTime) {
          const centerScreen = toScreen(sprite.cx, sprite.cy, camera, width, height);
          const radiusScreen = sprite.r * camera.zoom * width;

          ctx.save();
          // 1. Fill soft-feathered circular backing disc matching interior chamber (#232B36)
          // at (cx, cy, r * 0.96) to cleanly mask the static painted rotor underneath
          const backingRadius = radiusScreen * 0.96;
          const grad = ctx.createRadialGradient(
            centerScreen.x,
            centerScreen.y,
            backingRadius * 0.70,
            centerScreen.x,
            centerScreen.y,
            backingRadius,
          );
          grad.addColorStop(0, "#232B36");
          grad.addColorStop(0.85, "#232B36");
          grad.addColorStop(1.0, "rgba(35, 43, 54, 0.0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(centerScreen.x, centerScreen.y, backingRadius, 0, Math.PI * 2);
          ctx.fill();

          // 2. Rotate smoothly at degPerSec (~160 deg/s) centered dead-on (cx, cy)
          const degPerSec = sprite.degPerSec || 160;
          const rotationAngle = (t - spriteStartTime) * ((degPerSec * Math.PI) / 180);

          ctx.translate(centerScreen.x, centerScreen.y);
          ctx.rotate(rotationAngle);

          if (rotorImg) {
            const drawD = radiusScreen * 2.0;
            ctx.drawImage(rotorImg, -drawD / 2, -drawD / 2, drawD, drawD);
          } else {
            // Stylized procedural fallback rotor with curved blades
            const bladeCount = 6;
            ctx.fillStyle = "#F59E0B";
            ctx.beginPath();
            ctx.arc(0, 0, radiusScreen * 0.28, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#FBBF24";
            ctx.lineWidth = Math.max(3, radiusScreen * 0.16);
            ctx.lineCap = "round";
            for (let b = 0; b < bladeCount; b++) {
              const ang = (b * Math.PI * 2) / bladeCount;
              ctx.beginPath();
              ctx.arc(Math.cos(ang) * radiusScreen * 0.38, Math.sin(ang) * radiusScreen * 0.38, radiusScreen * 0.45, ang, ang + Math.PI * 0.45);
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }
    }

    // C. Heat Glows: Gentle pulsing warm-orange/amber thermal glow over heating boiler
    if (layout.heat_glows && layout.heat_glows.length > 0) {
      for (const glow of layout.heat_glows) {
        const startIdx = Math.max(0, (glow.startBeat || 3) - 1);
        const glowStartTime = beatStarts[startIdx] ?? 0;
        if (t >= glowStartTime) {
          const centerScreen = toScreen(glow.cx, glow.cy, camera, width, height);
          const rxScreen = glow.rx * camera.zoom * width;
          const ryScreen = glow.ry * camera.zoom * height;

          // Pulsing alpha between 0.25 and 0.55
          const pulseAlpha = 0.38 + 0.18 * Math.sin((t - glowStartTime) * 3.8);

          ctx.save();
          ctx.translate(centerScreen.x, centerScreen.y);
          ctx.scale(1.0, ryScreen / rxScreen);

          const glowGrad = ctx.createRadialGradient(0, 0, rxScreen * 0.15, 0, 0, rxScreen);
          glowGrad.addColorStop(0, `rgba(255, 237, 213, ${pulseAlpha.toFixed(2)})`);
          glowGrad.addColorStop(0.45, `rgba(249, 115, 22, ${(pulseAlpha * 0.8).toFixed(2)})`);
          glowGrad.addColorStop(1.0, "rgba(249, 115, 22, 0)");

          ctx.fillStyle = glowGrad;
          ctx.beginPath();
          ctx.arc(0, 0, rxScreen, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // D. Pour Streams: Animated flowing liquid stream with scrolling highlights and splash ripples
    if (layout.pour_streams && layout.pour_streams.length > 0) {
      for (const stream of layout.pour_streams) {
        const startIdx = Math.max(0, (stream.startBeat || 4) - 1);
        const streamStartTime = beatStarts[startIdx] ?? 0;
        if (t >= streamStartTime) {
          const topScreen = toScreen(stream.x, stream.yTop, camera, width, height);
          const bottomScreen = toScreen(stream.x, stream.yBottom, camera, width, height);
          const streamWidthScreen = (stream.width || 0.018) * camera.zoom * width;

          ctx.save();
          // 1. Main stream body
          ctx.strokeStyle = stream.color || "#451A03"; // Rich espresso dark brown
          ctx.lineWidth = streamWidthScreen;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(topScreen.x, topScreen.y);
          ctx.lineTo(bottomScreen.x, bottomScreen.y);
          ctx.stroke();

          // 2. Scrolling specular highlight dashes
          const streamLen = bottomScreen.y - topScreen.y;
          if (streamLen > 10) {
            const dashCount = 3;
            for (let d = 0; d < dashCount; d++) {
              const dashPhase = ((t - streamStartTime) * 2.2 + d / dashCount) % 1.0;
              const dashY = topScreen.y + dashPhase * streamLen;
              ctx.strokeStyle = "rgba(254, 240, 138, 0.75)"; // Warm golden crema highlight
              ctx.lineWidth = streamWidthScreen * 0.35;
              ctx.beginPath();
              ctx.moveTo(topScreen.x - streamWidthScreen * 0.15, dashY);
              ctx.lineTo(topScreen.x - streamWidthScreen * 0.15, Math.min(bottomScreen.y, dashY + streamLen * 0.18));
              ctx.stroke();
            }
          }

          // 3. Splash ripples / foam disc at bottom of pour stream
          const rippleCount = 3;
          for (let r = 0; r < rippleCount; r++) {
            const ripplePhase = ((t - streamStartTime) * 3.0 + r / rippleCount) % 1.0;
            const rippleR = (streamWidthScreen * 0.8) + ripplePhase * streamWidthScreen * 2.2;
            const rippleAlpha = (1.0 - ripplePhase) * 0.70;
            ctx.strokeStyle = `rgba(253, 230, 138, ${rippleAlpha.toFixed(2)})`; // Golden foam ring
            ctx.lineWidth = Math.max(1.5, 2.0 * camera.zoom);
            ctx.beginPath();
            ctx.ellipse(bottomScreen.x, bottomScreen.y, rippleR * 1.5, rippleR * 0.6, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    // E. Rotation Arcs: Crisp stylized curved motion-arc arrows around rotating parts
    if (layout.rotation_arcs && layout.rotation_arcs.length > 0) {
      for (const arc of layout.rotation_arcs) {
        const startIdx = Math.max(0, (arc.startBeat || 2) - 1);
        const arcStartTime = beatStarts[startIdx] ?? 0;
        if (t >= arcStartTime) {
          const centerScreen = toScreen(arc.cx, arc.cy, camera, width, height);
          const radiusScreen = arc.r * camera.zoom * width;

          const arcCount = 3;
          const rotationAngle = (t - arcStartTime) * 3.8;
          for (let a = 0; a < arcCount; a++) {
            const startAngle = rotationAngle + (a * Math.PI * 2) / arcCount;
            const sweep = Math.PI * 0.38;
            const endAngle = startAngle + sweep;
            const arcR = radiusScreen * 1.08;

            ctx.strokeStyle = arc.color || "rgba(255, 235, 130, 0.9)";
            ctx.lineWidth = Math.max(2.5, 3.5 * camera.zoom);
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.arc(centerScreen.x, centerScreen.y, arcR, startAngle, endAngle);
            ctx.stroke();

            // Arrowhead at endAngle
            const tipX = centerScreen.x + Math.cos(endAngle) * arcR;
            const tipY = centerScreen.y + Math.sin(endAngle) * arcR;
            const arrowTangentX = -Math.sin(endAngle);
            const arrowTangentY = Math.cos(endAngle);
            const arrowNormX = -arrowTangentY;
            const arrowNormY = arrowTangentX;
            const arrowLen = Math.max(7, 9 * camera.zoom);
            const arrowWid = Math.max(4, 5.5 * camera.zoom);

            ctx.fillStyle = arc.color || "rgba(255, 245, 180, 0.95)";
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(
              tipX - arrowTangentX * arrowLen + arrowNormX * arrowWid,
              tipY - arrowTangentY * arrowLen + arrowNormY * arrowWid,
            );
            ctx.lineTo(
              tipX - arrowTangentX * arrowLen - arrowNormX * arrowWid,
              tipY - arrowTangentY * arrowLen - arrowNormY * arrowWid,
            );
            ctx.closePath();
            ctx.fill();
          }

          // Subtle splash/droplet accent at base of rotating part
          const splashCount = 6;
          for (let s = 0; s < splashCount; s++) {
            const splashPhase = ((t - arcStartTime) * 4.0 + s * 0.33) % 1.0;
            const splashAngle = Math.PI * 0.25 + (s / splashCount) * Math.PI * 0.50;
            const splashDist = radiusScreen * (0.85 + splashPhase * 0.5);
            const sx = centerScreen.x + Math.cos(splashAngle) * splashDist;
            const sy = centerScreen.y + Math.sin(splashAngle) * splashDist;
            const alpha = (1.0 - splashPhase) * 0.85;

            ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, Math.max(1.5, 3.0 * Math.sqrt(camera.zoom) * (1.0 - splashPhase * 0.4)), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // C. Pulse Paths: Glowing heat/electrical pulses traveling along coils or conduits
    if (layout.pulse_paths && layout.pulse_paths.length > 0) {
      for (const pulse of layout.pulse_paths) {
        const startIdx = Math.max(0, (pulse.startBeat || 3) - 1);
        const pulseStartTime = beatStarts[startIdx] ?? 0;
        if (t >= pulseStartTime && pulse.waypoints && pulse.waypoints.length >= 2) {
          const pulseCount = 2;
          for (let p = 0; p < pulseCount; p++) {
            const frac = ((p / pulseCount + (t - pulseStartTime) * 0.35) % 1.0);
            const { pt } = getPointAlongPolyline(pulse.waypoints, frac);
            const sp = toScreen(pt.x, pt.y, camera, width, height);

            // Soft outer glow
            ctx.fillStyle = pulse.color ? `${pulse.color}66` : "rgba(251, 191, 36, 0.45)";
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 10 * Math.sqrt(camera.zoom), 0, Math.PI * 2);
            ctx.fill();

            // Inner crisp core
            ctx.fillStyle = "#FFFFFF";
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 4 * Math.sqrt(camera.zoom), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // D. Steam Plumes: Gentle rising soft-white cartoon steam puffs
    if (layout.steam_plumes && layout.steam_plumes.length > 0) {
      for (const plume of layout.steam_plumes) {
        const startIdx = Math.max(0, (plume.startBeat || 4) - 1);
        const steamStartTime = beatStarts[startIdx] ?? 0;
        if (t >= steamStartTime) {
          const puffCount = 5;
          for (let p = 0; p < puffCount; p++) {
            const phase = ((t - steamStartTime) * 0.45 + p / puffCount) % 1.0;
            // Puffs rise upward and drift gently horizontally
            const riseNormY = plume.y - phase * 0.12;
            const driftNormX = plume.x + Math.sin(phase * 4.0 + p) * 0.015;
            const sp = toScreen(driftNormX, riseNormY, camera, width, height);

            const puffRadius = (8 + phase * 18) * Math.min(2.0, Math.sqrt(camera.zoom));
            const alpha = Math.sin(phase * Math.PI) * 0.55;

            ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, puffRadius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Pipe raw RGBA frame to FFmpeg stdin
    const rawBuffer = ctx.getImageData(0, 0, width, height).data;
    const ok = ffmpeg.stdin.write(rawBuffer);
    if (!ok) {
      await new Promise<void>((resolve) => ffmpeg.stdin.once("drain", resolve));
    }

    if (f % 150 === 0 && rec?.stageProgress) {
      const pct = Math.round((f / totalFrames) * 100);
      await rec.stageProgress("ANIMATING", "animator", pct, `Rendering 2.5D animation (${pct}%)`);
    }
  }

  ffmpeg.stdin.end();

  await new Promise<void>((resolve, reject) => {
    ffmpeg.on("close", (code) => {
      if (code === 0) {
        console.log(`[cartoony25d] FFmpeg successfully rendered ${outputPath}`);
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with non-zero code: ${code}`));
      }
    });
    ffmpeg.on("error", reject);
  });

  return outputPath;
}

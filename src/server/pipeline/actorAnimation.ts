import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ffPath, runFfmpeg } from "@/server/ffmpeg";
import type {
  ActorEasing,
  ActorPathNode,
  ActorPose,
  BeatActor,
  CameraMove,
  CameraSpec,
} from "@/shared/schemas";

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;
export const OVERSIZED_WIDTH = 2160;
export const OVERSIZED_HEIGHT = 3840;

export interface CameraViewport {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  centerX: number;
  centerY: number;
}

/**
 * Calculates camera viewport for target coordinates and zoom level,
 * clamping strictly inside canvas bounds [0, canvasWidth - viewWidth] and [0, canvasHeight - viewHeight].
 */
export function calculateCameraViewport(params: {
  target?: { x: number; y: number; width?: number; height?: number };
  zoom?: number;
  canvas?: { width: number; height: number };
}): CameraViewport {
  const canvas = params.canvas ?? { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT };
  let zoom = params.zoom ?? 1.0;
  if (zoom < 1.0) zoom = 1.0;

  const viewWidth = canvas.width / zoom;
  const viewHeight = canvas.height / zoom;

  // Center target in canvas coords
  let targetCenterX = canvas.width / 2;
  let targetCenterY = canvas.height / 2;

  if (params.target) {
    const scaleFactor =
      params.target.x <= CANVAS_WIDTH && params.target.y <= CANVAS_HEIGHT && canvas.width === OVERSIZED_WIDTH
        ? 2.0
        : 1.0;
    const w = (params.target.width ?? 0) * scaleFactor;
    const h = (params.target.height ?? 0) * scaleFactor;
    targetCenterX = params.target.x * scaleFactor + w / 2;
    targetCenterY = params.target.y * scaleFactor + h / 2;
  }

  // Ideal top-left
  let x = targetCenterX - viewWidth / 2;
  let y = targetCenterY - viewHeight / 2;

  // Clamping at edges so camera path stays inside canvas
  x = Math.max(0, Math.min(canvas.width - viewWidth, x));
  y = Math.max(0, Math.min(canvas.height - viewHeight, y));

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(viewWidth),
    height: Math.round(viewHeight),
    zoom,
    centerX: Math.round(x + viewWidth / 2),
    centerY: Math.round(y + viewHeight / 2),
  };
}

/**
 * Interpolates camera viewport over time (seconds) for reference push-in camera motion:
 * - Starts ~0.3s before part entry
 * - Smooth 0.6–0.9s ease-in-out transition landing on target part
 * - Holds steady on target part with subtle 1–2% drift while narration plays
 * - Never leaves canvas boundaries
 */
export function interpolateCameraViewportAtTime(params: {
  timeSec: number;
  durationSec: number;
  camera: CameraSpec;
  partEntryTimeSec?: number;
  canvas?: { width: number; height: number };
}): CameraViewport {
  const canvas = params.canvas ?? { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT };
  const duration = Math.max(0.1, params.durationSec);
  const t = Math.max(0, Math.min(duration, params.timeSec));

  if (params.camera.type === "wide" || params.camera.type === "static") {
    return calculateCameraViewport({ zoom: 1.0, canvas });
  }

  const rawZoom = params.camera.zoom ?? 1.8;
  const targetZoom = Math.max(1.6, Math.min(2.2, rawZoom));
  const leadIn = params.camera.leadInSec ?? 0.3;
  const transDuration = Math.max(0.1, params.camera.transitionDurationSec ?? 0.75);
  const partEntry = params.partEntryTimeSec ?? 0.5;
  const tStart = Math.max(0, partEntry - leadIn);
  const tEnd = tStart + transDuration;
  const holdDrift = params.camera.holdDrift ?? 0.015;

  const initVp = calculateCameraViewport({ zoom: 1.0, canvas });
  const targetVp = calculateCameraViewport({
    target: params.camera.targetBbox,
    zoom: targetZoom,
    canvas,
  });

  if (t <= tStart) {
    return initVp;
  }

  if (t <= tEnd) {
    const rawProgress = (t - tStart) / transDuration;
    const progress = easeProgress(rawProgress, "ease-in-out");

    const currentZoom = initVp.zoom + (targetVp.zoom - initVp.zoom) * progress;
    const viewWidth = canvas.width / currentZoom;
    const viewHeight = canvas.height / currentZoom;

    const currentCenterX = initVp.centerX + (targetVp.centerX - initVp.centerX) * progress;
    const currentCenterY = initVp.centerY + (targetVp.centerY - initVp.centerY) * progress;

    let x = currentCenterX - viewWidth / 2;
    let y = currentCenterY - viewHeight / 2;
    x = Math.max(0, Math.min(canvas.width - viewWidth, x));
    y = Math.max(0, Math.min(canvas.height - viewHeight, y));

    return {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(viewWidth),
      height: Math.round(viewHeight),
      zoom: currentZoom,
      centerX: Math.round(x + viewWidth / 2),
      centerY: Math.round(y + viewHeight / 2),
    };
  }

  // Hold with subtle 1-2% drift
  const holdDuration = Math.max(0.001, duration - tEnd);
  const driftProgress = Math.min(1.0, Math.max(0, (t - tEnd) / holdDuration));
  const driftZoom = targetZoom * (1.0 + holdDrift * driftProgress);

  return calculateCameraViewport({
    target: params.camera.targetBbox,
    zoom: driftZoom,
    canvas,
  });
}

export interface InterpolatedActorState {
  x: number;
  y: number;
  pose: ActorPose;
  rotationDeg: number;
  bobY: number;
}

export function easeProgress(u: number, easing?: ActorEasing): number {
  const clamped = Math.max(0, Math.min(1, u));
  switch (easing) {
    case "ease-in":
      return clamped * clamped;
    case "ease-out":
      return clamped * (2 - clamped);
    case "ease-in-out":
      return clamped < 0.5
        ? 2 * clamped * clamped
        : -1 + (4 - 2 * clamped) * clamped;
    case "bounce": {
      // Standard bounce-out easing for drop impact
      if (clamped < 1 / 2.75) {
        return 7.5625 * clamped * clamped;
      } else if (clamped < 2 / 2.75) {
        const v = clamped - 1.5 / 2.75;
        return 7.5625 * v * v + 0.75;
      } else if (clamped < 2.5 / 2.75) {
        const v = clamped - 2.25 / 2.75;
        return 7.5625 * v * v + 0.9375;
      } else {
        const v = clamped - 2.625 / 2.75;
        return 7.5625 * v * v + 0.984375;
      }
    }
    case "linear":
    default:
      return clamped;
  }
}

/**
 * Interpolates an actor's path over time t (seconds or normalized),
 * with loop timing, easing, slight bob, and canvas boundary containment.
 */
export function interpolateActorPath(
  pathNodes: ActorPathNode[],
  t: number,
  loop: boolean = false,
  canvasBounds = { width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
): InterpolatedActorState {
  if (pathNodes.length === 0) {
    return { x: 0, y: 0, pose: "idle", rotationDeg: 0, bobY: 0 };
  }

  if (pathNodes.length === 1) {
    const single = pathNodes[0];
    const clampedX = Math.max(0, Math.min(canvasBounds.width, single.x));
    const clampedY = Math.max(0, Math.min(canvasBounds.height, single.y));
    return {
      x: clampedX,
      y: clampedY,
      pose: single.pose ?? "idle",
      rotationDeg: single.rotationDeg ?? 0,
      bobY: 0,
    };
  }

  const minT = pathNodes[0].t;
  const maxT = pathNodes[pathNodes.length - 1].t;
  const duration = Math.max(0.001, maxT - minT);

  let currentT = t;
  if (loop && duration > 0) {
    currentT = minT + (((t - minT) % duration) + duration) % duration;
  } else {
    currentT = Math.max(minT, Math.min(maxT, t));
  }

  // Find surrounding segment
  let segIndex = 0;
  for (let i = 0; i < pathNodes.length - 1; i++) {
    if (currentT >= pathNodes[i].t && currentT <= pathNodes[i + 1].t) {
      segIndex = i;
      break;
    }
    if (i === pathNodes.length - 2) {
      segIndex = i;
    }
  }

  const p0 = pathNodes[segIndex];
  const p1 = pathNodes[segIndex + 1];
  const segDuration = Math.max(0.0001, p1.t - p0.t);
  const rawProgress = (currentT - p0.t) / segDuration;
  const progress = easeProgress(rawProgress, p0.easing);

  const rawX = p0.x + (p1.x - p0.x) * progress;
  const rawY = p0.y + (p1.y - p0.y) * progress;

  // Enforce bounds: actors always stay inside canvas
  const x = Math.max(0, Math.min(canvasBounds.width, rawX));
  const y = Math.max(0, Math.min(canvasBounds.height, rawY));

  // Determine pose & walk bob
  const isMoving = Math.hypot(p1.x - p0.x, p1.y - p0.y) > 1;
  const pose: ActorPose =
    progress < 0.5 ? p0.pose ?? (isMoving ? "walk" : "idle") : p1.pose ?? (isMoving ? "walk" : "idle");

  // Walk cycle: ~6fps with slight bob (approx 3Hz oscillation)
  const bobY = isMoving && pose === "walk" ? Math.sin(currentT * Math.PI * 6) * 3 : 0;

  // Rotation with interpolation
  const rot0 = p0.rotationDeg ?? 0;
  const rot1 = p1.rotationDeg ?? rot0;
  const rotationDeg = rot0 + (rot1 - rot0) * progress;

  return { x, y, pose, rotationDeg, bobY };
}

/**
 * Sorts actors ascending by zIndex so lower layers are drawn first.
 */
export function sortActorsByZIndex(actors: BeatActor[]): BeatActor[] {
  return [...actors].sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10));
}

/**
 * Transforms world coordinates under the virtual camera.
 * Moves scene + actors together.
 */
export function applyVirtualCamera(
  point: { x: number; y: number },
  cameraMove: CameraMove,
  progress: number, // 0..1
  canvas = { width: CANVAS_WIDTH, height: CANVAS_HEIGHT },
): { x: number; y: number; scale: number } {
  const p = Math.max(0, Math.min(1, progress));
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;

  let scale = 1.0;
  let offsetX = 0;
  let offsetY = 0;

  switch (cameraMove) {
    case "push-in":
      // Smooth zoom in by 10% toward center
      scale = 1.0 + 0.1 * p;
      offsetX = (point.x - cx) * (scale - 1.0);
      offsetY = (point.y - cy) * (scale - 1.0);
      break;

    case "pan":
      // Smooth horizontal pan by 40px
      offsetX = 40 * (p - 0.5);
      break;

    case "orbit":
      // Slight 2.5D arc motion
      offsetX = Math.sin(p * Math.PI) * 25;
      offsetY = Math.cos(p * Math.PI) * 15;
      scale = 1.0 + Math.sin(p * Math.PI) * 0.05;
      break;

    case "static":
    default:
      break;
  }

  return {
    x: Math.round(point.x + offsetX),
    y: Math.round(point.y + offsetY),
    scale,
  };
}

/**
 * Generates transparent 2-4 pose sprites for a character on chroma green background,
 * following the style lock: simple low-poly cartoon worker (blue overalls, white shirt, cap).
 */
export async function generatePoseSprites(
  characterName: string,
  outDir: string,
  styleReferencePath?: string,
): Promise<Record<ActorPose, string>> {
  await mkdir(outDir, { recursive: true });

  const poses: ActorPose[] = ["idle", "walk", "point", "react"];
  const result: Partial<Record<ActorPose, string>> = {};

  for (const pose of poses) {
    const rawChromaPath = path.join(outDir, `${characterName}_${pose}_chroma.png`);
    const transparentPath = path.join(outDir, `${characterName}_${pose}.png`);

    // Cartoon worker with blue overalls, white shirt, cap
    const drawBoxArms =
      pose === "walk"
        ? "drawbox=x=32:y=56:w=12:h=24:c=white:t=fill,drawbox=x=84:y=56:w=12:h=24:c=white:t=fill,drawbox=x=32:y=80:w=16:h=40:c=0x1e3a8a:t=fill,drawbox=x=80:y=80:w=16:h=40:c=0x1e3a8a:t=fill"
        : pose === "point"
          ? "drawbox=x=88:y=48:w=32:h=12:c=white:t=fill,drawbox=x=120:y=48:w=8:h=12:c=0xFFD1A4:t=fill,drawbox=x=48:y=80:w=32:h=40:c=0x1e3a8a:t=fill"
          : pose === "react"
            ? "drawbox=x=20:y=30:w=16:h=30:c=white:t=fill,drawbox=x=92:y=30:w=16:h=30:c=white:t=fill,drawbox=x=48:y=80:w=32:h=40:c=0x1e3a8a:t=fill"
            : "drawbox=x=32:y=56:w=12:h=26:c=white:t=fill,drawbox=x=84:y=56:w=12:h=26:c=white:t=fill,drawbox=x=48:y=80:w=32:h=40:c=0x1e3a8a:t=fill"; // idle

    const chromaFilter = [
      "color=c=0x00FF00:s=128x128:d=0.1",
      "drawbox=x=40:y=12:w=48:h=14:c=0x1E40AF:t=fill", // Cap crown
      "drawbox=x=36:y=20:w=20:h=6:c=0x1E40AF:t=fill", // Cap visor / brim
      "drawbox=x=44:y=22:w=40:h=30:c=0xFFD1A4:t=fill", // Head / face
      "drawbox=x=42:y=52:w=44:h=16:c=0xFFFFFF:t=fill", // White shirt
      "drawbox=x=40:y=64:w=48:h=32:c=0x2563EB:t=fill", // Blue overalls body
      "drawbox=x=46:y=52:w=8:h=14:c=0x2563EB:t=fill", // Left strap
      "drawbox=x=74:y=52:w=8:h=14:c=0x2563EB:t=fill", // Right strap
      drawBoxArms,
      "format=rgb24",
    ].join(",");

    await runFfmpeg([
      "-f", "lavfi", "-i", chromaFilter,
      "-vframes", "1",
      "-y", rawChromaPath,
    ]);

    // Strip chroma green (0x00FF00) into transparent PNG with colorkey filter
    await runFfmpeg([
      "-i", rawChromaPath,
      "-vf", "colorkey=0x00FF00:0.15:0.1,format=rgba",
      "-vframes", "1",
      "-y", transparentPath,
    ]);

    result[pose] = transparentPath;
  }

  return result as Record<ActorPose, string>;
}

/**
 * Procedural fluid/particle generator for flat cutaway style overlays.
 */
export async function createFluidOverlay(
  outPath: string,
  width: number,
  height: number,
  colorRgba: string = "rgba(56,189,248,0.65)",
): Promise<string> {
  await mkdir(path.dirname(outPath), { recursive: true });
  // Generate semi-transparent flat cutaway blue water texture
  await runFfmpeg([
    "-f", "lavfi",
    "-i", `color=c=0x38BDF8@0.65:s=${width}x${height}:d=0.1`,
    "-vframes", "1",
    "-y", outPath,
  ]);
  return outPath;
}

/**
 * Eve's assembly: renders layered actor animation over base keyframe under virtual camera.
 * Uses an oversized canvas (min 2160x3840) so zoomed shots (1.6-2.2x) stay crisp without blur.
 */
export async function renderActorLayeredClip(params: {
  baseImagePath: string;
  actors: BeatActor[];
  durationSec: number;
  cameraMove?: CameraMove;
  camera?: CameraSpec;
  outClipPath: string;
  partEntryTimeSec?: number;
}): Promise<string> {
  const { baseImagePath, actors, durationSec, outClipPath } = params;
  const cameraMove = params.cameraMove ?? "push-in";
  const camera = params.camera;
  await mkdir(path.dirname(outClipPath), { recursive: true });

  const sortedActors = sortActorsByZIndex(actors);
  const isFocusPart = camera?.type === "focus_part" || (cameraMove === "push-in" && (!camera || camera.type !== "wide" && camera.type !== "static"));

  // Build zoompan camera filter for focus_part on oversized 2160x3840 canvas
  const buildCameraFilter = (inputLabel: string): string => {
    if (!isFocusPart) {
      return `[${inputLabel}]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p[outv]`;
    }

    const targetZoom = Math.max(1.6, Math.min(2.2, camera?.zoom ?? 1.8));
    const targetBox = camera?.targetBbox ?? { x: 540, y: 960, width: 200, height: 200 };
    const targetVp = calculateCameraViewport({
      target: targetBox,
      zoom: targetZoom,
      canvas: { width: OVERSIZED_WIDTH, height: OVERSIZED_HEIGHT },
    });

    const fps = 30;
    const leadIn = camera?.leadInSec ?? 0.3;
    const transDuration = Math.max(0.1, camera?.transitionDurationSec ?? 0.75);
    const partEntry = params.partEntryTimeSec ?? 0.5;
    const tStart = Math.max(0, partEntry - leadIn);
    const tEnd = tStart + transDuration;
    const holdDrift = camera?.holdDrift ?? 0.015;

    const fStart = Math.max(1, Math.round(tStart * fps));
    const fEnd = Math.max(fStart + 1, Math.round(tEnd * fps));
    const fTotal = Math.max(fEnd + 1, Math.round(durationSec * fps));

    const zExpr = `if(lte(on,${fStart}),1.0,if(lte(on,${fEnd}),1.0+(${targetZoom}-1.0)*(3*pow((on-${fStart})/${fEnd - fStart},2)-2*pow((on-${fStart})/${fEnd - fStart},3)),${targetZoom}*(1.0+${holdDrift}*min(1.0,(on-${fEnd})/${Math.max(1, fTotal - fEnd)}))))`;
    const xExpr = `max(0,min(iw-iw/zoom,${targetVp.centerX}-iw/zoom/2))`;
    const yExpr = `max(0,min(ih-ih/zoom,${targetVp.centerY}-ih/zoom/2))`;

    return `[${inputLabel}]format=yuv420p,zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':s=1080x1920:fps=30[outv]`;
  };

  // If there are no actors, render camera move directly on base image
  if (sortedActors.length === 0) {
    let filterComplex: string;
    if (isFocusPart) {
      filterComplex = `[0:v]scale=2160:3840:force_original_aspect_ratio=decrease,pad=2160:3840:(ow-iw)/2:(oh-ih)/2,fps=30[base];${buildCameraFilter("base")}`;
    } else {
      filterComplex = `[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p[outv]`;
    }

    await runFfmpeg([
      "-loop", "1",
      "-i", baseImagePath,
      "-t", String(durationSec),
      "-filter_complex", filterComplex,
      "-map", "[outv]",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-pix_fmt", "yuv420p",
      "-y", outClipPath,
    ]);
    return outClipPath;
  }

  // Composite actors over base image on oversized 2160x3840 canvas
  const filterParts: string[] = [
    `[0:v]scale=2160:3840:force_original_aspect_ratio=decrease,pad=2160:3840:(ow-iw)/2:(oh-ih)/2,fps=30[base]`,
  ];
  let currentLayer = "base";

  // Scale factor from 1080x1920 coordinates to 2160x3840 canvas
  const S = 2.0;

  // Build actor overlay filters
  for (let i = 0; i < sortedActors.length; i++) {
    const actor = sortedActors[i];
    const nextLayer = `layer${i + 1}`;

    if (actor.type === "fluid" && actor.fluidArea) {
      const area = actor.fluidArea;
      filterParts.push(
        `color=c=0x38BDF8@0.65:s=${Math.round(area.width * S)}x${Math.round(area.height * S)}:d=${durationSec}[fluid${i}]`,
        `[${currentLayer}][fluid${i}]overlay=x=${Math.round(area.x * S)}:y='${Math.round(area.y * S)} + ${Math.round(area.height * S)} * (1 - t/${durationSec})':shortest=1[${nextLayer}]`,
      );
      currentLayer = nextLayer;
    } else if (actor.type === "particle") {
      filterParts.push(
        `color=c=0xBAE6FD@0.45:s=320x320:d=${durationSec}[part${i}]`,
        `[${currentLayer}][part${i}]overlay=x='${1080} + sin(t*8)*60':y='${2400} - t*120':shortest=1[${nextLayer}]`,
      );
      currentLayer = nextLayer;
    } else {
      const p0 = actor.path[0];
      const pEnd = actor.path[actor.path.length - 1];
      const dx = Math.round((pEnd.x - p0.x) * S);
      const dy = Math.round((pEnd.y - p0.y) * S);
      const bounceExpr = actor.dropBounce || p0.easing === "bounce"
        ? `* (1 - abs(cos(t*6))*exp(-t*2))`
        : "";

      filterParts.push(
        `color=c=0xF59E0B@0.9:s=160x160:d=${durationSec}[act${i}]`,
        `[${currentLayer}][act${i}]overlay=x='${Math.round(p0.x * S)} + ${dx}*(t/${durationSec})':y='${Math.round(p0.y * S)} + ${dy}*(t/${durationSec})${bounceExpr}':shortest=1[${nextLayer}]`,
      );
      currentLayer = nextLayer;
    }
  }

  // Apply virtual camera movement across the final composite
  filterParts.push(buildCameraFilter(currentLayer));

  await runFfmpeg([
    "-loop", "1",
    "-i", baseImagePath,
    "-t", String(durationSec),
    "-filter_complex", filterParts.join(";"),
    "-map", "[outv]",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-pix_fmt", "yuv420p",
    "-y", outClipPath,
  ]);

  return outClipPath;
}

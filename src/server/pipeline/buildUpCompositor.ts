import { copyFile, mkdir, rm } from "node:fs/promises";
import fs from "node:fs";
import path from "node:path";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import type { BeatActor, CameraSpec, FlowPath, SystemGraph, SystemPart } from "@/shared/schemas";
import {
  calculateCameraViewport,
  OVERSIZED_HEIGHT,
  OVERSIZED_WIDTH,
  sortActorsByZIndex,
} from "./actorAnimation";
import { isPointInOpenSky } from "./pipeVision";

export interface PopInOptions {
  revealPath: string;
  bbox: { x: number; y: number; w: number; h: number };
  durationSec: number;
  outClipPath: string;
  partKind?: string;
}

export interface PopInResult {
  padW: number;
  padH: number;
  padX: number;
  padY: number;
  clipPath: string;
}

export interface FlowSegment {
  p0: { x: number; y: number };
  p1: { x: number; y: number };
}

export const POP_IN_SCALES = [0.80, 0.94, 1.05, 1.08, 1.02, 0.98, 0.99, 1.0];
export const WIPE_STEPS = [0.12, 0.25, 0.4, 0.55, 0.7, 0.83, 0.92, 0.98, 1.0];

/**
 * Pre-renders an active construction animation for the newly revealed component:
 * - Pipes & mains: fast smooth directional wipe extending smoothly along the pipe's axis over ~350ms.
 * - Vertical structures & components: drop-in from slightly above or pop-up from ground with a snappy
 *   250-300ms spring overshoot bounce (0.8 -> 1.08 -> 0.98 -> 1.0).
 * Holds finished state for remainder of shot with full alpha transparency.
 */
export async function generatePopInClip(opts: PopInOptions): Promise<PopInResult> {
  const { revealPath, bbox, durationSec, outClipPath, partKind = "" } = opts;
  await mkdir(path.dirname(outClipPath), { recursive: true });

  let bw = Math.max(4, Math.round(bbox.w));
  let bh = Math.max(4, Math.round(bbox.h));
  if (bw % 2 !== 0) bw++;
  if (bh % 2 !== 0) bh++;

  // Container padded to allow 1.08 peak overshoot without clipping (must be even dimensions)
  let padW = Math.ceil(bw * 1.20);
  let padH = Math.ceil(bh * 1.20);
  if (padW % 2 !== 0) padW++;
  if (padH % 2 !== 0) padH++;

  const padX = Math.round(bbox.x - (padW - bw) / 2);
  const padY = Math.round(bbox.y - (padH - bh) / 2);

  const k = partKind.toLowerCase();
  const isPipe = k === "pipe" || k === "main" || k.includes("pipe") || k.includes("line");
  const isUnderground = k.includes("underground") || k.includes("valve") || k.includes("pump");

  if (isPipe) {
    const isHorizontal = bw >= bh;
    const steps = WIPE_STEPS;
    const splits = steps.map((_, i) => `[f${i}]`).join("");
    const wipeFilters = steps
      .map((s, i) => {
        if (isHorizontal) {
          let sw = Math.max(2, Math.round(bw * s));
          if (sw % 2 !== 0) sw++;
          return `[f${i}]crop=${sw}:${bh}:0:0,pad=${padW}:${padH}:(ow-${bw})/2:(oh-${bh})/2:color=0x00000000[p${i}]`;
        } else {
          let sh = Math.max(2, Math.round(bh * s));
          if (sh % 2 !== 0) sh++;
          return `[f${i}]crop=${bw}:${sh}:0:${bh - sh},pad=${padW}:${padH}:(ow-${bw})/2:(oh-${bh})/2+(${bh}-${sh}):color=0x00000000[p${i}]`;
        }
      })
      .join(";");
    const concatInputs = steps.map((_, i) => `[p${i}]`).join("");
    const remainingSec = Math.max(0.1, durationSec - 0.35);
    const filter = `[0:v]scale=${bw}:${bh},setsar=1[scaled];[scaled]split=${steps.length}${splits};${wipeFilters};${concatInputs}concat=n=${steps.length}:v=1:a=0,tpad=stop_mode=clone:stop_duration=${remainingSec}[outv]`;

    await runFfmpeg([
      "-i", revealPath,
      "-filter_complex", filter,
      "-map", "[outv]",
      "-c:v", "png",
      "-r", "30",
      "-y", outClipPath,
    ]);

    return { padW, padH, padX, padY, clipPath: outClipPath };
  }

  const scales = POP_IN_SCALES;
  const splits = scales.map((_, i) => `[f${i}]`).join("");
  const startDy = isUnderground ? 20 : -20;
  const scaleFilters = scales
    .map((s, i) => {
      let sw = Math.max(2, Math.round(bw * s));
      let sh = Math.max(2, Math.round(bh * s));
      if (sw % 2 !== 0) sw++;
      if (sh % 2 !== 0) sh++;
      // Subtle vertical translation accompanying spring bounce
      const dy = Math.round(startDy * (1.0 - Math.min(1.0, s)));
      const topPad = Math.max(0, Math.round((padH - sh) / 2 + dy));
      return `[f${i}]scale=${sw}:${sh},setsar=1,pad=${padW}:${padH}:(ow-iw)/2:${topPad}:color=0x00000000[p${i}]`;
    })
    .join(";");
  const concatInputs = scales.map((_, i) => `[p${i}]`).join("");
  const remainingSec = Math.max(0.1, durationSec - 0.267);
  const filter = `[0:v]scale=${bw}:${bh},setsar=1[scaled];[scaled]split=${scales.length}${splits};${scaleFilters};${concatInputs}concat=n=${scales.length}:v=1:a=0,tpad=stop_mode=clone:stop_duration=${remainingSec}[outv]`;

  await runFfmpeg([
    "-i", revealPath,
    "-filter_complex", filter,
    "-map", "[outv]",
    "-c:v", "png",
    "-r", "30",
    "-y", outClipPath,
  ]);

  return { padW, padH, padX, padY, clipPath: outClipPath };
}

/**
 * Determines which flow path segments are active for a given beat.
 * A segment is active if both ends touch parts revealed up to currentBeat (or source/sink).
 * Once active, segments continue to flow for all subsequent beats ("earlier paths keep flowing").
 */
export function getActiveFlowSegments(system: SystemGraph, currentBeat: number): FlowSegment[] {
  const revealed = new Set<string>();
  revealed.add("source");
  revealed.add("river");
  revealed.add("reservoir");

  for (const p of system.parts) {
    if (p.beat !== undefined && p.beat <= currentBeat) {
      revealed.add(p.id);
    }
  }

  // If house or tap part is revealed, add sink
  const housePart = system.parts.find((p) => p.kind === "house");
  const feedPart = system.parts.find((p) => p.id === "feed" || p.connectsTo.some((c) => c.partId === "sink"));
  if (feedPart && feedPart.beat !== undefined && feedPart.beat <= currentBeat) {
    revealed.add("sink");
  }

  const pointTouchesPart = (pt: { x: number; y: number }, p: SystemPart): boolean => {
    const margin = 40;
    return (
      pt.x >= p.bbox.x - margin &&
      pt.x <= p.bbox.x + p.bbox.w + margin &&
      pt.y >= p.bbox.y - margin &&
      pt.y <= p.bbox.y + p.bbox.h + margin
    );
  };

  const pointBelongsToRevealed = (pt: { x: number; y: number }): boolean => {
    // Check source
    if (Math.abs(pt.x - system.source.x) <= 60 && Math.abs(pt.y - system.source.y) <= 60) return true;
    // Check sink
    if (Math.abs(pt.x - system.sink.x) <= 60 && Math.abs(pt.y - system.sink.y) <= 60 && revealed.has("sink")) return true;
    // Check parts
    for (const p of system.parts) {
      if (revealed.has(p.id) && pointTouchesPart(pt, p)) return true;
    }
    return false;
  };

  const activeSegments: FlowSegment[] = [];

  for (const fp of system.flowPaths) {
    for (let i = 0; i < fp.points.length - 1; i++) {
      const p0 = fp.points[i];
      const p1 = fp.points[i + 1];
      if (pointBelongsToRevealed(p0) && pointBelongsToRevealed(p1)) {
        activeSegments.push({ p0, p1 });
      }
    }
  }

  return activeSegments;
}

/**
 * Builds ffmpeg drawbox filter strings that render moving soft blue water pulses along active segments.
 * Segments that land in open sky are skipped.
 */
export function buildFlowSegmentFilters(segments: FlowSegment[], system?: SystemGraph): string[] {
  const filters: string[] = [];

  for (const seg of segments) {
    const { p0, p1 } = seg;
    if (system && (isPointInOpenSky(p0.x, p0.y, system) || isPointInOpenSky(p1.x, p1.y, system))) {
      continue;
    }

    const isHorizontal = Math.abs(p0.y - p1.y) <= 20;
    const isVertical = Math.abs(p0.x - p1.x) <= 20;

    if (isHorizontal) {
      const minX = Math.min(p0.x, p1.x);
      const maxX = Math.max(p0.x, p1.x);
      const L = maxX - minX;
      if (L < 20) continue;

      const dW = Math.min(28, Math.max(12, Math.round(L / 6)));
      const dH = 8; // Soft thin pulse clipped to pipe width
      const V = 180; // speed px/s
      const count = Math.max(1, Math.min(4, Math.floor(L / 80)));
      const modDist = Math.max(1, L - dW);
      const isRight = p1.x >= p0.x;

      for (let s = 0; s < count; s++) {
        const offset = Math.round((s * modDist) / count);
        const xExpr = isRight
          ? `${minX} + mod(t * ${V} + ${offset}, ${modDist})`
          : `${maxX - dW} - mod(t * ${V} + ${offset}, ${modDist})`;
        const yExpr = `${p0.y - Math.round(dH / 2)}`;
        // Soft translucent water pulse
        filters.push(`drawbox=x='${xExpr}':y='${yExpr}':w=${dW}:h=${dH}:color=0x60A5FA@0.45:t=fill`);
      }
    } else if (isVertical) {
      const minY = Math.min(p0.y, p1.y);
      const maxY = Math.max(p0.y, p1.y);
      const L = maxY - minY;
      if (L < 20) continue;

      const dH = Math.min(28, Math.max(12, Math.round(L / 6)));
      const dW = 8;
      const V = 180;
      const count = Math.max(1, Math.min(4, Math.floor(L / 80)));
      const modDist = Math.max(1, L - dH);
      const isDown = p1.y >= p0.y;

      for (let s = 0; s < count; s++) {
        const offset = Math.round((s * modDist) / count);
        const yExpr = isDown
          ? `${minY} + mod(t * ${V} + ${offset}, ${modDist})`
          : `${maxY - dH} - mod(t * ${V} + ${offset}, ${modDist})`;
        const xExpr = `${p0.x - Math.round(dW / 2)}`;
        // Soft translucent water pulse
        filters.push(`drawbox=x='${xExpr}':y='${yExpr}':w=${dW}:h=${dH}:color=0x60A5FA@0.45:t=fill`);
      }
    }
  }

  return filters;
}

export interface RenderBuildUpBeatParams {
  baseImagePath: string;
  durationSec: number;
  camera?: CameraSpec;
  partEntryTimeSec?: number;
  reveal?: {
    path: string;
    bbox: { x: number; y: number; w: number; h: number };
    kind?: string;
  };
  centroid?: { x: number; y: number };
  enableFlowDashes?: boolean;
  system?: SystemGraph;
  beatIndex: number;
  actors?: BeatActor[];
  outClipPath: string;
  tmpDir: string;
}

/**
 * Eve composites a single Build-Up explainer beat clip:
 * 1. Base scene starts at state_{k-1} on the oversized 2160x3840 canvas.
 * 2. Active construction animation: directional reveal wipe for pipes/mains, bounce pop-in for structures.
 * 3. Flow dashes disabled by default to avoid synthetic lines floating in open sky.
 * 4. Layered character/worker actors under the virtual camera.
 * 5. Smooth camera zoom-in/zoom-out: starts wide (1.05x), pushes in close (1.5x–1.85x) centered on
 *    newly building part's centroid while build animation plays, holds to inspect detail, then
 *    smoothly eases back out to wide (1.08x) to reveal the whole system before the next beat.
 */
export async function renderBuildUpBeatClip(params: RenderBuildUpBeatParams): Promise<string> {
  const {
    baseImagePath,
    durationSec,
    camera,
    reveal,
    centroid,
    enableFlowDashes = false,
    system,
    beatIndex,
    actors = [],
    outClipPath,
    tmpDir,
  } = params;

  await mkdir(path.dirname(outClipPath), { recursive: true });
  await mkdir(tmpDir, { recursive: true });

  const partEntry = params.partEntryTimeSec ?? 0.3;
  const isFocusPart = camera?.type !== "static";

  // 1. Build camera filter: smooth zoom-in 1.0x -> 1.55x over first 1.2s onto part centroid,
  // hold to inspect detail, then smooth zoom-out 1.55x -> 1.05x before next beat.
  const buildCameraFilter = (inputLabel: string): string => {
    if (!isFocusPart) {
      return `[${inputLabel}]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p[outv]`;
    }

    const targetZoom = Math.max(1.4, Math.min(1.85, camera?.zoom ?? 1.55));

    // Centroid computed from actual revealed part pixels on the 2160x3840 canvas
    let cx = centroid?.x;
    let cy = centroid?.y;
    if (cx === undefined || cy === undefined) {
      if (reveal) {
        cx = Math.round((reveal.bbox.x + reveal.bbox.w / 2) * 2);
        cy = Math.round((reveal.bbox.y + reveal.bbox.h / 2) * 2);
      } else if (camera?.targetBbox) {
        cx = Math.round(camera.targetBbox.x + camera.targetBbox.width / 2);
        cy = Math.round(camera.targetBbox.y + camera.targetBbox.height / 2);
      } else {
        cx = 1080;
        cy = 1920;
      }
    }

    const fps = 30;
    const fIn = 36; // 1.2s smooth push-in at 30fps
    const holdDrift = camera?.holdDrift ?? 0.005;

    const tBackStart = Math.max(1.4, durationSec - 1.0);
    const fBackStart = Math.max(fIn + 1, Math.round(tBackStart * fps));
    const fTotal = Math.max(fBackStart + 1, Math.round(durationSec * fps));

    const zIn = `1.0 + (${targetZoom} - 1.0) * (3*pow(on / ${fIn}, 2) - 2*pow(on / ${fIn}, 3))`;
    const zHold = `${targetZoom} * (1.0 + ${holdDrift} * min(1.0, (on - ${fIn}) / ${Math.max(1, fBackStart - fIn)}))`;
    const zOut = `${targetZoom} - (${targetZoom} - 1.05) * (3*pow((on - ${fBackStart}) / ${Math.max(1, fTotal - fBackStart)}, 2) - 2*pow((on - ${fBackStart}) / ${Math.max(1, fTotal - fBackStart)}, 3))`;
    const zExpr = `if(lte(on,${fIn}),${zIn},if(lte(on,${fBackStart}),${zHold},${zOut}))`;

    const pWeight = `min(1.0, max(0.0, (zoom - 1.0) / ${Math.max(0.01, targetZoom - 1.0)}))`;
    const curCx = `1080 + (${cx} - 1080) * ${pWeight}`;
    const curCy = `1920 + (${cy} - 1920) * ${pWeight}`;
    const xExpr = `max(0,min(iw-iw/zoom,${curCx}-iw/zoom/2))`;
    const yExpr = `max(0,min(ih-ih/zoom,${curCy}-ih/zoom/2))`;

    return `[${inputLabel}]format=yuv420p,zoompan=z='${zExpr}':d=1:x='${xExpr}':y='${yExpr}':s=1080x1920:fps=30[outv]`;
  };

  const inputs: string[] = ["-loop", "1", "-i", baseImagePath];
  const filterParts: string[] = [
    `[0:v]scale=2160:3840:force_original_aspect_ratio=decrease,pad=2160:3840:(ow-iw)/2:(oh-ih)/2,fps=30[base]`,
  ];
  let currentLayer = "base";
  let inputIndex = 1;

  // 2. Active construction / directional reveal wipe overlay
  if (reveal) {
    const popinPath = path.join(tmpDir, `popin_beat_${beatIndex}.mov`);
    const popRes = await generatePopInClip({
      revealPath: reveal.path,
      bbox: reveal.bbox,
      durationSec,
      partKind: reveal.kind,
      outClipPath: popinPath,
    });

    inputs.push("-i", popRes.clipPath);
    filterParts.push(
      `[${currentLayer}][${inputIndex}:v]overlay=x=${popRes.padX}:y=${popRes.padY}:enable='gte(t,${partEntry})'[layer_pop]`,
    );
    currentLayer = "layer_pop";
    inputIndex++;
  }

  // 3. Water flow dashes along active segments (disabled by default to prevent sky lines)
  if (system && enableFlowDashes) {
    const activeSegments = getActiveFlowSegments(system, beatIndex);
    const flowFilters = buildFlowSegmentFilters(activeSegments, system);
    if (flowFilters.length > 0) {
      filterParts.push(`[${currentLayer}]${flowFilters.join(",")}[layer_flow]`);
      currentLayer = "layer_flow";
    }
  }

  // 4. Character / worker actors
  const sortedActors = sortActorsByZIndex(actors);
  const S = 2.0; // scale from 1080x1920 to 2160x3840
  for (let i = 0; i < sortedActors.length; i++) {
    const act = sortedActors[i];
    if (!act.path || act.path.length === 0) continue;
    const nextLayer = `act_layer_${i}`;
    const p0 = act.path[0];
    const pEnd = act.path[act.path.length - 1];
    const dx = Math.round((pEnd.x - p0.x) * S);
    const dy = Math.round((pEnd.y - p0.y) * S);
    const bounceExpr = act.dropBounce || p0.easing === "bounce" ? `* (1 - abs(cos(t*6))*exp(-t*2))` : "";

    filterParts.push(
      `color=c=0xF59E0B@0.9:s=160x160:d=${durationSec}[act${i}]`,
      `[${currentLayer}][act${i}]overlay=x='${Math.round(p0.x * S)} + ${dx}*(t/${durationSec})':y='${Math.round(p0.y * S)} + ${dy}*(t/${durationSec})${bounceExpr}':shortest=1[${nextLayer}]`,
    );
    currentLayer = nextLayer;
  }

  // 5. Apply reference virtual camera
  filterParts.push(buildCameraFilter(currentLayer));

  await runFfmpeg([
    ...inputs,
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

export interface ContactSheetParams {
  clipPaths?: string[];
  videoPath?: string;
  shots?: Array<{ index: number; beatIndex: number; durationSec: number }>;
  outPath: string;
}

/**
 * Generates a contact sheet image (contact-sheet.jpg) showing one frame per beat in a clean grid.
 * When videoPath and shots are provided, samples directly from the rendered video at each beat's
 * midpoint, with the beat number and timestamp burned into the corner of each tile.
 */
export async function generateContactSheet(params: ContactSheetParams): Promise<string> {
  const { clipPaths = [], videoPath, shots, outPath } = params;
  await mkdir(path.dirname(outPath), { recursive: true });

  // Priority 1: Sample directly from the rendered MP4 at each beat's midpoint
  if (videoPath && shots && shots.length > 0) {
    const probe = await runFfprobe(videoPath).catch(() => ({ durationSec: 15 }));
    const maxSeek = Math.max(0.1, (probe.durationSec || 15) - 0.25);
    const n = shots.length;
    const cols = n === 4 ? 2 : Math.min(4, Math.max(1, Math.ceil(Math.sqrt(n))));
    const rows = Math.ceil(n / cols);
    const tmpDir = path.join(path.dirname(outPath), ".cs_tiles_" + Date.now());
    await mkdir(tmpDir, { recursive: true });

    let cumulativeSec = 0;
    const tilePaths: string[] = [];

    for (let i = 0; i < n; i++) {
      const shot = shots[i];
      const isLast = i === n - 1;
      const targetMid = Math.max(0.1, isLast ? cumulativeSec + shot.durationSec * 0.65 : cumulativeSec + shot.durationSec / 2);
      const midSec = Math.min(maxSeek, targetMid);
      cumulativeSec += shot.durationSec;
      const tileOut = path.join(tmpDir, `tile_${String(i).padStart(2, "0")}.png`);
      const label = `Beat ${shot.beatIndex} (${targetMid.toFixed(1)}s)`;
      const vf = `scale=360:640:force_original_aspect_ratio=decrease,pad=360:640:(ow-iw)/2:(oh-ih)/2,drawtext=text='${label}':x=16:y=16:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=4,setsar=1`;

      try {
        await runFfmpeg([
          "-ss", midSec.toFixed(2),
          "-i", videoPath,
          "-vf", vf,
          "-frames:v", "1",
          "-y", tileOut,
        ]);
      } catch {
        // seek fallback
      }

      if (fs.existsSync(tileOut)) {
        tilePaths.push(tileOut);
      } else if (tilePaths.length > 0) {
        await copyFile(tilePaths[tilePaths.length - 1], tileOut);
        tilePaths.push(tileOut);
      }
    }

    if (tilePaths.length > 0) {
      const tileInputs = tilePaths.flatMap((tp) => ["-i", tp]);
      const tileLabels = tilePaths.map((_, i) => `[${i}:v]`).join("");
      const filter = `${tileLabels}concat=n=${tilePaths.length}:v=1[all];[all]tile=${cols}x${rows}[outv]`;

      await runFfmpeg([
        ...tileInputs,
        "-filter_complex", filter,
        "-map", "[outv]",
        "-frames:v", "1",
        "-y", outPath,
      ]);

      await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      return outPath;
    }
  }

  // Priority 2: Multi-clip fallback (unit tests)
  if (clipPaths.length === 0) throw new Error("No videoPath or clipPaths provided for contact sheet");

  const n = clipPaths.length;
  const cols = n === 4 ? 2 : Math.min(4, Math.max(1, Math.ceil(Math.sqrt(n))));
  const rows = Math.ceil(n / cols);

  const tmpDir = path.join(path.dirname(outPath), ".cs_clips_" + Date.now());
  await mkdir(tmpDir, { recursive: true });

  const tilePaths: string[] = [];
  for (let i = 0; i < n; i++) {
    const tileOut = path.join(tmpDir, `clip_frame_${String(i).padStart(2, "0")}.png`);
    const label = `Beat ${i + 1}`;
    const vf = `scale=360:640:force_original_aspect_ratio=decrease,pad=360:640:(ow-iw)/2:(oh-ih)/2,drawtext=text='${label}':x=16:y=16:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=4,setsar=1`;
    try {
      await runFfmpeg([
        "-ss", "0.5",
        "-i", clipPaths[i],
        "-vf", vf,
        "-frames:v", "1",
        "-y", tileOut,
      ]);
    } catch {
      // clip seek fallback
    }
    if (fs.existsSync(tileOut)) {
      tilePaths.push(tileOut);
    } else if (tilePaths.length > 0) {
      await copyFile(tilePaths[tilePaths.length - 1], tileOut);
      tilePaths.push(tileOut);
    }
  }

  if (tilePaths.length > 0) {
    const tileInputs = tilePaths.flatMap((tp) => ["-i", tp]);
    const tileLabels = tilePaths.map((_, i) => `[${i}:v]`).join("");
    const filter = `${tileLabels}concat=n=${tilePaths.length}:v=1[all];[all]tile=${cols}x${rows}[outv]`;

    await runFfmpeg([
      ...tileInputs,
      "-filter_complex", filter,
      "-map", "[outv]",
      "-frames:v", "1",
      "-y", outPath,
    ]);

    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return outPath;
  }

  return outPath;
}

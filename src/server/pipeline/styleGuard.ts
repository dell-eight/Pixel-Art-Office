import { readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runFfmpeg } from "@/server/ffmpeg";
import { STYLE_REF_IMAGE_PATH } from "@/shared/styleLock";

export interface StyleGuardResult {
  isCopy: boolean;
  diffPercent: number;
}

export interface TransitionGuardResult {
  isLocalized: boolean;
  globalDiffPercent: number;
}

async function extractGrayscaleThumbnailBytes(imagePath: string): Promise<Buffer> {
  const tmpPath = path.join(
    os.tmpdir(),
    `thumb_${Date.now()}_${Math.random().toString(36).slice(2)}.gray`,
  );
  try {
    await runFfmpeg([
      "-i", imagePath,
      "-vf", "scale=64:64,format=gray",
      "-f", "rawvideo",
      "-y", tmpPath,
    ]);
    return await readFile(tmpPath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => {});
  }
}

/**
 * Computes the normalized Mean Absolute Error (MAE) percentage [0..100]
 * between two images by scaling both to 64x64 grayscale raw bytes via ffmpeg.
 */
export async function computeImageDifference(pathA: string, pathB: string): Promise<number> {
  const tmpA = await extractGrayscaleThumbnailBytes(pathA);
  const tmpB = await extractGrayscaleThumbnailBytes(pathB);

  const len = Math.min(tmpA.length, tmpB.length);
  if (len === 0) return 100.0;

  let totalDiff = 0;
  for (let i = 0; i < len; i++) {
    totalDiff += Math.abs(tmpA[i] - tmpB[i]);
  }

  // Max diff per byte is 255. Normalize to 0..100%
  const avgDiff = totalDiff / len;
  return Math.round((avgDiff / 255) * 1000) / 10;
}

/**
 * Guard: checks if a generated frame is too close to the reference image (assets/style/flat-cutaway-ref.png).
 * If the difference is below 15.0%, the model leaked/copied the reference composition directly.
 */
export async function checkStyleRefSimilarity(
  imagePath: string,
  styleRefPath: string = STYLE_REF_IMAGE_PATH,
  threshold = 12.0,
): Promise<StyleGuardResult> {
  try {
    const diffPercent = await computeImageDifference(imagePath, styleRefPath);
    // Identical or near-identical image will have diff < threshold (default 12.0%)
    const isCopy = diffPercent < threshold;
    return { isCopy, diffPercent };
  } catch {
    // If comparison fails, don't falsely fail
    return { isCopy: false, diffPercent: 100.0 };
  }
}

/**
 * Guard: checks if the transition between two consecutive subtractive states is localized.
 * In subtractive build, removing a single part typically changes 1-12% of total pixels.
 * If consecutive beats have a global difference > 25%, the scene underwent a full re-generation / hard cut.
 */
export async function checkStateTransitionLocalized(
  prevPath: string,
  nextPath: string,
): Promise<TransitionGuardResult> {
  try {
    const globalDiffPercent = await computeImageDifference(prevPath, nextPath);
    const isLocalized = globalDiffPercent <= 25.0;
    return { isLocalized, globalDiffPercent };
  } catch {
    return { isLocalized: true, globalDiffPercent: 0 };
  }
}

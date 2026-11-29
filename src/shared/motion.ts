/**
 * Motion tokens (per §5 design system specification)
 * Reusable everywhere across components and the pixel office canvas.
 */

export const MOTION = {
  timing: {
    instant: "80ms",
    micro: "200ms",
    macro: "420ms",
    ambient: "1600ms",
  },
  easing: {
    /** steps(4, jump-end) for sprite walks, meters, blinking diodes (150-300ms) */
    step_pixel: "steps(4, jump-end)",
    /** cubic-bezier(0.34, 1.56, 0.64, 1) for buttons, badges, drawers (150-240ms) */
    tactile_overshoot: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    /** cubic-bezier(0.16, 1, 0.3, 1) for modal dismiss and column reflow (350-500ms) */
    phosphor_decay: "cubic-bezier(0.16, 1, 0.3, 1)",
    /** linear for ambient loops (1200-3000ms) */
    linear_cron: "linear",
  },
} as const;

export const MOTION_MS = {
  instant: 80,
  micro: 200,
  macro: 420,
  ambient: 1600,
} as const;

/** Step-based sprite animation cadences synchronized with §5 motion timings. */
export const SPRITE_CADENCE = {
  idle: { frames: 2, cycleMs: MOTION_MS.ambient },
  working: { frames: 4, cycleMs: MOTION_MS.macro * 2 },
  walking: { frames: 4, cycleMs: 600 },
  waiting: { frames: 2, cycleMs: MOTION_MS.macro * 2 },
  celebrating: { frames: 4, cycleMs: MOTION_MS.macro * 2 },
  error: { frames: 4, cycleMs: MOTION_MS.micro * 2 },
  door: { frames: 4, stepMs: 90 },
  monitor: { frames: 4, cycleMs: MOTION_MS.ambient },
} as const;

/**
 * Returns a discrete integer animation frame `[0, frames - 1]` using step-based timing.
 * Collapses to static pose `0` when `reducedMotion` is enabled or `frames <= 1`.
 */
export function stepFrame(
  elapsedMs: number,
  frames: number,
  cycleMs: number,
  reducedMotion = false,
): number {
  if (reducedMotion || frames <= 1 || cycleMs <= 0) return 0;
  const wrapped = ((elapsedMs % cycleMs) + cycleMs) % cycleMs;
  const idx = Math.floor((wrapped / cycleMs) * frames);
  return Math.max(0, Math.min(frames - 1, idx));
}

/**
 * Computes the largest whole-number integer scale factor (>= 1) so a pixel buffer
 * of size `(baseW, baseH)` fits inside `(availW, availH)` without sub-pixel blur or scrollbars.
 */
export function computeIntegerScale(
  availW: number,
  availH: number,
  baseW: number,
  baseH: number,
): number {
  if (availW <= 0 || availH <= 0 || baseW <= 0 || baseH <= 0) return 1;
  const scaleX = Math.floor(availW / baseW);
  const scaleY = Math.floor(availH / baseH);
  return Math.max(1, Math.min(scaleX, scaleY));
}

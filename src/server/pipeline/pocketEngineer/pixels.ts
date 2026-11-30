/**
 * Pure pixel checks for the Pocket Engineer image/clip review (no ffmpeg, no network). All functions take raw RGBA
 * buffers of equal size, normally an analysis copy scaled to ANALYSIS_W x ANALYSIS_H.
 */
import type { RgbaImage } from "@/server/pipeline/imagePixels";

export const ANALYSIS_W = 270;
export const ANALYSIS_H = 480;

/** Accent #FF5A1F as an HSV window: hue about 16 deg, saturated, bright. */
export const ORANGE_WINDOW = { hueMin: 6, hueMax: 30, satMin: 0.6, valMin: 0.55 } as const;

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const mx = Math.max(r, g, b) / 255;
  const mn = Math.min(r, g, b) / 255;
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    if (mx === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (mx === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
    if (h < 0) h += 360;
  }
  return { h, s: mx === 0 ? 0 : d / mx, v: mx };
}

/** 4-connected components of a boolean mask; returns each component's pixel count and bounding box. */
export function connectedRegions(mask: Uint8Array, w: number, h: number): { area: number; x0: number; y0: number; x1: number; y1: number }[] {
  const seen = new Uint8Array(mask.length);
  const out: { area: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % w, y = (i / w) | 0;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && mask[i - w] && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w); }
    }
    out.push({ area, x0, y0, x1, y1 });
  }
  return out;
}

/** Regions of #FF5A1F-like pixels at least `minAreaFrac` of the frame. 0 or 2+ regions break "exactly one orange part". */
export function orangeRegions(img: RgbaImage, minAreaFrac = 0.001) {
  const n = img.width * img.height;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const { h, s, v } = rgbToHsv(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
    if (h >= ORANGE_WINDOW.hueMin && h <= ORANGE_WINDOW.hueMax && s >= ORANGE_WINDOW.satMin && v >= ORANGE_WINDOW.valMin) mask[i] = 1;
  }
  return connectedRegions(mask, img.width, img.height).filter((r) => r.area >= n * minAreaFrac);
}

function changedMask(a: RgbaImage, b: RgbaImage, threshold: number): Uint8Array {
  const n = a.width * a.height;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.max(Math.abs(a.data[i * 4] - b.data[i * 4]), Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]), Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]));
    if (d > threshold) m[i] = 1;
  }
  return m;
}

function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
}

export interface PairDiff {
  /** fraction of pixels that changed noticeably */
  changedFraction: number;
  /** separate changed areas (after merging nearby pixels) bigger than `minClusterFrac` of the frame */
  clusters: { area: number; x0: number; y0: number; x1: number; y1: number }[];
}

/** How much a start/end pair differs, and in how many separate places. */
export function pairDiff(a: RgbaImage, b: RgbaImage, opts: { threshold?: number; minClusterFrac?: number } = {}): PairDiff {
  const m = changedMask(a, b, opts.threshold ?? 40);
  let count = 0;
  for (const v of m) count += v;
  const merged = dilate(m, a.width, a.height, 4);
  const n = a.width * a.height;
  const clusters = connectedRegions(merged, a.width, a.height).filter((r) => r.area >= n * (opts.minClusterFrac ?? 0.003));
  return { changedFraction: count / n, clusters };
}

function gradient(img: RgbaImage): Float32Array {
  const { width: w, height: h, data } = img;
  const g = new Float32Array(w * h);
  const lum = (i: number) => 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      g[i] = Math.abs(lum(i + 1) - lum(i - 1)) + Math.abs(lum(i + w) - lum(i - w));
    }
  }
  return g;
}

export interface FrameShift {
  dx: number;
  dy: number;
  /** relative drop in edge-map error versus no shift (0 = no better than staying put) */
  improvement: number;
}

/**
 * Coarse alignment of two same-size images on their edge maps: the (dx, dy) shift of `b` that best matches `a`,
 * searched within +/- maxShift pixels. A non-zero result with real improvement means the camera framing moved.
 */
export function frameShift(a: RgbaImage, b: RgbaImage, maxShift = 6): FrameShift {
  const w = a.width, h = a.height;
  const ga = gradient(a), gb = gradient(b);
  const m = maxShift + 1;
  const cost = (sx: number, sy: number) => {
    let sum = 0, n = 0;
    for (let y = m; y < h - m; y += 2) {
      for (let x = m; x < w - m; x += 2) {
        sum += Math.abs(ga[y * w + x] - gb[(y + sy) * w + (x + sx)]);
        n++;
      }
    }
    return sum / n;
  };
  const zero = cost(0, 0);
  let best = { dx: 0, dy: 0, c: zero };
  for (let sy = -maxShift; sy <= maxShift; sy++) {
    for (let sx = -maxShift; sx <= maxShift; sx++) {
      if (sx === 0 && sy === 0) continue;
      const c = cost(sx, sy);
      if (c < best.c) best = { dx: sx, dy: sy, c };
    }
  }
  return { dx: best.dx, dy: best.dy, improvement: zero > 0 ? (zero - best.c) / zero : 0 };
}

/** Fraction of pixels in the top and bottom `bandFrac` of the frame that sit on a strong edge (text, labels, clutter). */
export function captionBandEdgeDensity(img: RgbaImage, bandFrac = 0.15, edgeThreshold = 40): { top: number; bottom: number } {
  const g = gradient(img);
  const { width: w, height: h } = img;
  const rows = Math.max(2, Math.round(h * bandFrac));
  const density = (y0: number, y1: number) => {
    let c = 0, n = 0;
    for (let y = Math.max(y0, 1); y < Math.min(y1, h - 1); y++) {
      for (let x = 1; x < w - 1; x++) {
        n++;
        if (g[y * w + x] > edgeThreshold) c++;
      }
    }
    return n ? c / n : 0;
  };
  return { top: density(0, rows), bottom: density(h - rows, h) };
}

/** Mean absolute difference between two same-size images as a fraction of 255 (0 = identical). */
export function meanAbsDiff(a: RgbaImage, b: RgbaImage): number {
  const n = a.width * a.height;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Math.abs(a.data[i * 4] - b.data[i * 4]) + Math.abs(a.data[i * 4 + 1] - b.data[i * 4 + 1]) + Math.abs(a.data[i * 4 + 2] - b.data[i * 4 + 2]);
  }
  return sum / (n * 3 * 255);
}

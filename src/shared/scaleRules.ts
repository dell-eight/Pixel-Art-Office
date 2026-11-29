/**
 * Realistic scale table for Build-Up systems. Every ratio is relative to the
 * HEIGHT of the reference house (the part with kind "house") in the same scene.
 * Dan's layout is rejected by systemValidator.ts when a part falls outside its row.
 */
export interface ScaleRule {
  /** part height / house height */
  minHeightRatio?: number;
  maxHeightRatio?: number;
  /** part width / house height */
  maxWidthRatio?: number;
  /** pipe diameter / house height (diameter = explicit `diameter` or the short side of the bbox) */
  maxDiameterRatio?: number;
}

export const SCALE_RULES: Record<string, ScaleRule> = {
  house: {},
  pump: { maxHeightRatio: 0.5, maxWidthRatio: 0.8 },
  tower: { minHeightRatio: 1.5, maxHeightRatio: 3 },
  tank: { minHeightRatio: 0.3, maxHeightRatio: 1.5, maxWidthRatio: 1.5 },
  plant: { minHeightRatio: 0.2, maxHeightRatio: 1.2, maxWidthRatio: 1.5 },
  pipe: { maxDiameterRatio: 0.15 },
  main: { maxDiameterRatio: 0.15 },
  valve: { maxHeightRatio: 0.3, maxWidthRatio: 0.3 },
  hydrant: { maxHeightRatio: 0.25, maxWidthRatio: 0.2 },
  meter: { maxHeightRatio: 0.2, maxWidthRatio: 0.2 },
  tap: { maxHeightRatio: 0.15, maxWidthRatio: 0.15 },
  well: { maxHeightRatio: 0.6, maxWidthRatio: 0.6 },
};

/** Fallback for kinds not in the table: nothing may exceed 4x the house. */
export const DEFAULT_SCALE_RULE: ScaleRule = { maxHeightRatio: 4, maxWidthRatio: 4 };

/** Kinds that count as pipes for the diameter rule. */
export const PIPE_KINDS = new Set(["pipe", "main"]);

export function scaleRuleFor(kind: string): ScaleRule {
  return SCALE_RULES[kind.toLowerCase()] ?? DEFAULT_SCALE_RULE;
}

export interface ScaleCheckInput {
  kind: string;
  bbox: { w: number; h: number };
  diameter?: number;
}

/** Returns a human-readable violation string, or null when the part is realistically sized. */
export function checkScale(part: ScaleCheckInput, houseHeight: number): string | null {
  const rule = scaleRuleFor(part.kind);
  const hRatio = part.bbox.h / houseHeight;
  const wRatio = part.bbox.w / houseHeight;
  const fmt = (n: number) => n.toFixed(2);

  if (PIPE_KINDS.has(part.kind.toLowerCase()) && rule.maxDiameterRatio !== undefined) {
    const d = part.diameter ?? Math.min(part.bbox.w, part.bbox.h);
    const r = d / houseHeight;
    if (r > rule.maxDiameterRatio) {
      return `${part.kind} diameter is ${fmt(r)}x house height (max ${rule.maxDiameterRatio}x)`;
    }
    return null;
  }
  if (rule.minHeightRatio !== undefined && hRatio < rule.minHeightRatio) {
    return `${part.kind} height is ${fmt(hRatio)}x house height (min ${rule.minHeightRatio}x)`;
  }
  if (rule.maxHeightRatio !== undefined && hRatio > rule.maxHeightRatio) {
    return `${part.kind} height is ${fmt(hRatio)}x house height (max ${rule.maxHeightRatio}x)`;
  }
  if (rule.maxWidthRatio !== undefined && wRatio > rule.maxWidthRatio) {
    return `${part.kind} width is ${fmt(wRatio)}x house height (max ${rule.maxWidthRatio}x)`;
  }
  return null;
}

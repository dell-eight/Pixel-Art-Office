/**
 * Pocket Engineer budget constants: the fixed monthly subscription lines and the unit used for Vidu credits.
 * Pure (no server imports) so the budget view can use them too.
 */

export interface PeSubscriptionLine {
  id: string;
  name: string;
  /** monthly price in PHP (editable) */
  php: number;
  enabled: boolean;
  note?: string;
}

/** Provider name used for subscription lines in the ledger; they are fixed costs, not per-episode spend. */
export const PE_SUBSCRIPTION_PROVIDER = "subscription";

/** Ledger `model` suffix that marks a row whose `units` are Vidu credits (the ledger has no unit column). */
export const PE_CREDITS_MODEL_SUFFIX = "#credits";

export const PE_SUBSCRIPTION_DEFAULTS: readonly PeSubscriptionLine[] = [
  { id: "capcut", name: "CapCut Pro", php: 960, enabled: true, note: "about PHP 720-1,200 a month; edit to match your plan" },
  { id: "elevenlabs", name: "ElevenLabs Starter", php: 290, enabled: true, note: "about USD 5 a month; verify against your invoice" },
  { id: "gemini", name: "Gemini subscription", php: 0, enabled: false, note: "turn on and enter the price if you want it counted" },
];

export const subscriptionsTotalPhp = (lines: readonly PeSubscriptionLine[]): number =>
  Math.round(lines.filter((l) => l.enabled).reduce((a, l) => a + l.php, 0) * 100) / 100;

/** Merge saved lines over the defaults (unknown saved lines are kept; missing defaults are re-added). */
export function mergeSubscriptionLines(saved: readonly Partial<PeSubscriptionLine>[] | null | undefined): PeSubscriptionLine[] {
  const byId = new Map<string, PeSubscriptionLine>(PE_SUBSCRIPTION_DEFAULTS.map((l) => [l.id, { ...l }]));
  for (const s of saved ?? []) {
    if (!s.id) continue;
    const base = byId.get(s.id) ?? { id: s.id, name: s.name ?? s.id, php: 0, enabled: true };
    byId.set(s.id, {
      ...base,
      ...(s.name !== undefined ? { name: s.name } : {}),
      ...(s.php !== undefined && Number.isFinite(Number(s.php)) && Number(s.php) >= 0 ? { php: Number(s.php) } : {}),
      ...(s.enabled !== undefined ? { enabled: Boolean(s.enabled) } : {}),
    });
  }
  return [...byId.values()];
}

/**
 * Pure helpers for the Pocket Engineer episode plan. Used by the pipeline (server) and the Gate 1 panel (client),
 * so no node or server imports here.
 */
import type { PeEpisodePlan, PeShot, PeSyncSuggestion } from "./schemas";

/** Spoken pace used to estimate runtime from the word count (words per second). */
export const PE_WORDS_PER_SECOND = 2.3;

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** The "Images used" column text for a shot, derived from its kind and image stems. Uploaded stems are labelled. */
export function peImagesUsedText(shot: Pick<PeShot, "kind" | "images">, uploaded?: ReadonlySet<string>): string {
  const label = (stem: string) => (uploaded?.has(stem) ? `${stem} (uploaded)` : stem);
  const imgs = shot.images;
  if (imgs.length === 0) return "";
  if (shot.kind === "vidu") {
    const start = imgs.find((i) => i.endsWith("-start")) ?? imgs[0];
    const end = imgs.find((i) => i.endsWith("-end")) ?? imgs[imgs.length - 1];
    return `${label(start)} → ${label(end)}`;
  }
  if (shot.kind === "hardcut") return imgs.length > 1 ? `${label(imgs[0])}, hard cut to ${label(imgs[1])}` : label(imgs[0]);
  if (shot.kind === "reverse") return `${label(imgs[0])} reversed`;
  return imgs.map(label).join(", ");
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Recomputes everything an LLM tends to miscount (script text, word count, est. seconds, "Images used")
 * from the shot lines, and force-sets the fields the pipeline already knows. Leaves anything malformed
 * untouched so the schema reports it.
 */
export function normalizePeEpisodePlan(
  raw: unknown,
  forced: { episodeNumber?: number; machine?: string; thingToFollow?: string } = {},
): unknown {
  if (!isObj(raw)) return raw;
  const out: Record<string, unknown> = { ...raw };
  for (const [k, v] of Object.entries(forced)) if (v !== undefined) out[k] = v;
  if (Array.isArray(raw.shots)) {
    const shots = raw.shots.map((s) => {
      if (!isObj(s)) return s;
      const images = Array.isArray(s.images) && s.images.every((i) => typeof i === "string") ? (s.images as string[]) : null;
      const kind = s.kind as PeShot["kind"];
      return images ? { ...s, imagesUsed: peImagesUsedText({ kind, images }) } : s;
    });
    out.shots = shots;
    if (shots.every((s) => isObj(s) && typeof s.narration === "string")) {
      const script = shots.map((s) => String((s as Record<string, unknown>).narration).trim()).join(" ");
      const words = countWords(script);
      out.script = script;
      out.wordCount = words;
      out.estSeconds = Math.round((words / PE_WORDS_PER_SECOND) * 10) / 10;
    }
  }
  return out;
}

/**
 * Applies a narration/picture sync suggestion: moves `sentence` out of shot `fromShot` and into shot `toShot`
 * (prepended when moving later, appended when moving earlier). The result is re-normalised; validate it with
 * PeEpisodePlanSchema before using it.
 */
export function applyPeSyncMove(plan: PeEpisodePlan, move: PeSyncSuggestion): { plan: PeEpisodePlan; error?: string } {
  const from = plan.shots.find((s) => s.index === move.fromShot);
  const to = plan.shots.find((s) => s.index === move.toShot);
  const sentence = move.sentence.trim();
  if (!from || !to || from.index === to.index) return { plan, error: "invalid shot numbers" };
  if (!from.narration.includes(sentence)) return { plan, error: `shot ${from.index} does not contain that sentence` };
  const remaining = from.narration.replace(sentence, "").replace(/\s{2,}/g, " ").trim();
  if (remaining.length < 3) return { plan, error: `moving it would leave shot ${from.index} with no narration` };
  const shots = plan.shots.map((s) => {
    if (s.index === from.index) return { ...s, narration: remaining };
    if (s.index === to.index) {
      return { ...s, narration: move.toShot > move.fromShot ? `${sentence} ${s.narration}` : `${s.narration} ${sentence}` };
    }
    return s;
  });
  const syncCheck = plan.syncCheck
    ? {
        suggestions: plan.syncCheck.suggestions.filter(
          (x) => !(x.fromShot === move.fromShot && x.toShot === move.toShot && x.sentence === move.sentence),
        ),
      }
    : undefined;
  return { plan: normalizePeEpisodePlan({ ...plan, shots, syncCheck }) as PeEpisodePlan };
}

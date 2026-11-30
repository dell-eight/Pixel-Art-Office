import { generateValidated } from "@/server/pipeline/llm";
import type { CallMeta, TextProvider } from "@/server/providers/types";
import { PeNarrationSyncSchema, type PeEpisodePlan, type PeNarrationSync } from "@/shared/schemas";

export const NARRATION_SYNC_MARKER = "NARRATION_SYNC_CHECK";

/** Builds the line-by-line sync prompt. Exported so tests can inspect it. */
export function buildNarrationSyncPrompt(plan: PeEpisodePlan): string {
  const rows = plan.shots
    .map(
      (s) =>
        `Shot ${s.index} [${s.section}] shows: ${s.orangePart} (${s.imagesUsed || s.images.join(", ")}). Narration: "${s.narration}"`,
    )
    .join("\n");
  return [
    NARRATION_SYNC_MARKER,
    `Machine: ${plan.machine}. Thing to follow: ${plan.thingToFollow}.`,
    "For each shot, does the narration sentence describe what THIS shot shows, or something a later (or earlier) shot shows?",
    'Return JSON: {"suggestions": [{"fromShot": number, "toShot": number, "sentence": string (copied exactly from the narration), "reason": string}]}.',
    "Suggest a move only when a sentence clearly belongs to another shot. Return an empty list when everything lines up.",
    "",
    rows,
  ].join("\n");
}

/** One LLM call: which sentences should move to the shot that actually shows them? Never throws; sync is advisory. */
export async function checkNarrationSync(
  text: TextProvider,
  plan: PeEpisodePlan,
  system: string,
): Promise<{ sync: PeNarrationSync; meta?: CallMeta; error?: string }> {
  try {
    const res = await generateValidated(
      text,
      { role: "scriptwriter", system, user: buildNarrationSyncPrompt(plan), params: { temperature: 0.2, json: true } },
      PeNarrationSyncSchema,
      { maxAttempts: 2, initialDelayMs: 100 },
    );
    // Keep only moves that point at real shots and real sentences, so every "apply move" button works.
    const valid = res.value.suggestions.filter((s) => {
      const from = plan.shots.find((x) => x.index === s.fromShot);
      return from && s.fromShot !== s.toShot && from.narration.includes(s.sentence.trim());
    });
    return { sync: { suggestions: valid }, meta: res.meta };
  } catch (e) {
    return { sync: { suggestions: [] }, error: e instanceof Error ? e.message : String(e) };
  }
}

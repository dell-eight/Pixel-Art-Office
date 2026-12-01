import { z } from "zod";
import { tokensOf, type FilmScript } from "./scriptRules";

/** The cue list the Animator writes for the shared sfx.mjs (assets/pe-studio-template/sfx.mjs). */

const anchor = z.union([
  z.object({ line: z.number().int().min(0), word: z.string().min(1), offset: z.number().optional() }),
  z.object({ shot: z.number().int().min(0), offset: z.number().optional() }),
  z.object({ start: z.literal(true), offset: z.number().optional() }),
  z.object({ end: z.literal(true), offset: z.number().optional() }),
  z.object({ t: z.number().min(0), offset: z.number().optional() }),
]);

export const SFX_KINDS = ["thump", "burst", "sweep", "ding", "blip", "hiss", "shimmer", "pump", "drone"] as const;

export const cueSchema = z
  .object({
    at: anchor,
    kind: z.enum(SFX_KINDS),
    gain: z.number().min(-60).max(0).optional(),
    until: anchor.optional(),
    repeat: z.object({ count: z.number().int().min(1).max(40), every: z.number().min(0.05).max(3) }).optional(),
  })
  .passthrough();

export const sfxSchema = z.object({ cues: z.array(cueSchema).min(6).max(80) });
export type SfxFile = z.infer<typeof sfxSchema>;

export interface SfxCheck {
  ok: boolean;
  errors: string[];
  sfx: SfxFile | null;
}

/** Every word anchor must be spoken on its line, or sfx.mjs would stop with an error in the middle of a build. */
export function checkSfx(raw: unknown, script: Pick<FilmScript, "lines">): SfxCheck {
  const parsed = sfxSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.slice(0, 6).map((i) => `sfx ${i.path.join(".") || "file"}: ${i.message}`), sfx: null };
  }
  const tokens = script.lines.map(tokensOf);
  const errors: string[] = [];
  const check = (a: z.infer<typeof anchor>, where: string) => {
    if ("word" in a) {
      if (a.line >= tokens.length) errors.push(`${where}: line ${a.line} does not exist.`);
      else if (!tokens[a.line].includes(a.word.toUpperCase().replace(/[^\w']/g, ""))) errors.push(`${where}: "${a.word}" is not spoken on line ${a.line}.`);
    } else if ("shot" in a && a.shot >= tokens.length) errors.push(`${where}: line ${a.shot} does not exist.`);
  };
  parsed.data.cues.forEach((c, i) => {
    check(c.at, `cue ${i}`);
    if (c.until) check(c.until, `cue ${i} until`);
  });
  const tail = new Set(parsed.data.cues.filter((c) => "end" in c.at).map((c) => c.kind));
  if (tail.size === 0) errors.push('Add one cue at the end card ({"end": true}), for example a ding.');
  return { ok: errors.length === 0, errors, sfx: errors.length === 0 ? parsed.data : null };
}

/** The words the voice will speak with rough start times, for a prompt: "line 4 @ 18.2s: VACUUM". */
export function describeWords(words: { text: string; s: number; line: number }[], lineCount: number): string {
  const byLine: string[] = [];
  for (let i = 0; i < lineCount; i++) {
    const ws = words.filter((w) => w.line === i);
    if (!ws.length) continue;
    byLine.push(`line ${i} starts at ${ws[0].s.toFixed(1)} s: ${ws.map((w) => `${w.text}@${w.s.toFixed(1)}`).join(" ")}`);
  }
  return byLine.join("\n");
}

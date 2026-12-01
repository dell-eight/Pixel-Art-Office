import { z } from "zod";

/** The series voice (ElevenLabs "Jarnathan"). The model never chooses it. */
export const SERIES_VOICE_ID = "uFIXVu9mmnDZ7dTKCBTX";

export interface FilmScript {
  voiceId: string;
  hook: { line1: string; line2: string };
  keywords: string[];
  labels: Record<string, string>;
  labelAt: Record<string, string>;
  lines: string[];
}

/** Same tokenizing as timing.js: split on whitespace, drop everything but word characters and apostrophes, upper-case. */
export function tokensOf(line: string): string[] {
  return line
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[^\w']/g, "").toUpperCase());
}

export const MIN_WORDS = 60;
export const MAX_WORDS = 150;

export const writerAnswerSchema = z.object({
  title: z.string().min(3).max(90),
  topic: z.string().min(3).max(120),
  pillar: z.string().min(2).max(60),
  slot: z.string().min(2).max(40),
  hookType: z.string().min(2).max(40),
  oneIdea: z.string().min(5),
  aha: z.string().min(5),
  sequelIdea: z.string().min(3),
  treatment: z.string().min(40),
  script: z.object({
    hook: z.object({ line1: z.string().min(3), line2: z.string().min(1) }),
    keywords: z.array(z.string().min(1)),
    // the model names the word, the code finds the line: models are unreliable at counting lines
    labels: z.array(z.object({ label: z.string().min(1), word: z.string().min(1) })),
    lines: z.array(z.string().min(3)),
  }),
  caption: z.string().min(20),
  hashtags: z.string().min(5),
});
export type WriterAnswer = z.infer<typeof writerAnswerSchema>;
export type WriterScript = WriterAnswer["script"];

/** What checkScript needs: labels keyed by line number, the same shape script.json stores. */
export interface ScriptInput {
  hook: { line1: string; line2: string };
  keywords: string[];
  labels: Record<string, string>;
  labelAt: Record<string, string>;
  lines: string[];
}

const cleanLines = (lines: string[]): string[] => lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);

/**
 * Turn the Writer's ordered labels ({label, word}) into script.json's maps. Each label goes on the first line, after the
 * previous label's line, where its word is spoken. One label per line, line 0 (the hook line) never carries one.
 */
export function resolveLabels(
  lines: string[],
  items: { label: string; word: string }[],
): { labels: Record<string, string>; labelAt: Record<string, string>; errors: string[] } {
  const tokens = lines.map(tokensOf);
  const labels: Record<string, string> = {};
  const labelAt: Record<string, string> = {};
  const errors: string[] = [];
  let from = 1;
  items.forEach((it, n) => {
    const word = it.word.toUpperCase().replace(/[^\w']/g, "");
    let at = -1;
    for (let i = from; i < lines.length; i++) {
      if (tokens[i].includes(word)) {
        at = i;
        break;
      }
    }
    if (at < 0) {
      errors.push(
        `labels[${n}] "${it.label}": the word "${word}" is not spoken on any line after ${from === 1 ? "the hook line" : `line ${from - 1}`}. Labels go in the order the parts are explained, each on a different line, and the word must be spoken there.`,
      );
      return;
    }
    labels[String(at)] = it.label.toUpperCase().trim();
    labelAt[String(at)] = word;
    from = at + 1;
  });
  return { labels, labelAt, errors };
}

/** Check the Writer's script: resolve the labels to lines, then apply every rule in checkScript. */
export function checkWriterScript(raw: WriterScript): ScriptCheck {
  const lines = cleanLines(raw.lines);
  const r = resolveLabels(lines, raw.labels);
  const c = checkScript({ hook: raw.hook, keywords: raw.keywords, labels: r.labels, labelAt: r.labelAt, lines });
  const errors = [...r.errors, ...c.errors];
  return { ok: errors.length === 0, errors, script: errors.length === 0 ? c.script : null, words: c.words };
}

/** script.json's maps back to the ordered list the Writer works with (for showing it a previous version). */
export function labelsToItems(s: Pick<FilmScript, "labels" | "labelAt">): { label: string; word: string }[] {
  return Object.keys(s.labels)
    .map(Number)
    .sort((a, b) => a - b)
    .map((i) => ({ label: s.labels[String(i)], word: s.labelAt[String(i)] ?? "" }));
}

export interface ScriptCheck {
  ok: boolean;
  /** problems that must be fixed (sent back to the model) */
  errors: string[];
  /** the script with the safe fixes applied (voice id, upper-cased keywords, unknown keywords dropped) */
  script: FilmScript | null;
  words: number;
}

/**
 * Check a script against what the film page and the timing code need. A film page looks words up by line and text
 * (`word(line, "VALVE")`), so a label pointing at a word that is not on that line would crash the render.
 */
export function checkScript(raw: ScriptInput): ScriptCheck {
  const errors: string[] = [];
  const lines = cleanLines(raw.lines);
  const tokens = lines.map(tokensOf);
  const words = tokens.reduce((n, t) => n + t.length, 0);

  if (lines.length < 6 || lines.length > 12) errors.push(`lines: need 6 to 12 lines, got ${lines.length}.`);
  if (words < MIN_WORDS || words > MAX_WORDS) errors.push(`lines: need ${MIN_WORDS} to ${MAX_WORDS} spoken words, got ${words}.`);
  lines.forEach((l, i) => {
    if (tokens[i].length > 40) errors.push(`lines[${i}] is ${tokens[i].length} words; keep each line under 40.`);
  });
  if (lines.length && !/pocket engineer/i.test(lines[lines.length - 1])) {
    errors.push('The last line must end with the follow prompt, e.g. "Follow Pocket Engineer for more machines, sliced open."');
  }

  const all = new Set(tokens.flat());
  const keywords = [...new Set(raw.keywords.map((k) => k.toUpperCase().replace(/[^\w']/g, "")).filter(Boolean))].filter((k) => all.has(k));
  if (keywords.length < 4) errors.push("keywords: need at least 4 upper-case words that appear in the lines.");

  const labelKeys = Object.keys(raw.labels);
  if (labelKeys.length < 3 || labelKeys.length > 9) errors.push(`labels: need 3 to 9 labels, got ${labelKeys.length}.`);
  const labels: Record<string, string> = {};
  const labelAt: Record<string, string> = {};
  for (const k of labelKeys) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 1 || i >= lines.length) {
      errors.push(`labels["${k}"]: the key must be a line number from 1 to ${Math.max(1, lines.length - 1)} (line 0 is the hook line).`);
      continue;
    }
    const at = (raw.labelAt[k] ?? "").toUpperCase().replace(/[^\w']/g, "");
    if (!at) errors.push(`labelAt["${k}"] is missing: name the word on line ${k} where the label appears.`);
    else if (!tokens[i].includes(at)) errors.push(`labelAt["${k}"] is "${at}" but that word is not on line ${k} ("${lines[i]}").`);
    else {
      labels[k] = raw.labels[k].toUpperCase().trim();
      labelAt[k] = at;
    }
    if (raw.labels[k].length > 24) errors.push(`labels["${k}"] is too long for the pill (max 24 characters).`);
  }

  if (raw.hook.line1.length > 40) errors.push("hook.line1 is too long (max 40 characters): it is shown small above the big word.");
  if (raw.hook.line2.trim().split(/\s+/).length > 3) errors.push("hook.line2 must be one to three words: it is shown big and orange.");

  const script: FilmScript = {
    voiceId: SERIES_VOICE_ID,
    hook: { line1: raw.hook.line1.trim(), line2: raw.hook.line2.trim().toUpperCase() },
    keywords,
    labels,
    labelAt,
    lines,
  };
  return { ok: errors.length === 0, errors, script: errors.length === 0 ? script : null, words };
}

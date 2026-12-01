import fs from "node:fs";
import path from "node:path";
import { tokensOf, type FilmScript } from "./scriptRules";

export interface WordTime {
  text: string;
  s: number;
  e: number;
  line: number;
}

/**
 * Rough word timings for a script with no voice yet, in the format gen-voice.mjs writes (about 2.7 words a second, 0.32 s
 * between lines). The Animator can draw and be reviewed on these before any ElevenLabs credits are spent; the film page
 * reads voice/words.json at run time, so the real timings replace these without redrawing anything.
 */
export function estimateWords(script: Pick<FilmScript, "lines">): WordTime[] {
  const out: WordTime[] = [];
  let t = 0.25;
  script.lines.forEach((line, li) => {
    for (const tok of tokensOf(line)) {
      const dur = Math.max(0.16, Math.min(0.62, 0.15 + tok.length * 0.045));
      out.push({ text: tok, s: +t.toFixed(3), e: +(t + dur).toFixed(3), line: li });
      t += dur + 0.02;
    }
    t += 0.32;
  });
  return out;
}

export function readWords(dir: string): { words: WordTime[]; estimated: boolean } | null {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, "voice", "words.json"), "utf8"));
    if (Array.isArray(j.words) && j.words.length) return { words: j.words, estimated: j.estimated === true };
  } catch {
    /* none yet */
  }
  return null;
}

/** Make sure voice/words.json exists; writes the estimate (marked estimated) only when there is nothing there. */
export function ensureWords(dir: string, script: Pick<FilmScript, "lines">): { words: WordTime[]; estimated: boolean } {
  const have = readWords(dir);
  if (have) return have;
  const words = estimateWords(script);
  fs.mkdirSync(path.join(dir, "voice"), { recursive: true });
  fs.writeFileSync(path.join(dir, "voice", "words.json"), JSON.stringify({ estimated: true, words }, null, 1), "utf8");
  return { words, estimated: true };
}

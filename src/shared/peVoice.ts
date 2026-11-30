/**
 * Pure helpers for the Pocket Engineer one-take voiceover: respellings, mapping the spoken words back to shots.
 * No node or server imports (the voice panel uses them too).
 */
import { PE_DEFAULT_RESPELLINGS } from "./pocketEngineer";

export interface PeWord {
  word: string;
  start: number;
  end: number;
}

export interface PeShotTiming {
  shot: number;
  /** index range into the word list (inclusive) */
  firstWord: number;
  lastWord: number;
  /** when the first / last word of the shot is actually spoken */
  speechStart: number;
  speechEnd: number;
  /** contiguous timeline slot for the edit (pauses between shots are split down the middle) */
  startSec: number;
  endSec: number;
  plannedSeconds: number;
  /** slot length minus the planned length (positive = the voice is slower than the plan) */
  driftSec: number;
}

const WORD_RE = /^[A-Za-z0-9][A-Za-z0-9'-]*$/;

/** A respelling is one speakable token (no spaces), so the spoken words stay 1:1 with the script words. */
export function validateRespelling(word: string, respelling: string): string | null {
  if (!WORD_RE.test(word.trim())) return `"${word}" is not a single word`;
  const r = respelling.trim();
  if (!r) return "respelling is empty";
  if (/\s/.test(r)) return "a respelling must be one token (no spaces); use hyphens, e.g. bye-metallic";
  if (!/^[A-Za-z0-9'-]+$/.test(r)) return "a respelling may only contain letters, digits, apostrophes and hyphens";
  return null;
}

/** Merge the series defaults with the episode's own respellings (episode wins). Keys are lower-case. */
export function mergeRespellings(episode: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...PE_DEFAULT_RESPELLINGS };
  for (const [k, v] of Object.entries(episode)) out[k.trim().toLowerCase()] = v.trim();
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replaces whole words (case-insensitive, keeping a leading capital) with their respelling. Text for the voice only. */
export function applyRespellings(text: string, map: Record<string, string>): string {
  let out = text;
  for (const [word, respelling] of Object.entries(map)) {
    if (!word) continue;
    out = out.replace(new RegExp(`(?<![A-Za-z0-9'-])${escapeRe(word)}(?![A-Za-z0-9'-])`, "gi"), (m) =>
      m[0] === m[0].toUpperCase() && m[0] !== m[0].toLowerCase() ? respelling[0].toUpperCase() + respelling.slice(1) : respelling,
    );
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The spoken words carry the respelled text; put the script's original words back (same count) for captions. */
export function restoreOriginalWords(spoken: PeWord[], originalScript: string): PeWord[] {
  const original = originalScript.split(/\s+/).filter(Boolean);
  return original.length === spoken.length ? spoken.map((w, i) => ({ ...w, word: original[i] })) : spoken;
}

/**
 * Splits one take into per-shot time ranges by matching each shot's narration line to the spoken word timestamps.
 * Matching is by letter count, so respelled and re-tokenised words still line up. `narrations` must be the text that
 * was actually sent to the voice (respelled).
 */
export function splitShotTimings(
  words: PeWord[],
  narrations: string[],
  plannedSeconds: number[],
  totalDurationSec: number,
): PeShotTiming[] {
  if (words.length === 0) throw new Error("No spoken words to split into shots");
  const expected = narrations.map((n) => n.split(/\s+/).filter(Boolean).reduce((a, t) => a + norm(t).length, 0));
  const spans: { first: number; last: number }[] = [];
  let idx = 0;
  let cum = 0;
  let target = 0;
  narrations.forEach((_, i) => {
    target += expected[i];
    const first = idx;
    if (i === narrations.length - 1) {
      idx = words.length;
    } else {
      while (idx < words.length - (narrations.length - 1 - i) && cum < target) {
        cum += norm(words[idx].word).length;
        idx++;
      }
      if (idx === first && idx < words.length - (narrations.length - 1 - i)) idx++; // every shot gets at least one word
    }
    spans.push({ first, last: Math.max(first, idx - 1) });
  });

  return spans.map((sp, i) => {
    const speechStart = words[sp.first].start;
    const speechEnd = words[sp.last].end;
    const nextStart = i < spans.length - 1 ? words[spans[i + 1].first].start : null;
    const prevEnd = i > 0 ? words[spans[i - 1].last].end : null;
    const startSec = i === 0 ? 0 : round3(((prevEnd as number) + speechStart) / 2);
    const endSec = nextStart === null ? round3(Math.max(totalDurationSec, speechEnd)) : round3((speechEnd + nextStart) / 2);
    return {
      shot: i + 1,
      firstWord: sp.first,
      lastWord: sp.last,
      speechStart: round3(speechStart),
      speechEnd: round3(speechEnd),
      startSec,
      endSec,
      plannedSeconds: plannedSeconds[i] ?? 0,
      driftSec: round3(endSec - startSec - (plannedSeconds[i] ?? 0)),
    };
  });
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

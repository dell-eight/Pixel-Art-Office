import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { filmsRoot, readJson } from "../films";
import { VOICE_SKILL_DIR } from "../stagePlan";

/**
 * The rules and examples the AI desks are given. They are read from the same files Claude Code sessions use
 * (the playbook, the saved reel style, the voice notes, two finished films), so the rules live in one place and are
 * never copied into prompts by hand.
 */

const read = (...p: string[]): string => {
  try {
    return fs.readFileSync(path.join(...p), "utf8");
  } catch {
    return "";
  }
};

export const PLAYBOOK_FILE = path.join(process.cwd(), "docs", "pocket-engineer-content-playbook.md");

export function stylesDir(): string {
  return path.resolve(process.env.LEMO_STYLES_DIR || path.join(os.homedir(), "lemo-my-styles"));
}

/** STYLE.md without the sections that tell Claude Code what to do (workflow, engine, delivery, logging). */
export function styleText(): string {
  const text = read(stylesDir(), "pocket-engineer-reel", "STYLE.md");
  if (!text) return "";
  return text
    .split(/\n(?=## )/)
    .filter((s) => !/^## (0|10|12|13)\./.test(s))
    .join("\n");
}

export const playbookText = (): string => read(PLAYBOOK_FILE);
export const voiceNotes = (): string => read(VOICE_SKILL_DIR, "VOICE.md");

export interface FilmExample {
  name: string;
  script: string;
  treatment: string;
}

/** Up to `n` finished films that have a script and a treatment, to show the model what good looks like. */
export function filmExamples(n = 2, preferNames: string[] = ["Lemo - How a Thermos Works", "Lemo - How a Hydraulic Jack Works"]): FilmExample[] {
  const root = filmsRoot();
  const out: FilmExample[] = [];
  const names = [...preferNames];
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && !names.includes(e.name)) names.push(e.name);
  } catch {
    return out;
  }
  for (const name of names) {
    if (out.length >= n) break;
    const script = read(root, name, "script.json");
    const treatment = read(root, name, "TREATMENT.md");
    if (script && treatment) out.push({ name, script, treatment });
  }
  return out;
}

/** Topics already made: every film folder's post.json topic and title, plus its folder name. */
export function existingTopics(root = filmsRoot()): { name: string; title: string; topic: string }[] {
  const out: { name: string; title: string; topic: string }[] = [];
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith("_") || e.name.startsWith(".")) continue;
      const post = readJson<{ title?: string; topic?: string }>(path.join(root, e.name, "post.json"));
      out.push({ name: e.name, title: post?.title ?? "", topic: post?.topic ?? "" });
    }
  } catch {
    /* no output folder yet */
  }
  return out;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/^lemo\s*-\s*/, "")
    .replace(/\b(how|why|does|do|a|an|the|works?|work|is|are|to|of|in|it|your|you|what|keeps?|makes?)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ")
    .trim();

/**
 * Cheap duplicate check against the films already in the output folder: true when the new topic and an old one
 * share their main words. This does NOT read the content sheet; the playbook's sheet check is still the user's.
 */
export function findDuplicate(topic: string, existing = existingTopics()): { name: string; why: string } | null {
  const t = norm(topic);
  if (!t) return null;
  const tw = new Set(t.split(" ").filter((w) => w.length > 2));
  for (const e of existing) {
    for (const cand of [e.name, e.title, e.topic]) {
      const c = norm(cand);
      if (!c) continue;
      if (c === t || c.includes(t) || t.includes(c)) return { name: e.name, why: `"${cand}" is already made` };
      const cw = c.split(" ").filter((w) => w.length > 2);
      if (cw.length && tw.size && cw.every((w) => tw.has(w))) return { name: e.name, why: `"${cand}" is already made` };
    }
  }
  return null;
}

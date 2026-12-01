import fs from "node:fs";
import path from "node:path";
import type { GateState, WriterRecord } from "@/shared/peStudio";
import { addUsage, recordLedger, type FilmUsage } from "./ai/usage";
import type { ModelUsage } from "./ai/model";
import { checkScript, type FilmScript } from "./ai/scriptRules";
import type { WriterOutput } from "./ai/writer";
import { filmsRoot, readJson, readStudioState, writeStudioState } from "./films";
import { safeName } from "./logToSheet";
import { VOICE_SKILL_DIR } from "./stagePlan";

/** Files every new film starts with: the generic scripts all films share. Per-film files (page, effects) come from the Animator. */
export const TEMPLATE_DIR = path.join(process.cwd(), "assets", "pe-studio-template");

export interface PostJson {
  title: string;
  topic: string;
  hook: string;
  caption: string;
  hashtags: string;
  video?: string;
  thumbnail?: string;
  slot?: string;
  pillar?: string;
  hook_type?: string;
  one_idea?: string;
  aha?: string;
  sequel_idea?: string;
  notes?: string;
}

const now = () => new Date().toISOString();

/** A folder name that is free under the output root: "Lemo - How a thermos works", then " v2", " v3". */
export function freshFilmName(title: string, root = filmsRoot()): string {
  const base = `Lemo - ${safeName(title)}`.slice(0, 100).trim();
  let name = base;
  for (let n = 2; fs.existsSync(path.join(root, name)); n++) name = `${base} v${n}`;
  return name;
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else if (!fs.existsSync(d)) fs.copyFileSync(s, d);
  }
}

function postFrom(out: WriterOutput, previous?: PostJson | null): PostJson {
  return {
    ...(previous ?? {}),
    title: out.title,
    topic: out.topic,
    hook: out.script.lines[0],
    caption: out.caption,
    hashtags: out.hashtags,
    slot: out.slot,
    pillar: out.pillar,
    hook_type: out.hookType,
    one_idea: out.oneIdea,
    aha: out.aha,
    sequel_idea: out.sequelIdea,
  };
}

const recordOf = (out: WriterOutput): WriterRecord => ({
  slot: out.slot,
  pillar: out.pillar,
  hookType: out.hookType,
  oneIdea: out.oneIdea,
  aha: out.aha,
  sequelIdea: out.sequelIdea,
});

/** Make the film folder from the Writer's answer. Gate 1 starts out waiting. */
export function createFilm(out: WriterOutput, usage: ModelUsage[], root = filmsRoot()): { name: string; dir: string } {
  fs.mkdirSync(root, { recursive: true });
  const name = freshFilmName(out.title, root);
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  copyDir(TEMPLATE_DIR, dir);
  fs.copyFileSync(path.join(VOICE_SKILL_DIR, "timing.js"), path.join(dir, "timing.js"));
  fs.copyFileSync(path.join(VOICE_SKILL_DIR, "gen-voice.mjs"), path.join(dir, "gen-voice.mjs"));
  for (const sub of ["voice", "out", "sfx"]) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  writeFilmText(dir, out);

  let u: FilmUsage | undefined;
  for (const x of usage) u = addUsage(u, "writer", x);
  writeStudioState(dir, {
    origin: "studio",
    gate1: { status: "waiting", at: now() },
    writer: recordOf(out),
    usage: u,
  });
  return { name, dir };
}

/** Write script.json, TREATMENT.md and post.json (the film's per-video record). */
export function writeFilmText(dir: string, out: WriterOutput): void {
  fs.writeFileSync(path.join(dir, "script.json"), JSON.stringify(out.script, null, 2), "utf8");
  fs.writeFileSync(path.join(dir, "TREATMENT.md"), out.treatment.endsWith("\n") ? out.treatment : out.treatment + "\n", "utf8");
  const prev = readJson<PostJson>(path.join(dir, "post.json"));
  fs.writeFileSync(path.join(dir, "post.json"), JSON.stringify(postFrom(out, prev), null, 2), "utf8");
}

/** A revision from the Writer replaces the text and puts Gate 1 back to waiting. */
export function applyRevision(dir: string, out: WriterOutput, usage: ModelUsage[]): void {
  writeFilmText(dir, out);
  const st = readStudioState(dir);
  let u = st.usage;
  for (const x of usage) u = addUsage(u, "writer", x);
  writeStudioState(dir, { ...st, writer: recordOf(out), usage: u, gate1: { status: "waiting", at: now() } });
}

/** Put the Writer's calls on the budget ledger (best effort). */
export async function ledgerUsage(usage: ModelUsage[]): Promise<void> {
  for (const u of usage) await recordLedger(u);
}

/** The text a Gate 1 panel shows and the Writer needs back for a revision. */
export function readFilmText(dir: string): { script: FilmScript | null; treatment: string; post: PostJson | null } {
  let treatment = "";
  try {
    treatment = fs.readFileSync(path.join(dir, "TREATMENT.md"), "utf8");
  } catch {
    /* none */
  }
  return { script: readJson<FilmScript>(path.join(dir, "script.json")), treatment, post: readJson<PostJson>(path.join(dir, "post.json")) };
}

export interface ScriptEdit {
  lines?: string[];
  hook?: { line1?: string; line2?: string };
  keywords?: string[];
}

/**
 * The producer edits the script at Gate 1. The edit is checked with the same rules as the Writer's answer, so a label can
 * never point at a word that is no longer on its line. Editing sends Gate 1 back to waiting.
 */
export function editScript(dir: string, edit: ScriptEdit): { ok: true; script: FilmScript } | { ok: false; errors: string[] } {
  const cur = readJson<FilmScript>(path.join(dir, "script.json"));
  if (!cur) return { ok: false, errors: ["This film has no script.json."] };
  const check = checkScript({
    hook: { line1: edit.hook?.line1 ?? cur.hook.line1, line2: edit.hook?.line2 ?? cur.hook.line2 },
    keywords: edit.keywords ?? cur.keywords,
    labels: cur.labels,
    labelAt: cur.labelAt,
    lines: edit.lines ?? cur.lines,
  });
  if (!check.ok || !check.script) return { ok: false, errors: check.errors };
  fs.writeFileSync(path.join(dir, "script.json"), JSON.stringify(check.script, null, 2), "utf8");
  const post = readJson<PostJson>(path.join(dir, "post.json"));
  if (post) fs.writeFileSync(path.join(dir, "post.json"), JSON.stringify({ ...post, hook: check.script.lines[0] }, null, 2), "utf8");
  const st = readStudioState(dir);
  writeStudioState(dir, { ...st, gate1: { status: "waiting", at: now(), note: "Edited by hand" } });
  return { ok: true, script: check.script };
}

export type GateName = "script" | "final";
export type GateDecision = "approve" | "changes" | "reject";

/** Record a gate decision. "changes" at the script gate is handled by the route (it calls the Writer); here it just stores the note. */
export function setGate(dir: string, gate: GateName, decision: GateDecision, note?: string): GateState {
  const st = readStudioState(dir);
  const state: GateState = {
    status: decision === "approve" ? "approved" : decision === "changes" ? "changes" : "rejected",
    ...(note ? { note } : {}),
    at: now(),
  };
  writeStudioState(dir, { ...st, ...(gate === "script" ? { gate1: state } : { gate2: state }) });
  return state;
}

/** After a render: point post.json at the final video (and the thumbnail, once there is one). */
export function syncPostFiles(dir: string, videoFile: string | null): void {
  const post = readJson<PostJson>(path.join(dir, "post.json"));
  if (!post) return;
  const next: PostJson = { ...post };
  if (videoFile) next.video = videoFile;
  if (fs.existsSync(path.join(dir, "thumbnail.png"))) next.thumbnail = "thumbnail.png";
  if (JSON.stringify(next) !== JSON.stringify(post)) fs.writeFileSync(path.join(dir, "post.json"), JSON.stringify(next, null, 2), "utf8");
}

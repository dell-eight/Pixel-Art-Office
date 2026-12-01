import fs from "node:fs";
import path from "node:path";
import { env } from "@/server/env";
import { FILM_STAGES, type FilmStage, type FilmSummary, type GateState, type QcReport, type RunState, type WriterRecord } from "@/shared/peStudio";
import { isRunning, writingFilms } from "./activity";
import { totalUsd, type FilmUsage } from "./ai/usage";
import { nextStage, runnableCheck, voiceChars } from "./stagePlan";

/** Written next to the film once it has been logged to the sheet. Never holds secrets. */
export const STUDIO_STATE_FILE = ".pe-studio.json";

export interface StudioState {
  logged?: NonNullable<FilmSummary["logged"]>;
  run?: RunState;
  qc?: QcReport;
  /** "studio" for films the Writer made; those go through the gates. Older films have neither gate. */
  origin?: "studio";
  gate1?: GateState;
  gate2?: GateState;
  writer?: WriterRecord;
  usage?: FilmUsage;
  /** every ElevenLabs voice take, for the month's spend line */
  voiceLog?: { at: string; chars: number }[];
}

export function filmsRoot(): string {
  return path.resolve(env().PE_OUTPUT_ROOT);
}

/**
 * Resolve a film folder name to its absolute path. The name must be one plain folder name directly under the
 * output root (no separators, no "..", no drive letters), so a request can never reach outside it.
 */
export function resolveFilmDir(name: string, root = filmsRoot()): string | null {
  if (!name || name !== name.trim() || /[\\/:*?"<>|\x00-\x1f]/.test(name) || name === "." || name === "..") return null;
  const dir = path.resolve(root, name);
  if (path.dirname(dir) !== path.resolve(root)) return null;
  try {
    return fs.statSync(dir).isDirectory() ? dir : null;
  } catch {
    return null;
  }
}

const exists = (...p: string[]): boolean => {
  try {
    return fs.existsSync(path.join(...p));
  } catch {
    return false;
  }
};

/** The film's final video: the .mp4 at the top of the folder (the render keeps its working copy in out/). */
export function findFinalVideo(dir: string): string | null {
  try {
    const mp4s = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".mp4"))
      .map((e) => e.name)
      .sort();
    return mp4s.length ? path.join(dir, mp4s[0]) : null;
  } catch {
    return null;
  }
}

export function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export function readStudioState(dir: string): StudioState {
  return readJson<StudioState>(path.join(dir, STUDIO_STATE_FILE)) ?? {};
}

export function writeStudioState(dir: string, state: StudioState): void {
  fs.writeFileSync(path.join(dir, STUDIO_STATE_FILE), JSON.stringify(state, null, 2), "utf8");
}

/** Pure: which stage do these files add up to? */
export function stageFromFiles(f: FilmSummary["files"], logged: boolean): FilmStage {
  if (logged) return "logged";
  if (f.post && f.video && f.thumbnail) return "ready";
  if (f.thumbnail && f.video) return "thumbnail";
  if (f.video) return "rendered";
  if (f.page) return "drawn";
  if (f.voice) return "voiced";
  if (f.script) return "drafted";
  return FILM_STAGES[0];
}

function summarize(name: string, dir: string): FilmSummary | null {
  const files = {
    script: exists(dir, "script.json"),
    voice: exists(dir, "voice", "voice.mp3") && exists(dir, "voice", "words.json"),
    page: exists(dir, "index.html"),
    video: findFinalVideo(dir) !== null,
    thumbnail: exists(dir, "thumbnail.png"),
    post: exists(dir, "post.json"),
  };
  // Not a Lemo film folder (e.g. the Reel Office's "Episode N" folders or _thumbnails): leave it out.
  if (!files.script && !files.page && !files.post) return null;

  const state = readStudioState(dir);
  const post = readJson<{ title?: string }>(path.join(dir, "post.json"));
  const script = readJson<{ title?: string }>(path.join(dir, "script.json"));
  const running = isRunning(name);
  let run = state.run ?? null;
  // a run saved as "running" that this process isn't running was cut off (server restarted)
  if (run && run.status === "running" && !running) {
    run = { ...run, status: "interrupted", stages: run.stages.map((st) => (st.status === "running" ? { ...st, status: "failed", message: "Interrupted" } : st)) };
  }
  let updatedAt = 0;
  try {
    updatedAt = fs.statSync(dir).mtimeMs;
  } catch {
    /* keep 0 */
  }
  return {
    name,
    title: post?.title || script?.title || name.replace(/^Lemo - /, ""),
    stage: stageFromFiles(files, !!state.logged),
    files,
    logged: state.logged ?? null,
    updatedAt,
    runnable: runnableCheck(dir),
    nextStage: nextStage(dir),
    voiceChars: voiceChars(dir),
    run,
    running,
    qc: state.qc ?? null,
    gate1: state.gate1 ?? null,
    gate2: state.gate2 ?? null,
    usage: state.usage ? { estUsd: totalUsd(state.usage), calls: Object.values(state.usage).reduce((n, u) => n + u.calls, 0) } : null,
    writing: writingFilms().has(name),
    drawSheet: exists(dir, "draw", "contact.jpg"),
  };
}

/** Every film folder under the output root, newest first. A missing root is an empty list, not an error. */
export function listFilms(root = filmsRoot()): FilmSummary[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const films: FilmSummary[] = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith("_") || e.name.startsWith(".")) continue;
    const s = summarize(e.name, path.join(root, e.name));
    if (s) films.push(s);
  }
  return films.sort((a, b) => b.updatedAt - a.updatedAt);
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { env } from "@/server/env";
import { RUN_STAGES, type RunStageId } from "@/shared/peStudio";


export function lemoLibDir(): string {
  return path.resolve(env().LEMO_LIB_DIR || path.join(os.homedir(), "lemo-opuscar"));
}

export const RENDER_SCRIPT = (lib = lemoLibDir()) => path.join(lib, "core", "render", "video.mjs");

/** The series voice script and its timing helper live in the reel-editor skill; films made before it lack gen-voice.mjs. */
export const VOICE_SKILL_DIR = path.join(process.cwd(), ".claude", "skills", "pocket-engineer-reel-editor", "voice");

const mtime = (...p: string[]): number => {
  try {
    return fs.statSync(path.join(...p)).mtimeMs;
  } catch {
    return 0;
  }
};

const has = (...p: string[]): boolean => mtime(...p) > 0;

/** First line of the shared sfx.mjs that new films get: it plays the cue list in sfx.json instead of hand-timed code. */
export const GENERIC_SFX_MARKER = "// pe-studio generic sfx";

/** True for films the studio made (they go through the gates and the AI desks); older films are never redrawn automatically. */
export function isStudioFilm(dir: string): boolean {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, ".pe-studio.json"), "utf8")).origin === "studio";
  } catch {
    return false;
  }
}

function sfxIsGeneric(dir: string): boolean {
  try {
    return fs.readFileSync(path.join(dir, "sfx.mjs"), "utf8").startsWith(GENERIC_SFX_MARKER);
  } catch {
    return false;
  }
}

/** What each stage needs in the folder. A new film gets script.json first; the page and the sound cues come from the Animator. */
export const STAGE_REQUIRES: Record<RunStageId, readonly string[]> = {
  voice: ["script.json", "timing.js"],
  draw: ["script.json", "timing.js"],
  sound: ["sfx.mjs", "mix.mjs", "voice/voice.mp3", "voice/words.json"],
  render: ["index.html", "srt.mjs"],
  qc: [],
  thumb: ["index.html", "timing.js"],
};

export function stageBlockers(dir: string, stage: RunStageId): string[] {
  const out = STAGE_REQUIRES[stage].filter((f) => !has(dir, ...f.split("/")));
  // the shared sfx.mjs has nothing to play until the Animator has written the cue list
  if (stage === "sound" && sfxIsGeneric(dir) && !has(dir, "sfx.json")) out.push("sfx.json");
  return out;
}

/**
 * Can the studio run the next stage of this folder? `missing` lists what that stage lacks. A folder in the older
 * layout lacks the scripts from the start; a new film lacks the page until the Animator has written it.
 */
export function runnableCheck(dir: string): { ok: boolean; missing: string[] } {
  const next = nextStage(dir);
  if (!next) return { ok: true, missing: [] };
  const missing = stageBlockers(dir, next);
  return { ok: missing.length === 0, missing };
}

export function readScript(dir: string): { lines?: string[]; voiceId?: string; title?: string } | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "script.json"), "utf8"));
  } catch {
    return null;
  }
}

export function voiceChars(dir: string): number {
  const lines = readScript(dir)?.lines;
  return Array.isArray(lines) ? lines.join(" ").length : 0;
}

/** NAME and poster time as the film's own build.sh sets them, so the studio's output matches the old command-line builds. */
export function parseBuildSh(dir: string): { name: string | null; posterAt: number | null } {
  let text = "";
  try {
    text = fs.readFileSync(path.join(dir, "build.sh"), "utf8");
  } catch {
    return { name: null, posterAt: null };
  }
  const name = /^NAME="([^"\r\n]+)"/m.exec(text)?.[1] ?? null;
  const ss = /-ss\s+([0-9.]+)\s+-i/.exec(text)?.[1];
  return { name: name && /^[\w.-]+$/.test(name) ? name : null, posterAt: ss ? Number(ss) : null };
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/^lemo\s*-\s*/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "film";
}

/** The name of the final MP4 (without extension). */
export function finalName(dir: string): string {
  return parseBuildSh(dir).name ?? slugify(readScript(dir)?.title || path.basename(dir));
}

/**
 * Is the stage's output present and not older than its inputs? Re-running a stage whose inputs changed
 * (a new script, an edited page) is what "incomplete" means here. The two AI stages (draw, thumb) are only checked
 * against their inputs for films the studio made: an older hand-made film with a page and a thumbnail counts as done.
 */
export function stageCurrent(dir: string, stage: RunStageId): boolean {
  const voice = Math.min(mtime(dir, "voice", "voice.mp3"), mtime(dir, "voice", "words.json"));
  const studio = isStudioFilm(dir);
  switch (stage) {
    case "voice":
      return voice > 0 && voice >= mtime(dir, "script.json");
    case "draw": {
      const page = mtime(dir, "index.html");
      const sfxOk = sfxIsGeneric(dir) ? has(dir, "sfx.json") : has(dir, "sfx.mjs");
      if (!(page > 0 && sfxOk)) return false;
      return studio ? page >= mtime(dir, "script.json") : true;
    }
    case "sound": {
      const mix = mtime(dir, "out", "mix.wav");
      return mix > 0 && voice > 0 && mix >= Math.max(voice, mtime(dir, "sfx.mjs"), mtime(dir, "sfx.json"), mtime(dir, "mix.mjs"));
    }
    case "render": {
      const fin = mtime(dir, `${finalName(dir)}.mp4`);
      return fin > 0 && fin >= Math.max(mtime(dir, "index.html"), mtime(dir, "out", "mix.wav"));
    }
    case "qc": {
      const q = mtime(dir, "qc", "report.json");
      return q > 0 && q >= mtime(dir, `${finalName(dir)}.mp4`);
    }
    case "thumb": {
      const t = mtime(dir, "thumbnail.png");
      return t > 0 && (!studio || t >= mtime(dir, "index.html"));
    }
  }
}

/** First stage that needs running; null when the film is current. */
export function nextStage(dir: string): RunStageId | null {
  for (const s of RUN_STAGES) if (!stageCurrent(dir, s)) return s;
  return null;
}

import fs from "node:fs";
import path from "node:path";
import { env } from "@/server/env";
import { runFfprobe } from "@/server/ffmpeg";
import type { LogResult } from "@/shared/peStudio";
import { filmsRoot, readJson, readStudioState, writeStudioState } from "./films";

/**
 * Port of .claude/skills/pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs, for the studio's "Log to sheet" button.
 * Differences: it never waits for Drive in the request. `log` copies the files and adds the row; `link` is called
 * again later (the button turns into "Fill link") to read the Drive link once Drive for Desktop has uploaded.
 */

const PLATFORMS = "Facebook, Instagram, TikTok";
const POST_SETTINGS =
  "Reel + Story, Public, AI label ON, no added music (keep original audio), no extra captions (they are burned in), no hashtags beyond the caption's five.";

export interface PostJson {
  title?: string;
  topic?: string;
  hook?: string;
  caption?: string;
  hashtags?: string;
  video?: string;
  thumbnail?: string;
  platforms?: string;
  notes?: string;
}

export class LogError extends Error {}

export const safeName = (s: string): string =>
  s.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);

function sameFile(a: string, b: string): boolean {
  try {
    return fs.statSync(a).size === fs.statSync(b).size;
  } catch {
    return false;
  }
}

/** True when `child` is inside `parent` (or is it). Both resolved first. */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

type Fetch = typeof fetch;

/** One call to the Apps Script web app. Apps Script answers a POST with a 302 to the result; fetch follows it. */
export async function callSheet(
  action: string,
  extra: Record<string, unknown> = {},
  cfg: { url?: string; secret?: string; fetchImpl?: Fetch } = {},
): Promise<Record<string, any>> {
  const e = env();
  const url = cfg.url ?? e.PE_SHEET_WEBHOOK_URL;
  const secret = cfg.secret ?? e.PE_SHEET_SECRET;
  if (!url || !secret) throw new LogError("PE_SHEET_WEBHOOK_URL and PE_SHEET_SECRET must be set in the repo .env");
  const res = await (cfg.fetchImpl ?? fetch)(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret, action, ...extra }),
    redirect: "follow",
  });
  const text = await res.text();
  let out: any;
  try {
    out = JSON.parse(text);
  } catch {
    throw new LogError(`The sheet webhook did not return JSON (HTTP ${res.status}). Is the web app deployed with access "Anyone"?`);
  }
  if (!out.ok) throw new LogError(`Sheet webhook: ${out.error ?? "unknown error"}`);
  return out;
}

/** Everything needed to log a film, read and checked from its folder. */
export interface LogPlan {
  filmDir: string;
  post: PostJson & { title: string; caption: string };
  video: string;
  thumbnail: string | null;
  fileName: string;
  thumbFileName: string | null;
}

export function planLog(filmDir: string, root = filmsRoot()): LogPlan {
  const postPath = path.join(filmDir, "post.json");
  const post = readJson<PostJson>(postPath);
  if (!post) throw new LogError("No post.json in this film folder yet.");
  for (const k of ["title", "caption", "video"] as const) {
    if (!post[k]) throw new LogError(`post.json is missing "${k}".`);
  }
  // Both files must live inside the film folder: a post.json can't point the Drive copy at some other file.
  const video = path.resolve(filmDir, post.video!);
  if (!isInside(filmDir, video) || !isInside(root, video)) throw new LogError("post.json: the video must be inside the film folder.");
  if (!fs.existsSync(video)) throw new LogError(`Video not found: ${path.basename(video)}`);
  let thumbnail: string | null = null;
  if (post.thumbnail) {
    thumbnail = path.resolve(filmDir, post.thumbnail);
    if (!isInside(filmDir, thumbnail)) throw new LogError("post.json: the thumbnail must be inside the film folder.");
    if (!fs.existsSync(thumbnail)) throw new LogError(`Thumbnail not found: ${path.basename(thumbnail)}`);
  }
  const base = safeName(post.title!);
  if (!base) throw new LogError("post.json: the title has no usable characters.");
  return {
    filmDir,
    post: post as LogPlan["post"],
    video,
    thumbnail,
    fileName: `${base}${path.extname(video).toLowerCase()}`,
    thumbFileName: thumbnail ? `${base}-thumbnail.png` : null,
  };
}

async function probe(file: string): Promise<{ duration: string; format: string }> {
  try {
    const p = await runFfprobe(file);
    return { duration: `${Math.round(p.durationSec)} s`, format: `${p.width}x${p.height}` };
  } catch {
    return { duration: "", format: "" };
  }
}

export interface LogOptions {
  dryRun?: boolean;
  driveDir?: string;
  /** output root the film must live under (default PE_OUTPUT_ROOT) */
  root?: string;
  sheet?: { url?: string; secret?: string; fetchImpl?: Fetch };
  now?: () => Date;
}

/** Copy the video (and thumbnail) to Drive and add or update the film's sheet row. */
export async function logFilm(filmDir: string, opts: LogOptions = {}): Promise<LogResult> {
  const plan = planLog(filmDir, opts.root);
  // films made by the studio go through Gate 2 (the producer watches and listens); older films have no gates
  const gated = readStudioState(filmDir);
  if (!opts.dryRun && gated.gate1 && gated.gate2?.status !== "approved") {
    throw new LogError("Approve the final cut at Gate 2 before logging this film.");
  }
  const { duration, format } = await probe(plan.video);
  const row: Record<string, unknown> = {
    title: plan.post.title,
    topic: plan.post.topic || "",
    hook: plan.post.hook || "",
    caption: plan.post.caption,
    hashtags: plan.post.hashtags || "",
    status: "Ready to post",
    platforms: plan.post.platforms || PLATFORMS,
    fileName: plan.fileName,
    localPath: plan.video,
    duration,
    format,
    postSettings: POST_SETTINGS,
    createdAt: (opts.now?.() ?? new Date()).toLocaleString("sv-SE", { timeZone: "Asia/Manila" }).slice(0, 16),
    notes: plan.post.notes || "",
  };

  const driveDir = opts.driveDir ?? env().PE_DRIVE_DIR;
  const dest = driveDir ? path.join(driveDir, plan.fileName) : null;
  if (opts.dryRun) {
    return {
      ok: true,
      dryRun: true,
      fileName: plan.fileName,
      row,
      message: `Dry run, nothing copied or sent. Would copy the video to ${dest ?? "(PE_DRIVE_DIR is not set)"} and add the row (the sheet picks the next free 9:00 / 14:00 / 19:00 slot).`,
    };
  }

  if (!driveDir) throw new LogError("PE_DRIVE_DIR must be set in the repo .env (the Google Drive for Desktop folder).");
  if (!fs.existsSync(driveDir)) throw new LogError(`Drive folder not found: ${driveDir}. Is Google Drive for Desktop running?`);

  const copied: string[] = [];
  if (!sameFile(plan.video, dest!)) {
    fs.copyFileSync(plan.video, dest!);
    copied.push(dest!);
  }
  if (plan.thumbnail) {
    const thDir = path.join(driveDir, "Thumbnails");
    fs.mkdirSync(thDir, { recursive: true });
    const thDest = path.join(thDir, plan.thumbFileName!);
    if (!sameFile(plan.thumbnail, thDest)) {
      fs.copyFileSync(plan.thumbnail, thDest);
      copied.push(thDest);
    }
    row.thumbnailFile = plan.thumbFileName;
  }

  const out = await callSheet("log", { row }, opts.sheet);
  const logged = {
    rowNumber: Number(out.rowNumber),
    slot: String(out.slot ?? ""),
    at: new Date().toISOString(),
    driveLink: (out.driveLink as string | undefined) || null,
    fileName: plan.fileName,
  };
  writeStudioState(filmDir, { ...readStudioState(filmDir), logged });
  return {
    ok: true,
    dryRun: false,
    rowNumber: logged.rowNumber,
    slot: logged.slot,
    updated: !!out.updated,
    driveLink: logged.driveLink,
    fileName: plan.fileName,
    copied,
    message: `${out.updated ? "Updated" : "Added"} sheet row ${logged.rowNumber}, scheduled ${logged.slot} (Asia/Manila).${
      logged.driveLink ? "" : " Drive is still uploading: use Fill link in a few minutes."
    }`,
  };
}

/** Ask the sheet script for the Drive link of an already logged film and remember it. */
export async function fillLink(filmDir: string, opts: Pick<LogOptions, "sheet"> = {}): Promise<LogResult> {
  const state = readStudioState(filmDir);
  if (!state.logged) throw new LogError("This film has not been logged yet.");
  const res = await callSheet("link", { fileName: state.logged.fileName }, opts.sheet);
  const link = (res.driveLink as string | undefined) || null;
  if (link) writeStudioState(filmDir, { ...state, logged: { ...state.logged, driveLink: link } });
  return {
    ok: true,
    dryRun: false,
    rowNumber: state.logged.rowNumber,
    slot: state.logged.slot,
    fileName: state.logged.fileName,
    driveLink: link ?? state.logged.driveLink,
    message: link ? `Drive link filled: ${link}` : "Drive has not finished uploading yet. Try again in a few minutes.",
  };
}

import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createFromTopic } from "@/server/peStudio/ai/service";
import { filmsRoot, findFinalVideo, listFilms, readJson } from "@/server/peStudio/films";
import { CODE_FILM_MODES, PLATFORM_KEYS, promptInput, PUBLISH_CHECKLIST } from "@/shared/studio/model";
import { getSettings, logActivity } from "./core";
import { toPlain } from "./resources";
import { partsIn, zonedTime } from "./summaries";

/** Modules with their own rules: prompts with versions, ideas into production, assets from folders, publishing, CSV import. */

// ---------------------------------------------------------------- prompts

type PromptRow = { id: string; name: string; category: string; description: string | null; tagsJson: string | null; createdAt: Date; updatedAt: Date; versions: { version: number; content: string; note: string | null; createdAt: Date }[] };

const promptView = (p: PromptRow) => {
  const latest = p.versions.reduce((a, b) => (b.version > a.version ? b : a), p.versions[0]);
  let tags: string[] = [];
  try {
    tags = p.tagsJson ? JSON.parse(p.tagsJson) : [];
  } catch {
    tags = [];
  }
  return { id: p.id, name: p.name, category: p.category, description: p.description, tags, createdAt: p.createdAt, updatedAt: p.updatedAt, version: latest?.version ?? 0, content: latest?.content ?? "", note: latest?.note ?? null, versionCount: p.versions.length };
};

export async function listPrompts(params: URLSearchParams, db: PrismaClient = prisma) {
  const q = params.get("q")?.trim();
  const category = params.get("category");
  const rows = await db.prompt.findMany({
    where: {
      ...(category ? { category } : {}),
      ...(q ? { OR: [{ name: { contains: q } }, { description: { contains: q } }, { tagsJson: { contains: q } }, { versions: { some: { content: { contains: q } } } }] } : {}),
    },
    include: { versions: { orderBy: { version: "desc" } } },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map(promptView);
}

export async function getPrompt(id: string, db: PrismaClient = prisma) {
  const p = await db.prompt.findUnique({ where: { id }, include: { versions: { orderBy: { version: "desc" } } } });
  return p ? { ...promptView(p), versions: p.versions.map((v) => ({ version: v.version, content: v.content, note: v.note, createdAt: v.createdAt })) } : null;
}

export async function createPrompt(input: unknown, db: PrismaClient = prisma) {
  const v = promptInput.parse(input);
  const p = await db.prompt.create({
    data: { name: v.name, category: v.category, description: v.description, tagsJson: JSON.stringify(v.tags), versions: { create: { version: 1, content: v.content, note: v.note } } },
    include: { versions: true },
  });
  await logActivity("prompt.create", `Added prompt: ${v.name}`, {}, db);
  return promptView(p);
}

/** Editing the content makes a new version; renaming or retagging does not. */
export async function updatePrompt(id: string, input: unknown, db: PrismaClient = prisma) {
  const v = promptInput.partial().parse(input);
  const cur = await db.prompt.findUnique({ where: { id }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!cur) return null;
  await db.prompt.update({
    where: { id },
    data: {
      ...(v.name !== undefined ? { name: v.name } : {}),
      ...(v.category !== undefined ? { category: v.category } : {}),
      ...(v.description !== undefined ? { description: v.description } : {}),
      ...(v.tags !== undefined ? { tagsJson: JSON.stringify(v.tags) } : {}),
    },
  });
  if (v.content !== undefined && v.content !== cur.versions[0]?.content) {
    await db.promptVersion.create({ data: { promptId: id, version: (cur.versions[0]?.version ?? 0) + 1, content: v.content, note: v.note ?? null } });
  }
  return getPrompt(id, db);
}

export async function duplicatePrompt(id: string, db: PrismaClient = prisma) {
  const src = await getPrompt(id, db);
  if (!src) return null;
  return createPrompt({ name: `${src.name} (copy)`, category: src.category, description: src.description, tags: src.tags, content: src.content, note: `Copied from ${src.name} v${src.version}` }, db);
}

export async function deletePrompt(id: string, db: PrismaClient = prisma): Promise<boolean> {
  const n = await db.prompt.deleteMany({ where: { id } });
  return n.count > 0;
}

// ---------------------------------------------------------------- ideas into production

export class ModuleError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422 | 503 = 422,
  ) {
    super(message);
  }
}

/**
 * Move an idea into production: a Video row linked to it, the idea marked in production. With `write` the Writer (OpenAI)
 * also makes the film folder (costs a few cents) and the video follows that folder from then on.
 */
export async function produceIdea(ideaId: string, opts: { write?: boolean; force?: boolean } = {}, db: PrismaClient = prisma) {
  const idea = await db.contentIdea.findUnique({ where: { id: ideaId } });
  if (!idea) throw new ModuleError("Idea not found", 404);
  const existing = await db.video.findFirst({ where: { ideaId } });
  if (existing) throw new ModuleError("This idea already has a video", 409);

  let folderName: string | null = null;
  let post: { title?: string; hook?: string; caption?: string; hashtags?: string; pillar?: string; slot?: string } = {};
  if (opts.write) {
    try {
      const made = await createFromTopic(idea.title, { force: opts.force });
      folderName = made.name;
      post = readJson(path.join(filmsRoot(), made.name, "post.json")) ?? {};
    } catch (e) {
      const status = (e as { status?: number }).status;
      throw new ModuleError(e instanceof Error ? e.message : "The Writer failed", status === 409 ? 409 : 503);
    }
  }
  const video = await db.video.create({
    data: {
      title: post.title || idea.title,
      topic: idea.title,
      category: idea.category,
      pillar: post.pillar ?? null,
      slot: post.slot ?? null,
      stage: folderName ? "script" : "idea",
      stageModesJson: JSON.stringify(CODE_FILM_MODES),
      workspaceJson: JSON.stringify({ hook: post.hook ?? idea.hook ?? "", captions: post.caption ?? "", hashtags: post.hashtags ?? "", notes: idea.fact ? `Fact: ${idea.fact}` : "" }),
      folderName,
      ideaId,
    },
  });
  await db.contentIdea.update({ where: { id: ideaId }, data: { status: "in_production" } });
  await logActivity("video.create", `Moved "${idea.title}" into production${opts.write ? " (script written)" : ""}`, { videoId: video.id, ideaId }, db);
  return toPlain(video);
}

// ---------------------------------------------------------------- assets

const FILM_FILES: { rel: string; kind: string }[] = [
  { rel: "thumbnail.png", kind: "thumbnail" },
  { rel: "poster.jpg", kind: "image" },
  { rel: "voice/voice.mp3", kind: "voice" },
  { rel: "sfx/sfx_bus.wav", kind: "sfx" },
  { rel: "out/mix.wav", kind: "audio" },
  { rel: "index.html", kind: "project" },
  { rel: "script.json", kind: "project" },
  { rel: "subtitles_en.srt", kind: "project" },
];

/** Record the files that really are in each film folder. Existing records are updated (size), not duplicated. */
export async function scanAssets(db: PrismaClient = prisma, root = filmsRoot()): Promise<{ added: number; updated: number }> {
  const videos = await db.video.findMany({ where: { folderName: { not: null } }, select: { id: true, folderName: true } });
  const have = new Map((await db.asset.findMany({ select: { id: true, path: true, sizeBytes: true } })).map((a) => [a.path, a]));
  let added = 0;
  let updated = 0;
  for (const v of videos) {
    const dir = path.join(root, v.folderName!);
    if (!fs.existsSync(dir)) continue;
    const files: { abs: string; kind: string }[] = [];
    const final = findFinalVideo(dir);
    if (final) files.push({ abs: final, kind: "final" });
    for (const f of FILM_FILES) {
      const abs = path.join(dir, ...f.rel.split("/"));
      if (fs.existsSync(abs)) files.push({ abs, kind: f.kind });
    }
    const uploads = path.join(dir, "uploads");
    if (fs.existsSync(uploads)) for (const n of fs.readdirSync(uploads)) files.push({ abs: path.join(uploads, n), kind: guessKind(n) });
    for (const f of files) {
      let size: number;
      try {
        size = fs.statSync(f.abs).size;
      } catch {
        continue;
      }
      const cur = have.get(f.abs);
      if (cur) {
        if (Number(cur.sizeBytes ?? -1) !== size) {
          await db.asset.update({ where: { id: cur.id }, data: { sizeBytes: BigInt(size), stored: true } });
          updated++;
        }
      } else {
        await db.asset.create({ data: { kind: f.kind, fileName: path.basename(f.abs), path: f.abs, sizeBytes: BigInt(size), stored: true, videoId: v.id } });
        added++;
      }
    }
  }
  return { added, updated };
}

export function guessKind(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".blend") return "blender";
  if ([".mp3", ".wav", ".m4a", ".aac"].includes(ext)) return "audio";
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return "image";
  if ([".mp4", ".mov", ".webm"].includes(ext)) return "raw";
  return "other";
}

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export const safeFileName = (n: string): string => path.basename(n).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/^\.+/, "").slice(0, 200) || "file";

/** Store an uploaded file inside a film folder (uploads/) or the studio library, and record it. The file really is on disk. */
export async function saveUpload(file: { name: string; size: number; bytes: () => Promise<Uint8Array> }, meta: { kind: string; videoId?: string | null; note?: string | null }, db: PrismaClient = prisma, root = filmsRoot()) {
  if (file.size > MAX_UPLOAD_BYTES) throw new ModuleError(`Files over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB are not stored: record the path instead.`);
  let dir: string;
  if (meta.videoId) {
    const v = await db.video.findUnique({ where: { id: meta.videoId } });
    if (!v) throw new ModuleError("Video not found", 404);
    if (!v.folderName) throw new ModuleError("This video has no film folder yet to hold the file.");
    dir = path.join(root, v.folderName, "uploads");
  } else {
    dir = path.join(root, "_library", meta.kind.replace(/[^a-z]/g, ""));
  }
  fs.mkdirSync(dir, { recursive: true });
  let name = safeFileName(file.name);
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = safeFileName(file.name).replace(/(\.[^.]*)?$/, `-${n}$1`);
  const dest = path.join(dir, name);
  fs.writeFileSync(dest, await file.bytes());
  const row = await db.asset.create({ data: { kind: meta.kind, fileName: name, path: dest, sizeBytes: BigInt(file.size), stored: true, note: meta.note ?? null, videoId: meta.videoId ?? null } });
  await logActivity("asset.upload", `Stored ${name}`, { videoId: meta.videoId }, db);
  return toPlain(row);
}

// ---------------------------------------------------------------- publishing

const hashtagsOf = (s: string) => (s.match(/#[\p{L}\p{N}_]+/gu) ?? []).join(" ");

/** Draft records for every active platform of a video, with the caption, hashtags and cover from its film folder. */
export async function preparePublishing(videoId: string, db: PrismaClient = prisma, platformId?: string) {
  const v = await db.video.findUnique({ where: { id: videoId } });
  if (!v) throw new ModuleError("Video not found", 404);
  const post = v.folderName ? (readJson<{ caption?: string; hashtags?: string }>(path.join(filmsRoot(), v.folderName, "post.json")) ?? {}) : {};
  let ws: { captions?: string; hashtags?: string } = {};
  try {
    ws = v.workspaceJson ? JSON.parse(v.workspaceJson) : {};
  } catch {
    ws = {};
  }
  const caption = ws.captions || post.caption || "";
  const hashtags = ws.hashtags || post.hashtags || hashtagsOf(caption);
  // a named platform is prepared even when it is only planned (so a post on YouTube can be recorded); otherwise every active one
  const platforms = await db.platform.findMany({ where: platformId ? { id: platformId } : { status: "active" } });
  if (platformId && !platforms.length) throw new ModuleError("Platform not found", 404);
  let created = 0;
  for (const p of platforms) {
    const exists = await db.publishingRecord.findUnique({ where: { videoId_platformId: { videoId, platformId: p.id } } });
    if (exists) continue;
    await db.publishingRecord.create({ data: { videoId, platformId: p.id, caption, hashtags, coverPath: v.thumbnailPath, status: "draft", checklistJson: "{}" } });
    created++;
  }
  if (created) await logActivity("publishing.prepare", `Prepared ${created} platform post(s) for ${v.title}`, { videoId }, db);
  return { created, platforms: platforms.length };
}

/** Next free publishing instants: the active slots in order, in the studio timezone, skipping ones this platform already uses. */
export function nextSlotTimes(opts: { slots: { time: string; weekdays: string }[]; taken: Date[]; tz: string; count?: number; from?: Date }): Date[] {
  const out: Date[] = [];
  const now = opts.from ?? new Date();
  const takenMs = new Set(opts.taken.map((d) => d.getTime()));
  const start = partsIn(now, opts.tz);
  for (let day = 0; day < 60 && out.length < (opts.count ?? 1); day++) {
    const base = new Date(Date.UTC(start.y, start.m - 1, start.d + day));
    const wd = (base.getUTCDay() + 6) % 7;
    for (const s of [...opts.slots].sort((a, b) => a.time.localeCompare(b.time))) {
      if (s.weekdays[wd] !== "1") continue;
      const [h, m] = s.time.split(":").map(Number);
      const at = zonedTime(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), h, m, opts.tz);
      if (at.getTime() <= now.getTime() || takenMs.has(at.getTime())) continue;
      out.push(at);
      if (out.length >= (opts.count ?? 1)) break;
    }
  }
  return out;
}

/** Put a record into the next free slot of its platform and mark it scheduled. Scheduling here is a plan: nothing is posted. */
export async function scheduleRecord(recordId: string, db: PrismaClient = prisma) {
  const rec = await db.publishingRecord.findUnique({ where: { id: recordId }, include: { video: true, platform: true } });
  if (!rec) throw new ModuleError("Record not found", 404);
  if (rec.status === "published") throw new ModuleError("Already published", 409);
  const slots = await db.publishingSlot.findMany({ where: { active: true } });
  if (!slots.length) throw new ModuleError("There are no active publishing slots: add one in Settings.");
  const tz = (await getSettings(db)).timezone;
  const taken = (await db.publishingRecord.findMany({ where: { platformId: rec.platformId, scheduledAt: { not: null }, id: { not: recordId } }, select: { scheduledAt: true } })).map((r) => r.scheduledAt!);
  const [at] = nextSlotTimes({ slots, taken, tz });
  if (!at) throw new ModuleError("No free slot in the next 60 days.");
  const updated = await db.publishingRecord.update({ where: { id: recordId }, data: { scheduledAt: at, status: "scheduled" } });
  await logActivity("publishing.schedule", `Scheduled ${rec.video.title} on ${rec.platform.name}`, { videoId: rec.videoId }, db);
  return toPlain(updated);
}

/** The producer says it is live: record the URL and date, and move the video to Published. */
export async function markPublished(recordId: string, input: { url?: string | null; publishedAt?: Date | string | null }, db: PrismaClient = prisma) {
  const rec = await db.publishingRecord.findUnique({ where: { id: recordId }, include: { video: true, platform: true } });
  if (!rec) throw new ModuleError("Record not found", 404);
  const url = (input.url ?? "").trim();
  if (url && !/^https?:\/\//i.test(url)) throw new ModuleError("The URL must start with http:// or https://");
  const at = input.publishedAt ? new Date(input.publishedAt) : new Date();
  if (Number.isNaN(at.getTime())) throw new ModuleError("The published date is not valid");
  const updated = await db.publishingRecord.update({ where: { id: recordId }, data: { status: "published", publishedUrl: url || null, publishedAt: at } });
  await db.video.update({ where: { id: rec.videoId }, data: { stage: "published" } });
  await logActivity("publishing.published", `Published ${rec.video.title} on ${rec.platform.name}`, { videoId: rec.videoId }, db);
  return toPlain(updated);
}

/** A record can only be marked ready when every checklist item is ticked. */
export function checklistComplete(checklist: Record<string, boolean>): boolean {
  return PUBLISH_CHECKLIST.every((c) => checklist[c.id] === true);
}

// ---------------------------------------------------------------- analytics CSV import

/** Minimal RFC-4180 CSV reader (quotes, commas and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") (row.push(cur), (cur = ""));
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const ALIASES: Record<string, string[]> = {
  title: ["title", "video", "video title", "post", "post title", "description", "name"],
  date: ["date", "report date", "publish time", "published", "day", "publish date"],
  views: ["views", "video views", "plays", "play count", "3-second video views", "impressions"],
  likes: ["likes", "reactions", "like count"],
  comments: ["comments", "comment count"],
  shares: ["shares", "share count", "reposts"],
  reach: ["reach", "unique viewers", "accounts reached"],
  followersGained: ["followers gained", "new followers", "follows"],
  avgWatchSec: ["average watch time", "avg watch time", "average time watched", "avg watch seconds", "average watch time (s)"],
  retentionPct: ["retention", "retention rate", "average retention", "watched full video rate", "retention %"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 %()]+/g, " ").replace(/\s+/g, " ").trim();
export const titleKey = (s: string) => norm(s).replace(/\b(how|why|does|do|a|an|the|works?|is|are|to|of|it)\b/g, "").replace(/\s+/g, " ").trim();

export interface ImportRow {
  line: number;
  title: string;
  videoId: string | null;
  matchedTitle: string | null;
  reportDate: string | null;
  values: Record<string, number | null>;
  problem?: string;
}

const toNumber = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  const t = s.replace(/[,\s%]/g, "");
  if (t === "" || t === "-") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Match CSV rows to videos by title and read the numbers. Nothing is written here. */
export async function previewImport(csv: string, fallbackDate: string | null, db: PrismaClient = prisma): Promise<{ columns: Record<string, string>; rows: ImportRow[]; unmatched: number }> {
  const table = parseCsv(csv);
  if (table.length < 2) throw new ModuleError("The file has no data rows.");
  const head = table[0].map(norm);
  const columns: Record<string, string> = {};
  const index: Record<string, number> = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    const i = head.findIndex((h) => names.includes(h));
    if (i >= 0) {
      index[field] = i;
      columns[field] = table[0][i];
    }
  }
  if (index.title === undefined) throw new ModuleError('No title column found. Name one column "Title" or "Video".');
  if (index.views === undefined && index.likes === undefined) throw new ModuleError('No numbers found. Include at least a "Views" or "Likes" column.');
  const videos = await db.video.findMany({ select: { id: true, title: true, topic: true } });
  const keyed = videos.flatMap((v) => [{ id: v.id, title: v.title, key: titleKey(v.title) }, { id: v.id, title: v.title, key: titleKey(v.topic) }]).filter((k) => k.key);
  const rows: ImportRow[] = [];
  for (let r = 1; r < table.length; r++) {
    const line = table[r];
    const title = (line[index.title] ?? "").trim();
    const key = titleKey(title);
    const hit = key ? keyed.find((k) => k.key === key) ?? keyed.find((k) => k.key.length > 6 && (key.includes(k.key) || k.key.includes(key))) : undefined;
    let date: string | null = fallbackDate;
    if (index.date !== undefined) {
      const d = new Date(line[index.date]);
      if (!Number.isNaN(d.getTime())) date = d.toISOString().slice(0, 10);
    }
    const values: Record<string, number | null> = {};
    for (const f of ["views", "likes", "comments", "shares", "reach", "followersGained", "avgWatchSec", "retentionPct"]) values[f] = index[f] !== undefined ? toNumber(line[index[f]]) : null;
    rows.push({ line: r + 1, title, videoId: hit?.id ?? null, matchedTitle: hit?.title ?? null, reportDate: date, values, ...(hit ? (date ? {} : { problem: "No date in the row and none chosen" }) : { problem: "No video with this title" }) });
  }
  return { columns, rows, unmatched: rows.filter((r) => !r.videoId).length };
}

/** Save the matched rows as imported snapshots. A row for the same video, platform and date updates it instead of adding another. */
export async function commitImport(platformId: string, rows: ImportRow[], db: PrismaClient = prisma) {
  const platform = await db.platform.findUnique({ where: { id: platformId } });
  if (!platform) throw new ModuleError("Platform not found", 404);
  const batch = `import-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const r of rows) {
    if (!r.videoId || !r.reportDate) {
      skipped++;
      continue;
    }
    const date = new Date(`${r.reportDate}T00:00:00.000Z`);
    const data = { ...r.values, source: "imported", importBatch: batch };
    const cur = await db.analyticsSnapshot.findFirst({ where: { videoId: r.videoId, platformId, reportDate: date } });
    if (cur) {
      await db.analyticsSnapshot.update({ where: { id: cur.id }, data });
      updated++;
    } else {
      await db.analyticsSnapshot.create({ data: { videoId: r.videoId, platformId, reportDate: date, ...data } });
      added++;
    }
  }
  await logActivity("analytics.import", `Imported analytics for ${platform.name}: ${added} new, ${updated} updated, ${skipped} skipped`, {}, db);
  return { batch, added, updated, skipped };
}

export const importCommitInput = z.object({
  platformId: z.string().uuid(),
  rows: z.array(z.object({ line: z.number(), title: z.string(), videoId: z.string().uuid().nullable(), matchedTitle: z.string().nullable(), reportDate: z.string().nullable(), values: z.record(z.string(), z.number().nullable()), problem: z.string().optional() })).max(5000),
});

// ---------------------------------------------------------------- film runner link

/** The film runner's view of a video's folder (gates, runs, checks), for the workspace page. */
export async function filmFor(videoId: string, db: PrismaClient = prisma) {
  const v = await db.video.findUnique({ where: { id: videoId }, select: { folderName: true } });
  if (!v?.folderName) return null;
  return listFilms().find((f) => f.name === v.folderName) ?? null;
}

export const PLATFORM_KEY_LIST = PLATFORM_KEYS;

// ---------------------------------------------------------------- content sheet -> studio

/** One row of the "Content Schedule" sheet (from row 8), as the Apps Script `rows` action returns it. */
export interface SheetRow {
  date?: string; // 2026-12-02
  slot?: string; // 9:00 AM
  file?: string;
  thumbnail?: string;
  topic?: string;
  hook?: string;
  caption?: string;
  tiktokCaption?: string;
  igCaption?: string;
  fbCaption?: string;
  facebook?: string; // Posted | Scheduled | Ready | ...
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  notes?: string;
  localPath?: string;
  thumbLocalPath?: string;
}

/** "9:00 AM" / "2:00 PM" / "19:00" -> [hour, minute] */
export function parseSlot(slot: string | undefined): [number, number] {
  const m = /^\s*(\d{1,2}):(\d{2})\s*(AM|PM)?\s*$/i.exec(slot ?? "");
  if (!m) return [9, 0];
  let h = Number(m[1]) % 24;
  const pm = m[3]?.toUpperCase();
  if (pm === "PM" && h < 12) h += 12;
  if (pm === "AM" && h === 12) h = 0;
  return [h, Number(m[2])];
}

const SHEET_STATUS: Record<string, "published" | "scheduled" | "ready"> = { posted: "published", published: "published", scheduled: "scheduled", ready: "ready", "ready to post": "ready" };

/**
 * Bring the content sheet's calendar into the studio: each row is matched to a video by its film folder (from the local path),
 * and its Facebook / Instagram / TikTok status becomes that video's post on the platform (Posted -> published on the row's date
 * and slot, Scheduled -> scheduled for it, Ready -> ready). A post you already recorded in the studio as published (with its link)
 * is never changed, and safe to repeat. Nothing is posted anywhere.
 */
export async function importSheetRows(rows: SheetRow[], db: PrismaClient = prisma) {
  const tz = (await getSettings(db)).timezone;
  const platforms = new Map((await db.platform.findMany()).map((p) => [p.key, p]));
  const videos = await db.video.findMany({ where: { folderName: { not: null } }, select: { id: true, folderName: true, title: true, stage: true, targetDate: true, thumbnailPath: true } });
  const byFolder = new Map(videos.map((v) => [v.folderName!.toLowerCase(), v]));
  const out = { rows: rows.length, matched: 0, created: 0, updated: 0, kept: 0, unmatched: [] as string[] };

  for (const r of rows) {
    const folder = (r.localPath ?? "").split(/[\\/]/).filter(Boolean).slice(-2, -1)[0];
    const v = (folder && byFolder.get(folder.toLowerCase())) || undefined;
    if (!v) {
      out.unmatched.push(r.topic || r.file || "(row without a topic)");
      continue;
    }
    out.matched++;
    const [y, m, d] = (r.date ?? "").split("-").map(Number);
    const [h, mi] = parseSlot(r.slot);
    const at = y && m && d ? zonedTime(y, m, d, h, mi, tz) : null;
    const post = readJson<{ caption?: string; hashtags?: string }>(path.join(filmsRoot(), v.folderName!, "post.json")) ?? {};
    let anyPublished = false;

    const baseCaption = r.caption || r.fbCaption || r.igCaption || r.tiktokCaption || post.caption || "";
    const ytCaption = baseCaption
      ? /#shorts\b/i.test(baseCaption)
        ? baseCaption
        : `${baseCaption}\n#Shorts`
      : "";

    for (const [key, status, caption] of [
      ["facebook", r.facebook, r.fbCaption || baseCaption],
      ["instagram", r.instagram, r.igCaption || baseCaption],
      ["tiktok", r.tiktok, r.tiktokCaption || baseCaption],
      ["youtube", r.youtube, ytCaption],
    ] as const) {
      const state = SHEET_STATUS[(status ?? "").trim().toLowerCase()];
      const platform = platforms.get(key);
      if (!state || !platform) continue;
      const text = caption || post.caption || "";
      const data = {
        status: state,
        caption: text,
        hashtags: hashtagsOf(text) || post.hashtags || null,
        scheduledAt: at,
        publishedAt: state === "published" ? at : null,
        coverPath: v.thumbnailPath,
        note: "From the content sheet",
      };
      const cur = await db.publishingRecord.findUnique({ where: { videoId_platformId: { videoId: v.id, platformId: platform.id } } });
      if (!cur) {
        await db.publishingRecord.create({ data: { videoId: v.id, platformId: platform.id, checklistJson: "{}", ...data } });
        out.created++;
      } else if (cur.status === "published" && cur.publishedUrl) {
        out.kept++; // recorded here with its link: the studio's record wins
      } else {
        await db.publishingRecord.update({ where: { id: cur.id }, data: { ...data, caption: cur.caption || data.caption, hashtags: cur.hashtags || data.hashtags } });
        out.updated++;
      }
      if (state === "published") anyPublished = true;
    }
    const patch: { stage?: string; targetDate?: Date } = {};
    if (anyPublished && v.stage !== "published") patch.stage = "published";
    if (at && !v.targetDate) patch.targetDate = at;
    if (Object.keys(patch).length) await db.video.update({ where: { id: v.id }, data: patch });
  }
  await logActivity("sync.sheet", `Content sheet synced: ${out.matched} of ${out.rows} rows matched, ${out.created} posts added, ${out.updated} updated`, {}, db);
  return out;
}

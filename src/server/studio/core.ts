import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db";
import { backlogRows } from "@/server/peStudio/ai/scout";
import { filmsRoot, findFinalVideo, listFilms, readJson } from "@/server/peStudio/films";
import type { FilmSummary } from "@/shared/peStudio";
import { CODE_FILM_MODES, settingsInput, stageIndex, type Stage, type StudioSettings } from "@/shared/studio/model";

/** Settings, the activity log, first-run seeding, and keeping Video rows in step with the film folders. */

// ---------------------------------------------------------------- settings

const SETTINGS_KEY = "studio.settings";

export async function getSettings(db: PrismaClient = prisma): Promise<StudioSettings> {
  const row = await db.setting.findUnique({ where: { key: SETTINGS_KEY } });
  let raw: unknown = {};
  try {
    raw = row ? JSON.parse(row.valueJson) : {};
  } catch {
    raw = {};
  }
  const parsed = settingsInput.safeParse(raw);
  return parsed.success ? parsed.data : settingsInput.parse({});
}

export async function saveSettings(input: unknown, db: PrismaClient = prisma): Promise<StudioSettings> {
  const merged = settingsInput.parse({ ...(await getSettings(db)), ...(input as object) });
  await db.setting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, valueJson: JSON.stringify(merged) }, update: { valueJson: JSON.stringify(merged) } });
  return merged;
}

// ---------------------------------------------------------------- activity

export async function logActivity(kind: string, message: string, refs: { videoId?: string | null; ideaId?: string | null } = {}, db: PrismaClient = prisma): Promise<void> {
  try {
    await db.activityEvent.create({ data: { kind, message: message.slice(0, 1000), videoId: refs.videoId ?? null, ideaId: refs.ideaId ?? null } });
  } catch (e) {
    console.warn("studio activity log failed:", e instanceof Error ? e.message : e);
  }
}

// ---------------------------------------------------------------- seeding

export const DEFAULT_PLATFORMS = [
  { key: "facebook", name: "Facebook Reels", status: "active", sortOrder: 1 },
  { key: "tiktok", name: "TikTok", status: "active", sortOrder: 2 },
  { key: "instagram", name: "Instagram Reels", status: "active", sortOrder: 3 },
  { key: "youtube", name: "YouTube Shorts", status: "planned", sortOrder: 4 },
] as const;

export const DEFAULT_SLOTS = ["09:00", "14:00", "19:00"];

/** The playbook pillars as idea categories. */
export const PILLAR_TO_CATEGORY: Record<string, string> = {
  Everyday: "Household machines",
  Hidden: "Everyday objects",
  Secrets: "Engineering",
  Knows: "Technology",
  Magic: "Interesting inventions",
};

/** Platforms and slots on first use (never overwrites what you changed). */
export async function ensureSeeded(db: PrismaClient = prisma): Promise<void> {
  if ((await db.platform.count()) === 0) {
    for (const p of DEFAULT_PLATFORMS) await db.platform.create({ data: { ...p } });
  }
  if ((await db.publishingSlot.count()) === 0) {
    for (const time of DEFAULT_SLOTS) await db.publishingSlot.create({ data: { time, weekdays: "1111111", active: true } });
  }
}

// ---------------------------------------------------------------- film folders -> videos

/** Where the film folder says the film is, on the 12-stage track. */
export function stageFromFilm(f: FilmSummary): Stage {
  if (f.stage === "logged") return "ready";
  if (f.gate2?.status === "approved" && f.files.video) return "ready";
  // an older film with its video, thumbnail and post.json is packaged; it has no gates, so that is as far as the folder can tell
  if (!f.gate1 && f.stage === "ready") return "ready";
  if (f.files.thumbnail && f.files.video && f.qc) return "thumbnail";
  if (f.qc) return "qa";
  if (f.files.video) return "editing";
  if (f.files.page) return "animation";
  if (f.files.voice) return "voice";
  if (f.files.script) return "script";
  return "idea";
}

interface PostLike {
  title?: string;
  topic?: string;
  hook?: string;
  caption?: string;
  hashtags?: string;
  pillar?: string;
  slot?: string;
}

export interface SyncReport {
  created: number;
  updated: number;
  films: number;
  /** folders that could not be imported (the rest still were), with why */
  failed?: { folder: string; error: string }[];
}

/** Text from a film's post.json must fit the column it is stored in (a long note in "slot" once broke the whole import). */
const clip = (v: string | null | undefined, n: number): string | null => (v == null ? null : String(v).trim().slice(0, n) || null);

/**
 * Make sure every film folder has a Video row, and move auto-tracked videos forward to where their folder is.
 * A stage is never moved backwards here (re-running an early stage does not unpublish a video), and videos you
 * moved by hand (stageAuto = false) are left alone.
 */
export async function syncFilms(db: PrismaClient = prisma, root = filmsRoot()): Promise<SyncReport> {
  const films = listFilms(root);
  const rows = await db.video.findMany({ where: { folderName: { not: null } }, select: { id: true, folderName: true, stage: true, stageAuto: true, videoPath: true, thumbnailPath: true } });
  const byFolder = new Map(rows.map((r) => [r.folderName!, r]));
  let created = 0;
  let updated = 0;
  const failed: { folder: string; error: string }[] = [];
  for (const f of films) {
    // one folder with odd data must not take the studio down: skip it and report it
    try {
    const dir = path.join(root, f.name);
    const post = readJson<PostLike>(path.join(dir, "post.json")) ?? {};
    const stage = stageFromFilm(f);
    const video = findFinalVideo(dir);
    const thumb = fs.existsSync(path.join(dir, "thumbnail.png")) ? path.join(dir, "thumbnail.png") : null;
    const row = byFolder.get(f.name);
    if (!row) {
      const pillarCat = post.pillar ? Object.entries(PILLAR_TO_CATEGORY).find(([k]) => post.pillar!.toLowerCase().includes(k.toLowerCase()))?.[1] : undefined;
      await db.video.create({
        data: {
          title: clip(post.title || f.title, 200) ?? f.title.slice(0, 200),
          topic: clip(post.topic || f.title, 200) ?? f.title.slice(0, 200),
          category: pillarCat ?? "Household machines",
          pillar: clip(post.pillar, 64),
          slot: clip(post.slot, 16),
          stage,
          stageAuto: true,
          stageModesJson: JSON.stringify(CODE_FILM_MODES),
          workspaceJson: JSON.stringify({ hook: post.hook ?? "", captions: post.caption ?? "", hashtags: post.hashtags ?? "" }),
          folderName: f.name,
          videoPath: video,
          thumbnailPath: thumb,
        },
      });
      created++;
      continue;
    }
    const data: Record<string, unknown> = {};
    if (row.stageAuto && stageIndex(stage) > stageIndex(row.stage) && row.stage !== "published") data.stage = stage;
    if (video && video !== row.videoPath) data.videoPath = video;
    if (thumb && thumb !== row.thumbnailPath) data.thumbnailPath = thumb;
    if (Object.keys(data).length) {
      await db.video.update({ where: { id: row.id }, data });
      updated++;
    }
    } catch (err) {
      failed.push({ folder: f.name, error: err instanceof Error ? (err.message.trim().split("\n").pop() ?? "failed") : "failed" });
    }
  }
  return { created, updated, films: films.length, ...(failed.length ? { failed } : {}) };
}

/** The playbook backlog as ideas, once (matched by title). Topics the playbook marks done are imported as produced. */
export async function importBacklogIdeas(db: PrismaClient = prisma): Promise<number> {
  const existing = new Set((await db.contentIdea.findMany({ select: { title: true } })).map((i) => i.title.toLowerCase()));
  let n = 0;
  for (const r of backlogRows()) {
    if (existing.has(r.topic.toLowerCase())) continue;
    await db.contentIdea.create({
      data: {
        title: r.topic,
        category: PILLAR_TO_CATEGORY[r.pillar] ?? "Everyday objects",
        hook: r.hook || null,
        description: `From the content playbook backlog (best slot ${r.slot}).`,
        status: r.done ? "produced" : "new",
        priority: "medium",
        source: "playbook",
      },
    });
    n++;
  }
  return n;
}

/** First visit: seed, import the backlog, sync the folders. Cheap to call again. */
export async function bootstrap(db: PrismaClient = prisma): Promise<{ sync: SyncReport; ideasImported: number }> {
  await ensureSeeded(db);
  const ideasImported = await importBacklogIdeas(db);
  const sync = await syncFilms(db);
  if (sync.created || ideasImported) await logActivity("import", `Imported ${sync.created} film folder(s) and ${ideasImported} backlog idea(s)`, {}, db);
  return { sync, ideasImported };
}

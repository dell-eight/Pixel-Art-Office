import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db";
import { logActivity } from "./core";
import { titleKey } from "./modules";
import { readTikTok, tiktokConfigured } from "./tiktok";
import { readYouTube, readYouTubeOwnerStats, youtubeAnalyticsConfigured, youtubeConfigured, type YouTubeOwnerStats } from "./youtube";

/**
 * Pulls numbers straight from the platforms' own APIs into AnalyticsSnapshot (one row per video, platform and day, source "api").
 * Facebook and Instagram use the Meta Graph API. Each platform runs only when its keys are in .env, and a failure on one never stops the rest.
 *
 *   PE_META_PAGE_ID        the Facebook Page id
 *   PE_META_PAGE_TOKEN     a long-lived Page access token (also reads the Instagram account linked to the Page)
 *   PE_META_IG_USER_ID     the Instagram business/creator account id (optional; leave empty to skip Instagram)
 */

const GRAPH = "https://graph.facebook.com/v23.0";

export interface PlatformSyncResult {
  platform: string;
  status: "synced" | "not-configured" | "failed";
  matched?: number;
  unmatched?: number;
  /** today's follower total, when it could be read */
  followers?: number | null;
  followersError?: string;
  /** YouTube only: the owner-only numbers (shares, watch time) could not be read; the public numbers were still saved */
  analyticsError?: string;
  error?: string;
}

type Metrics = { views: number | null; likes: number | null; comments: number | null; shares: number | null; reach: number | null; avgWatchSec: number | null; retentionPct?: number | null };
interface Post {
  id: string;
  text: string;
  url: string;
  metrics: Metrics;
  /** when the platform says it was published; lets a post with no caption text be matched to the video scheduled for that slot */
  at?: Date | null;
}

async function graph<T>(pathAndQuery: string, token: string): Promise<T> {
  const sep = pathAndQuery.includes("?") ? "&" : "?";
  const res = await fetch(`${GRAPH}${pathAndQuery}${sep}access_token=${encodeURIComponent(token)}`, { cache: "no-store" });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T;
  if (!res.ok) throw new Error(body.error?.message ?? `Meta answered ${res.status}`);
  return body;
}

/** One insight at a time: a metric a post type does not support must not lose the others. */
async function insight(id: string, metric: string, token: string, edge: "insights" | "video_insights" = "insights"): Promise<number | null> {
  try {
    const r = await graph<{ data?: { values?: { value: unknown }[]; total_value?: { value: unknown } }[] }>(`/${id}/${edge}?metric=${metric}`, token);
    const d = r.data?.[0];
    const v = d?.total_value?.value ?? d?.values?.[0]?.value;
    return typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}

async function facebookPosts(pageId: string, token: string): Promise<Post[]> {
  const list = await graph<{ data?: { id: string; description?: string; title?: string; created_time?: string; permalink_url?: string; likes?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } } }[] }>(
    `/${pageId}/video_reels?limit=50&fields=id,description,title,created_time,permalink_url,likes.summary(true).limit(0),comments.summary(true).limit(0)`,
    token,
  );
  const posts: Post[] = [];
  for (const r of list.data ?? []) {
    // Facebook reels keep their numbers on the video_insights edge (the plain insights edge does not exist for them)
    const views = await insight(r.id, "blue_reels_play_count", token, "video_insights");
    const watchMs = await insight(r.id, "post_video_avg_time_watched", token, "video_insights");
    posts.push({
      id: r.id,
      text: `${r.title ?? ""} ${r.description ?? ""}`.trim(),
      at: r.created_time ? new Date(r.created_time) : null,
      url: r.permalink_url ? (r.permalink_url.startsWith("http") ? r.permalink_url : `https://www.facebook.com${r.permalink_url}`) : "",
      metrics: { views, likes: r.likes?.summary?.total_count ?? null, comments: r.comments?.summary?.total_count ?? null, shares: null, reach: null, avgWatchSec: watchMs == null ? null : Math.round(watchMs / 10) / 100 },
    });
  }
  return posts;
}

async function instagramPosts(igUserId: string, token: string): Promise<Post[]> {
  const list = await graph<{ data?: { id: string; caption?: string; timestamp?: string; permalink?: string; like_count?: number; comments_count?: number; media_product_type?: string }[] }>(
    `/${igUserId}/media?limit=50&fields=id,caption,timestamp,permalink,like_count,comments_count,media_product_type`,
    token,
  );
  const posts: Post[] = [];
  for (const m of (list.data ?? []).filter((x) => x.media_product_type === "REELS" || !x.media_product_type)) {
    const views = await insight(m.id, "views", token);
    const reach = await insight(m.id, "reach", token);
    const shares = await insight(m.id, "shares", token);
    const watchMs = await insight(m.id, "ig_reels_avg_watch_time", token);
    posts.push({
      id: m.id,
      text: m.caption ?? "",
      at: m.timestamp ? new Date(m.timestamp) : null,
      url: m.permalink ?? "",
      metrics: { views, likes: m.like_count ?? null, comments: m.comments_count ?? null, shares, reach, avgWatchSec: watchMs == null ? null : Math.round(watchMs / 10) / 100 },
    });
  }
  return posts;
}

/** A post goes up within a few minutes of its slot; allow for a late one. */
const SLOT_WINDOW_MS = 45 * 60 * 1000;

/**
 * The studio video a platform post belongs to: the link you saved when you posted it wins, then the caption you wrote for it, then its
 * title or topic inside the post's text. A post with no text at all (Meta sometimes returns an empty caption) is matched last, by
 * time: it belongs to the one video whose scheduled slot is within 45 minutes of it and that no other post claimed. Two candidates
 * in the same slot is a tie, and the post is left unmatched rather than guessed.
 */
export async function save(platformKey: string, posts: Post[], db: PrismaClient): Promise<PlatformSyncResult> {
  const platform = await db.platform.findFirst({ where: { key: platformKey } });
  if (!platform) return { platform: platformKey, status: "failed", error: "The platform is not set up in the studio" };
  const videos = await db.video.findMany({ select: { id: true, title: true, topic: true } });
  const records = await db.publishingRecord.findMany({ where: { platformId: platform.id, publishedUrl: { not: null } }, select: { videoId: true, publishedUrl: true } });
  const idOf = (u: string) => {
    // youtu.be/ID, youtube.com/watch?v=ID and youtube.com/shorts/ID are the same video
    const yt = /(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|live\/)|[?&]v=)([\w-]{11})/i.exec(u);
    if (yt && /youtu/i.test(u)) return `youtube:${yt[1]}`;
    return u.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  };
  const byUrl = new Map(records.map((r) => [idOf(r.publishedUrl!), r.videoId]));
  // The caption saved for a video starts with its hook, and the posted caption (or a YouTube description) repeats it, so the
  // hook line identifies the video even when its folder-style title ("kettle-works") never appears in the post.
  const captions = await db.publishingRecord.findMany({ where: { caption: { not: null } }, select: { videoId: true, caption: true } });
  const heads = captions
    .map((c) => ({ id: c.videoId, key: titleKey((c.caption ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "") }))
    .filter((h) => h.key.length >= 15);
  const keyed = videos.flatMap((v) => [{ id: v.id, key: titleKey(v.title) }, { id: v.id, key: titleKey(v.topic) }]).filter((k) => k.key.length > 6);
  const date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const batch = `api-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const picks = posts.map((p) => {
    const text = titleKey(p.text);
    return { p, videoId: (p.url ? byUrl.get(idOf(p.url)) : undefined) ?? heads.find((h) => text.includes(h.key))?.id ?? keyed.find((k) => text.includes(k.key))?.id };
  });
  const slotRows = await db.publishingRecord.findMany({ where: { scheduledAt: { not: null } }, select: { videoId: true, scheduledAt: true } });
  const slotOf = new Map<string, number>(); // every platform of a video shares its slot, so one time per video is enough
  for (const r of slotRows) if (r.scheduledAt && !slotOf.has(r.videoId)) slotOf.set(r.videoId, new Date(r.scheduledAt).getTime());
  const taken = new Set(picks.flatMap((x) => (x.videoId ? [x.videoId] : [])));
  for (const x of picks) {
    if (x.videoId || !x.p.at) continue;
    const t = x.p.at.getTime();
    const near = [...slotOf].filter(([id, at]) => !taken.has(id) && Math.abs(at - t) <= SLOT_WINDOW_MS).map(([id]) => id);
    if (near.length !== 1) continue;
    x.videoId = near[0];
    taken.add(near[0]);
  }
  let matched = 0;
  let unmatched = 0;
  for (const { p, videoId } of picks) {
    if (!videoId) {
      unmatched++;
      continue;
    }
    matched++;
    const data = { ...p.metrics, source: "api", importBatch: batch };
    const cur = await db.analyticsSnapshot.findFirst({ where: { videoId, platformId: platform.id, reportDate: date } });
    if (cur) await db.analyticsSnapshot.update({ where: { id: cur.id }, data });
    else await db.analyticsSnapshot.create({ data: { videoId, platformId: platform.id, reportDate: date, ...data } });
  }
  return { platform: platformKey, status: "synced", matched, unmatched };
}

/** Today's follower total, from the Page / Instagram account itself. One row per platform and day, so a second sync the same day updates it. */
async function saveFollowers(platformKey: string, count: number | null, db: PrismaClient): Promise<number | null> {
  if (count == null) return null;
  const platform = await db.platform.findFirst({ where: { key: platformKey } });
  if (!platform) return null;
  const date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  await db.followerCount.upsert({
    where: { platformId_date: { platformId: platform.id, date } },
    create: { platformId: platform.id, date, followers: count, source: "api" },
    update: { followers: count, source: "api" },
  });
  return count;
}

async function followerTotal(kind: "facebook" | "instagram", id: string, token: string): Promise<number | null> {
  const fields = kind === "facebook" ? "followers_count,fan_count" : "followers_count";
  const r = await graph<{ followers_count?: number; fan_count?: number }>(`/${id}?fields=${fields}`, token);
  return r.followers_count ?? r.fan_count ?? null;
}

/** Run every configured platform. Platforms without keys are reported as "not-configured", not as errors. */
export async function syncAnalytics(db: PrismaClient = prisma): Promise<PlatformSyncResult[]> {
  const out: PlatformSyncResult[] = [];
  const pageId = process.env.PE_META_PAGE_ID?.trim();
  const token = process.env.PE_META_PAGE_TOKEN?.trim();
  const igId = process.env.PE_META_IG_USER_ID?.trim();
  const run = async (platform: "facebook" | "instagram", enabled: boolean, load: () => Promise<Post[]>, accountId?: string) => {
    if (!enabled) {
      out.push({ platform, status: "not-configured" });
      return;
    }
    try {
      const res = await save(platform, await load(), db);
      // followers are a separate read: if it fails the post numbers above are still kept
      try {
        res.followers = await saveFollowers(platform, await followerTotal(platform, accountId!, token!), db);
      } catch (err) {
        res.followersError = err instanceof Error ? err.message : "failed";
      }
      out.push(res);
    } catch (err) {
      out.push({ platform, status: "failed", error: err instanceof Error ? err.message : "failed" });
    }
  };
  await run("facebook", !!(pageId && token), () => facebookPosts(pageId!, token!), pageId);
  await run("instagram", !!(igId && token), () => instagramPosts(igId!, token!), igId);
  if (!tiktokConfigured()) out.push({ platform: "tiktok", status: "not-configured" });
  else {
    try {
      const t = await readTikTok(db);
      const posts: Post[] = t.videos.map((v) => ({ id: v.id, text: `${v.title} ${v.description}`.trim(), url: v.url, metrics: { views: v.views, likes: v.likes, comments: v.comments, shares: v.shares, reach: null, avgWatchSec: null } }));
      const res = await save("tiktok", posts, db);
      res.followers = await saveFollowers("tiktok", t.followers, db);
      out.push(res);
    } catch (err) {
      out.push({ platform: "tiktok", status: "failed", error: err instanceof Error ? err.message : "failed" });
    }
  }
  if (!youtubeConfigured()) out.push({ platform: "youtube", status: "not-configured" });
  else {
    try {
      const y = await readYouTube();
      // the owner-only numbers are a separate read: if it fails the public numbers are still kept
      let owner = new Map<string, YouTubeOwnerStats>();
      let analyticsError: string | undefined;
      if (youtubeAnalyticsConfigured()) {
        try {
          owner = await readYouTubeOwnerStats();
        } catch (err) {
          analyticsError = err instanceof Error ? err.message : "failed";
        }
      }
      const posts: Post[] = y.videos.map((v) => {
        const o = owner.get(v.id);
        return {
          id: v.id,
          text: `${v.title} ${v.description}`.trim(),
          url: v.url,
          metrics: { views: v.views ?? o?.views ?? null, likes: v.likes, comments: v.comments, shares: o?.shares ?? null, reach: null, avgWatchSec: o?.avgWatchSec ?? null, retentionPct: o?.retentionPct ?? null },
        };
      });
      const res = await save("youtube", posts, db);
      res.followers = await saveFollowers("youtube", y.followers, db);
      if (analyticsError) res.analyticsError = analyticsError;
      out.push(res);
    } catch (err) {
      out.push({ platform: "youtube", status: "failed", error: err instanceof Error ? err.message : "failed" });
    }
  }
  const done = out.filter((r) => r.status === "synced");
  if (done.length) await logActivity("analytics.sync", `Analytics synced from ${done.map((r) => `${r.platform} (${r.matched} posts)`).join(", ")}`, {}, db);
  return out;
}

import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db";

/**
 * TikTok Display API (https://developers.tiktok.com/docs/en/display-api-overview): follower totals and per-video
 * views, likes, comments and shares for the account that approved the app.
 *
 *   PE_TIKTOK_CLIENT_KEY / PE_TIKTOK_CLIENT_SECRET   from your TikTok developer app
 *   PE_TIKTOK_REFRESH_TOKEN                          written by scripts/setup-tiktok-analytics.ps1
 *
 * TikTok access tokens last a day, so every sync trades the refresh token for a new access token. TikTok may hand back a new
 * refresh token each time; the newest one is kept in the Setting table (it wins over the .env value from then on).
 */

const API = "https://open.tiktokapis.com/v2";
const TOKEN_KEY = "tiktok.tokens";

export interface TikTokVideo {
  id: string;
  title: string;
  description: string;
  url: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
}

export const tiktokConfigured = () => !!(process.env.PE_TIKTOK_CLIENT_KEY?.trim() && process.env.PE_TIKTOK_CLIENT_SECRET?.trim() && process.env.PE_TIKTOK_REFRESH_TOKEN?.trim());

async function storedRefresh(db: PrismaClient): Promise<string | null> {
  const row = await db.setting.findUnique({ where: { key: TOKEN_KEY } });
  if (!row) return null;
  try {
    const v = JSON.parse(row.valueJson) as { refreshToken?: string; seed?: string };
    // a refresh token pasted into .env later (a new connection) replaces an older stored one
    return v.refreshToken && v.seed === process.env.PE_TIKTOK_REFRESH_TOKEN ? v.refreshToken : null;
  } catch {
    return null;
  }
}

async function accessToken(db: PrismaClient): Promise<string> {
  const refresh = (await storedRefresh(db)) ?? process.env.PE_TIKTOK_REFRESH_TOKEN!.trim();
  const res = await fetch(`${API}/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: process.env.PE_TIKTOK_CLIENT_KEY!.trim(), client_secret: process.env.PE_TIKTOK_CLIENT_SECRET!.trim(), grant_type: "refresh_token", refresh_token: refresh }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) throw new Error(j.error_description || j.error || `TikTok answered ${res.status}. Run scripts/setup-tiktok-analytics.ps1 again to reconnect.`);
  if (j.refresh_token && j.refresh_token !== refresh) {
    await db.setting.upsert({
      where: { key: TOKEN_KEY },
      create: { key: TOKEN_KEY, valueJson: JSON.stringify({ refreshToken: j.refresh_token, seed: process.env.PE_TIKTOK_REFRESH_TOKEN }) },
      update: { valueJson: JSON.stringify({ refreshToken: j.refresh_token, seed: process.env.PE_TIKTOK_REFRESH_TOKEN }) },
    });
  }
  return j.access_token;
}

interface Envelope<T> {
  data?: T;
  error?: { code?: string; message?: string };
}
function check<T>(res: Response, j: Envelope<T>): T {
  if (!res.ok || (j.error?.code && j.error.code !== "ok")) throw new Error(j.error?.message || `TikTok answered ${res.status}`);
  return (j.data ?? {}) as T;
}

/** The account's follower total and the TikTok video list, in one go (one token refresh). */
export async function readTikTok(db: PrismaClient = prisma): Promise<{ followers: number | null; videos: TikTokVideo[] }> {
  const token = await accessToken(db);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  let followers: number | null = null;
  try {
    const res = await fetch(`${API}/user/info/?fields=open_id,display_name,follower_count`, { headers, cache: "no-store" });
    const d = check<{ user?: { follower_count?: number } }>(res, await res.json());
    followers = d.user?.follower_count ?? null;
  } catch {
    followers = null; // the user.info.stats scope may be missing: the videos below are still worth saving
  }

  const videos: TikTokVideo[] = [];
  let cursor: number | undefined;
  for (let page = 0; page < 5; page++) {
    const res = await fetch(`${API}/video/list/?fields=id,title,video_description,share_url,view_count,like_count,comment_count,share_count`, {
      method: "POST",
      headers,
      body: JSON.stringify({ max_count: 20, ...(cursor ? { cursor } : {}) }),
      cache: "no-store",
    });
    const d = check<{ videos?: { id: string; title?: string; video_description?: string; share_url?: string; view_count?: number; like_count?: number; comment_count?: number; share_count?: number }[]; has_more?: boolean; cursor?: number }>(res, await res.json());
    for (const v of d.videos ?? []) {
      videos.push({ id: v.id, title: v.title ?? "", description: v.video_description ?? "", url: v.share_url ?? "", views: v.view_count ?? null, likes: v.like_count ?? null, comments: v.comment_count ?? null, shares: v.share_count ?? null });
    }
    if (!d.has_more || !d.cursor) break;
    cursor = d.cursor;
  }
  return { followers, videos };
}

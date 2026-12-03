/**
 * YouTube Data API v3 (https://developers.google.com/youtube/v3): subscriber total and each Short's views, likes and
 * comments for a public channel. Needs only an API key, no sign-in, so there is no token to refresh. Costs 1 quota unit per
 * call (the free quota is 10,000 a day).
 *
 *   PE_YOUTUBE_API_KEY      a Google Cloud API key with "YouTube Data API v3" enabled
 *   PE_YOUTUBE_CHANNEL_ID   the channel id (starts with UC; YouTube Studio > Settings > Channel > Advanced settings)
 *
 * Only public videos show up here (a scheduled or private Short has no public numbers yet). Shares, reach and average watch
 * time need the YouTube Analytics API with a sign-in; the Data API does not return them, so they stay empty for YouTube.
 */

const API = "https://www.googleapis.com/youtube/v3";
/** A Short can be up to 3 minutes long. Anything longer in the uploads list is a normal video and is left out. */
const SHORTS_MAX_SECONDS = 180;
const MAX_PAGES = 5; // 5 x 50 = the newest 250 uploads

export interface YouTubeVideo {
  id: string;
  title: string;
  description: string;
  url: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  seconds: number | null;
}

export const youtubeConfigured = () => !!(process.env.PE_YOUTUBE_API_KEY?.trim() && process.env.PE_YOUTUBE_CHANNEL_ID?.trim());

/** "PT1M5S" -> 65. Returns null for anything that is not an ISO 8601 duration. */
export function isoSeconds(iso: string | undefined): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? "");
  if (!m) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

const count = (v: string | undefined): number | null => {
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};

async function call<T>(path: string, params: Record<string, string>, key: string): Promise<T> {
  const res = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, key })}`, { cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(j.error?.message || `YouTube answered ${res.status}`);
  return j;
}

/** The channel's subscriber total and its Shorts, newest first. */
export async function readYouTube(): Promise<{ followers: number | null; videos: YouTubeVideo[] }> {
  const key = process.env.PE_YOUTUBE_API_KEY!.trim();
  const channelId = process.env.PE_YOUTUBE_CHANNEL_ID!.trim();

  const ch = await call<{ items?: { statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean }; contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>(
    "channels",
    { part: "statistics,contentDetails", id: channelId },
    key,
  );
  const channel = ch.items?.[0];
  if (!channel) throw new Error("YouTube found no channel with that PE_YOUTUBE_CHANNEL_ID");
  const followers = channel.statistics?.hiddenSubscriberCount ? null : count(channel.statistics?.subscriberCount);
  // every channel's uploads playlist id is its channel id with "UC" swapped for "UU"
  const uploads = channel.contentDetails?.relatedPlaylists?.uploads ?? `UU${channelId.slice(2)}`;

  const ids: string[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const list = await call<{ items?: { contentDetails?: { videoId?: string } }[]; nextPageToken?: string }>(
      "playlistItems",
      { part: "contentDetails", playlistId: uploads, maxResults: "50", ...(pageToken ? { pageToken } : {}) },
      key,
    );
    for (const it of list.items ?? []) if (it.contentDetails?.videoId) ids.push(it.contentDetails.videoId);
    if (!list.nextPageToken) break;
    pageToken = list.nextPageToken;
  }

  const videos: YouTubeVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await call<{ items?: { id: string; snippet?: { title?: string; description?: string }; contentDetails?: { duration?: string }; statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }[] }>(
      "videos",
      { part: "snippet,contentDetails,statistics", id: ids.slice(i, i + 50).join(",") },
      key,
    );
    for (const v of r.items ?? []) {
      const seconds = isoSeconds(v.contentDetails?.duration);
      if (seconds !== null && seconds > SHORTS_MAX_SECONDS) continue;
      videos.push({
        id: v.id,
        title: v.snippet?.title ?? "",
        description: v.snippet?.description ?? "",
        url: `https://www.youtube.com/shorts/${v.id}`,
        views: count(v.statistics?.viewCount),
        likes: count(v.statistics?.likeCount), // null when the channel hides likes
        comments: count(v.statistics?.commentCount), // null when comments are off
        seconds,
      });
    }
  }
  return { followers, videos };
}

/**
 * YouTube Analytics API (https://developers.google.com/youtube/analytics): the numbers only the channel owner can see, per video:
 * shares, average view duration and average percentage viewed. Reach / impressions are not offered by this API, so they stay empty.
 * Needs a sign-in once (scripts/setup-youtube-analytics.ps1, docs/youtube-analytics-setup.md):
 *
 *   PE_YOUTUBE_CLIENT_ID / PE_YOUTUBE_CLIENT_SECRET   from a Google Cloud "Desktop app" OAuth client
 *   PE_YOUTUBE_REFRESH_TOKEN                          written by the setup script (scope yt-analytics.readonly)
 *
 * Google refresh tokens do not rotate, so each sync just trades it for a one-hour access token. Needs the Analytics API turned on
 * in the same Google Cloud project. Data lags the live counts by a day or two.
 */
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports";

export interface YouTubeOwnerStats {
  shares: number | null;
  avgWatchSec: number | null;
  /** average percentage viewed, 0 to 100 */
  retentionPct: number | null;
  views: number | null;
}

export const youtubeAnalyticsConfigured = () =>
  !!(process.env.PE_YOUTUBE_CLIENT_ID?.trim() && process.env.PE_YOUTUBE_CLIENT_SECRET?.trim() && process.env.PE_YOUTUBE_REFRESH_TOKEN?.trim());

async function accessToken(): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.PE_YOUTUBE_CLIENT_ID!.trim(),
      client_secret: process.env.PE_YOUTUBE_CLIENT_SECRET!.trim(),
      refresh_token: process.env.PE_YOUTUBE_REFRESH_TOKEN!.trim(),
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) {
    throw new Error(`${j.error_description || j.error || `Google answered ${res.status}`}. Run scripts/setup-youtube-analytics.ps1 again to reconnect.`);
  }
  return j.access_token;
}

/** Per-video owner-only numbers for the whole life of the channel, keyed by YouTube video id (newest 200 by views). */
export async function readYouTubeOwnerStats(today: Date = new Date()): Promise<Map<string, YouTubeOwnerStats>> {
  const token = await accessToken();
  const query = new URLSearchParams({
    ids: "channel==MINE",
    startDate: "2020-01-01",
    endDate: today.toISOString().slice(0, 10),
    metrics: "views,shares,averageViewDuration,averageViewPercentage",
    dimensions: "video",
    sort: "-views",
    maxResults: "200",
  });
  const res = await fetch(`${REPORTS}?${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as { columnHeaders?: { name: string }[]; rows?: (string | number)[][]; error?: { message?: string } };
  if (!res.ok) throw new Error(j.error?.message || `YouTube Analytics answered ${res.status}`);
  const col = (name: string) => (j.columnHeaders ?? []).findIndex((h) => h.name === name);
  const [iVideo, iViews, iShares, iAvg, iPct] = ["video", "views", "shares", "averageViewDuration", "averageViewPercentage"].map(col);
  const num = (row: (string | number)[], i: number): number | null => (i >= 0 && typeof row[i] === "number" ? (row[i] as number) : null);
  const out = new Map<string, YouTubeOwnerStats>();
  for (const row of j.rows ?? []) {
    if (iVideo < 0) break;
    const avg = num(row, iAvg);
    const pct = num(row, iPct);
    out.set(String(row[iVideo]), {
      views: num(row, iViews),
      shares: num(row, iShares),
      avgWatchSec: avg === null ? null : Math.round(avg * 100) / 100,
      retentionPct: pct === null ? null : Math.round(pct * 10) / 10,
    });
  }
  return out;
}

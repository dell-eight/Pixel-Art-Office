#!/usr/bin/env node
/**
 * Pocket Engineer analytics snapshots (read-only).
 *
 * Every run appends one JSON line per recent video and platform to
 *   <PE_ANALYTICS_DIR>/snapshots/YYYY-MM.jsonl   (default dir: C:\PocketEngineer_Outputs\analytics)
 * with the post's age in hours, so views / watch time "at 48 h" and "at 7 days" can be read later.
 * The APIs only give running totals, which is why these snapshots have to be taken while videos are young.
 *
 *   node scripts/snapshot-analytics.mjs              take a snapshot (posts up to --max-age-days old, default 10)
 *   node scripts/snapshot-analytics.mjs --report     print each video's numbers at ~48 h and ~7 d from the saved snapshots
 *   node scripts/snapshot-analytics.mjs --retention  print each video's latest retention curve (FB + YT) at the playbook beat seconds
 *
 * Scheduled by scripts/register-analytics-task.ps1 (Windows Task Scheduler, every 6 h, catches up after the PC was off).
 * Keys come from .env: PE_META_PAGE_ID, PE_META_PAGE_TOKEN, PE_META_IG_USER_ID, PE_YOUTUBE_API_KEY, PE_YOUTUBE_CHANNEL_ID,
 * and (optional, for owner-only YouTube numbers) PE_YOUTUBE_CLIENT_ID / _SECRET / _REFRESH_TOKEN.
 * A platform without keys is skipped; a failure on one platform never stops the others.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(repoRoot, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const E = (k) => process.env[k]?.trim() || "";
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

const outDir = path.join(E("PE_ANALYTICS_DIR") || "C:\\PocketEngineer_Outputs\\analytics", "snapshots");
const maxAgeH = Number(opt("max-age-days", "10")) * 24;
const now = new Date();
const ageH = (iso) => Math.round(((now - new Date(iso)) / 36e5) * 10) / 10;
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

// ---------------------------------------------------------------- retention mode
// Latest retention curve per video (Facebook 41 points, YouTube 100 points), read in seconds at the beat boundaries
// of the content playbook's Discovery Engine, plus the steepest drop. Instagram and TikTok give no curve via the API.
if (flag("retention")) {
  const lines = fs.existsSync(outDir)
    ? fs.readdirSync(outDir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => fs.readFileSync(path.join(outDir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)))
    : [];
  const isoSec = (d) => { const m = /PT(?:(\d+)M)?(?:(\d+)S)?/.exec(d ?? ""); return m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : null; };
  const latest = new Map();
  for (const s of lines) if (!s.account && s.retention) latest.set(`${s.platform}:${s.postId}`, s);
  const marks = [3, 5, 8, 10, 18, 27, 35];
  console.log(`still watching at second:      ${marks.map((m) => `${m}s`.padStart(5)).join("")}   end   steepest drop`);
  for (const s of [...latest.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const len = s.platform === "youtube" ? isoSec(s.duration) : s.lengthSec;
    if (!len) continue;
    // curve as [seconds, share still watching]
    const pts = s.platform === "youtube"
      ? s.retention.map((p) => [p.at * len, p.watch])
      : Object.entries(s.retention).map(([k, v]) => [(Number(k) / 40) * len, v]).sort((a, b) => a[0] - b[0]);
    const at = (sec) => { if (sec > len) return null; let best = pts[0]; for (const p of pts) if (p[0] <= sec) best = p; return best[1]; };
    let drop = { d: 0, t: 0 };
    for (let i = 1; i < pts.length; i++) { const d = pts[i - 1][1] - pts[i][1]; if (d > drop.d) drop = { d, t: pts[i][0] }; }
    const pct = (v) => (v == null ? "    -" : `${Math.round(v * 100)}%`.padStart(5));
    console.log(`${s.createdAt.slice(0, 10)} ${s.platform.slice(0, 2)} ${s.text.replace(/\s+/g, " ").slice(0, 16).padEnd(16)}${marks.map((m) => pct(at(m))).join("")} ${pct(pts[pts.length - 1][1])}   -${Math.round(drop.d * 100)} pts at ${Math.round(drop.t)}s (len ${Math.round(len)}s, age ${s.ageH} h)`);
  }
  if (!latest.size) console.log(`No retention curves yet in ${outDir}`);
  process.exit(0);
}

// ---------------------------------------------------------------- report mode
if (flag("report")) {
  const lines = fs.existsSync(outDir)
    ? fs.readdirSync(outDir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => fs.readFileSync(path.join(outDir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)))
    : [];
  const byPost = new Map();
  for (const s of lines) { if (s.account) continue; const k = `${s.platform}:${s.postId}`; (byPost.get(k) ?? byPost.set(k, []).get(k)).push(s); }
  const near = (list, target, tol) => list.filter((s) => Math.abs(s.ageH - target) <= tol).sort((a, b) => Math.abs(a.ageH - target) - Math.abs(b.ageH - target))[0];
  const fmt = (s) => (s ? `${s.views ?? "-"} views, avg ${s.avgWatchSec ?? "-"} s (at ${s.ageH} h)` : "no snapshot");
  for (const [k, list] of [...byPost].sort((a, b) => a[1][0].createdAt.localeCompare(b[1][0].createdAt))) {
    const s = list[0];
    console.log(`${s.createdAt.slice(0, 16)}  ${s.platform.padEnd(9)} ${s.text.replace(/\s+/g, " ").slice(0, 40).padEnd(40)} | 48h: ${fmt(near(list, 48, 6))} | 7d: ${fmt(near(list, 168, 12))}`);
  }
  if (!byPost.size) console.log(`No snapshots yet in ${outDir}`);
  process.exit(0);
}

// ---------------------------------------------------------------- snapshot mode
const rows = [];
const errors = {};

async function graph(p) {
  const sep = p.includes("?") ? "&" : "?";
  const r = await fetch(`https://graph.facebook.com/v23.0${p}${sep}access_token=${encodeURIComponent(E("PE_META_PAGE_TOKEN"))}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message ?? `Meta answered ${r.status}`);
  return j;
}
async function metric(id, m, edge) {
  try {
    const d = (await graph(`/${id}/${edge}?metric=${m}`)).data?.[0];
    return d?.total_value?.value ?? d?.values?.[0]?.value ?? null;
  } catch { return null; }
}

async function facebook() {
  const list = await graph(`/${E("PE_META_PAGE_ID")}/video_reels?limit=50&fields=id,title,description,created_time,length,likes.summary(true).limit(0),comments.summary(true).limit(0)`);
  for (const r of list.data ?? []) {
    if (ageH(r.created_time) > maxAgeH) continue;
    const plays = num(await metric(r.id, "fb_reels_total_plays", "video_insights")) ?? num(await metric(r.id, "blue_reels_play_count", "video_insights"));
    const avgMs = num(await metric(r.id, "post_video_avg_time_watched", "video_insights"));
    const graphObj = await metric(r.id, "post_video_retention_graph", "video_insights");
    const follows = num(await metric(r.id, "post_video_followers", "video_insights"));
    rows.push({ platform: "facebook", postId: r.id, createdAt: r.created_time, ageH: ageH(r.created_time), lengthSec: r.length ?? null,
      text: `${r.title ?? ""} ${r.description ?? ""}`.trim().slice(0, 120), views: plays, avgWatchSec: avgMs == null ? null : Math.round(avgMs / 100) / 10,
      likes: r.likes?.summary?.total_count ?? null, comments: r.comments?.summary?.total_count ?? null, follows,
      retention: graphObj && typeof graphObj === "object" && Object.keys(graphObj).length ? graphObj : null });
  }
  const acct = await graph(`/${E("PE_META_PAGE_ID")}?fields=followers_count,fan_count`);
  rows.push({ platform: "facebook", account: true, followers: acct.followers_count ?? acct.fan_count ?? null });
}

async function instagram() {
  const ig = E("PE_META_IG_USER_ID");
  const list = await graph(`/${ig}/media?limit=50&fields=id,caption,timestamp,like_count,comments_count,media_product_type`);
  for (const m of list.data ?? []) {
    if (m.media_product_type && m.media_product_type !== "REELS") continue;
    if (ageH(m.timestamp) > maxAgeH) continue;
    const g = {};
    for (const k of ["views", "reach", "shares", "saved", "ig_reels_avg_watch_time"]) g[k] = num(await metric(m.id, k, "insights"));
    rows.push({ platform: "instagram", postId: m.id, createdAt: m.timestamp, ageH: ageH(m.timestamp), text: (m.caption ?? "").slice(0, 120),
      views: g.views, reach: g.reach, shares: g.shares, saves: g.saved, avgWatchSec: g.ig_reels_avg_watch_time == null ? null : Math.round(g.ig_reels_avg_watch_time / 100) / 10,
      likes: m.like_count ?? null, comments: m.comments_count ?? null });
  }
  const acct = await graph(`/${ig}?fields=followers_count`);
  rows.push({ platform: "instagram", account: true, followers: acct.followers_count ?? null });
}

async function youtube() {
  const key = E("PE_YOUTUBE_API_KEY"), ch = E("PE_YOUTUBE_CHANNEL_ID");
  const yt = async (p, q) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${p}?${new URLSearchParams({ ...q, key })}`);
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message ?? `YouTube answered ${r.status}`); return j;
  };
  const c = await yt("channels", { part: "statistics", id: ch });
  const pl = await yt("playlistItems", { part: "contentDetails", playlistId: `UU${ch.slice(2)}`, maxResults: "50" });
  const ids = (pl.items ?? []).map((i) => i.contentDetails.videoId);
  const vids = ids.length ? await yt("videos", { part: "snippet,contentDetails,statistics,status", id: ids.join(",") }) : { items: [] };

  // owner-only numbers (lag 2-3 days); optional
  let owner = new Map();
  let ytReport = null;
  if (E("PE_YOUTUBE_REFRESH_TOKEN")) {
    try {
      const t = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: E("PE_YOUTUBE_CLIENT_ID"), client_secret: E("PE_YOUTUBE_CLIENT_SECRET"), refresh_token: E("PE_YOUTUBE_REFRESH_TOKEN"), grant_type: "refresh_token" }) })).json();
      if (t.access_token) {
        ytReport = async (q) => {
          const j = await (await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({ ids: "channel==MINE", startDate: "2026-11-01", endDate: now.toISOString().slice(0, 10), ...q })}`,
            { headers: { Authorization: `Bearer ${t.access_token}` } })).json();
          if (j.error) throw new Error(j.error.message ?? "YouTube Analytics error");
          const h = (j.columnHeaders ?? []).map((x) => x.name);
          return (j.rows ?? []).map((r) => Object.fromEntries(h.map((n, i) => [n, r[i]])));
        };
        for (const r of await ytReport({ metrics: "views,averageViewDuration,averageViewPercentage,shares,subscribersGained", dimensions: "video", maxResults: "200", sort: "-views" }))
          owner.set(r.video, r);
      } else errors.youtubeAnalytics = t.error_description || t.error || "no access token";
    } catch (e) { errors.youtubeAnalytics = e.message; }
  }
  // Retention curve per video (owner-only, lags 2-3 days, needs enough views): 100 points over the video's length.
  // watch = audienceWatchRatio (share of viewers still watching; can exceed 1 where people rewatch),
  // rel = relativeRetentionPerformance (0..1, vs. YouTube videos of similar length; 0.5 = typical).
  const ytRetention = async (id) => {
    if (!ytReport || !owner.has(id)) return null;
    try {
      const rows = await ytReport({ metrics: "audienceWatchRatio,relativeRetentionPerformance", dimensions: "elapsedVideoTimeRatio", filters: `video==${id}`, sort: "elapsedVideoTimeRatio" });
      return rows.length ? rows.map((r) => ({ at: r.elapsedVideoTimeRatio, watch: r.audienceWatchRatio, rel: r.relativeRetentionPerformance })) : null;
    } catch (e) { errors.youtubeRetention = e.message; return null; }
  };
  for (const v of vids.items ?? []) {
    if (v.status?.privacyStatus !== "public" || ageH(v.snippet.publishedAt) > maxAgeH) continue;
    const o = owner.get(v.id);
    const retention = await ytRetention(v.id);
    rows.push({ platform: "youtube", postId: v.id, createdAt: v.snippet.publishedAt, ageH: ageH(v.snippet.publishedAt), lengthSec: null, duration: v.contentDetails?.duration,
      text: v.snippet.title.slice(0, 120), views: num(Number(v.statistics?.viewCount)), likes: num(Number(v.statistics?.likeCount)), comments: num(Number(v.statistics?.commentCount)),
      avgWatchSec: o ? o.averageViewDuration : null, avgViewPct: o ? o.averageViewPercentage : null, shares: o ? o.shares : null, follows: o ? o.subscribersGained : null,
      retention, ownerDataNote: o ? "YouTube Analytics lags 2-3 days" : undefined });
  }
  rows.push({ platform: "youtube", account: true, followers: num(Number(c.items?.[0]?.statistics?.subscriberCount)) });
}

async function tiktok() {
  // Display API, same app/token as scripts/setup-tiktok-analytics.ps1 (scopes user.info.stats, video.list). Totals only: no watch time.
  const refresh = E("PE_TIKTOK_REFRESH_TOKEN");
  const tr = await fetch("https://open.tiktokapis.com/v2/oauth/token/", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: E("PE_TIKTOK_CLIENT_KEY"), client_secret: E("PE_TIKTOK_CLIENT_SECRET"), grant_type: "refresh_token", refresh_token: refresh }) });
  const t = await tr.json().catch(() => ({}));
  if (!t.access_token) throw new Error(t.error_description || t.error || `TikTok answered ${tr.status}; re-run scripts/setup-tiktok-analytics.ps1`);
  if (t.refresh_token && t.refresh_token !== refresh) errors.tiktokNote = "TikTok issued a new refresh token; re-run scripts/setup-tiktok-analytics.ps1 if the next snapshot fails";
  const headers = { Authorization: `Bearer ${t.access_token}`, "Content-Type": "application/json" };
  let cursor;
  for (let page = 0; page < 5; page++) {
    const r = await fetch("https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,duration,view_count,like_count,comment_count,share_count", { method: "POST", headers, body: JSON.stringify({ max_count: 20, ...(cursor ? { cursor } : {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || (j.error?.code && j.error.code !== "ok")) throw new Error(j.error?.message || `TikTok answered ${r.status}`);
    let stop = false;
    for (const v of j.data?.videos ?? []) {
      const created = new Date(v.create_time * 1000).toISOString();
      if (ageH(created) > maxAgeH) { stop = true; continue; }
      rows.push({ platform: "tiktok", postId: v.id, createdAt: created, ageH: ageH(created), lengthSec: v.duration ?? null,
        text: `${v.title ?? ""} ${v.video_description ?? ""}`.trim().slice(0, 120), views: num(v.view_count), likes: num(v.like_count), comments: num(v.comment_count), shares: num(v.share_count), avgWatchSec: null });
    }
    if (stop || !j.data?.has_more || !j.data?.cursor) break;
    cursor = j.data.cursor;
  }
  try {
    const r = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=follower_count", { headers });
    rows.push({ platform: "tiktok", account: true, followers: num((await r.json()).data?.user?.follower_count) });
  } catch { /* stats scope may be missing */ }
}

const platforms = [
  ["facebook", E("PE_META_PAGE_ID") && E("PE_META_PAGE_TOKEN"), facebook],
  ["instagram", E("PE_META_IG_USER_ID") && E("PE_META_PAGE_TOKEN"), instagram],
  ["youtube", E("PE_YOUTUBE_API_KEY") && E("PE_YOUTUBE_CHANNEL_ID"), youtube],
  ["tiktok", E("PE_TIKTOK_CLIENT_KEY") && E("PE_TIKTOK_CLIENT_SECRET") && E("PE_TIKTOK_REFRESH_TOKEN"), tiktok],
];
for (const [name, ok, run] of platforms) {
  if (!ok) { errors[name] = "not configured"; continue; }
  try { await run(); } catch (e) { errors[name] = e.message; }
}

fs.mkdirSync(outDir, { recursive: true });
const takenAt = now.toISOString();
const file = path.join(outDir, `${takenAt.slice(0, 7)}.jsonl`);
fs.appendFileSync(file, rows.map((r) => JSON.stringify({ takenAt, ...r })).join("\n") + (rows.length ? "\n" : ""));
fs.appendFileSync(path.join(outDir, "runs.log"), `${takenAt} rows=${rows.length} errors=${JSON.stringify(errors)}\n`);
console.log(`Saved ${rows.length} rows to ${file}${Object.keys(errors).length ? ` | errors: ${JSON.stringify(errors)}` : ""}`);

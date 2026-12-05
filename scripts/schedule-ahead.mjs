#!/usr/bin/env node
/**
 * Schedule upcoming Pocket Engineer posts NATIVELY on Facebook and YouTube.
 *
 * Reads the Content Planner sheet, and for every upcoming row (Asia/Manila date + slot) whose
 * Facebook (col F) / YouTube (col I) status is "Ready", uploads the video now with a future publish
 * time via the official APIs (publish-meta.mjs / publish-youtube.mjs --publish-at). Facebook and
 * YouTube then publish it themselves at that time: no PC, no GitHub cron, no external trigger.
 * Each scheduled cell is flipped to "Scheduled" so social-cron.mjs skips it (no double post).
 *
 * Instagram and TikTok are NOT handled here (their APIs cannot schedule).
 *
 * Usage:
 *   node scripts/schedule-ahead.mjs [--dry-run] [--days 7] [--platforms fb,yt] [--limit 6]
 *
 * Facebook only accepts a schedule time roughly 10 minutes to 30 days ahead; rows outside that are skipped.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  loadEnv, parseArgs, parseCsv, extractDriveLinksFromXlsx, downloadDriveFile, updateSheetStatus,
} from "./lib/sheet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const GRAPH = "https://graph.facebook.com/v23.0";
const MIN_LEAD_MS = 15 * 60 * 1000; // Facebook needs >= ~10 min; keep a margin.
const FB_MAX_DAYS = 30;

/** "2026-12-07" + "9:00 AM" -> "2026-12-07T09:00:00+08:00" (Asia/Manila), or null if unparseable. */
function slotToIso(date, slot) {
  const m = slot.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  return `${date}T${String(h).padStart(2, "0")}:${m[2]}:00+08:00`;
}

/** Facebook: scheduled posts already on the Page, keyed "unixTime|first caption line". */
async function fetchFbScheduled(env) {
  const keys = new Set();
  let url = `${GRAPH}/${env.PE_META_PAGE_ID}/scheduled_posts?fields=message,scheduled_publish_time&limit=100&access_token=${encodeURIComponent(env.PE_META_PAGE_TOKEN)}`;
  for (let page = 0; url && page < 10; page++) {
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) throw new Error(`FB scheduled_posts check failed: ${JSON.stringify(data)}`);
    for (const p of data.data || []) {
      const ts = typeof p.scheduled_publish_time === "number" ? p.scheduled_publish_time : Math.floor(new Date(p.scheduled_publish_time).getTime() / 1000);
      keys.add(`${ts}|${(p.message || "").split(/\r?\n/)[0].trim().toLowerCase()}`);
    }
    url = data.paging?.next || null;
  }
  return keys;
}

/** YouTube: recent uploads, keyed "publishAt ms|title". */
async function fetchYtScheduled(env) {
  const tr = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.PE_YOUTUBE_CLIENT_ID, client_secret: env.PE_YOUTUBE_CLIENT_SECRET,
      refresh_token: env.PE_YOUTUBE_REFRESH_TOKEN, grant_type: "refresh_token",
    }),
  });
  const td = await tr.json();
  if (!tr.ok || !td.access_token) throw new Error(`YouTube auth for duplicate check failed: ${JSON.stringify(td)}`);
  const H = { Authorization: `Bearer ${td.access_token}` };
  const ch = await (await fetch("https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true", { headers: H })).json();
  const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error(`YouTube uploads playlist not found: ${JSON.stringify(ch)}`);
  const pl = await (await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${uploads}`, { headers: H })).json();
  const ids = (pl.items || []).map((i) => i.contentDetails.videoId);
  const keys = new Set();
  if (ids.length) {
    const vd = await (await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${ids.join(",")}`, { headers: H })).json();
    if (!vd.items) throw new Error(`YouTube videos check failed: ${JSON.stringify(vd)}`);
    for (const v of vd.items) {
      if (v.status?.publishAt) keys.add(`${new Date(v.status.publishAt).getTime()}|${(v.snippet?.title || "").trim().toLowerCase()}`);
    }
  }
  return keys;
}

/** One run at a time on this machine (GitHub's workflow `concurrency` covers Actions). */
function acquireLock() {
  const lock = path.join(os.tmpdir(), "pe-schedule-ahead.lock");
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    const pid = Number(fs.readFileSync(lock, "utf8"));
    let alive = true;
    try { process.kill(pid, 0); } catch { alive = false; }
    if (alive) throw new Error(`Another schedule-ahead run is already in progress (pid ${pid}). Refusing to start.`);
    fs.writeFileSync(lock, String(process.pid));
  }
  process.on("exit", () => { try { fs.unlinkSync(lock); } catch {} });
}

async function main() {
  const args = parseArgs(process.argv);
  const env = loadEnv(path.join(repoRoot, ".env"));
  if (!env.PE_SHEET_ID) throw new Error("PE_SHEET_ID is not set (see .env.example)");

  const days = Number(args.days ?? 7);
  const limit = args.limit ? Number(args.limit) : Infinity;
  const platforms = new Set(
    (args.platforms ? String(args.platforms) : "fb,yt").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  );
  const dryRun = Boolean(args["dry-run"]);
  acquireLock();
  const now = Date.now();
  console.log(`Scheduling ahead: next ${days} day(s) | platforms: ${[...platforms].join(",")}${dryRun ? " | DRY RUN" : ""}`);

  const [csvRes, xlsxRes] = await Promise.all([
    fetch(`https://docs.google.com/spreadsheets/d/${env.PE_SHEET_ID}/export?format=csv&gid=0`),
    fetch(`https://docs.google.com/spreadsheets/d/${env.PE_SHEET_ID}/export?format=xlsx&gid=0`),
  ]);
  if (!csvRes.ok || !xlsxRes.ok) throw new Error("Failed to export Google Sheet");
  const csvRows = parseCsv(await csvRes.text());
  const driveLinks = extractDriveLinksFromXlsx(Buffer.from(await xlsxRes.arrayBuffer()));

  // Ask the platforms what is already scheduled. If a check fails we skip that platform rather than risk a duplicate.
  const failures = [];
  let fbScheduled = null, ytScheduled = null;
  if (platforms.has("fb") && env.PE_META_PAGE_ID && env.PE_META_PAGE_TOKEN) {
    try { fbScheduled = await fetchFbScheduled(env); } catch (err) { console.error(`[fb] ${err.message}. Skipping Facebook this run.`); failures.push("fb check"); }
  }
  if (platforms.has("yt") && env.PE_YOUTUBE_REFRESH_TOKEN) {
    try { ytScheduled = await fetchYtScheduled(env); } catch (err) { console.error(`[yt] ${err.message}. Skipping YouTube this run.`); failures.push("yt check"); }
  }
  let handled = 0;

  for (let idx = 7; idx < csvRows.length && handled < limit; idx++) {
    const r = csvRows[idx];
    const rowNum = idx + 1;
    const date = (r[0] || "").trim();
    const slot = (r[1] || "").trim();
    const publishAt = slotToIso(date, slot);
    if (!publishAt) continue;

    const leadMs = new Date(publishAt).getTime() - now;
    if (leadMs < MIN_LEAD_MS || leadMs > days * 86400 * 1000) continue;

    const row = {
      topic: (r[2] || "").trim(), title: (r[3] || "").trim(), caption: (r[4] || "").trim(),
      fb: (r[5] || "").trim(), yt: (r[8] || "").trim(),
      videoId: driveLinks[`J${rowNum}`], coverId: driveLinks[`K${rowNum}`],
    };

    const unix = Math.floor(new Date(publishAt).getTime() / 1000);
    const firstLine = row.caption.split(/\r?\n/)[0].trim().toLowerCase();
    const fbDup = fbScheduled?.has(`${unix}|${firstLine}`);
    const ytDup = ytScheduled?.has(`${new Date(publishAt).getTime()}|${row.title.slice(0, 100).trim().toLowerCase()}`);
    if (fbDup && row.fb === "Ready") {
      console.log(`Row ${rowNum}: already scheduled on Facebook for ${publishAt}; fixing sheet status, not uploading again.`);
      if (!dryRun) await updateSheetStatus(env, rowNum, "facebook", "Scheduled");
    }
    if (ytDup && row.yt === "Ready") {
      console.log(`Row ${rowNum}: already scheduled on YouTube for ${publishAt}; fixing sheet status, not uploading again.`);
      if (!dryRun) await updateSheetStatus(env, rowNum, "youtube", "Scheduled");
    }
    const needFb = fbScheduled !== null && !fbDup && row.fb === "Ready"
      && leadMs <= FB_MAX_DAYS * 86400 * 1000;
    const needYt = ytScheduled !== null && !ytDup && row.yt === "Ready";
    if (!needFb && !needYt) continue;
    handled++;

    const missing = [];
    if (!row.videoId) missing.push(`video link (J${rowNum})`);
    if (!row.coverId) missing.push(`thumbnail link (K${rowNum})`);
    if (!row.caption) missing.push(`caption (E${rowNum})`);
    if (needYt && !row.title) missing.push(`title (D${rowNum})`);
    if (missing.length) {
      console.error(`Row ${rowNum} (${row.topic}) skipped, incomplete: ${missing.join(", ")}`);
      failures.push(`row ${rowNum}`);
      continue;
    }

    console.log(`Row ${rowNum} ${date} ${slot} "${row.topic}" -> publishAt ${publishAt} (FB=${needFb}, YT=${needYt})`);
    if (dryRun) continue;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pe-schedule-"));
    try {
      const video = await downloadDriveFile(row.videoId, path.join(tmpDir, "video.mp4"));
      const thumb = await downloadDriveFile(row.coverId, path.join(tmpDir, "thumbnail.png"));

      if (needFb) {
        try {
          execFileSync(process.execPath, [
            path.join(__dirname, "publish-meta.mjs"),
            "--platform", "fb", "--video", video, "--caption", row.caption, "--thumb", thumb,
            "--publish-at", publishAt,
          ], { stdio: "inherit", env: process.env });
          if (!(await updateSheetStatus(env, rowNum, "facebook", "Scheduled"))) failures.push(`SHEET NOT UPDATED fb row ${rowNum} (set F${rowNum} to Scheduled by hand)`);
          fbScheduled.add(`${unix}|${firstLine}`);
        } catch (err) {
          console.error(`[fb] Row ${rowNum} failed: ${err.message}`);
          failures.push(`fb row ${rowNum}`);
        }
      }
      if (needYt) {
        try {
          execFileSync(process.execPath, [
            path.join(__dirname, "publish-youtube.mjs"),
            "--video", video, "--title", row.title.slice(0, 100),
            "--description", `${row.caption}\n#Shorts`, "--thumb", thumb,
            "--publish-at", publishAt,
          ], { stdio: "inherit", env: process.env });
          if (!(await updateSheetStatus(env, rowNum, "youtube", "Scheduled"))) failures.push(`SHEET NOT UPDATED yt row ${rowNum} (set I${rowNum} to Scheduled by hand)`);
          ytScheduled.add(`${new Date(publishAt).getTime()}|${row.title.slice(0, 100).trim().toLowerCase()}`);
        } catch (err) {
          console.error(`[yt] Row ${rowNum} failed: ${err.message}`);
          failures.push(`yt row ${rowNum}`);
        }
      }
    } catch (err) {
      console.error(`Row ${rowNum} download failed: ${err.message}`);
      failures.push(`row ${rowNum}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  console.log(handled === 0 ? "Nothing to schedule." : `Done. Rows handled: ${handled}.`);
  if (failures.length) throw new Error(`Problems: ${failures.join(", ")}`);
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});

#!/usr/bin/env node
/**
 * Unified 3x/day Pocket Engineer Social Scheduler (for GitHub Actions cron).
 *
 * Reads the live Google Sheet (CSV + XLSX Drive hyperlinks), matches the exact
 * Asia/Manila Date + nearest Slot (9:00 AM, 2:00 PM, 7:00 PM), publishes to
 * enabled platforms via their official APIs, and calls PE_SHEET_WEBHOOK_URL
 * (action: "updateStatus") to mark published cells as "Posted".
 *
 * Platform rules:
 * - Instagram (Col G): publishes if status is "Ready" or "Scheduled" (and not already live on IG).
 * - Facebook  (Col F): publishes if status is "Ready" (skips "Scheduled"/"Posted"/"Skip").
 * - YouTube   (Col I): publishes if status is "Ready" (skips "Scheduled"/"Posted"/"Skip").
 * - TikTok    (Col H): publishes if status is "Ready" AND --platforms includes "tt" (or ENABLE_TIKTOK=true).
 *
 * Usage:
 *   node scripts/social-cron.mjs [--dry-run] [--date YYYY-MM-DD] [--slot "9:00 AM"] [--platforms ig,fb,yt] [--tiktok-mode direct|inbox]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function loadEnv(filePath) {
  const map = { ...process.env };
  if (fs.existsSync(filePath)) {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
      if (m) map[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
  return map;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith("--")) continue;
    const name = k.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) args[name] = true;
    else { args[name] = next; i++; }
  }
  return args;
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\r") { /* skip */ }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else field += c;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function extractDriveLinksFromXlsx(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Invalid XLSX buffer");
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cdCount = buf.readUInt16LE(eocd + 10);
  let pos = cdOffset;
  const links = {};
  for (let i = 0; i < cdCount; i++) {
    const compMethod = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    if (name === "xl/worksheets/sheet1.xml") {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const raw = buf.subarray(dataStart, dataStart + compSize);
      const xml = (compMethod === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8");
      for (const m of xml.matchAll(/<c r="([JK]\d+)"[^>]*>.*?<f[^>]*>(.*?)<\/f>/gs)) {
        const formula = m[2].replace(/&quot;/g, '"');
        const idMatch = formula.match(/\/d\/([A-Za-z0-9_-]+)/);
        if (idMatch) links[m[1]] = idMatch[1];
      }
      break;
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return links;
}

function getManilaNow() {
  const now = new Date();
  const manila = new Date(now.getTime() + 8 * 3600 * 1000);
  const date = manila.toISOString().slice(0, 10);
  const mins = manila.getUTCHours() * 60 + manila.getUTCMinutes();
  const slots = [
    { label: "9:00 AM", targetMins: 9 * 60 },
    { label: "2:00 PM", targetMins: 14 * 60 },
    { label: "7:00 PM", targetMins: 19 * 60 },
  ];
  let best = null;
  for (const s of slots) {
    if (Math.abs(mins - s.targetMins) <= 90) {
      best = s.label;
      break;
    }
  }
  return { date, slot: best, manilaTime: manila.toISOString().slice(11, 16) };
}

async function isAlreadyLiveOnIg(igUserId, accessToken, caption) {
  const hook = caption.split(/\r?\n/)[0].trim().toLowerCase();
  const res = await fetch(
    `https://graph.facebook.com/v23.0/${igUserId}/media?fields=caption&limit=25&access_token=${encodeURIComponent(accessToken)}`
  );
  const data = await res.json();
  if (!res.ok) throw new Error(`IG media check failed: ${JSON.stringify(data)}`);
  return (data.data || []).some((m) => (m.caption || "").split(/\r?\n/)[0].trim().toLowerCase() === hook);
}

async function downloadDriveFile(fileId, destPath) {
  const url = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download Drive file ${fileId}: HTTP ${res.status}`);
  const type = res.headers.get("content-type") || "";
  const buf = Buffer.from(await res.arrayBuffer());
  // A Restricted file or a virus-scan interstitial comes back as HTML, not media.
  if (type.includes("text/html") || buf.length < 1024) {
    throw new Error(`Drive file ${fileId} did not download as media (content-type "${type}", ${buf.length} bytes). Is it shared as "Anyone with the link"?`);
  }
  fs.writeFileSync(destPath, buf);
  return destPath;
}

async function updateSheetStatus(env, rowNum, platform, status = "Posted") {
  const url = env.PE_SHEET_WEBHOOK_URL;
  const secret = env.PE_SHEET_SECRET;
  if (!url || !secret) {
    console.log(`[sheet] PE_SHEET_WEBHOOK_URL / PE_SHEET_SECRET not set; skipping status update for row ${rowNum} ${platform}.`);
    return;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, action: "updateStatus", row: rowNum, platform, status }),
    });
    const text = await res.text();
    console.log(`[sheet] updateStatus row=${rowNum} platform=${platform} -> ${res.status} ${text.slice(0, 120)}`);
  } catch (err) {
    console.warn(`[sheet] Warning: updateStatus failed for row ${rowNum} ${platform}: ${err.message}`);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const env = loadEnv(path.join(repoRoot, ".env"));
  const SHEET_ID = env.PE_SHEET_ID;
  if (!SHEET_ID) throw new Error("PE_SHEET_ID is not set (the Google Sheet id of the content planner; see .env.example)");
  const manila = getManilaNow();
  const targetDate = args.date || manila.date;
  const targetSlot = args.slot || manila.slot;

  const defaultPlatforms = ["ig", "fb", "yt"];
  if (env.ENABLE_TIKTOK === "true") defaultPlatforms.push("tt");
  const platforms = new Set(
    (args.platforms ? String(args.platforms).split(",") : defaultPlatforms).map((s) => s.trim().toLowerCase()).filter(Boolean)
  );
  const tiktokMode = args["tiktok-mode"] === "inbox" ? "inbox" : "direct";

  console.log(`Manila now: ${manila.date} ${manila.manilaTime} | Target: ${targetDate} ${targetSlot} | Platforms: ${[...platforms].join(",")}`);
  if (!targetSlot) {
    console.log("Not within 90 minutes of a 9:00 AM / 2:00 PM / 7:00 PM PHT slot. Exiting.");
    return;
  }

  const [csvRes, xlsxRes] = await Promise.all([
    fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=0`),
    fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx&gid=0`),
  ]);
  if (!csvRes.ok || !xlsxRes.ok) throw new Error("Failed to export Google Sheet");

  const csvRows = parseCsv(await csvRes.text());
  const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
  const driveLinks = extractDriveLinksFromXlsx(xlsxBuf);

  let match = null;
  for (let idx = 7; idx < csvRows.length; idx++) {
    const r = csvRows[idx];
    const rowNum = idx + 1;
    if ((r[0] || "").trim() === targetDate && (r[1] || "").trim() === targetSlot) {
      match = {
        rowNum,
        date: r[0].trim(),
        slot: r[1].trim(),
        topic: (r[2] || "").trim(),
        title: (r[3] || "").trim(),
        caption: (r[4] || "").trim(),
        fbStatus: (r[5] || "").trim(),
        igStatus: (r[6] || "").trim(),
        ttStatus: (r[7] || "").trim(),
        ytStatus: (r[8] || "").trim(),
        videoId: driveLinks[`J${rowNum}`],
        coverId: driveLinks[`K${rowNum}`],
      };
      break;
    }
  }

  if (!match) {
    console.log(`No row found for ${targetDate} ${targetSlot}. Exiting.`);
    return;
  }
  if (!match.videoId) {
    throw new Error(`Row ${match.rowNum} (${match.topic}) is missing a Drive Video hyperlink in J${match.rowNum}`);
  }

  console.log(`Matched Row ${match.rowNum}: ${match.topic} (FB=${match.fbStatus}, IG=${match.igStatus}, TT=${match.ttStatus}, YT=${match.ytStatus})`);

  const videoUrl = `https://drive.usercontent.google.com/download?id=${match.videoId}&export=download&confirm=t`;
  const coverUrl = match.coverId
    ? `https://drive.usercontent.google.com/download?id=${match.coverId}&export=download&confirm=t`
    : undefined;

  const needFb = platforms.has("fb") && match.fbStatus === "Ready" && Boolean(env.PE_META_PAGE_ID && env.PE_META_PAGE_TOKEN);
  const needYt = platforms.has("yt") && match.ytStatus === "Ready" && Boolean(env.PE_YOUTUBE_REFRESH_TOKEN);
  const needTt = platforms.has("tt") && match.ttStatus === "Ready" && Boolean(env.PE_TIKTOK_REFRESH_TOKEN);
  let needIg = platforms.has("ig") && (match.igStatus === "Ready" || match.igStatus === "Scheduled") && Boolean(env.PE_META_IG_USER_ID && env.PE_META_PAGE_TOKEN);

  if (needIg) {
    const already = await isAlreadyLiveOnIg(env.PE_META_IG_USER_ID, env.PE_META_PAGE_TOKEN, match.caption);
    if (already) {
      console.log(`[ig] Row ${match.rowNum} (${match.topic}) is already live on Instagram. Skipping.`);
      needIg = false;
    }
  }

  if (!needIg && !needFb && !needYt && !needTt) {
    console.log("Nothing to publish for this slot. Exiting.");
    return;
  }

  // A post must be complete: video + thumbnail + caption (+ title for YouTube). Refuse to post a partial reel.
  const missing = [];
  if (!match.caption) missing.push(`caption (E${match.rowNum})`);
  if (!match.coverId) missing.push(`thumbnail Drive link (K${match.rowNum})`);
  if (needYt && !match.title) missing.push(`title (D${match.rowNum})`);
  if (missing.length > 0) {
    throw new Error(`Row ${match.rowNum} (${match.topic}) is incomplete, nothing was posted. Missing: ${missing.join(", ")}`);
  }

  if (args["dry-run"]) {
    console.log(`DRY RUN: would publish -> IG=${needIg}, FB=${needFb}, YT=${needYt}, TT=${needTt}`);
    return;
  }

  // Download Drive media once to temp dir if FB, YT, or TT need local files
  let localVideo = null;
  let localThumb = null;
  if (needIg || needFb || needYt || needTt) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pe-social-"));
    localVideo = await downloadDriveFile(match.videoId, path.join(tmpDir, "video.mp4"));
    if (match.coverId) {
      localThumb = await downloadDriveFile(match.coverId, path.join(tmpDir, "thumbnail.png"));
    }
  }

  const failures = [];

  if (needIg) {
    try {
      const cmdArgs = [
        path.join(__dirname, "publish-meta.mjs"),
        "--platform", "ig",
        // Upload the verified local file (resumable) instead of making Meta fetch a Drive URL.
        "--video", localVideo,
        "--caption", match.caption,
      ];
      if (coverUrl) cmdArgs.push("--cover-url", coverUrl);
      execFileSync(process.execPath, cmdArgs, { stdio: "inherit", env: process.env });
      await updateSheetStatus(env, match.rowNum, "instagram", "Posted");
    } catch (err) {
      console.error(`[ig] Failed: ${err.message}`);
      failures.push("instagram");
    }
  }

  if (needFb) {
    try {
      execFileSync(
        process.execPath,
        [
          path.join(__dirname, "publish-meta.mjs"),
          "--platform", "fb",
          "--video", localVideo,
          "--caption", match.caption,
          ...(localThumb ? ["--thumb", localThumb] : []),
        ],
        { stdio: "inherit", env: process.env }
      );
      await updateSheetStatus(env, match.rowNum, "facebook", "Posted");
    } catch (err) {
      console.error(`[fb] Failed: ${err.message}`);
      failures.push("facebook");
    }
  }

  if (needYt) {
    try {
      const cmdArgs = [
        path.join(__dirname, "publish-youtube.mjs"),
        "--video", localVideo,
        "--title", match.title.slice(0, 100),
        "--description", `${match.caption}\n#Shorts`,
        "--privacy", "public",
      ];
      if (localThumb) cmdArgs.push("--thumb", localThumb);
      execFileSync(process.execPath, cmdArgs, { stdio: "inherit", env: process.env });
      await updateSheetStatus(env, match.rowNum, "youtube", "Posted");
    } catch (err) {
      console.error(`[yt] Failed: ${err.message}`);
      failures.push("youtube");
    }
  }

  if (needTt) {
    try {
      execFileSync(
        process.execPath,
        [
          path.join(__dirname, "publish-tiktok.mjs"),
          "--video", localVideo,
          "--caption", match.caption,
          ...(localThumb ? ["--thumb", localThumb] : []),
          "--mode", tiktokMode,
          "--privacy", "PUBLIC_TO_EVERYONE",
        ],
        { stdio: "inherit", env: process.env }
      );
      await updateSheetStatus(env, match.rowNum, "tiktok", "Posted");
    } catch (err) {
      console.error(`[tt] Failed: ${err.message}`);
      failures.push("tiktok");
    }
  }

  if (failures.length > 0) {
    throw new Error(`Failed platforms: ${failures.join(", ")}`);
  }
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});

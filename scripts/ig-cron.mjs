#!/usr/bin/env node
/**
 * Cloud-friendly Instagram Reels scheduler script (for GitHub Actions cron).
 *
 * Fetches the live Pocket Engineer Google Sheet (CSV + XLSX hyperlinks),
 * finds the row matching the current Asia/Manila date & nearest slot
 * (9:00 AM, 2:00 PM, 7:00 PM), verifies it isn't already live on Instagram,
 * and publishes in full 1080p via publish-meta.mjs.
 *
 * Usage:
 *   node scripts/ig-cron.mjs [--dry-run] [--date YYYY-MM-DD] [--slot "9:00 AM"]
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const SHEET_ID = "1pMNY-OSZk2ZQ6lV9xXIo8lOWDxRV1MnUs-W7IWOLaaI";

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

async function main() {
  const args = parseArgs(process.argv);
  const env = loadEnv(path.join(repoRoot, ".env"));
  const manila = getManilaNow();
  const targetDate = args.date || manila.date;
  const targetSlot = args.slot || manila.slot;

  console.log(`Manila now: ${manila.date} ${manila.manilaTime} | Target: ${targetDate} ${targetSlot}`);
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
        caption: (r[4] || "").trim(),
        igStatus: (r[6] || "").trim(),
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
  if (match.igStatus === "Posted" || match.igStatus === "Skip") {
    console.log(`Row ${match.rowNum} (${match.topic}) has Instagram status '${match.igStatus}'. Skipping.`);
    return;
  }
  if (!match.videoId) {
    throw new Error(`Row ${match.rowNum} (${match.topic}) is missing a Drive Video hyperlink in J${match.rowNum}`);
  }

  const videoUrl = `https://drive.usercontent.google.com/download?id=${match.videoId}&export=download&confirm=t`;
  const coverUrl = match.coverId
    ? `https://drive.usercontent.google.com/download?id=${match.coverId}&export=download&confirm=t`
    : undefined;

  if (env.PE_META_IG_USER_ID && env.PE_META_PAGE_TOKEN) {
    const already = await isAlreadyLiveOnIg(env.PE_META_IG_USER_ID, env.PE_META_PAGE_TOKEN, match.caption);
    if (already) {
      console.log(`Row ${match.rowNum} (${match.topic}) is already live on Instagram. Skipping.`);
      return;
    }
  }

  console.log(`Target Row ${match.rowNum}: ${match.topic} | videoId=${match.videoId} | coverId=${match.coverId}`);
  if (args["dry-run"]) {
    console.log("DRY RUN: would publish via publish-meta.mjs --platform ig");
    return;
  }

  const cmdArgs = [
    path.join(__dirname, "publish-meta.mjs"),
    "--platform", "ig",
    "--video-url", videoUrl,
    "--caption", match.caption,
  ];
  if (coverUrl) cmdArgs.push("--cover-url", coverUrl);

  execFileSync(process.execPath, cmdArgs, { stdio: "inherit", env: process.env });
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});

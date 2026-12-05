// Shared helpers for sheet-driven social scripts (copied from social-cron.mjs; social-cron.mjs itself is unchanged).
import fs from "node:fs";
import zlib from "node:zlib";

export function loadEnv(filePath) {
  const map = { ...process.env };
  if (fs.existsSync(filePath)) {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
      if (m) map[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
  return map;
}

export function parseArgs(argv) {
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

export function parseCsv(text) {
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

export function extractDriveLinksFromXlsx(buf) {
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

export async function downloadDriveFile(fileId, destPath) {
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

export async function updateSheetStatus(env, rowNum, platform, status = "Posted") {
  const url = env.PE_SHEET_WEBHOOK_URL;
  const secret = env.PE_SHEET_SECRET;
  if (!url || !secret) {
    console.log(`[sheet] PE_SHEET_WEBHOOK_URL / PE_SHEET_SECRET not set; skipping status update for row ${rowNum} ${platform}.`);
    return false;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, action: "updateStatus", row: rowNum, platform, status }),
    });
    const text = await res.text();
    console.log(`[sheet] updateStatus row=${rowNum} platform=${platform} -> ${res.status} ${text.slice(0, 120)}`);
    return res.ok && /"ok"\s*:\s*true/.test(text);
  } catch (err) {
    console.warn(`[sheet] Warning: updateStatus failed for row ${rowNum} ${platform}: ${err.message}`);
    return false;
  }
}

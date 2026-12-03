// Log a finished Pocket Engineer reel to the content Google Sheet, so Gemini can post it.
//
//   node log-to-sheet.mjs <post.json | film folder>    copy the video to Drive and add/update the sheet row
//   node log-to-sheet.mjs <...> --dry-run              show what would be sent, change nothing
//   node log-to-sheet.mjs --headers                    print the sheet's column headers
//
// Needs in the repo .env (never commit it):
//   PE_SHEET_WEBHOOK_URL  the Apps Script web app URL (ends in /exec)
//   PE_SHEET_SECRET       the secret printed by `setup` in the Apps Script editor
//   PE_DRIVE_DIR          the synced Drive folder, e.g.  G:\My Drive\Pocket Engineer Reels
//
// post.json (written next to the video when the film is done):
//   { "title", "topic", "hook", "caption", "hashtags", "video": "<full path to the final .mp4>",
//     "platforms"?, "notes"?, "thumbnail"? (path to the watercolor thumbnail PNG; copied to <PE_DRIVE_DIR>Thumbnails) }
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
try { process.loadEnvFile(path.join(repoRoot, ".env")); } catch { /* no .env: checked below */ }

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const wantHeaders = args.includes("--headers");
const target = args.find((a) => !a.startsWith("--"));

const PLATFORMS = "Facebook, Instagram, TikTok, YouTube Shorts";

const fail = (msg) => { console.error(`FAIL ${msg}`); process.exit(1); };
const env = (k) => process.env[k] && process.env[k].trim();

async function call(action, extra = {}) {
  const url = env("PE_SHEET_WEBHOOK_URL"), secret = env("PE_SHEET_SECRET");
  if (!url || !secret) fail("PE_SHEET_WEBHOOK_URL and PE_SHEET_SECRET must be set in the repo .env");
  // Apps Script answers a POST with a 302 to the result; fetch follows it with a GET, which is what Google expects.
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret, action, ...extra }),
    redirect: "follow",
  });
  const text = await res.text();
  let out;
  try { out = JSON.parse(text); } catch { fail(`webhook did not return JSON (HTTP ${res.status}). Is the web app deployed with access "Anyone"?\n${text.slice(0, 300)}`); }
  if (!out.ok) fail(`webhook: ${out.error}`);
  return out;
}

function probe(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file], { encoding: "utf8" });
  try {
    const j = JSON.parse(r.stdout);
    const s = j.streams[0], d = parseFloat(j.format.duration);
    return { duration: `${Math.round(d)} s`, format: `${s.width}x${s.height}` };
  } catch { return { duration: "", format: "" }; }
}

const safeName = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);

function sameFile(a, b) {
  try { return fs.statSync(a).size === fs.statSync(b).size; } catch { return false; }
}

// Google Drive for Desktop keeps a local SQLite index of the synced files, with each file's real Drive ID once its upload
// has finished. Reading it gives the link without the web app, whose own lookup searches the wrong Drive folder.
// Matched on file name, parent folder name and size; IDs Drive has not assigned yet ("local…") are skipped.
async function driveIndexes() {
  const root = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Google", "DriveFS");
  let dirs = [];
  try { dirs = fs.readdirSync(root).filter((d) => /^[0-9]+$/.test(d)).map((d) => path.join(root, d, "metadata_sqlite_db")).filter((p) => fs.existsSync(p)); } catch { /* not installed */ }
  return dirs;
}
async function driveIdFor(file) {
  const { DatabaseSync } = await import("node:sqlite");
  const name = path.basename(file), parent = path.basename(path.dirname(file)), size = fs.statSync(file).size;
  for (const dbPath of await driveIndexes()) {
    let db;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      const hit = db.prepare(
        `SELECT i.id FROM items i JOIN stable_parents sp ON sp.item_stable_id = i.stable_id JOIN items p ON p.stable_id = sp.parent_stable_id
         WHERE i.local_title = ? AND p.local_title = ? AND i.file_size = ? AND i.trashed = 0 AND i.is_tombstone = 0 AND i.id NOT LIKE 'local%'
         ORDER BY i.modified_date DESC LIMIT 1`).get(name, parent, size);
      if (hit) return hit.id;
    } catch { /* index busy or a different layout: try again on the next poll */ } finally { try { db?.close(); } catch { /* ignore */ } }
  }
  return null;
}
const fileLink = (id) => `https://drive.google.com/file/d/${id}/view`;

async function main() {
  if (wantHeaders) {
    const out = await call("headers");
    console.log(`Tab "${out.sheet}", header row ${out.headerRow}, columns:\n- ${out.headers.filter(Boolean).join("\n- ") || "(empty: default headers will be created on the first log)"}`);
    if (out.slotOptions?.length) console.log(`Slot dropdown: ${out.slotOptions.join(" | ")}`);
    if (out.statusOptions?.length) console.log(`Platform status dropdown: ${out.statusOptions.join(" | ")}`);
    return;
  }
  if (!target) fail("usage: node log-to-sheet.mjs <post.json | film folder> [--dry-run]");

  const postPath = fs.existsSync(target) && fs.statSync(target).isDirectory() ? path.join(target, "post.json") : target;
  if (!fs.existsSync(postPath)) fail(`no post.json at ${postPath}`);
  const post = JSON.parse(fs.readFileSync(postPath, "utf8"));
  for (const k of ["title", "caption", "video"]) if (!post[k]) fail(`post.json is missing "${k}"`);
  const video = path.resolve(path.dirname(postPath), post.video);
  if (!fs.existsSync(video)) fail(`video not found: ${video}`);

  // The Drive copy gets a readable, unique-per-title name; the original stays where it is.
  const fileName = `${safeName(post.title)}${path.extname(video).toLowerCase()}`;
  const { duration, format } = probe(video);
  const thumbLocalPath = post.thumbnail ? path.resolve(path.dirname(postPath), post.thumbnail) : "";
  const row = {
    title: post.title,
    topic: post.topic || "",
    hook: post.hook || "",
    caption: post.caption,
    hashtags: post.hashtags || "",
    status: "Ready to post",
    platforms: post.platforms || PLATFORMS,
    fileName,
    localPath: video,
    thumbLocalPath,
    duration,
    format,
    createdAt: new Date().toLocaleString("sv-SE", { timeZone: "Asia/Manila" }).slice(0, 16),
    notes: post.notes || "",
  };

  const driveDir = env("PE_DRIVE_DIR");
  const dest = driveDir ? path.join(driveDir, fileName) : null;

  if (dryRun) {
    console.log("DRY RUN, nothing copied or sent.");
    console.log(`Would copy:  ${video}\n         to:  ${dest || "(PE_DRIVE_DIR not set)"}`);
    console.log("Would log row (the sheet picks the next free 9:00 / 14:00 / 19:00 slot):");
    console.log(JSON.stringify(row, null, 2));
    return;
  }

  if (!driveDir) fail("PE_DRIVE_DIR must be set in the repo .env (the Google Drive for Desktop folder)");
  if (!fs.existsSync(driveDir)) fail(`Drive folder not found: ${driveDir} (is Google Drive for Desktop running?)`);
  if (sameFile(video, dest)) console.log(`Drive copy already there: ${dest}`);
  else { fs.copyFileSync(video, dest); console.log(`Copied to Drive folder: ${dest}`); }

  let thDest = null;
  if (post.thumbnail) {
    const th = path.resolve(path.dirname(postPath), post.thumbnail);
    if (!fs.existsSync(th)) fail(`thumbnail not found: ${th}`);
    const thDir = path.join(driveDir, "Thumbnails"); fs.mkdirSync(thDir, { recursive: true });
    thDest = path.join(thDir, `${safeName(post.title)}-thumbnail.png`);
    if (!sameFile(th, thDest)) { fs.copyFileSync(th, thDest); console.log(`Copied thumbnail to Drive folder: ${thDest}`); }
    row.thumbnailFile = path.basename(thDest);
  }
  const out = await call("log", { row });
  console.log(`${out.updated ? "Updated" : "Added"} sheet row ${out.rowNumber}, scheduled ${out.slot} (Asia/Manila).`);
  if (out.unmatched?.length) console.log(`Note: no sheet column for: ${out.unmatched.join(", ")} (left out).`);

  // Drive for Desktop uploads in the background; wait until both files have their Drive IDs (usually under a minute).
  let videoId = null, thumbId = null;
  for (let i = 0; i < 60 && !(videoId && (thumbId || !thDest)); i++) {
    if (i) await new Promise((r) => setTimeout(r, 10000));
    else console.log("Waiting for Drive to finish uploading...");
    videoId ||= await driveIdFor(dest);
    if (thDest) thumbId ||= await driveIdFor(thDest);
  }
  if (!videoId) {
    console.log(`WARN Drive has not finished uploading after 10 min (or Drive for Desktop's index could not be read). Find the link in the Drive web UI and fill column J by hand.`);
    return;
  }
  const videoUrl = fileLink(videoId);
  const thumbUrl = thumbId ? fileLink(thumbId) : "";
  console.log(`Video link: ${videoUrl}`);
  if (thumbUrl) console.log(`Thumbnail link: ${thumbUrl}`);
  else if (thDest) console.log("WARN thumbnail not uploaded yet; re-run later for its link.");

  // Fill Video (J), Thumbnail (K), Video Local Path (M), and Thumb Local Path (N) directly via the webhook `link` action.
  try {
    await call("link", { rowNumber: out.rowNumber, fileName, videoUrl, thumbUrl, localPath: video, thumbLocalPath });
    console.log(`Updated sheet row ${out.rowNumber} links (J/K/M/N).`);
  } catch (e) {
    console.log(`WARN webhook link update failed (${e.message || e}); fill cells manually using SHEET_CELLS below.`);
  }
  console.log("SHEET_CELLS " + JSON.stringify({
    row: out.rowNumber, J: videoUrl, K: thumbUrl, M: video, N: thumbLocalPath,
  }));
}

main().catch((e) => fail(e.stack || String(e)));

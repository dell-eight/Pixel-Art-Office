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

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
try { process.loadEnvFile(path.join(repoRoot, ".env")); } catch { /* no .env: checked below */ }

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const wantHeaders = args.includes("--headers");
const target = args.find((a) => !a.startsWith("--"));

const PLATFORMS = "Facebook, Instagram, TikTok";
const POST_SETTINGS =
  "Reel + Story, Public, AI label ON, no added music (keep original audio), no extra captions (they are burned in), no hashtags beyond the caption's five.";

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
    duration,
    format,
    postSettings: POST_SETTINGS,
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

  if (post.thumbnail) {
    const th = path.resolve(path.dirname(postPath), post.thumbnail);
    if (!fs.existsSync(th)) fail(`thumbnail not found: ${th}`);
    const thDir = path.join(driveDir, "Thumbnails"); fs.mkdirSync(thDir, { recursive: true });
    const thDest = path.join(thDir, `${safeName(post.title)}-thumbnail.png`);
    if (!sameFile(th, thDest)) { fs.copyFileSync(th, thDest); console.log(`Copied thumbnail to Drive folder: ${thDest}`); }
    row.thumbnailFile = path.basename(thDest);
  }
  const out = await call("log", { row });
  console.log(`${out.updated ? "Updated" : "Added"} sheet row ${out.rowNumber}, scheduled ${out.slot} (Asia/Manila).`);
  if (out.unmatched?.length) console.log(`Note: no sheet column for: ${out.unmatched.join(", ")} (left out).`);

  let link = out.driveLink;
  // Drive for Desktop uploads in the background; wait for it, then fill the link.
  for (let i = 0; !link && i < 40; i++) {
    if (i === 0) console.log("Waiting for Drive to finish uploading...");
    await new Promise((r) => setTimeout(r, 30000));
    const res = await call("link", { fileName });
    link = res.driveLink;
    if (!link && i === 0 && res.folderFiles) console.log(`(Drive folder as the script sees it: ${res.folderFiles.join(", ") || "empty"}${res.driveError ? `; error: ${res.driveError}` : ""})`);
  }
  if (link) console.log(`Video link: ${link}`);
  else console.log(`WARN Drive has not finished uploading after 20 min. The row says "syncing: ${fileName}". Re-run this command later to fill the link.`);
}

main().catch((e) => fail(e.stack || String(e)));

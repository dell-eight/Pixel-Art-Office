#!/usr/bin/env node
/**
 * Upload / publish a TikTok video via the Official TikTok Content Posting API v2.
 *
 * Usage:
 *   node scripts/publish-tiktok.mjs `
 *     --video "C:\PocketEngineer_Outputs\...\video.mp4" `
 *     --caption "Caption & 5 hashtags" `
 *     [--thumb "C:\PocketEngineer_Outputs\...\thumbnail.png"] `
 *     [--mode direct|inbox] `
 *     [--privacy PUBLIC_TO_EVERYONE|SELF_ONLY|MUTUAL_FOLLOW_FRIENDS|FOLLOWER_OF_FRIEND] `
 *     [--cover-ms 0] `
 *     [--no-aigc]
 *
 * Notes:
 * - When --thumb is provided, embeds the custom thumbnail onto the opening keyframe (0ms) of a
 *   temporary MP4 copy via ffmpeg (keeping original audio untouched) and sets video_cover_timestamp_ms=0.
 * - --mode direct (default) calls /v2/post/publish/video/init/ with is_aigc=true.
 *   Unaudited TikTok apps are restricted to SELF_ONLY until Direct Post audit is approved.
 * - --mode inbox calls /v2/post/publish/inbox/video/init/ (sends video to TikTok Inbox/Drafts).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function loadEnv(filePath) {
  const map = { ...process.env };
  if (fs.existsSync(filePath)) {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
      if (m) {
        map[m[1]] = m[2].replace(/^["']|["']$/g, "");
      }
    }
  }
  return map;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const name = key.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      args[name] = true;
    } else {
      args[name] = next;
      i++;
    }
  }
  return args;
}

async function getAccessToken(env) {
  const clientKey = env.PE_TIKTOK_CLIENT_KEY;
  const clientSecret = env.PE_TIKTOK_CLIENT_SECRET;
  const refreshToken = env.PE_TIKTOK_REFRESH_TOKEN;
  if (!clientKey || !clientSecret || !refreshToken) {
    throw new Error("Missing PE_TIKTOK_CLIENT_KEY, PE_TIKTOK_CLIENT_SECRET, or PE_TIKTOK_REFRESH_TOKEN in .env");
  }
  const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`TikTok OAuth refresh failed: ${JSON.stringify(data)}`);
  }
  if (data.refresh_token && data.refresh_token !== refreshToken) {
    // Never print the token itself: workflow logs are readable by anyone with repo access.
    const days = data.refresh_expires_in ? Math.round(Number(data.refresh_expires_in) / 86400) : "?";
    console.warn(
      `::warning title=TikTok refresh token rotated::TikTok issued a NEW refresh token (valid ~${days} days). ` +
      "Re-run scripts/setup-tiktok-publish.ps1 and update the PE_TIKTOK_REFRESH_TOKEN secret before the old one stops working."
    );
  }
  return data.access_token;
}

async function initUpload({ accessToken, mode, fileSize, chunkSize, totalChunkCount, caption, privacy, isAigc, coverMs }) {
  const endpoint =
    mode === "inbox"
      ? "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/"
      : "https://open.tiktokapis.com/v2/post/publish/video/init/";

  const body =
    mode === "inbox"
      ? {
          source_info: {
            source: "FILE_UPLOAD",
            video_size: fileSize,
            chunk_size: chunkSize,
            total_chunk_count: totalChunkCount,
          },
        }
      : {
          post_info: {
            title: caption,
            privacy_level: privacy,
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
            video_cover_timestamp_ms: coverMs,
            is_aigc: isAigc,
          },
          source_info: {
            source: "FILE_UPLOAD",
            video_size: fileSize,
            chunk_size: chunkSize,
            total_chunk_count: totalChunkCount,
          },
        };

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data.error?.code !== "ok" || !data.data?.upload_url) {
    throw new Error(`TikTok init failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data.data;
}

async function uploadChunks({ uploadUrl, videoPath, fileSize, chunkSize, totalChunkCount }) {
  const buf = fs.readFileSync(videoPath);
  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * chunkSize;
    const end = i === totalChunkCount - 1 ? fileSize - 1 : start + chunkSize - 1;
    const slice = buf.subarray(start, end + 1);
    const res = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(slice.length),
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      },
      body: slice,
    });
    if (!res.ok && res.status !== 206 && res.status !== 201) {
      const text = await res.text();
      throw new Error(`TikTok chunk ${i + 1}/${totalChunkCount} failed (${res.status}): ${text}`);
    }
  }
}

async function pollStatus({ accessToken, publishId }) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const res = await fetch("https://open.tiktokapis.com/v2/post/publish/status/fetch/", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const data = await res.json();
    const status = data?.data?.status;
    if (status === "PUBLISH_COMPLETE" || status === "SEND_TO_USER_INBOX" || status === "FAILED") {
      return data.data;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  return { status: "PROCESSING_TIMEOUT" };
}

function embedCoverFrame(videoPath, thumbPath) {
  let width = 1080;
  let height = 1920;
  try {
    const probeOut = execFileSync(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", videoPath],
      { encoding: "utf8" }
    );
    const parsed = JSON.parse(probeOut);
    if (parsed?.streams?.[0]?.width && parsed?.streams?.[0]?.height) {
      width = parsed.streams[0].width;
      height = parsed.streams[0].height;
    }
  } catch {
    // Fall back to 1080x1920 vertical standard
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pe-tiktok-cover-"));
  const outPath = path.join(tmpDir, "video-with-cover.mp4");
  const filter = `[1:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p[cover];[0:v][cover]overlay=0:0:enable='lt(n,2)'[vout]`;

  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i", videoPath,
      "-i", thumbPath,
      "-filter_complex", filter,
      "-map", "[vout]",
      "-map", "0:a?",
      "-force_key_frames", "0",
      "-c:v", "libx264",
      "-preset", "fast",
      "-crf", "18",
      "-pix_fmt", "yuv420p",
      "-c:a", "copy",
      "-movflags", "+faststart",
      outPath,
    ],
    { stdio: "pipe" }
  );

  return { outPath, cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }) };
}

async function main() {
  const args = parseArgs(process.argv);
  const mode = args.mode === "inbox" ? "inbox" : "direct";
  if (!args.video || (mode === "direct" && !args.caption)) {
    console.error("Usage: node scripts/publish-tiktok.mjs --video <mp4> --caption <text> [--thumb <png>] [--mode direct|inbox] [--privacy PUBLIC_TO_EVERYONE|SELF_ONLY] [--cover-ms 0] [--no-aigc]");
    process.exit(1);
  }
  if (!fs.existsSync(args.video)) {
    throw new Error(`Video file not found: ${args.video}`);
  }
  if (args.thumb && !fs.existsSync(String(args.thumb))) {
    throw new Error(`Thumbnail file not found: ${args.thumb}`);
  }

  let uploadVideoPath = String(args.video);
  let cleanupTmp = null;
  if (args.thumb) {
    const embedded = embedCoverFrame(uploadVideoPath, String(args.thumb));
    uploadVideoPath = embedded.outPath;
    cleanupTmp = embedded.cleanup;
  }

  try {
    const fileSize = fs.statSync(uploadVideoPath).size;
    const MAX_SINGLE = 64 * 1024 * 1024;
    const CHUNK = 10 * 1024 * 1024;
    const chunkSize = fileSize <= MAX_SINGLE ? fileSize : CHUNK;
    const totalChunkCount = fileSize <= MAX_SINGLE ? 1 : Math.floor(fileSize / chunkSize);

    const env = loadEnv(path.join(repoRoot, ".env"));
    const accessToken = await getAccessToken(env);

    const initData = await initUpload({
      accessToken,
      mode,
      fileSize,
      chunkSize,
      totalChunkCount,
      caption: args.caption ? String(args.caption).replace(/\\n/g, "\n") : "",
      privacy: args.privacy || "PUBLIC_TO_EVERYONE",
      isAigc: !args["no-aigc"],
      coverMs: args.thumb ? 0 : (args["cover-ms"] ? Number(args["cover-ms"]) : 0),
    });

    await uploadChunks({
      uploadUrl: initData.upload_url,
      videoPath: uploadVideoPath,
      fileSize,
      chunkSize,
      totalChunkCount,
    });

    const statusData = await pollStatus({ accessToken, publishId: initData.publish_id });
    console.log(
      JSON.stringify(
        {
          ok: statusData.status !== "FAILED",
          mode,
          publishId: initData.publish_id,
          coverEmbedded: Boolean(args.thumb),
          ...statusData,
        },
        null,
        2
      )
    );
    if (statusData.status === "FAILED") {
      process.exit(1);
    }
  } finally {
    if (cleanupTmp) cleanupTmp();
  }
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});

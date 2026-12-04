#!/usr/bin/env node
/**
 * Upload a YouTube Short + custom thumbnail via the official YouTube Data API v3.
 *
 * Usage:
 *   node scripts/publish-youtube.mjs `
 *     --video "C:\PocketEngineer_Outputs\...\video.mp4" `
 *     --title "Hook / Shorts Title" `
 *     --description "Caption & Tags\n#Shorts" `
 *     --thumb "C:\PocketEngineer_Outputs\...\thumbnail.png" `
 *     [--publish-at "2026-12-05T09:00:00+08:00"] `
 *     [--privacy public|private|unlisted]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`.env not found at ${filePath}`);
  }
  const map = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
    if (m) {
      map[m[1]] = m[2].replace(/^["']|["']$/g, "");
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
  const clientId = env.PE_YOUTUBE_CLIENT_ID;
  const clientSecret = env.PE_YOUTUBE_CLIENT_SECRET;
  const refreshToken = env.PE_YOUTUBE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing PE_YOUTUBE_CLIENT_ID, PE_YOUTUBE_CLIENT_SECRET, or PE_YOUTUBE_REFRESH_TOKEN in .env");
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Google OAuth refresh failed: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function uploadVideo({ accessToken, videoPath, title, description, privacyStatus, publishAt }) {
  const stat = fs.statSync(videoPath);
  const metadata = {
    snippet: {
      title: title.slice(0, 100),
      description: description || "",
      categoryId: "28", // Science & Technology
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
      ...(publishAt ? { publishAt } : {}),
    },
  };

  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(stat.size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify(metadata),
    }
  );
  if (!initRes.ok) {
    const errText = await initRes.text();
    throw new Error(`YouTube resumable init failed (${initRes.status}): ${errText}`);
  }
  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) {
    throw new Error("YouTube resumable init did not return a Location upload URL.");
  }

  const videoBytes = fs.readFileSync(videoPath);
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Length": String(stat.size),
      "Content-Type": "video/mp4",
    },
    body: videoBytes,
  });
  const putData = await putRes.json();
  if (!putRes.ok || !putData.id) {
    throw new Error(`YouTube video upload failed (${putRes.status}): ${JSON.stringify(putData)}`);
  }
  return putData;
}

async function uploadThumbnail({ accessToken, videoId, thumbPath }) {
  const ext = path.extname(thumbPath).toLowerCase();
  const contentType = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
  const bytes = fs.readFileSync(thumbPath);
  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": contentType,
        "Content-Length": String(bytes.length),
      },
      body: bytes,
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`YouTube thumbnail upload failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.video || !args.title) {
    console.error("Usage: node scripts/publish-youtube.mjs --video <mp4> --title <title> [--description <text>] [--thumb <png>] [--publish-at <ISO>] [--privacy public|private|unlisted]");
    process.exit(1);
  }
  if (!fs.existsSync(args.video)) {
    throw new Error(`Video file not found: ${args.video}`);
  }
  if (args.thumb && !fs.existsSync(args.thumb)) {
    throw new Error(`Thumbnail file not found: ${args.thumb}`);
  }

  const publishAt = args["publish-at"] ? String(args["publish-at"]) : undefined;
  const privacyStatus = publishAt ? "private" : (args.privacy || "public");

  const env = loadEnv(path.join(repoRoot, ".env"));
  const accessToken = await getAccessToken(env);

  const video = await uploadVideo({
    accessToken,
    videoPath: args.video,
    title: String(args.title),
    description: args.description ? String(args.description).replace(/\\n/g, "\n") : "",
    privacyStatus,
    publishAt,
  });

  let thumbnailUploaded = false;
  if (args.thumb) {
    await uploadThumbnail({ accessToken, videoId: video.id, thumbPath: args.thumb });
    thumbnailUploaded = true;
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        videoId: video.id,
        url: `https://youtube.com/shorts/${video.id}`,
        privacyStatus: video.status?.privacyStatus || privacyStatus,
        publishAt: video.status?.publishAt || publishAt || null,
        thumbnailUploaded,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});

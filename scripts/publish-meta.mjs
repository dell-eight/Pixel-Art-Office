#!/usr/bin/env node
/**
 * Publish Reels to Instagram and/or Facebook via the official Meta Graph API v23.0.
 *
 * Instagram Usage (supports local .mp4 via resumable upload OR public HTTPS --video-url):
 *   node scripts/publish-meta.mjs --platform ig --video "C:\...\video.mp4" --caption "Caption & tags" [--cover-url "https://..."]
 *   node scripts/publish-meta.mjs --platform ig --video-url "https://..." --caption "Caption & tags" [--cover-url "https://..."]
 *
 * Facebook Usage (supports local .mp4 file + optional custom --thumb + pages_manage_posts):
 *   node scripts/publish-meta.mjs --platform fb --video "C:\...\video.mp4" --caption "Caption & tags" [--thumb "C:\...\thumbnail.png"] [--publish-at "2026-12-05T09:00:00+08:00"]
 *   node scripts/publish-meta.mjs --platform fb --video-id "<fb_video_id>" --thumb "C:\...\thumbnail.png"
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const GRAPH = "https://graph.facebook.com/v23.0";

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

async function publishInstagram({ igUserId, accessToken, videoPath, videoUrl, coverUrl, caption }) {
  const params = new URLSearchParams({
    media_type: "REELS",
    caption,
    share_to_feed: "true",
    access_token: accessToken,
  });
  if (videoPath) {
    params.set("upload_type", "resumable");
  } else {
    params.set("video_url", videoUrl);
  }
  if (coverUrl) {
    params.set("cover_url", coverUrl);
  }

  const createRes = await fetch(`${GRAPH}/${igUserId}/media`, {
    method: "POST",
    body: params,
  });
  const createData = await createRes.json();
  if (!createRes.ok || !createData.id) {
    throw new Error(`IG container creation failed: ${JSON.stringify(createData)}`);
  }
  const containerId = createData.id;

  if (videoPath) {
    const uploadUri = createData.uri;
    if (!uploadUri) {
      throw new Error(`IG resumable container did not return uri: ${JSON.stringify(createData)}`);
    }
    const stat = fs.statSync(videoPath);
    const bytes = fs.readFileSync(videoPath);
    const upRes = await fetch(uploadUri, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${accessToken}`,
        "Content-Type": "application/octet-stream",
        offset: "0",
        file_size: String(stat.size),
      },
      body: bytes,
    });
    const upData = await upRes.json();
    if (!upRes.ok || !upData.success) {
      throw new Error(`IG resumable upload failed (${upRes.status}): ${JSON.stringify(upData)}`);
    }
  }

  // Poll container status until FINISHED (up to ~4 minutes for 1080p videos)
  for (let i = 0; i < 80; i++) {
    const statusRes = await fetch(
      `${GRAPH}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
    );
    const statusData = await statusRes.json();
    if (statusData.status_code === "FINISHED") {
      break;
    }
    if (statusData.status_code === "ERROR" || statusData.status_code === "EXPIRED") {
      throw new Error(`IG container processing failed: ${JSON.stringify(statusData)}`);
    }
    if (i === 79) {
      throw new Error(`IG container timed out: ${JSON.stringify(statusData)}`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }

  const pubRes = await fetch(`${GRAPH}/${igUserId}/media_publish`, {
    method: "POST",
    body: new URLSearchParams({
      creation_id: containerId,
      access_token: accessToken,
    }),
  });
  const pubData = await pubRes.json();
  if (!pubRes.ok || !pubData.id) {
    throw new Error(`IG media_publish failed: ${JSON.stringify(pubData)}`);
  }

  const infoRes = await fetch(
    `${GRAPH}/${pubData.id}?fields=id,permalink&access_token=${encodeURIComponent(accessToken)}`
  );
  const infoData = await infoRes.json();

  return {
    ok: true,
    platform: "instagram",
    mediaId: pubData.id,
    permalink: infoData.permalink || null,
  };
}

async function uploadFacebookThumbnail({ videoId, accessToken, thumbPath }) {
  // Wait until Facebook finishes processing the uploaded video before attaching the preferred thumbnail
  for (let i = 0; i < 40; i++) {
    const statusRes = await fetch(
      `${GRAPH}/${videoId}?fields=status&access_token=${encodeURIComponent(accessToken)}`
    );
    const statusData = await statusRes.json();
    const videoStatus = statusData?.status?.video_status;
    const procStatus = statusData?.status?.processing_phase?.status;
    if (videoStatus === "ready" || procStatus === "complete") {
      break;
    }
    if (videoStatus === "error" || procStatus === "error") {
      throw new Error(`FB video processing failed before thumbnail upload: ${JSON.stringify(statusData)}`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }

  const ext = path.extname(thumbPath).toLowerCase();
  const mimeType = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
  const bytes = fs.readFileSync(thumbPath);
  const form = new FormData();
  form.append("access_token", accessToken);
  form.append("is_preferred", "true");
  form.append("source", new Blob([bytes], { type: mimeType }), path.basename(thumbPath));

  const thumbRes = await fetch(`${GRAPH}/${videoId}/thumbnails`, {
    method: "POST",
    body: form,
  });
  const thumbData = await thumbRes.json();
  if (!thumbRes.ok || !thumbData.success) {
    throw new Error(`FB thumbnail upload failed (${thumbRes.status}): ${JSON.stringify(thumbData)}`);
  }
  return true;
}

async function publishFacebook({ pageId, accessToken, videoPath, thumbPath, caption, publishAt }) {
  const stat = fs.statSync(videoPath);
  const startRes = await fetch(`${GRAPH}/${pageId}/video_reels`, {
    method: "POST",
    body: new URLSearchParams({
      upload_phase: "start",
      access_token: accessToken,
    }),
  });
  const startData = await startRes.json();
  if (!startRes.ok || !startData.video_id || !startData.upload_url) {
    throw new Error(`FB video_reels start failed: ${JSON.stringify(startData)}`);
  }

  const bytes = fs.readFileSync(videoPath);
  const uploadRes = await fetch(startData.upload_url, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${accessToken}`,
      offset: "0",
      file_size: String(stat.size),
    },
    body: bytes,
  });
  const uploadData = await uploadRes.json();
  if (!uploadRes.ok || !uploadData.success) {
    throw new Error(`FB video_reels upload failed: ${JSON.stringify(uploadData)}`);
  }

  const finishParams = new URLSearchParams({
    upload_phase: "finish",
    video_id: startData.video_id,
    description: caption,
    access_token: accessToken,
  });
  if (publishAt) {
    const unixTs = Math.floor(new Date(publishAt).getTime() / 1000);
    finishParams.set("video_state", "SCHEDULED");
    finishParams.set("scheduled_publish_time", String(unixTs));
  } else {
    finishParams.set("video_state", "PUBLISHED");
  }

  const finishRes = await fetch(`${GRAPH}/${pageId}/video_reels`, {
    method: "POST",
    body: finishParams,
  });
  const finishData = await finishRes.json();
  if (!finishRes.ok || !finishData.success) {
    throw new Error(`FB video_reels finish failed: ${JSON.stringify(finishData)}`);
  }

  let thumbnailUploaded = false;
  if (thumbPath) {
    // The reel is already published; a thumbnail failure must not fail the run (the scheduler would not mark it Posted).
    try {
      thumbnailUploaded = await uploadFacebookThumbnail({
        videoId: startData.video_id,
        accessToken,
        thumbPath,
      });
    } catch (err) {
      console.warn(`[fb] Reel published but thumbnail upload failed: ${err.message}`);
    }
  }

  return {
    ok: true,
    platform: "facebook",
    videoId: startData.video_id,
    scheduledPublishAt: publishAt || null,
    thumbnailUploaded,
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const env = loadEnv(path.join(repoRoot, ".env"));
  const accessToken = env.PE_META_PAGE_TOKEN;
  if (!accessToken) throw new Error("Missing PE_META_PAGE_TOKEN in .env");

  const caption = args.caption ? String(args.caption).replace(/\\n/g, "\n") : "";
  if (args.platform === "ig") {
    if ((!args.video && !args["video-url"]) || !caption) {
      console.error("Usage: node scripts/publish-meta.mjs --platform ig (--video <mp4_path> | --video-url <https_url>) --caption <text> [--cover-url <https_url>]");
      process.exit(1);
    }
    const result = await publishInstagram({
      igUserId: env.PE_META_IG_USER_ID,
      accessToken,
      videoPath: args.video ? String(args.video) : undefined,
      videoUrl: args["video-url"] ? String(args["video-url"]) : undefined,
      coverUrl: args["cover-url"] ? String(args["cover-url"]) : undefined,
      caption,
    });
    console.log(JSON.stringify(result, null, 2));
  } else if (args.platform === "fb") {
    if (args["video-id"] && args.thumb && !args.video) {
      if (!fs.existsSync(String(args.thumb))) {
        throw new Error(`Thumbnail file not found: ${args.thumb}`);
      }
      await uploadFacebookThumbnail({
        videoId: String(args["video-id"]),
        accessToken,
        thumbPath: String(args.thumb),
      });
      console.log(JSON.stringify({ ok: true, platform: "facebook", videoId: String(args["video-id"]), thumbnailUploaded: true }, null, 2));
      return;
    }
    if (!args.video || !caption) {
      console.error("Usage: node scripts/publish-meta.mjs --platform fb --video <mp4_path> --caption <text> [--thumb <png_path>] [--publish-at <ISO>]");
      process.exit(1);
    }
    if (args.thumb && !fs.existsSync(String(args.thumb))) {
      throw new Error(`Thumbnail file not found: ${args.thumb}`);
    }
    const result = await publishFacebook({
      pageId: env.PE_META_PAGE_ID,
      accessToken,
      videoPath: String(args.video),
      thumbPath: args.thumb ? String(args.thumb) : undefined,
      caption,
      publishAt: args["publish-at"] ? String(args["publish-at"]) : undefined,
    });
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.error("Specify --platform ig or --platform fb");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});

import { createWriteStream } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import * as archiverModule from "archiver";
import { runFfmpeg } from "@/server/ffmpeg";
import type { SocialPackage } from "@/shared/schemas";

function createZipArchiveStream(options: { zlib?: { level?: number } } = { zlib: { level: 9 } }) {
  if (typeof (archiverModule as any).ZipArchive === "function") {
    return new (archiverModule as any).ZipArchive(options);
  }
  if (typeof (archiverModule as any).default === "function") {
    return (archiverModule as any).default("zip", options);
  }
  if (typeof archiverModule === "function") {
    return (archiverModule as any)("zip", options);
  }
  throw new Error("Unable to initialize archiver zip archive");
}

export interface ExportBundleParams {
  jobId: string;
  jobDir: string;
  social: SocialPackage;
  coverTimeSec?: number;
}

export interface ExportBundleResult {
  exportDir: string;
  finalMp4Path: string;
  coverJpgPath: string;
  captionsSrtPath: string;
  readmePath: string;
  textPaths: Record<string, string>;
  exportZipPath: string;
  fileCount: number;
}

function formatPlatformText(post: SocialPackage["posts"][number]): string {
  const lines: string[] = [];
  if (post.title) {
    lines.push(`Title: ${post.title}`);
    lines.push("");
  }
  lines.push("Caption:");
  lines.push(post.caption);
  lines.push("");

  if (post.hashtags && post.hashtags.length > 0) {
    lines.push("Hashtags:");
    lines.push(post.hashtags.join(" "));
    lines.push("");
  }

  if (post.pinnedComment) {
    lines.push("Pinned Comment:");
    lines.push(post.pinnedComment);
    lines.push("");
  }

  if (post.aiDisclosure) {
    lines.push(`AI Disclosure: ${post.aiDisclosure}`);
    lines.push(`AI Label Flag: true`);
  }

  if (post.plannedPostTime) {
    lines.push(`Planned Post Time: ${post.plannedPostTime}`);
  }

  return lines.join("\n");
}

export async function createZipArchive(
  sourceFiles: Array<{ filePath: string; nameInZip: string }>,
  destinationZipPath: string,
): Promise<void> {
  await mkdir(path.dirname(destinationZipPath), { recursive: true });

  return new Promise<void>((resolve, reject) => {
    const output = createWriteStream(destinationZipPath);
    const archive = createZipArchiveStream({ zlib: { level: 9 } });

    output.on("close", () => resolve());
    archive.on("error", (err: unknown) => reject(err));

    archive.pipe(output);

    for (const f of sourceFiles) {
      archive.file(f.filePath, { name: f.nameInZip });
    }

    void archive.finalize();
  });
}

export const EXPORT_PLATFORMS: Array<"tiktok" | "instagram" | "youtube" | "facebook"> = [
  "tiktok",
  "instagram",
  "youtube",
  "facebook",
];

export async function buildExportBundle(
  params: ExportBundleParams,
): Promise<ExportBundleResult> {
  const { jobId, jobDir, social, coverTimeSec = 0 } = params;

  const exportDir = path.join(jobDir, "export");
  await mkdir(exportDir, { recursive: true });

  const finalMp4Src = path.join(jobDir, "video", "final.mp4");
  const posterJpgSrc = path.join(jobDir, "video", "poster.jpg");
  const captionsSrtSrc = path.join(jobDir, "audio", "captions.srt");

  const destFinalMp4 = path.join(exportDir, "final.mp4");
  const destCoverJpg = path.join(exportDir, "cover.jpg");
  const destCaptionsSrt = path.join(exportDir, "captions.srt");

  // Copy final.mp4
  await copyFile(finalMp4Src, destFinalMp4);

  // Extract cover frame at 1080x1920 (at coverTimeSec or frame 0)
  const coverTime = typeof coverTimeSec === "number" && coverTimeSec > 0 ? coverTimeSec : 0;
  try {
    await runFfmpeg([
      "-ss", String(coverTime),
      "-i", finalMp4Src,
      "-vframes", "1",
      "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
      "-q:v", "2",
      "-y",
      destCoverJpg,
    ]);
  } catch {
    // Fallback to copying poster.jpg
    await copyFile(posterJpgSrc, destCoverJpg).catch(() => {});
  }

  // Copy captions.srt
  try {
    await copyFile(captionsSrtSrc, destCaptionsSrt);
  } catch {
    await writeFile(destCaptionsSrt, "");
  }

  // Create export README with upload reminder
  const readmePath = path.join(exportDir, "README.txt");
  const readmeContent = [
    "Pixel-Art Office - Reel Export Bundle",
    "=====================================",
    "",
    "Included Assets:",
    "- final.mp4: Rendered vertical 1080x1920 video with captions",
    "- cover.jpg: 1080x1920 video cover image",
    "- captions.srt: Word-level subtitle file",
    "- Platform captions (.txt files)",
    "",
    "IMPORTANT UPLOAD NOTICE:",
    "Tick the platform's AI-generated toggle when uploading.",
    "",
  ].join("\n");
  await writeFile(readmePath, readmeContent, "utf-8");

  // Create platform text files
  const textPaths: Record<string, string> = {};
  const filesToZip: Array<{ filePath: string; nameInZip: string }> = [
    { filePath: destFinalMp4, nameInZip: "final.mp4" },
    { filePath: destCoverJpg, nameInZip: "cover.jpg" },
    { filePath: destCaptionsSrt, nameInZip: "captions.srt" },
    { filePath: readmePath, nameInZip: "README.txt" },
  ];

  // Map available posts by platform
  const postByPlatform = new Map<string, SocialPackage["posts"][number]>();
  for (const post of social.posts) {
    postByPlatform.set(post.platform, post);
  }

  // Template fallback for any platform not explicitly provided
  const templatePost = social.posts[0] || {
    platform: "tiktok" as const,
    title: social.title || "Pixel-Art Short Reel",
    caption: social.title || "Check out this animated pixel-art reel!",
    hashtags: ["#pixelart", "#animation", "#reels", "#fyp"],
    aiDisclosure: "Made with AI: visuals and voice are AI-generated.",
    aiLabelFlag: true,
  };

  // Write all 4 platform caption files: tiktok.txt, instagram.txt, youtube.txt, facebook.txt
  for (const platform of EXPORT_PLATFORMS) {
    const filename = `${platform}.txt`;
    const textPath = path.join(exportDir, filename);
    const post = postByPlatform.get(platform) || {
      ...templatePost,
      platform,
    };
    const content = formatPlatformText(post);
    await writeFile(textPath, content, "utf-8");
    textPaths[platform] = textPath;
    filesToZip.push({ filePath: textPath, nameInZip: filename });
  }

  // Package export.zip
  const exportZipPath = path.join(exportDir, "export.zip");
  await createZipArchive(filesToZip, exportZipPath);

  return {
    exportDir,
    finalMp4Path: destFinalMp4,
    coverJpgPath: destCoverJpg,
    captionsSrtPath: destCaptionsSrt,
    readmePath,
    textPaths,
    exportZipPath,
    fileCount: filesToZip.length + 1, // zip itself included
  };
}

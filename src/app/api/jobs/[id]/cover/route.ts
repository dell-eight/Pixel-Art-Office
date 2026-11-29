import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "@/server/env";
import { prisma } from "@/server/db";
import { runFfmpeg } from "@/server/ffmpeg";
import { buildExportBundle } from "@/server/pipeline/exportBundle";
import { SocialSchema } from "@/shared/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });

    const body = await req.json().catch(() => ({}));
    const timeSec = typeof body.coverTimeSec === "number" ? Math.max(0, body.coverTimeSec) : 0;

    const jobDir = path.join(dataDir(), "jobs", job.id);
    const finalMp4 = path.join(jobDir, "video", "final.mp4");
    const exportDir = path.join(jobDir, "export");
    await mkdir(exportDir, { recursive: true });

    const coverPath = path.join(exportDir, "cover.jpg");

    await runFfmpeg([
      "-ss", String(timeSec),
      "-i", finalMp4,
      "-vframes", "1",
      "-q:v", "2",
      "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
      "-y",
      coverPath,
    ]);

    // Also update video/poster.jpg and out/poster.jpg
    await copyFile(coverPath, path.join(jobDir, "video", "poster.jpg")).catch(() => {});
    await copyFile(coverPath, path.join(jobDir, "out", "poster.jpg")).catch(() => {});

    // Rebuild zip if social package exists
    try {
      const socialRaw = await readFile(path.join(jobDir, "social.json"), "utf-8");
      const social = SocialSchema.parse(JSON.parse(socialRaw));
      await buildExportBundle({
        jobId: job.id,
        jobDir,
        social,
        coverTimeSec: timeSec,
      });
    } catch {
      // Ignore if social not generated yet
    }

    // Register cover artifact in database
    const art = await prisma.artifact.create({
      data: {
        jobId: job.id,
        kind: "cover",
        path: coverPath,
        mime: "image/jpeg",
        metaJson: JSON.stringify({ coverTimeSec: timeSec }),
      },
    });

    return Response.json({ ok: true, coverUrl: `/api/artifacts/${art.id}`, artifactId: art.id });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

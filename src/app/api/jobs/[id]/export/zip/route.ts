import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "@/server/env";
import { prisma } from "@/server/db";
import { Readable } from "node:stream";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) return new Response("Job not found", { status: 404 });

    const jobDir = path.join(dataDir(), "jobs", job.id);
    const zipPath = path.join(jobDir, "export", "export.zip");

    const fileStat = await stat(zipPath);
    const nodeStream = createReadStream(zipPath);
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    return new Response(webStream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(fileStat.size),
        "Content-Disposition": `attachment; filename="reel-${job.id}-export.zip"`,
      },
    });
  } catch (err) {
    return new Response(`Export zip not ready: ${String(err)}`, { status: 404 });
  }
}

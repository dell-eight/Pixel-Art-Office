import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "@/server/env";
import { prisma } from "@/server/db";
import { SocialSchema } from "@/shared/schemas";
import { buildExportBundle } from "@/server/pipeline/exportBundle";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });

    const jobDir = path.join(dataDir(), "jobs", job.id);
    const socialPath = path.join(jobDir, "social.json");

    try {
      const raw = await readFile(socialPath, "utf-8");
      return Response.json({ ok: true, social: JSON.parse(raw) });
    } catch {
      const outSocialPath = path.join(jobDir, "out", "social.json");
      const raw = await readFile(outSocialPath, "utf-8");
      return Response.json({ ok: true, social: JSON.parse(raw) });
    }
  } catch (err) {
    return Response.json({ error: "Social package not found", details: String(err) }, { status: 404 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });

    const body = await req.json();
    const parsed = SocialSchema.safeParse(body.social ?? body);
    if (!parsed.success) {
      return Response.json(
        { error: "Validation failed", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const jobDir = path.join(dataDir(), "jobs", job.id);
    const socialJson = JSON.stringify(parsed.data, null, 2);

    await writeFile(path.join(jobDir, "social.json"), socialJson, "utf-8");
    await writeFile(path.join(jobDir, "out", "social.json"), socialJson, "utf-8").catch(() => {});

    // Save as new artifact version
    await prisma.artifact.create({
      data: {
        jobId: job.id,
        kind: "social",
        path: path.join(jobDir, "social.json"),
        mime: "application/json",
        metaJson: JSON.stringify({ version: "manual_revision", updatedAt: new Date().toISOString() }),
      },
    });

    // Re-build export bundle so platform .txt and export.zip stay synchronized
    try {
      await buildExportBundle({
        jobId: job.id,
        jobDir,
        social: parsed.data,
      });
    } catch (err) {
      console.warn("Failed to update export bundle on social save:", err);
    }

    return Response.json({ ok: true, social: parsed.data });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

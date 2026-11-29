import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir } from "@/server/env";
import { ShotPlanSchema } from "@/shared/schemas";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const jobDir = path.join(dataDir(), "jobs", id);
  const shotPlanPath = path.join(jobDir, "shotPlan.json");

  try {
    const raw = await readFile(shotPlanPath, "utf-8");
    const shotPlan = JSON.parse(raw);
    return Response.json({ ok: true, shotPlan });
  } catch {
    // Check if there is an artifact in DB
    const artifact = await prisma.artifact.findFirst({
      where: { jobId: id, kind: "shot_plan" },
      orderBy: { createdAt: "desc" },
    });
    if (artifact) {
      try {
        const raw = await readFile(artifact.path, "utf-8");
        return Response.json({ ok: true, shotPlan: JSON.parse(raw) });
      } catch {}
    }
    return Response.json({ error: "Shot plan not found for job" }, { status: 404 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const body = await req.json();
    const parsed = ShotPlanSchema.safeParse(body?.shotPlan ?? body);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid shot plan schema", details: parsed.error.format() },
        { status: 400 },
      );
    }

    const jobDir = path.join(dataDir(), "jobs", id);
    const shotPlanPath = path.join(jobDir, "shotPlan.json");
    await writeFile(shotPlanPath, JSON.stringify(parsed.data, null, 2));

    await prisma.artifact.create({
      data: {
        jobId: id,
        kind: "shot_plan",
        path: shotPlanPath,
        mime: "application/json",
        metaJson: JSON.stringify({
          shots: parsed.data.shots.length,
          totalDurationSec: parsed.data.totalDurationSec,
          updatedAt: new Date().toISOString(),
        }),
      },
    });

    return Response.json({ ok: true, shotPlan: parsed.data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return Response.json({ error: msg }, { status: 500 });
  }
}

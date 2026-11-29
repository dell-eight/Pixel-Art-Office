import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "@/server/env";
import { prisma } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });

    const jobDir = path.join(dataDir(), "jobs", job.id);
    const reportPath = path.join(jobDir, "qc-report.json");

    try {
      const raw = await readFile(reportPath, "utf-8");
      const report = JSON.parse(raw);
      return Response.json({ ok: true, report });
    } catch {
      // Fallback: check out/qc-report.json
      const outReportPath = path.join(jobDir, "out", "qc-report.json");
      const raw = await readFile(outReportPath, "utf-8");
      const report = JSON.parse(raw);
      return Response.json({ ok: true, report });
    }
  } catch (err) {
    return Response.json({ error: "QC report not found", details: String(err) }, { status: 404 });
  }
}

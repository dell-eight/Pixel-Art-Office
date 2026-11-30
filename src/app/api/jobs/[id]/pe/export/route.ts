import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { AWAITING_EDIT_MESSAGE, checkPeExport, loadExportQc } from "@/server/pipeline/pocketEngineer/editStage";
import { findPeExport } from "@/server/pipeline/pocketEngineer/editKit";
import { fixLoudness } from "@/server/pipeline/pocketEngineer/exportQc";
import { resumePeJob } from "@/server/pipeline/pocketEngineer/resume";
import { peEpisodeDirFor } from "@/server/pipeline/pocketEngineer/stillsApi";
import { getEmployeeSkill } from "@/server/pipeline/skills";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { providers } from "@/server/providers/registry";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

async function qcContext(jobId: string, jobDir: string) {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  const e = env();
  return {
    jobDir,
    rec: new DbRecorder(prisma, jobId, false, false, job?.title ?? ""),
    text: providers.text(),
    loadSkill: getEmployeeSkill,
    targetLufs: e.PE_LOUDNESS_TARGET_LUFS,
    floorLufs: e.PE_LOUDNESS_FLOOR_LUFS,
  };
}

/** GET: the current export and its QC. GET ?file=1 streams the export for preview. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { plan, jobDir, episodeDir, jobState } = await peEpisodeDirFor(id);
    const file = await findPeExport(episodeDir);
    if (new URL(req.url).searchParams.has("file")) {
      if (!file) return new Response("no export", { status: 404 });
      return new Response(new Uint8Array(await readFile(file)), { headers: { "Content-Type": "video/mp4", "Cache-Control": "no-store" } });
    }
    return Response.json({
      ok: true,
      machine: plan.machine,
      episodeNumber: plan.episodeNumber,
      episodeDir,
      jobState,
      awaiting: jobState === "AWAITING_EDIT",
      message: jobState === "AWAITING_EDIT" ? AWAITING_EDIT_MESSAGE : undefined,
      file: file ? path.basename(file) : null,
      qc: file ? await loadExportQc(jobDir) : null,
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

/**
 * POST multipart { file }: drop the CapCut export. It is saved to <episode>\export\capcut-export.mp4, checked, and the
 * pipeline resumes (it then waits at Gate 3 with the QC results).
 * POST JSON { action: "check" }: re-check the newest file in the export folder (e.g. one you dropped in by hand).
 * POST JSON { action: "fix-loudness" }: write final-fixed.mp4 (loudnorm to -14, video copied) and re-run the checks.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { jobDir, episodeDir } = await peEpisodeDirFor(id);
    const exportDir = path.join(episodeDir, "Final Output");

    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return Response.json({ error: "file is required" }, { status: 400 });
      if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "file too large (max 500 MB)" }, { status: 413 });
      if (!/\.mp4$/i.test(file.name) && file.type !== "video/mp4") return Response.json({ error: "Upload the CapCut export as an .mp4 file" }, { status: 400 });
      await mkdir(exportDir, { recursive: true });
      const dest = path.join(exportDir, "capcut-export.mp4");
      await writeFile(dest, Buffer.from(await file.arrayBuffer()));
      await mkdir(path.join(jobDir, "export"), { recursive: true });
      await copyFile(dest, path.join(jobDir, "export", "capcut-export.mp4"));
      const qc = await checkPeExport(await qcContext(id, jobDir), dest, true);
      await resumePeJob(id);
      return Response.json({ ok: true, action: "upload", file: "capcut-export.mp4", passed: qc.passed, checks: qc.checks });
    }

    const body = await req.json();
    const current = await findPeExport(episodeDir);
    if (!current) return Response.json({ error: "There is no export in the export folder yet" }, { status: 404 });
    const qctx = await qcContext(id, jobDir);

    if (body?.action === "check") {
      const qc = await checkPeExport(qctx, current, true);
      await resumePeJob(id);
      return Response.json({ ok: true, action: "check", file: path.basename(current), passed: qc.passed, checks: qc.checks });
    }
    if (body?.action === "fix-loudness") {
      const fixed = path.join(exportDir, "final-fixed.mp4");
      await fixLoudness(current, fixed, qctx.targetLufs);
      const qc = await checkPeExport(qctx, fixed, true);
      await resumePeJob(id);
      return Response.json({ ok: true, action: "fix-loudness", file: "final-fixed.mp4", passed: qc.passed, checks: qc.checks });
    }
    return Response.json({ error: "action must be check or fix-loudness" }, { status: 400 });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 500 });
  }
}

import { readFile } from "node:fs/promises";
import { z } from "zod";
import { redactSecret } from "@/server/providers/retry";
import { writeEpisodePlanFiles } from "@/server/pipeline/pocketEngineer/episodePlan";
import { editPePrompt } from "@/server/pipeline/pocketEngineer/artPlan";
import { renderDiffPng } from "@/server/pipeline/pocketEngineer/imageReview";
import { rerollPeStill, uploadPeStill } from "@/server/pipeline/pocketEngineer/stills";
import { loadPeJobContext, readStillsView, reviewForJob } from "@/server/pipeline/pocketEngineer/stillsApi";
import path from "node:path";
import { prisma } from "@/server/db";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { getEmployeeSkill } from "@/server/pipeline/skills";
import { providers } from "@/server/providers/registry";
import { verifyAndReviseStills } from "@/server/pipeline/pocketEngineer/imageVerify";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** GET: the episode's stills (slots, sources) and prompts, for the Gate 2 grid. GET ?stem=shot-01 streams that image. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { plan, manifest } = await readStillsView(id);
    const url = new URL(req.url);
    const diffShot = url.searchParams.get("diff");
    if (diffShot) {
      // difference overlay for a start/end (or hard-cut) pair, e.g. ?diff=5
      const shot = plan.shots.find((s) => s.index === Number(diffShot));
      const pair = shot && (shot.kind === "vidu" || shot.kind === "hardcut") ? [shot.images.find((i) => i.endsWith("-start")) ?? shot.images[0], shot.images.find((i) => i.endsWith("-end")) ?? shot.images[1]] : null;
      const a = pair && manifest.entries[pair[0]], b = pair && manifest.entries[pair[1]];
      if (!a || !b) return new Response("no pair", { status: 404 });
      const out = path.join(path.dirname(a.path), `.diff-shot-${diffShot}.png`);
      await renderDiffPng(a.path, b.path, out);
      return new Response(new Uint8Array(await readFile(out)), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
    }
    const stem = url.searchParams.get("stem");
    if (stem) {
      const entry = manifest.entries[stem];
      if (!entry) return new Response("not found", { status: 404 });
      return new Response(new Uint8Array(await readFile(entry.path)), {
        headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
      });
    }
    return Response.json({
      ok: true,
      machine: plan.machine,
      episodeNumber: plan.episodeNumber,
      shots: plan.shots.map((s) => ({ index: s.index, kind: s.kind, images: s.images, imagesUsed: s.imagesUsed })),
      prompts: plan.prompts?.gemini ?? [],
      entries: manifest.entries,
      review: await reviewForJob(id, plan, manifest),
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

/**
 * POST JSON { action: "reroll", stem }  -> re-render one image (and a -start's -end)
 * POST multipart { action: "upload", stem, file } -> fill the slot with an image made elsewhere (e.g. the Gemini app)
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const contentType = req.headers.get("content-type") ?? "";
    const job = await loadPeJobContext(id);

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const stem = String(form.get("stem") ?? "");
      const file = form.get("file");
      if (!(file instanceof File)) return Response.json({ error: "file is required" }, { status: 400 });
      if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "file too large (max 25 MB)" }, { status: 413 });
      const { result } = await uploadPeStill(job.plan, job.deps, stem, Buffer.from(await file.arrayBuffer()));
      return Response.json({ ok: true, action: "upload", stem, regenerated: result.generated });
    }

    const body = await req.json();
    if (body?.action === "review") {
      // re-run the full review including the vision checks
      const { plan, manifest } = await readStillsView(id);
      return Response.json({ ok: true, action: "review", review: await reviewForJob(id, plan, manifest, { vision: true, force: true }) });
    }
    if (body?.action === "verify") {
      // AI verify + up to 2 revision rounds (regenerates only what the review flags)
      const { plan, jobDir, deps } = job;
      const jobRow = await prisma.job.findUnique({ where: { id } });
      const rec = new DbRecorder(prisma, id, false, false, jobRow?.title ?? "");
      const skill = await getEmployeeSkill("artDirector");
      const r = await verifyAndReviseStills(plan, deps, { text: providers.text(), system: skill.prompt, rec }, { reset: Boolean(body.reset), maxRevisions: Number.isInteger(body.maxRevisions) ? body.maxRevisions : undefined });
      await writeEpisodePlanFiles(jobDir, r.plan);
      return Response.json({ ok: true, action: "verify", passed: r.passed, revisionsUsed: r.revisionsUsed, rounds: r.rounds, remaining: r.remaining });
    }
    if (body?.action === "editPrompt") {
      const edited = editPePrompt(job.plan, String(body.stem ?? ""), String(body.text ?? ""));
      await writeEpisodePlanFiles(job.jobDir, edited.plan);
      const result = await rerollPeStill(edited.plan, job.deps, String(body.stem));
      return Response.json({ ok: true, action: "editPrompt", stem: body.stem, regenerated: result.generated, lint: edited.issues });
    }
    if (body?.action !== "reroll") return Response.json({ error: "action must be reroll, upload, editPrompt, verify or review" }, { status: 400 });
    const stem = String(body.stem ?? "");
    const result = await rerollPeStill(job.plan, job.deps, stem);
    return Response.json({ ok: true, action: "reroll", stem, regenerated: result.generated });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 500 });
  }
}

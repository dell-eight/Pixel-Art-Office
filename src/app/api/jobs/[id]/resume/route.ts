import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import {
  getBudgetSettings,
  getDbMonthSpendUsd,
  GEMINI_TEXT_CALL_EST_USD,
  GEMINI_IMAGE_PRICE_USD,
  FIVE_BEAT_ELEVENLABS_EST_USD,
  FIVE_SHOT_VIDU_EST_USD,
} from "@/server/pipeline/budget";
import { markJobFinished, markJobRunning } from "@/server/pipeline/queue";
import { BriefSchema } from "@/shared/schemas";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({
      where: { id },
      include: { stageRuns: true, artifacts: true },
    });
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });

    if (job.state !== "PAUSED_BUDGET" && job.state !== "ERROR") {
      return Response.json(
        { error: `Job is not in PAUSED_BUDGET state (current: ${job.state})` },
        { status: 400 },
      );
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action || "RESUME"; // "RESUME" | "RESUME_DRAFT" | "CANCEL"

    if (action === "CANCEL") {
      await prisma.job.update({
        where: { id },
        data: { state: "REJECTED", error: "Cancelled by user from PAUSED_BUDGET" },
      });
      await prisma.logEntry.create({
        data: {
          jobId: id,
          level: "info",
          message: "Job cancelled by user while paused for budget",
        },
      });
      return Response.json({ ok: true, state: "REJECTED" });
    }

    const settings = await getBudgetSettings(prisma);
    const mtdUsd = await getDbMonthSpendUsd(prisma);
    const mtdPhp = mtdUsd * settings.fxUsdPhp;

    const forceDraftTier = action === "RESUME_DRAFT";

    if (!forceDraftTier) {
      // Check if standard next call would still exceed budget
      const nextEstUsd = GEMINI_IMAGE_PRICE_USD; // base next call
      const nextCallPhp = nextEstUsd * settings.fxUsdPhp;
      if (mtdPhp + nextCallPhp > settings.budgetCapPhp) {
        return Response.json(
          {
            error: `Cannot resume standard tier: MTD ₱${mtdPhp.toFixed(2)} + next call ₱${nextCallPhp.toFixed(2)} exceeds ₱${settings.budgetCapPhp.toLocaleString()} cap. Raise cap in Settings or choose 'Resume with Draft Tier'.`,
            canResumeStandard: false,
            mtdPhp,
            budgetCapPhp: settings.budgetCapPhp,
          },
          { status: 400 },
        );
      }
    }

    // Set state back to BRIEFED / active so runner resumes
    await prisma.job.update({
      where: { id },
      data: { state: "BRIEFED", error: null },
    });

    await prisma.logEntry.create({
      data: {
        jobId: id,
        level: "info",
        message: forceDraftTier
          ? "Job resumed with DRAFT TIER (free Ken Burns video + Gemini TTS)"
          : "Job resumed with standard tier after budget clearance",
      },
    });

    const e = env();
    const brief = BriefSchema.parse(JSON.parse(job.briefJson));
    const jobDir = path.join(dataDir(), "jobs", job.id);
    const rec = new DbRecorder(prisma, job.id, true, e.MOCK_AUTO_APPROVE, job.title, forceDraftTier);

    // Run in background
    markJobRunning(job.id);
    runStateMachinePipeline(brief, jobDir, rec, {
      autoApproveGates: e.MOCK_AUTO_APPROVE,
      enableCache: true,
      sameJobCacheOnly: e.MOCK_MODE,
      stageDelayMs: e.MOCK_MODE ? e.MOCK_STAGE_MS : 0,
      forceDraftTier,
    })
      .catch((err) => {
        console.error(`Job ${job.id} background resume error:`, err);
      })
      .finally(() => markJobFinished(job.id));

    return Response.json({
      ok: true,
      state: "RESUMING",
      forceDraftTier,
    });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

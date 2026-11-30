/** Re-enters the pipeline for a Pocket Engineer job (after an export upload, a loudness fix or a respelling). */
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { markJobFinished, markJobRunning } from "@/server/pipeline/queue";

/** Fire-and-forget: the pipeline reports progress through the recorder and the studio events. */
export async function resumePeJob(jobId: string): Promise<void> {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw new Error("Job not found");
  const e = env();
  const brief = JSON.parse(job.briefJson);
  const rec = new DbRecorder(prisma, job.id, true, e.MOCK_AUTO_APPROVE, job.title);
  // Registered as running so the job list's auto-resume cannot start a duplicate pipeline for this job.
  markJobRunning(job.id);
  runStateMachinePipeline(brief, path.join(dataDir(), "jobs", job.id), rec, {
    autoApproveGates: e.MOCK_AUTO_APPROVE,
    enableCache: true,
    sameJobCacheOnly: e.MOCK_MODE,
    stageDelayMs: e.MOCK_MODE ? e.MOCK_STAGE_MS : 0,
  })
    .catch((err) => {
      console.error(`Resuming job ${job.id} error:`, err);
    })
    .finally(() => markJobFinished(job.id));
}

import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import {
  dequeueNextJob,
  getQueueStatus,
  IN_FLIGHT_STATES,
  isJobRunning,
  markJobFinished,
  markJobRunning,
  shouldQueueJob,
} from "@/server/pipeline/queue";
import { BriefSchema } from "@/shared/schemas";

export const dynamic = "force-dynamic";

export function startJobPipeline(jobId: string, brief: any, title: string, forceDraftTier: boolean) {
  const e = env();
  const jobDir = path.join(dataDir(), "jobs", jobId);
  const rec = new DbRecorder(prisma, jobId, true, e.MOCK_AUTO_APPROVE, title, forceDraftTier);

  markJobRunning(jobId);

  runStateMachinePipeline(brief, jobDir, rec, {
    autoApproveGates: e.MOCK_AUTO_APPROVE,
    enableCache: true,
    sameJobCacheOnly: e.MOCK_MODE,
    stageDelayMs: e.MOCK_MODE ? e.MOCK_STAGE_MS : 0,
    forceDraftTier,
  })
    .catch((err) => {
      console.error(`Job ${jobId} background run error:`, err);
    })
    .finally(async () => {
      markJobFinished(jobId);
      // Attempt dequeueing next queued job
      try {
        const nextId = await dequeueNextJob();
        if (nextId) {
          const nextJob = await prisma.job.findUnique({ where: { id: nextId } });
          if (nextJob) {
            const nextBrief = JSON.parse(nextJob.briefJson);
            if (nextJob.mode) nextBrief.mode = nextJob.mode;
            startJobPipeline(nextJob.id, nextBrief, nextJob.title, false);
          }
        }
      } catch (err) {
        console.error("Error dequeueing next job:", err);
      }
    });
}

export async function GET() {
  try {
    const jobs = await prisma.job.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        stageRuns: { orderBy: { startedAt: "desc" }, take: 30 },
        artifacts: { orderBy: { createdAt: "asc" } },
        gates: { orderBy: { createdAt: "desc" } },
        logs: { orderBy: { createdAt: "desc" }, take: 40 },
        ledger: true,
      },
    });

    // Auto-resume recovery check after server restart
    const interrupted = jobs.filter(
      (j) => IN_FLIGHT_STATES.includes(j.state as any) && !isJobRunning(j.id),
    );
    for (const j of interrupted) {
      try {
        const brief = JSON.parse(j.briefJson);
        // Do not auto-resume CLI/standalone runs or blender renderer jobs from API polling
        if (brief.cli || brief.standalone || brief.renderer === "blender") continue;
        if (j.mode) brief.mode = j.mode;
        startJobPipeline(j.id, brief, j.title, false);
      } catch {
        // ignore parse error
      }
    }

    const queue = await getQueueStatus();
    return Response.json({ jobs, queue });
  } catch (e) {
    return Response.json({ error: String(e), jobs: [], queue: { inFlight: 0, queued: 0, maxInFlight: 1 } }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const e = env();
    const body = await req.json();
    const forceDraftTier = Boolean(body.forceDraftTier);
    const mode: "pocket-engineer" | "build-up" | "standard" =
      body.mode === "pocket-engineer" || body.mode === "build-up" ? body.mode : "standard";
    const renderer = body.renderer === "blender" ? "blender" : "image";
    const brief = BriefSchema.parse({
      topic: body.topic || (mode === "build-up" ? "How a storm drain system works" : "Building the perfect home office"),
      targetSeconds: body.targetSeconds,
      audience: body.audience || "general",
      platforms: body.platforms || ["tiktok"],
      tone: body.tone || "curious, friendly",
      mode,
      renderer,
      episodeNumber: Number.isInteger(body.episodeNumber) && body.episodeNumber > 0 ? body.episodeNumber : undefined,
      machine: typeof body.machine === "string" && body.machine.trim() ? body.machine.trim() : undefined,
    });

    const mustQueue = await shouldQueueJob();
    const initialState = mustQueue ? "QUEUED" : "BRIEFED";

    const job = await prisma.job.create({
      data: {
        title: brief.topic,
        briefJson: JSON.stringify(brief),
        mode,
        mock: e.MOCK_MODE,
        state: initialState,
      },
    });

    if (!mustQueue) {
      startJobPipeline(job.id, brief, job.title, forceDraftTier);
    }

    return Response.json({
      jobId: job.id,
      state: initialState,
      title: job.title,
      forceDraftTier,
      queued: mustQueue,
    });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400 });
  }
}

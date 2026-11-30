/** Prisma-backed wiring for the weekly batch: creating jobs, reading their states, running them, approving gates. */
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { emitStudioEvent } from "@/server/pipeline/events";
import { getMaxReelsInFlight, markJobFinished, markJobRunning } from "@/server/pipeline/queue";
import { getEmployeeSkill } from "@/server/pipeline/skills";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { providers } from "@/server/providers/registry";
import { PE_REPEAT_WINDOW_DAYS } from "./runEpisode";
import { proposeBatch, runBatchStep, settingBatchStore, type BatchDeps, type BatchStepResult } from "./batch";
import type { PeBatchStepId } from "@/shared/peBatch";

export const batchStore = () => settingBatchStore(prisma);

export const prismaBatchDeps: BatchDeps = {
  async createJob({ title, brief }) {
    const job = await prisma.job.create({
      data: { title, briefJson: JSON.stringify(brief), mode: "pocket-engineer", mock: env().MOCK_MODE, state: "BRIEFED" },
    });
    return job.id;
  },

  async jobStates(ids) {
    const rows = await prisma.job.findMany({ where: { id: { in: ids } }, select: { id: true, state: true } });
    return Object.fromEntries(rows.map((r) => [r.id, r.state]));
  },

  /** Awaited (unlike the approve route's fire-and-forget) so the batch can pace its steps. */
  async runJob(jobId) {
    const job = await prisma.job.findUnique({ where: { id: jobId } });
    if (!job) throw new Error("Job not found");
    const e = env();
    const rec = new DbRecorder(prisma, job.id, false, e.MOCK_AUTO_APPROVE, job.title);
    // tell the /api/jobs poller this job is already running, so it is not auto-resumed a second time
    markJobRunning(jobId);
    try {
      await runStateMachinePipeline(JSON.parse(job.briefJson), path.join(dataDir(), "jobs", job.id), rec, {
        autoApproveGates: e.MOCK_AUTO_APPROVE,
        enableCache: true,
        sameJobCacheOnly: e.MOCK_MODE,
        stageDelayMs: e.MOCK_MODE ? e.MOCK_STAGE_MS : 0,
      });
    } finally {
      markJobFinished(jobId);
    }
  },

  async approveGate(jobId, gate, comment) {
    const job = await prisma.job.findUnique({ where: { id: jobId } });
    if (!job) throw new Error("Job not found");
    await prisma.gateDecision.create({ data: { jobId, gate, decision: "approved", comment } });
    const employeeId = gate === "FINAL_REVIEW" ? "editor" : gate === "CLIP_REVIEW" ? "animator" : gate === "KEYFRAME_REVIEW" ? "illustrator" : "scriptwriter";
    await prisma.logEntry.create({ data: { jobId, employeeId, level: "info", message: `${gate} approved: ${comment}` } });
    emitStudioEvent({ type: "gate:resolved", jobId, jobTitle: job.title, gate: gate as "SCRIPT_REVIEW", stage: gate, message: `${gate} approved: ${comment}` });
  },
};

/** Machines/topics used in the last 60 days (any job), for Pip's repeat rule. */
export async function recentMachines(): Promise<string[]> {
  const since = new Date(Date.now() - PE_REPEAT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const jobs = await prisma.job.findMany({ where: { createdAt: { gte: since }, state: { notIn: ["REJECTED", "ERROR"] } }, select: { title: true, briefJson: true } });
  const out = new Set<string>();
  for (const j of jobs) {
    let machine: string | undefined;
    try {
      const b = JSON.parse(j.briefJson);
      if (b?.mode === "pocket-engineer" && typeof b.machine === "string") machine = b.machine;
    } catch {
      // ignore
    }
    out.add(machine ?? j.title);
  }
  return [...out];
}

export async function proposeWeek() {
  const skill = await getEmployeeSkill("producer");
  return proposeBatch({ store: batchStore(), text: providers.text(), skill, recentMachines: await recentMachines() });
}

export async function runWeekStep(batchId: string, step: PeBatchStepId): Promise<BatchStepResult> {
  return runBatchStep({ store: batchStore(), deps: prismaBatchDeps, batchId, step, maxInFlight: await getMaxReelsInFlight() });
}

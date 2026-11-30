import { prisma } from "../db";
import { env } from "../env";
import { getSettingValue } from "./budget";

export interface QueueStatus {
  inFlight: number;
  queued: number;
  maxInFlight: number;
}

export const IN_FLIGHT_STATES = [
  "BRIEFED",
  "SCRIPTING",
  "ANATOMY",
  "ART_PLANNING",
  "ILLUSTRATING",
  "VOICING",
  "ANIMATING",
  "EDITING",
  "SOCIAL",
] as const;

/** Active in-memory jobs currently running to avoid duplicate execution. */
const activeRunningJobIds = new Set<string>();

/**
 * Reads max concurrent reels in flight setting from DB Setting table (default 1 or env).
 */
export async function getMaxReelsInFlight(): Promise<number> {
  const val = await getSettingValue("maxReelsInFlight");
  if (!val) return env().MAX_REELS_IN_FLIGHT ?? 1;
  const num = parseInt(val, 10);
  return isNaN(num) || num < 1 ? (env().MAX_REELS_IN_FLIGHT ?? 1) : num;
}

/**
 * Returns current counts of in-flight and queued jobs.
 */
export async function getQueueStatus(): Promise<QueueStatus> {
  const maxInFlight = await getMaxReelsInFlight();

  const [inFlight, queued] = await Promise.all([
    prisma.job.count({
      where: {
        state: { in: [...IN_FLIGHT_STATES] },
      },
    }),
    prisma.job.count({
      where: {
        state: "QUEUED",
      },
    }),
  ]);

  return {
    inFlight,
    queued,
    maxInFlight,
  };
}

/**
 * Checks if a job can start immediately or should be placed in QUEUED state.
 */
export async function shouldQueueJob(): Promise<boolean> {
  const status = await getQueueStatus();
  return status.inFlight >= status.maxInFlight;
}

/**
 * Marks job as running in-memory.
 */
export function markJobRunning(jobId: string): void {
  activeRunningJobIds.add(jobId);
}

/**
 * Clears in-memory running mark.
 */
export function markJobFinished(jobId: string): void {
  activeRunningJobIds.delete(jobId);
}

/**
 * Checks if a job is actively running in memory.
 */
export function isJobRunning(jobId: string): boolean {
  return activeRunningJobIds.has(jobId);
}

/**
 * Dequeues the next oldest QUEUED job if concurrency capacity allows,
 * transitions it to BRIEFED, and returns its id.
 */
export async function dequeueNextJob(): Promise<string | null> {
  const status = await getQueueStatus();
  if (status.inFlight >= status.maxInFlight) {
    return null;
  }

  const nextJob = await prisma.job.findFirst({
    where: { state: "QUEUED" },
    orderBy: { createdAt: "asc" },
  });

  if (!nextJob) return null;

  await prisma.job.update({
    where: { id: nextJob.id },
    data: { state: "BRIEFED" },
  });

  return nextJob.id;
}

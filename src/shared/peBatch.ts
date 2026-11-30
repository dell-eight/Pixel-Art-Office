/**
 * Pocket Engineer weekly batch: types and pure helpers. Sunday: pick 7 of 10 machines; the app then moves all seven
 * forward together, one step at a time, stopping at the gates in batches. Each step is a button, not a timer.
 */
import { z } from "zod";
import { PE_THINGS_TO_FOLLOW } from "./schemas";

export const PE_BATCH_SIZE = 7;
export const PE_BATCH_CANDIDATES = 10;

export const PeBatchCandidateSchema = z.object({
  machine: z.string().min(2),
  oneIdea: z.string().min(5),
  thingToFollow: z.enum(PE_THINGS_TO_FOLLOW),
  hook: z.string().min(5),
});
export type PeBatchCandidate = z.infer<typeof PeBatchCandidateSchema>;

export const normMachine = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Pip's proposal: 10 distinct machines, one idea each. */
export const PeBatchProposalSchema = z
  .object({ machines: z.array(PeBatchCandidateSchema).length(PE_BATCH_CANDIDATES) })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    p.machines.forEach((m, i) => {
      const k = normMachine(m.machine);
      if (seen.has(k)) ctx.addIssue({ code: "custom", message: `"${m.machine}" appears twice in the batch; every machine must be different`, path: ["machines", i, "machine"] });
      seen.add(k);
    });
  });

export interface PeBatchEpisode {
  episodeNumber: number;
  machine: string;
  oneIdea: string;
  thingToFollow: string;
  hook: string;
  jobId: string;
}

export interface PeBatch {
  id: string;
  /** the Sunday the week starts on, YYYY-MM-DD (Asia/Manila) */
  weekOf: string;
  status: "proposed" | "running" | "done";
  createdAt: string;
  candidates: PeBatchCandidate[];
  /** the seven picked machines, in episode order (empty until created) */
  episodes: PeBatchEpisode[];
  /** the step currently running in the background, if any */
  activeStep?: PeBatchStepId;
}

export type PeBatchStepId = "plans" | "stills" | "clips" | "edit" | "schedule";

export interface PeBatchStepDef {
  id: PeBatchStepId;
  label: string;
  day: string;
  /** the gate whose approval starts this step (null = starts the jobs from scratch) */
  approves: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "CLIP_REVIEW" | "FINAL_REVIEW" | null;
  /** where a job rests when the step is done */
  reaches: string;
  /** parallel jobs (Vidu stays at 1 to control credits; the schedule step runs in episode order so slots are in order) */
  concurrency: number;
}

export const PE_BATCH_STEPS: readonly PeBatchStepDef[] = [
  { id: "plans", label: "Plans", day: "Sunday", approves: null, reaches: "SCRIPT_REVIEW", concurrency: 3 },
  { id: "stills", label: "Stills", day: "Monday", approves: "SCRIPT_REVIEW", reaches: "KEYFRAME_REVIEW", concurrency: 3 },
  { id: "clips", label: "Clips", day: "Tuesday", approves: "KEYFRAME_REVIEW", reaches: "CLIP_REVIEW", concurrency: 1 },
  { id: "edit", label: "Voice + edit kit", day: "Wed-Thu", approves: "CLIP_REVIEW", reaches: "AWAITING_EDIT", concurrency: 3 },
  { id: "schedule", label: "Schedule", day: "Friday", approves: "FINAL_REVIEW", reaches: "DONE", concurrency: 1 },
];

export const stepById = (id: string): PeBatchStepDef | undefined => PE_BATCH_STEPS.find((s) => s.id === id);

/** The swimlane column a job sits in, from its pipeline state. */
export function batchColumnOf(state: string): PeBatchStepId | "problem" {
  switch (state) {
    case "QUEUED":
    case "BRIEFED":
    case "SCRIPTING":
    case "SCRIPT_REVIEW":
    case "AWAITING_RESEARCH":
      return "plans";
    case "ANATOMY":
    case "ART_PLANNING":
    case "ILLUSTRATING":
    case "KEYFRAME_REVIEW":
      return "stills";
    case "ANIMATING":
    case "CLIP_REVIEW":
      return "clips";
    case "VOICING":
    case "EDITING":
    case "AWAITING_EDIT":
      return "edit";
    case "FINAL_REVIEW":
    case "SOCIAL":
    case "READY_TO_POST":
    case "DONE":
      return "schedule";
    default:
      return "problem"; // ERROR, REJECTED, PAUSED_BUDGET, ...
  }
}

/** Is a job ready for this step's action? (waiting at the gate the step approves, or not started yet for "plans") */
export function readyForStep(step: PeBatchStepDef, state: string): boolean {
  return step.approves === null ? state === "BRIEFED" || state === "QUEUED" : state === step.approves;
}

/** Episode numbers continue from the last one used: lastUsed + 1 .. lastUsed + count. */
export function assignEpisodeNumbers(lastUsed: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => lastUsed + 1 + i);
}

/** Exactly `size` distinct, valid candidate indexes (0-based); returns them in the order picked. */
export function validatePicks(candidateCount: number, picks: readonly number[], size = PE_BATCH_SIZE): string | null {
  if (picks.length !== size) return `pick exactly ${size} machines (got ${picks.length})`;
  if (new Set(picks).size !== picks.length) return "each machine can be picked once";
  if (picks.some((p) => !Number.isInteger(p) || p < 0 || p >= candidateCount)) return "a pick is out of range";
  return null;
}

/** The Sunday on or before `d`, as YYYY-MM-DD in Asia/Manila (UTC+8). */
export function weekOfKey(d: Date): string {
  const manila = new Date(d.getTime() + 8 * 3600_000);
  manila.setUTCDate(manila.getUTCDate() - manila.getUTCDay());
  return manila.toISOString().slice(0, 10);
}

/** Step concurrency: Vidu (clips) and the ordered schedule step stay at 1; the rest use the larger of 2 and the global limit, capped by the step. */
export function effectiveConcurrency(step: PeBatchStepDef, maxReelsInFlight: number): number {
  if (step.concurrency <= 1) return 1;
  return Math.max(1, Math.min(step.concurrency, Math.max(2, maxReelsInFlight)));
}

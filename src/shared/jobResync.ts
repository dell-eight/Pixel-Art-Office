import type { Role } from "./roster";
import { ROLES } from "./roster";

export type EmployeeStatus = "idle" | "thinking" | "working" | "done" | "error" | "waiting";

export interface EmployeeActivity {
  status: EmployeeStatus;
  progress?: number;
  stage?: string;
  message?: string;
}

export interface RawJobStageRun {
  id: string;
  stage: string;
  employeeId: string;
  status: string;
  outputJson?: string | null;
}

export interface RawJobStateRecord {
  id: string;
  title: string;
  state: string;
  error?: string | null;
  stageRuns?: RawJobStageRun[];
}

export const STAGE_TO_ROLE: Record<string, Role> = {
  BRIEFED: "producer",
  AWAITING_RESEARCH: "producer",
  SCRIPTING: "scriptwriter",
  SCRIPT_REVIEW: "scriptwriter",
  ANATOMY: "artDirector",
  ART_PLANNING: "artDirector",
  ILLUSTRATING: "illustrator",
  KEYFRAME_REVIEW: "illustrator",
  VOICING: "voiceActor",
  ANIMATING: "animator",
  CLIP_REVIEW: "animator",
  AWAITING_EDIT: "editor",
  EDITING: "editor",
  FINAL_REVIEW: "editor",
  FINAL_VIDEO_REVIEW: "editor",
  NEEDS_HUMAN_REVIEW: "editor",
  SOCIAL: "socialManager",
  READY_TO_POST: "socialManager",
};

/**
 * Authoritative pure function to reconcile and replace local stage state
 * from a fresh API job record after SSE reconnect, window focus, or retry success.
 */
export function reconcileJobActivity(
  job: RawJobStateRecord | null | undefined,
): {
  activity: Partial<Record<Role, EmployeeActivity>>;
  activeError: string | null;
  isDone: boolean;
} {
  if (!job) {
    return {
      activity: {},
      activeError: null,
      isDone: false,
    };
  }

  const activity: Partial<Record<Role, EmployeeActivity>> = {};
  const isDone = job.state === "DONE";

  if (isDone) {
    // When job is finished, clear any error and mark all involved employees as done
    for (const role of ROLES) {
      activity[role] = {
        status: "done",
        progress: 100,
        stage: "DONE",
        message: "Completed",
      };
    }
    return {
      activity,
      activeError: null,
      isDone: true,
    };
  }

  // 1. Mark completed stage runs as done
  if (job.stageRuns && job.stageRuns.length > 0) {
    for (const sr of job.stageRuns) {
      const role = sr.employeeId as Role;
      if (ROLES.includes(role)) {
        if (sr.status === "done") {
          activity[role] = {
            status: "done",
            progress: 100,
            stage: sr.stage,
            message: "Finished",
          };
        } else if (sr.status === "error") {
          activity[role] = {
            status: "error",
            stage: sr.stage,
            message: job.error || "Stage failed with error",
          };
        }
      }
    }
  }

  // 2. Map current job state to active employee
  if (job.state === "ERROR") {
    const errorRole = job.stageRuns
      ? [...job.stageRuns].reverse().find((sr) => sr.status === "error")?.employeeId as Role | undefined
      : undefined;
    const targetRole = errorRole ?? STAGE_TO_ROLE[job.state] ?? "animator";
    if (ROLES.includes(targetRole)) {
      activity[targetRole] = {
        status: "error",
        message: job.error || "Stage execution failed",
      };
    }
    return {
      activity,
      activeError: job.error ?? "Stage execution failed",
      isDone: false,
    };
  }

  if (job.state === "PAUSED_BUDGET") {
    return {
      activity,
      activeError: job.error ?? "Monthly budget cap reached",
      isDone: false,
    };
  }

  if (["SCRIPT_REVIEW", "KEYFRAME_REVIEW", "FINAL_REVIEW", "CLIP_REVIEW"].includes(job.state)) {
    const gateRole = STAGE_TO_ROLE[job.state];
    if (gateRole) {
      activity[gateRole] = {
        status: "waiting",
        progress: 100,
        stage: job.state,
        message: "Waiting for human approval",
      };
    }
    return {
      activity,
      activeError: null,
      isDone: false,
    };
  }

  // Currently running stage (e.g. ANIMATING, SCRIPTING, etc.)
  const activeRole = STAGE_TO_ROLE[job.state];
  if (activeRole) {
    activity[activeRole] = {
      status: "working",
      progress: 50,
      stage: job.state,
      message: `${activeRole} running ${job.state}`,
    };
  }

  return {
    activity,
    activeError: job.error ?? null,
    isDone: false,
  };
}

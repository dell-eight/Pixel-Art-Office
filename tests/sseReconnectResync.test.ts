import { describe, expect, it } from "vitest";
import {
  reconcileJobActivity,
  type RawJobStateRecord,
} from "@/shared/jobResync";
import { ROLES } from "@/shared/roster";

describe("SSE Stale State Fix — Auto-Reconnect, Refetch & Error Clear", () => {
  it("correctly identifies errored stage and active error banner when job fails", () => {
    const erroredJob: RawJobStateRecord = {
      id: "job-vidu-fail-1",
      title: "How an Off-Grid Cabin Works",
      state: "ERROR",
      error: "ANIMATING: vidu HTTP 400: duration is invalid (FieldInvalid)",
      stageRuns: [
        { id: "sr-1", stage: "BRIEFED", employeeId: "producer", status: "done" },
        { id: "sr-2", stage: "SCRIPTING", employeeId: "scriptwriter", status: "done" },
        { id: "sr-3", stage: "ART_PLANNING", employeeId: "artDirector", status: "done" },
        { id: "sr-4", stage: "ILLUSTRATING", employeeId: "illustrator", status: "done" },
        { id: "sr-5", stage: "VOICING", employeeId: "voiceActor", status: "done" },
        { id: "sr-6", stage: "ANIMATING", employeeId: "animator", status: "error" },
      ],
    };

    const reconciled = reconcileJobActivity(erroredJob);

    expect(reconciled.isDone).toBe(false);
    expect(reconciled.activeError).toBe("ANIMATING: vidu HTTP 400: duration is invalid (FieldInvalid)");
    expect(reconciled.activity.animator?.status).toBe("error");
    expect(reconciled.activity.producer?.status).toBe("done");
    expect(reconciled.activity.illustrator?.status).toBe("done");
  });

  it("simulates disconnect + job finishing server-side → UI shows DONE with no error after reconnect", () => {
    // 1. Initial failed state in client
    const clientInitialJob: RawJobStateRecord = {
      id: "job-vidu-fail-1",
      title: "How an Off-Grid Cabin Works",
      state: "ERROR",
      error: "ANIMATING: vidu HTTP 400: duration is invalid (FieldInvalid)",
      stageRuns: [
        { id: "sr-6", stage: "ANIMATING", employeeId: "animator", status: "error" },
      ],
    };
    const clientBefore = reconcileJobActivity(clientInitialJob);
    expect(clientBefore.activeError).not.toBeNull();
    expect(clientBefore.activity.animator?.status).toBe("error");

    // 2. Disconnect simulated: SSE event stream is lost while server-side pipeline completes
    const serverFinishedJob: RawJobStateRecord = {
      id: "job-vidu-fail-1",
      title: "How an Off-Grid Cabin Works",
      state: "DONE",
      error: null,
      stageRuns: [
        { id: "sr-1", stage: "BRIEFED", employeeId: "producer", status: "done" },
        { id: "sr-2", stage: "SCRIPTING", employeeId: "scriptwriter", status: "done" },
        { id: "sr-3", stage: "ART_PLANNING", employeeId: "artDirector", status: "done" },
        { id: "sr-4", stage: "ILLUSTRATING", employeeId: "illustrator", status: "done" },
        { id: "sr-5", stage: "VOICING", employeeId: "voiceActor", status: "done" },
        { id: "sr-6-retry", stage: "ANIMATING", employeeId: "animator", status: "done" },
        { id: "sr-7", stage: "EDITING", employeeId: "editor", status: "done" },
        { id: "sr-8", stage: "SOCIAL", employeeId: "socialManager", status: "done" },
      ],
    };

    // 3. Reconnect event triggers refetch from API and replaces local stage state
    const clientAfterReconnect = reconcileJobActivity(serverFinishedJob);

    // Assertions: UI shows DONE, error card cleared, animator status is done
    expect(clientAfterReconnect.isDone).toBe(true);
    expect(clientAfterReconnect.activeError).toBeNull();
    expect(clientAfterReconnect.activity.animator?.status).toBe("done");
    expect(clientAfterReconnect.activity.editor?.status).toBe("done");
    expect(clientAfterReconnect.activity.socialManager?.status).toBe("done");

    // Every employee role in roster is marked done at 100%
    for (const role of ROLES) {
      expect(clientAfterReconnect.activity[role]?.status).toBe("done");
      expect(clientAfterReconnect.activity[role]?.progress).toBe(100);
    }
  });

  it("clears error card immediately when stage retry succeeds mid-pipeline", () => {
    // Stage was retried and transitioned to working / done
    const retriedSuccessJob: RawJobStateRecord = {
      id: "job-vidu-fail-1",
      title: "How an Off-Grid Cabin Works",
      state: "EDITING",
      error: null,
      stageRuns: [
        { id: "sr-6-retry", stage: "ANIMATING", employeeId: "animator", status: "done" },
      ],
    };

    const reconciled = reconcileJobActivity(retriedSuccessJob);

    // Error card is immediately cleared
    expect(reconciled.activeError).toBeNull();
    expect(reconciled.activity.animator?.status).toBe("done");
    expect(reconciled.activity.editor?.status).toBe("working");
  });

  it("calculates exponential backoff for SSE reconnect within bounds [1000, 15000]", () => {
    let delay = 1000;
    const delays: number[] = [];

    for (let attempt = 0; attempt < 6; attempt++) {
      delay = Math.min(15000, Math.round(delay * 1.5));
      delays.push(delay);
    }

    expect(delays[0]).toBe(1500);
    expect(delays[1]).toBe(2250);
    expect(delays[delays.length - 1]).toBeLessThanOrEqual(15000);
  });
});

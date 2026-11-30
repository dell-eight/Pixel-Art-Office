import { describe, expect, it } from "vitest";
import { GATES, JOB_STATES } from "../src/server/pipeline/types";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { STAGE_TO_ROLE } from "../src/shared/jobResync";
import { applyStudioEventToFloor, createInitialOfficeSceneState } from "../src/shared/officeState";

describe("Pocket Engineer states and gates", () => {
  it("adds ANATOMY and CLIP_REVIEW in pipeline order", () => {
    expect(GATES).toContain("CLIP_REVIEW");
    const order = (s: string) => JOB_STATES.indexOf(s as (typeof JOB_STATES)[number]);
    expect(order("SCRIPT_REVIEW")).toBeLessThan(order("ANATOMY"));
    expect(order("ANATOMY")).toBeLessThan(order("ART_PLANNING"));
    expect(order("ANIMATING")).toBeLessThan(order("CLIP_REVIEW"));
    expect(order("CLIP_REVIEW")).toBeLessThan(order("EDITING"));
  });

  it("maps the new states to their desks", () => {
    expect(STAGE_TO_ROLE.ANATOMY).toBe("artDirector");
    expect(STAGE_TO_ROLE.CLIP_REVIEW).toBe("animator");
  });

  it("the recorder records CLIP_REVIEW decisions independently of the other gates", async () => {
    const rec = new ConsoleRecorder(false);
    expect((await rec.getGateDecision("CLIP_REVIEW")).decision).toBe("waiting");
    rec.setGateDecision("CLIP_REVIEW", "request_changes", "shot 6 floats");
    expect((await rec.getGateDecision("CLIP_REVIEW")).decision).toBe("request_changes");
    expect((await rec.getLatestRevision("CLIP_REVIEW"))?.comment).toBe("shot 6 floats");
    expect((await rec.getGateDecision("KEYFRAME_REVIEW")).decision).toBe("waiting");
    rec.setGateDecision("CLIP_REVIEW", "approved");
    expect((await rec.getGateDecision("CLIP_REVIEW")).decision).toBe("approved");
  });

  it("the pixel floor lights the Gate 2 door for the clip gate (it has three doors)", () => {
    const scene = createInitialOfficeSceneState();
    applyStudioEventToFloor(scene, { type: "gate:waiting", gate: "CLIP_REVIEW", message: "Waiting for clips" });
    expect(scene.doors.KEYFRAME_REVIEW.waiting).toBe(true);
    expect(scene.doors.KEYFRAME_REVIEW.open).toBe(false);
    applyStudioEventToFloor(scene, { type: "gate:resolved", gate: "CLIP_REVIEW", message: "Approved" });
    expect(scene.doors.KEYFRAME_REVIEW.waiting).toBe(false);
    expect(scene.doors.KEYFRAME_REVIEW.open).toBe(true);
  });
});

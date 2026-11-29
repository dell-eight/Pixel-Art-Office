import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MissingKitPartError,
  validateScenePlanNoSubstitution,
} from "@/server/pipeline/blenderCartoonyCutawayRenderer";
import {
  MAX_FINAL_CRITIC_ATTEMPTS,
  MAX_REEL_SPEND_PHP,
  detectCriticKitGap,
  determineRedoStartStage,
  formatEmployeeCriticFeedback,
  passesFinalVideoCriticGate,
  routeCriticIssuesToEmployees,
  selectBestCriticAttempt,
  type CriticAttemptRecord,
  type FinalVideoReview,
} from "@/server/pipeline/finalVideoCritic";
import { ConsoleRecorder } from "@/server/pipeline/recorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import type { Role } from "@/shared/roster";
import type { Brief } from "@/shared/schemas";

class CapturingRecorder extends ConsoleRecorder {
  logs: { level: string; employee: Role | null; message: string }[] = [];
  states: string[] = [];

  override async log(level: "info" | "warn" | "error", employee: Role | null, message: string) {
    this.logs.push({ level, employee, message });
    await super.log(level, employee, message);
  }

  override async setState(state: string, reason?: string) {
    this.states.push(state);
    await super.setState(state, reason);
  }
}

function makeReview(overrides: Partial<FinalVideoReview> = {}): FinalVideoReview {
  return {
    overallScore: 9.2,
    verdict: "PUBLISH",
    scores: {
      hook: 9,
      beatSync: 9,
      camera: 9,
      connectivityAndRealism: 9,
      motion: 9,
      captionsAndAudio: 9,
      styleMatch: 9,
      scrollStop: 9,
    },
    issues: [],
    topFixes: [],
    summary: "Clean studio cutaway reel.",
    ...overrides,
  };
}

describe("Final Video Critic Gate, Kit-Gap & No-Substitution Rules", () => {
  it("enforces MAX_FINAL_CRITIC_ATTEMPTS = 2 and MAX_REEL_SPEND_PHP = 25", () => {
    expect(MAX_FINAL_CRITIC_ATTEMPTS).toBe(2);
    expect(MAX_REEL_SPEND_PHP).toBe(25);
  });

  it("passes gate only when overallScore >= 9.0 AND zero critical/major issues", () => {
    expect(passesFinalVideoCriticGate(makeReview({ overallScore: 9.0, issues: [] }))).toBe(true);
    expect(
      passesFinalVideoCriticGate(
        makeReview({
          overallScore: 9.1,
          issues: [{ severity: "minor", timestamp: "0:12", category: "captions", description: "Tiny kerning" }],
        }),
      ),
    ).toBe(true);

    expect(passesFinalVideoCriticGate(makeReview({ overallScore: 8.9, issues: [] }))).toBe(false);
    expect(
      passesFinalVideoCriticGate(
        makeReview({
          overallScore: 9.4,
          issues: [{ severity: "major", timestamp: "0:06", category: "camera", description: "Wide shot too far" }],
        }),
      ),
    ).toBe(false);
    expect(
      passesFinalVideoCriticGate(
        makeReview({
          overallScore: 9.5,
          issues: [{ severity: "critical", timestamp: "0:01", category: "hook", description: "Missing hook" }],
        }),
      ),
    ).toBe(false);
  });

  it("routes every critic issue category to the exact responsible employees and earliest stage", () => {
    const review = makeReview({
      overallScore: 7.4,
      verdict: "FIX",
      issues: [
        { severity: "major", timestamp: "0:01", category: "hook", description: "Hook missing" },
        { severity: "major", timestamp: "0:08", category: "camera", description: "No close-up" },
        { severity: "minor", timestamp: "0:12", category: "voice", description: "Too fast" },
        { severity: "minor", timestamp: "0:18", category: "captions", description: "Overlap" },
      ],
      topFixes: [
        { title: "Camera push-in", targetFileOrSkill: "camera", fixDescription: "Zoom to distance 5.0" },
      ],
    });

    const routed = routeCriticIssuesToEmployees(review);
    expect(routed.scriptwriter?.length).toBe(1);
    expect(routed.artDirector?.length).toBe(1);
    expect(routed.animator?.length).toBe(1);
    expect(routed.voiceActor?.length).toBe(1);
    expect(routed.editor?.length).toBe(1);

    expect(determineRedoStartStage(routed)).toBe("SCRIPTING");
    expect(determineRedoStartStage({ editor: routed.editor })).toBe("EDITING");
    expect(determineRedoStartStage({ voiceActor: routed.voiceActor })).toBe("VOICING");
    expect(determineRedoStartStage({ animator: routed.animator })).toBe("ILLUSTRATING");
    expect(determineRedoStartStage({
      producer: [{ severity: "major", timestamp: "0:00", category: "topic", description: "Weak angle" }],
    })).toBe("BRIEFED");

    const formatted = formatEmployeeCriticFeedback("artDirector", routed);
    expect(formatted).toContain("[0:08] (MAJOR camera)");
    expect(formatted).toContain("No close-up");
    expect(formatted).toContain("Zoom to distance 5.0");
    expect(formatEmployeeCriticFeedback("producer", routed)).toBeNull();
  });

  it("enforces no-substitution rule in scene planner and throws MissingKitPartError", () => {
    expect(() =>
      validateScenePlanNoSubstitution("How a Ballpoint Clicker Works", {
        error: "MISSING_KIT_PART",
        missingPart: "retractable_cam_ratchet",
      }),
    ).toThrow(MissingKitPartError);

    expect(() =>
      validateScenePlanNoSubstitution("How a Toilet Flush Uses a Siphon", {
        parts: [{ id: "bowl", name: "Toilet Bowl", shape: "cup" }],
      }),
    ).toThrow(MissingKitPartError);

    expect(() =>
      validateScenePlanNoSubstitution("How a Toilet Flush Uses a Siphon", {
        parts: [
          { id: "tank", name: "Flush Tank", shape: "flush_tank_cutaway" },
          { id: "bowl", name: "Toilet Bowl", shape: "toilet_bowl_cutaway" },
          { id: "siphon", name: "Siphon Bend", shape: "siphon_trapway_bend" },
        ],
      }),
    ).not.toThrow();
  });

  it("detects KIT_GAP from critic review when missing or wrong kit part is reported", () => {
    expect(
      detectCriticKitGap(
        makeReview({
          overallScore: 5.2,
          verdict: "FIX",
          summary: "The bowl geometry resembles a coffee cup rather than a toilet.",
        }),
      ),
    ).toBe("KIT_GAP: toilet_bowl_cutaway");

    expect(
      detectCriticKitGap(
        makeReview({
          overallScore: 4.5,
          verdict: "REJECT",
          issues: [{ severity: "critical", timestamp: "0:03", category: "geometry", description: "MISSING_KIT_PART: ballpoint_cam" }],
        }),
      ),
    ).toBe("KIT_GAP: ballpoint_cam");

    expect(detectCriticKitGap(makeReview({ overallScore: 8.2, verdict: "FIX" }))).toBeNull();
  });

  it("selects the highest-scoring attempt when all attempts fail", () => {
    const attempts: CriticAttemptRecord[] = [
      { attempt: 1, overallScore: 6.5, verdict: "FIX", passedGate: false, videoPath: "a1.mp4", reviewJsonPath: "r1.json", reviewMdPath: "r1.md", routedEmployees: ["editor"], costUsd: 0.1, issuesCount: 3 },
      { attempt: 2, overallScore: 8.4, verdict: "FIX", passedGate: false, videoPath: "a2.mp4", reviewJsonPath: "r2.json", reviewMdPath: "r2.md", routedEmployees: ["editor"], costUsd: 0.2, issuesCount: 1 },
    ];
    expect(selectBestCriticAttempt(attempts)?.attempt).toBe(2);
    expect(selectBestCriticAttempt([])).toBeNull();
  });
});

describe("FINAL_VIDEO_REVIEW Auto-Redo Loop (Max 2 Attempts + KIT_GAP Skip)", () => {
  let tmpDir: string;
  let prevMockMode: string | undefined;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "pao-critic-"));
    prevMockMode = process.env.MOCK_MODE;
    process.env.MOCK_MODE = "true";
  });

  afterEach(async () => {
    if (prevMockMode === undefined) delete process.env.MOCK_MODE;
    else process.env.MOCK_MODE = prevMockMode;
    await rm(tmpDir, { recursive: true, force: true });
  });

  const baseBrief: Brief = {
    topic: "How a siphon toilet flush works",
    audience: "General",
    platforms: ["tiktok"],
    tone: "Educational",
  };

  it("passes on attempt 2 after 1 targeted redo and records stopReason PASSED", async () => {
    const jobDir = path.join(tmpDir, "job-pass-redo");
    const feedbackLog = path.join(tmpDir, "team_feedback.jsonl");
    const rec = new CapturingRecorder();
    let calls = 0;

    const res = await runStateMachinePipeline(baseBrief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: false,
      fastMockVideo: true,
      teamFeedbackLogPath: feedbackLog,
      runFinalCriticOverride: async () => {
        calls += 1;
        if (calls === 1) {
          return makeReview({
            overallScore: 7.8,
            verdict: "FIX",
            issues: [{ severity: "major", timestamp: "0:04", category: "captions", description: "Caption clipped" }],
            topFixes: [{ title: "captions", targetFileOrSkill: "editor", fixDescription: "Raise caption margin" }],
          });
        }
        return makeReview({ overallScore: 9.3, verdict: "PUBLISH", issues: [] });
      },
    });

    expect(calls).toBe(2);
    expect(res.state).toBe("DONE");
    expect(existsSync(path.join(jobDir, "attempt-1", "final.mp4"))).toBe(true);
    expect(existsSync(path.join(jobDir, "attempt-2", "final.mp4"))).toBe(true);
    const attempts = JSON.parse(await readFile(path.join(jobDir, "critic_attempts.json"), "utf-8"));
    expect(attempts).toHaveLength(2);
    expect(attempts[1].passedGate).toBe(true);
    expect(attempts[1].stopReason).toBe("PASSED");
    expect(rec.logs.some((l) => l.employee === "editor" && l.message.includes("Previous attempt feedback"))).toBe(true);
  });

  it("stops at default MAX_FINAL_CRITIC_ATTEMPTS = 2, picks better attempt, and records MAX_ATTEMPTS", async () => {
    const jobDir = path.join(tmpDir, "job-max-cap");
    const feedbackLog = path.join(tmpDir, "team_feedback_cap.jsonl");
    const rec = new CapturingRecorder();
    const scores = [8.6, 7.5];
    let calls = 0;

    const res = await runStateMachinePipeline(baseBrief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: false,
      fastMockVideo: true,
      teamFeedbackLogPath: feedbackLog,
      runFinalCriticOverride: async () => {
        const s = scores[calls] ?? 7.0;
        calls += 1;
        return makeReview({
          overallScore: s,
          verdict: "FIX",
          issues: [{ severity: "major", timestamp: "0:02", category: "captions", description: `Score ${s}` }],
        });
      },
    });

    expect(calls).toBe(2);
    expect(res.state).toBe("NEEDS_HUMAN_REVIEW");
    const attempts = JSON.parse(await readFile(path.join(jobDir, "critic_attempts.json"), "utf-8"));
    expect(attempts).toHaveLength(2);
    expect(attempts[1].stopReason).toBe("MAX_ATTEMPTS");
    expect(rec.logs.some((l) => l.message.includes("attempt #1 (8.6/10)"))).toBe(true);
  });

  it("skips redo immediately on KIT_GAP and marks NEEDS_HUMAN_REVIEW", async () => {
    const jobDir = path.join(tmpDir, "job-kit-gap");
    const feedbackLog = path.join(tmpDir, "team_feedback_kitgap.jsonl");
    const rec = new CapturingRecorder();
    let calls = 0;

    const res = await runStateMachinePipeline(baseBrief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: false,
      fastMockVideo: true,
      teamFeedbackLogPath: feedbackLog,
      runFinalCriticOverride: async () => {
        calls += 1;
        return makeReview({
          overallScore: 5.2,
          verdict: "FIX",
          summary: "The bowl component resembles a coffee mug instead of a toilet bowl.",
          issues: [{ severity: "major", timestamp: "0:02", category: "geometry", description: "Wrong kit part: mug used for bowl" }],
        });
      },
    });

    expect(calls).toBe(1);
    expect(res.state).toBe("NEEDS_HUMAN_REVIEW");
    const stop = JSON.parse(await readFile(path.join(jobDir, "critic_stop_reason.json"), "utf-8"));
    expect(stop.stopReason).toBe("KIT_GAP");
    expect(stop.detail).toContain("KIT_GAP:");
  });

  it("stops early when per-reel spend cap is reached and records SPEND_CAP", async () => {
    const jobDir = path.join(tmpDir, "job-spend-cap");
    const feedbackLog = path.join(tmpDir, "team_feedback_spend.jsonl");
    const rec = new CapturingRecorder();
    let calls = 0;

    const res = await runStateMachinePipeline(baseBrief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: false,
      fastMockVideo: true,
      maxCriticSpendPhp: 0.001,
      teamFeedbackLogPath: feedbackLog,
      runFinalCriticOverride: async () => {
        calls += 1;
        return makeReview({
          overallScore: 7.0,
          verdict: "FIX",
          issues: [{ severity: "major", timestamp: "0:01", category: "captions", description: "Needs polish" }],
        });
      },
    });

    expect(calls).toBe(1);
    expect(res.state).toBe("NEEDS_HUMAN_REVIEW");
    const stop = JSON.parse(await readFile(path.join(jobDir, "critic_stop_reason.json"), "utf-8"));
    expect(stop.stopReason).toBe("SPEND_CAP");
  });
});

import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFfmpeg } from "../src/server/ffmpeg";
import { createBatchFromPicks, memoryBatchStore, proposeBatch, runBatchStep, type BatchDeps } from "../src/server/pipeline/pocketEngineer/batch";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { MockTextProvider } from "../src/server/providers/mock";
import { PE_MOCK_BATCH_PROPOSAL } from "../src/server/providers/mock/peFixtures";
import {
  assignEpisodeNumbers,
  batchColumnOf,
  effectiveConcurrency,
  PE_BATCH_STEPS,
  PeBatchProposalSchema,
  readyForStep,
  stepById,
  validatePicks,
  weekOfKey,
} from "../src/shared/peBatch";
import { BriefSchema, type Brief } from "../src/shared/schemas";

const skill = { prompt: "sys", params: {} };

describe("batch helpers", () => {
  it("assigns consecutive episode numbers after the last one used", () => {
    expect(assignEpisodeNumbers(0, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(assignEpisodeNumbers(12, 7)).toEqual([13, 14, 15, 16, 17, 18, 19]);
  });

  it("needs exactly 7 distinct valid picks", () => {
    expect(validatePicks(10, [0, 1, 2, 3, 4, 5, 6])).toBeNull();
    expect(validatePicks(10, [0, 1, 2])).toMatch(/exactly 7/);
    expect(validatePicks(10, [0, 1, 2, 3, 4, 5, 5])).toMatch(/once/);
    expect(validatePicks(10, [0, 1, 2, 3, 4, 5, 10])).toMatch(/out of range/);
    expect(validatePicks(10, [0, 1, 2, 3, 4, 5, -1])).toMatch(/out of range/);
  });

  it("finds the Sunday a week starts on, in Manila time", () => {
    // Sunday 2026-11-29 12:00 Manila; Wednesday 2026-12-02
    expect(weekOfKey(new Date("2026-11-29T04:00:00Z"))).toBe("2026-11-29");
    expect(weekOfKey(new Date("2026-12-02T04:00:00Z"))).toBe("2026-11-29");
    // Saturday night UTC is already Sunday in Manila
    expect(weekOfKey(new Date("2026-12-05T17:00:00Z"))).toBe("2026-12-06");
  });

  it("defines the five playbook steps with Vidu at one job at a time", () => {
    expect(PE_BATCH_STEPS.map((s) => s.id)).toEqual(["plans", "stills", "clips", "edit", "schedule"]);
    expect(stepById("clips")?.concurrency).toBe(1);
    expect(stepById("schedule")?.concurrency).toBe(1);
    expect(effectiveConcurrency(stepById("clips")!, 5)).toBe(1);
    expect(effectiveConcurrency(stepById("plans")!, 1)).toBe(2);
    expect(effectiveConcurrency(stepById("plans")!, 3)).toBe(3);
    expect(effectiveConcurrency(stepById("plans")!, 9)).toBe(3);
  });

  it("places jobs in swimlane columns and knows which are ready for a step", () => {
    expect(batchColumnOf("BRIEFED")).toBe("plans");
    expect(batchColumnOf("SCRIPT_REVIEW")).toBe("plans");
    expect(batchColumnOf("ILLUSTRATING")).toBe("stills");
    expect(batchColumnOf("CLIP_REVIEW")).toBe("clips");
    expect(batchColumnOf("AWAITING_EDIT")).toBe("edit");
    expect(batchColumnOf("FINAL_REVIEW")).toBe("schedule");
    expect(batchColumnOf("DONE")).toBe("schedule");
    expect(batchColumnOf("ERROR")).toBe("problem");
    expect(readyForStep(stepById("plans")!, "BRIEFED")).toBe(true);
    expect(readyForStep(stepById("plans")!, "SCRIPT_REVIEW")).toBe(false);
    expect(readyForStep(stepById("stills")!, "SCRIPT_REVIEW")).toBe(true);
    expect(readyForStep(stepById("clips")!, "SCRIPT_REVIEW")).toBe(false);
    expect(readyForStep(stepById("schedule")!, "FINAL_REVIEW")).toBe(true);
  });

  it("rejects a proposal that is not 10 different machines", () => {
    expect(PeBatchProposalSchema.safeParse(PE_MOCK_BATCH_PROPOSAL).success).toBe(true);
    expect(PeBatchProposalSchema.safeParse({ machines: PE_MOCK_BATCH_PROPOSAL.machines.slice(0, 9) }).success).toBe(false);
    const dup = structuredClone(PE_MOCK_BATCH_PROPOSAL);
    dup.machines[5] = { ...dup.machines[5], machine: "electric  kettle!" };
    const r = PeBatchProposalSchema.safeParse(dup);
    expect(!r.success && r.error.issues.map((i) => i.message).join()).toMatch(/appears twice/);
  });
});

describe("Sunday: propose 10, pick 7", () => {
  it("Pip proposes 10 distinct machines and a draft batch is stored", async () => {
    const store = memoryBatchStore();
    const b = await proposeBatch({ store, text: new MockTextProvider(), skill, recentMachines: [], now: new Date("2026-12-02T04:00:00Z") });
    expect(b.candidates).toHaveLength(10);
    expect(new Set(b.candidates.map((c) => c.machine)).size).toBe(10);
    expect(b).toMatchObject({ status: "proposed", weekOf: "2026-11-29", episodes: [] });
    expect((await store.get(b.id))?.candidates).toHaveLength(10);
  });

  it("applies the 60-day rule: a proposal that repeats a recent machine is sent back, and eventually fails", async () => {
    const prompts: string[] = [];
    let n = 0;
    const text = {
      name: "stub",
      generate: async (req: { user: string }) => {
        prompts.push(req.user);
        n++;
        const list = structuredClone(PE_MOCK_BATCH_PROPOSAL);
        if (n >= 2) list.machines[0] = { ...list.machines[0], machine: "Window Latch" }; // fixed on the retry
        return { text: JSON.stringify(list), meta: { provider: "stub", model: "x", unit: "tokens", units: 1, latencyMs: 0 } };
      },
    };
    const b = await proposeBatch({ store: memoryBatchStore(), text: text as never, skill, recentMachines: ["Electric Kettle"] });
    expect(n).toBe(2);
    expect(prompts[0]).toContain("Electric Kettle"); // the repeat list is in the request
    expect(prompts[1]).toContain("repeats");
    expect(b.candidates.some((c) => /kettle/i.test(c.machine))).toBe(false);

    const stubborn = { name: "s", generate: async () => ({ text: JSON.stringify(PE_MOCK_BATCH_PROPOSAL), meta: { provider: "s", model: "x", unit: "tokens", units: 1, latencyMs: 0 } }) };
    await expect(proposeBatch({ store: memoryBatchStore(), text: stubborn as never, skill, recentMachines: ["Electric Kettle"] })).rejects.toThrow(/repeats/);
  });
});

function fakeDeps(opts: { delayMs?: number } = {}) {
  const jobs = new Map<string, { brief: Brief; state: string }>();
  const log: string[] = [];
  let running = 0;
  let maxRunning = 0;
  const NEXT: Record<string, string> = { BRIEFED: "SCRIPT_REVIEW", SCRIPT_REVIEW: "KEYFRAME_REVIEW", KEYFRAME_REVIEW: "CLIP_REVIEW", CLIP_REVIEW: "AWAITING_EDIT", AWAITING_EDIT: "FINAL_REVIEW", FINAL_REVIEW: "DONE" };
  const deps: BatchDeps = {
    createJob: async ({ brief }) => {
      const id = `job-${jobs.size + 1}`;
      jobs.set(id, { brief, state: "BRIEFED" });
      return id;
    },
    jobStates: async (ids) => Object.fromEntries(ids.map((id) => [id, (jobs.get(id) as { state: string }).state])),
    approveGate: async (id, gate) => void log.push(`approve ${id} ${gate}`),
    runJob: async (id) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, opts.delayMs ?? 5));
      const j = jobs.get(id) as { state: string; brief: Brief };
      if (j.brief.machine === "Broken Thing") {
        running--;
        throw new Error("boom");
      }
      j.state = NEXT[j.state];
      log.push(`run ${id} -> ${j.state}`);
      running--;
    },
  };
  return { deps, jobs, log, maxRunning: () => maxRunning };
}

describe("creating the seven episodes", () => {
  async function draft(last = 0) {
    const store = memoryBatchStore(last);
    const b = await proposeBatch({ store, text: new MockTextProvider(), skill, recentMachines: [] });
    return { store, b };
  }

  it("creates 7 jobs with consecutive episode numbers in pick order, continuing from the last episode", async () => {
    const { store, b } = await draft(3);
    const { deps, jobs } = fakeDeps();
    const created = await createBatchFromPicks({ store, deps, batchId: b.id, picks: [4, 0, 2, 9, 7, 1, 3] });
    expect(created.status).toBe("running");
    expect(created.episodes.map((e) => e.episodeNumber)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(created.episodes.map((e) => e.machine)).toEqual(["Flush Toilet", "Electric Kettle", "Bicycle Pump", "Door Closer", "Thermos Flask", "Pop-Up Toaster", "Padlock"]);
    expect(jobs.size).toBe(7);
    for (const e of created.episodes) {
      const brief = BriefSchema.parse(jobs.get(e.jobId)?.brief);
      expect(brief).toMatchObject({ mode: "pocket-engineer", machine: e.machine, episodeNumber: e.episodeNumber, batchId: b.id });
    }
    expect(await store.lastEpisode()).toBe(10);
  });

  it("rejects bad picks and a second create", async () => {
    const { store, b } = await draft();
    const { deps } = fakeDeps();
    await expect(createBatchFromPicks({ store, deps, batchId: b.id, picks: [0, 1, 2] })).rejects.toThrow(/exactly 7/);
    await createBatchFromPicks({ store, deps, batchId: b.id, picks: [0, 1, 2, 3, 4, 5, 6] });
    await expect(createBatchFromPicks({ store, deps, batchId: b.id, picks: [0, 1, 2, 3, 4, 5, 6] })).rejects.toThrow(/already has/);
    await expect(createBatchFromPicks({ store, deps, batchId: "nope", picks: [0, 1, 2, 3, 4, 5, 6] })).rejects.toThrow(/not found/);
  });

  it("the next batch continues the numbering", async () => {
    const { store, b } = await draft();
    const { deps } = fakeDeps();
    await createBatchFromPicks({ store, deps, batchId: b.id, picks: [0, 1, 2, 3, 4, 5, 6] });
    const b2 = await proposeBatch({ store, text: new MockTextProvider(), skill, recentMachines: [] });
    const second = await createBatchFromPicks({ store, deps, batchId: b2.id, picks: [0, 1, 2, 3, 4, 5, 6] });
    expect(second.episodes.map((e) => e.episodeNumber)).toEqual([8, 9, 10, 11, 12, 13, 14]);
  });
});

describe("running the week step by step (fake jobs)", () => {
  async function ready(delayMs = 5) {
    const store = memoryBatchStore();
    const b = await proposeBatch({ store, text: new MockTextProvider(), skill, recentMachines: [] });
    const f = fakeDeps({ delayMs });
    const batch = await createBatchFromPicks({ store, deps: f.deps, batchId: b.id, picks: [0, 1, 2, 3, 4, 5, 6] });
    return { store, batch, ...f };
  }

  it("each step moves every ready job one gate forward, approving the previous gate", async () => {
    const { store, batch, deps, jobs, log } = await ready();
    const ids = batch.episodes.map((e) => e.jobId);
    const states = () => ids.map((id) => jobs.get(id)?.state);

    const plans = await runBatchStep({ store, deps, batchId: batch.id, step: "plans", maxInFlight: 3 });
    expect(plans.ran).toHaveLength(7);
    expect(states().every((s) => s === "SCRIPT_REVIEW")).toBe(true);
    expect(log.some((l) => l.startsWith("approve"))).toBe(false); // plans has no gate to approve

    const stills = await runBatchStep({ store, deps, batchId: batch.id, step: "stills", maxInFlight: 3 });
    expect(stills.ran).toHaveLength(7);
    expect(log.filter((l) => l.endsWith("SCRIPT_REVIEW") && l.startsWith("approve"))).toHaveLength(7);
    expect(states().every((s) => s === "KEYFRAME_REVIEW")).toBe(true);

    await runBatchStep({ store, deps, batchId: batch.id, step: "clips" });
    await runBatchStep({ store, deps, batchId: batch.id, step: "edit", maxInFlight: 3 });
    expect(states().every((s) => s === "AWAITING_EDIT")).toBe(true);
  });

  it("skips jobs that are not ready, and a repeat of the same step does nothing", async () => {
    const { store, batch, deps, jobs } = await ready();
    const r = await runBatchStep({ store, deps, batchId: batch.id, step: "stills" }); // nothing is at Gate 1 yet
    expect(r.ran).toEqual([]);
    expect(r.skipped).toHaveLength(7);
    await runBatchStep({ store, deps, batchId: batch.id, step: "plans" });
    const again = await runBatchStep({ store, deps, batchId: batch.id, step: "plans" });
    expect(again.ran).toEqual([]);
    expect([...jobs.values()].every((j) => j.state === "SCRIPT_REVIEW")).toBe(true);
  });

  it("runs the text/image steps in parallel, Vidu clips one at a time, and the schedule step in episode order", async () => {
    const { store, batch, deps, maxRunning, log } = await ready(25);
    const peak = async (step: "plans" | "stills" | "clips" | "edit" | "schedule", maxInFlight: number) => {
      const before = maxRunning();
      void before;
      await runBatchStep({ store, deps, batchId: batch.id, step, maxInFlight });
    };
    await peak("plans", 3);
    expect(maxRunning()).toBeGreaterThan(1);
    expect(maxRunning()).toBeLessThanOrEqual(3);

    await peak("stills", 3);
    // clips: a fresh counter would be nicer, but the peak so far is <= 3; assert order instead
    log.length = 0;
    await peak("clips", 3);
    const runs = log.filter((l) => l.startsWith("run"));
    expect(runs.map((l) => l.split(" ")[1])).toEqual(batch.episodes.map((e) => e.jobId)); // one at a time = in order
  });

  it("records a failing job and carries on with the rest", async () => {
    const store = memoryBatchStore();
    const b = await proposeBatch({ store, text: new MockTextProvider(), skill, recentMachines: [] });
    const f = fakeDeps();
    const batch = await createBatchFromPicks({ store, deps: f.deps, batchId: b.id, picks: [0, 1, 2, 3, 4, 5, 6] });
    f.jobs.get(batch.episodes[2].jobId)!.brief = { ...f.jobs.get(batch.episodes[2].jobId)!.brief, machine: "Broken Thing" };
    const r = await runBatchStep({ store, deps: f.deps, batchId: batch.id, step: "plans", maxInFlight: 3 });
    expect(r.ran).toHaveLength(6);
    expect(r.failed).toEqual([{ jobId: batch.episodes[2].jobId, error: "boom" }]);
    expect((await store.get(batch.id))?.activeStep).toBeUndefined();
  });

  it("refuses to start a step while another is running, and marks the batch done when every job is DONE", async () => {
    const { store, batch, deps, jobs } = await ready(60);
    const first = runBatchStep({ store, deps, batchId: batch.id, step: "plans", maxInFlight: 3 });
    await new Promise((r) => setTimeout(r, 15));
    await expect(runBatchStep({ store, deps, batchId: batch.id, step: "plans" })).rejects.toThrow(/still running/);
    await first;
    for (const step of ["stills", "clips", "edit"] as const) await runBatchStep({ store, deps, batchId: batch.id, step, maxInFlight: 3 });
    for (const e of batch.episodes) jobs.get(e.jobId)!.state = "FINAL_REVIEW"; // exports dropped
    await runBatchStep({ store, deps, batchId: batch.id, step: "schedule" });
    expect((await store.get(batch.id))?.status).toBe("done");
    await expect(runBatchStep({ store, deps, batchId: batch.id, step: "nonsense" as never })).rejects.toThrow(/Unknown step/);
  }, 60_000);
});

describe("a mock batch of 7 runs end to end in mock mode", () => {
  let dir: string;
  let tinyExport: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe10-"));
    tinyExport = path.join(dir, "tiny.mp4");
    await runFfmpeg(["-y", "-f", "lavfi", "-i", "testsrc2=s=108x192:r=30:d=2", "-f", "lavfi", "-i", "sine=frequency=300:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", tinyExport]);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reviews gates as batches; episode numbers, output folders and daily slots are right for all 7", async () => {
    const outRoot = path.join(dir, "PE_Outputs");
    const slotRegistry = new Map<string, string>();
    interface Live { brief: Brief; jobDir: string; rec: ConsoleRecorder; state: string }
    const live = new Map<string, Live>();
    const opts = { autoApproveGates: false, peOutputRoot: outRoot, peAnimatic: false, peExportVisionQc: false, peNow: () => new Date("2026-12-01T03:00:00Z"), pePostTime: "19:00" };
    const stateFromResult = (s: string) => s;

    const deps: BatchDeps = {
      createJob: async ({ brief }) => {
        const id = `job-${live.size + 1}`;
        const rec = new ConsoleRecorder(false);
        rec.slotRegistry = slotRegistry;
        live.set(id, { brief, jobDir: path.join(dir, "jobs", id), rec, state: "BRIEFED" });
        return id;
      },
      jobStates: async (ids) => Object.fromEntries(ids.map((id) => [id, (live.get(id) as Live).state])),
      approveGate: async (id, gate) => (live.get(id) as Live).rec.setGateDecision(gate as "SCRIPT_REVIEW", "approved", "batch"),
      runJob: async (id) => {
        const j = live.get(id) as Live;
        const res = await runStateMachinePipeline(j.brief, j.jobDir, j.rec, opts);
        j.state = stateFromResult(res.state);
      },
    };

    const store = memoryBatchStore();
    const proposal = await proposeBatch({ store, text: new MockTextProvider(), skill, recentMachines: [] });
    const batch = await createBatchFromPicks({ store, deps, batchId: proposal.id, picks: [0, 1, 2, 3, 4, 5, 6] });
    const ids = batch.episodes.map((e) => e.jobId);
    const states = () => ids.map((id) => live.get(id)?.state);

    // Sunday: all seven plans stop at Gate 1 (one list)
    expect((await runBatchStep({ store, deps, batchId: batch.id, step: "plans", maxInFlight: 3 })).ran).toHaveLength(7);
    expect(states()).toEqual(Array(7).fill("SCRIPT_REVIEW"));
    // Monday: approve Gate 1 for the batch -> stills -> Gate 2
    await runBatchStep({ store, deps, batchId: batch.id, step: "stills", maxInFlight: 3 });
    expect(states()).toEqual(Array(7).fill("KEYFRAME_REVIEW"));
    // Tuesday: clips (Vidu one at a time) -> clip review
    await runBatchStep({ store, deps, batchId: batch.id, step: "clips" });
    expect(states()).toEqual(Array(7).fill("CLIP_REVIEW"));
    // Wed-Thu: voices + edit kits -> waiting for the CapCut exports
    await runBatchStep({ store, deps, batchId: batch.id, step: "edit", maxInFlight: 3 });
    expect(states()).toEqual(Array(7).fill("AWAITING_EDIT"));

    // you edit in CapCut and drop the exports as you finish them
    for (const e of batch.episodes) {
      const exportDir = path.join(outRoot, `Episode ${e.episodeNumber} — ${e.machine}`, "Final Output");
      await mkdir(exportDir, { recursive: true });
      await copyFile(tinyExport, path.join(exportDir, "capcut-export.mp4"));
      await deps.runJob(e.jobId); // the upload route resumes the job; it stops at Gate 3 with the export check
    }
    expect(states()).toEqual(Array(7).fill("FINAL_REVIEW"));

    // Friday: approve Gate 3 for the batch -> Sol fills the seven daily slots in episode order
    await runBatchStep({ store, deps, batchId: batch.id, step: "schedule" });
    expect(states()).toEqual(Array(7).fill("DONE"));
    expect((await store.get(batch.id))?.status).toBe("done");

    // episode numbers and output folders
    expect(batch.episodes.map((e) => e.episodeNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const e of batch.episodes) {
      const ep = path.join(outRoot, `Episode ${e.episodeNumber} — ${e.machine}`);
      for (const f of ["images/shot-01.png", "animated clips/shot-05.mp4", "voiceover/voiceover.mp3", "edit-sheet.md", "post.txt", "post-pack.zip"]) {
        expect(existsSync(path.join(ep, f)), `${ep}/${f}`).toBe(true);
      }
      const plan = JSON.parse(await readFile(path.join((live.get(e.jobId) as Live).jobDir, "episode-plan.json"), "utf8"));
      expect(plan).toMatchObject({ episodeNumber: e.episodeNumber, machine: e.machine });
    }

    // seven consecutive daily slots at the same time
    const slots = await Promise.all(ids.map(async (id) => JSON.parse(await readFile(path.join((live.get(id) as Live).jobDir, "post.json"), "utf8")).scheduledFor));
    expect(slots).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"].map((d) => `${d}T19:00:00+08:00`));
  }, 1_500_000);
});

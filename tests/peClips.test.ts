import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyArtPlan, PeArtPlanSchema } from "../src/server/pipeline/pocketEngineer/artPlan";
import { runFfmpeg } from "../src/server/ffmpeg";
import { generatePeClips, loadClipsManifest, makeClipStrip, quoteClips, rerollPeClip, reviewPeClip, type ClipReviewInput, type PeClipReview, type PeClipsDeps } from "../src/server/pipeline/pocketEngineer/clips";
import { generatePeStills, peMirrorDirs, type PeStillsDeps, type PeStillsManifest } from "../src/server/pipeline/pocketEngineer/stills";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { MockImageProvider, MockTextProvider, MockVideoProvider } from "../src/server/providers/mock";
import { PE_MOCK_ART, PE_MOCK_PLAN, PE_MOCK_SHEET } from "../src/server/providers/mock/peFixtures";
import type { VideoRequest } from "../src/server/providers/types";
import {
  PE_VIDU_CREDITS_PER_CLIP,
  peClipFileName,
  peHardCutNote,
  peReverseNote,
  peStricterClipSuffix,
} from "../src/shared/pocketEngineer";

const plan = applyArtPlan(PE_MOCK_PLAN, PE_MOCK_SHEET, PeArtPlanSchema.parse(structuredClone(PE_MOCK_ART))).plan;
/** The mock plan plus one reversed shot (shot 4 reverses shot 2's clip). */
const planWithReverse = structuredClone(plan);
planWithReverse.shots[3] = { ...planWithReverse.shots[3], kind: "reverse", images: ["shot-02"] };

class SpyVideo extends MockVideoProvider {
  submits: { shot: string; prompt: string; resolution?: string }[] = [];
  async submit(req: VideoRequest) {
    this.submits.push({ shot: path.basename(req.outPath, ".mp4"), prompt: req.prompt, resolution: req.resolution });
    return super.submit(req);
  }
}

const pass: PeClipReview = { passed: true, issues: [], vision: "skipped" };
const fail: PeClipReview = { passed: false, issues: ["parts fall or float"], vision: "done" };

describe("clip helpers", () => {
  it("quotes credits and names the playbook notes", () => {
    const q = quoteClips(plan, "720p");
    expect(q).toMatchObject({ clips: 4, credits720p: 4 * PE_VIDU_CREDITS_PER_CLIP, verified: true });
    expect(quoteClips(plan, "1080p").verified).toBe(false);
    expect(peStricterClipSuffix("bimetal disc")).toBe(" Only the bimetal disc moves; everything else is completely still; nothing falls, floats or appears; camera locked, no zoom, no pan.");
    expect(peHardCutNote(3)).toBe("hold shot-03-start, hard cut to shot-03-end with a 10% zoom bounce, click SFX on the cut");
    expect(peReverseNote("shot-02")).toBe("reverse shot-02 clip in CapCut");
    expect(peClipFileName(3)).toBe("shot-03.mp4");
  });
});

describe("generating and reviewing hero clips", () => {
  let dir: string;
  let stills: PeStillsManifest;
  const jobDir = () => path.join(dir, "job");
  const mkDeps = (over: Partial<PeClipsDeps> = {}): { deps: PeClipsDeps; video: SpyVideo } => {
    const video = new SpyVideo();
    return {
      video,
      deps: {
        provider: video,
        model: "mock",
        cacheDir: path.join(dir, `vcache-${Math.random().toString(16).slice(2)}`),
        jobDir: jobDir(),
        outputRoot: path.join(dir, "PE_Outputs"),
        resolution: "720p",
        seconds: 1,
        retry: { maxAttempts: 1, initialDelayMs: 1 },
        review: async () => pass,
        ...over,
      },
    };
  };

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe6-"));
    const deps: PeStillsDeps = {
      provider: new MockImageProvider(),
      model: "mock",
      cacheDir: path.join(dir, "icache"),
      jobDir: jobDir(),
      outputRoot: path.join(dir, "PE_Outputs"),
      imageSize: "2K",
      retry: { maxAttempts: 1, initialDelayMs: 1 },
    };
    stills = (await generatePeStills(plan, deps)).manifest;
  }, 120_000);
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("animates only the vidu shots, names clips after their shot, and mirrors them", async () => {
    const { deps, video } = mkDeps();
    const r = await generatePeClips(planWithReverse, stills, deps);
    expect(r.generated).toEqual([5, 6, 8, 9]);
    expect(video.submits.map((s) => s.shot).sort()).toEqual(["shot-05", "shot-06", "shot-08", "shot-09"]);
    expect(r.reversed).toEqual([4]);
    expect(r.manifest.shots[4]).toMatchObject({ status: "reverse", editNote: "reverse shot-02 clip in CapCut" });
    expect(r.manifest.shots[7]).toBeUndefined(); // hard cut: made in CapCut
    expect(r.manifest.shots[1]).toBeUndefined(); // stills
    expect((await readdir(path.join(jobDir(), "clips"))).filter((f) => f.endsWith(".mp4")).sort()).toEqual(["shot-05.mp4", "shot-06.mp4", "shot-08.mp4", "shot-09.mp4"]);
    const mirrored = peMirrorDirs(deps.outputRoot, 1, "Electric Kettle").clips;
    expect((await readdir(mirrored)).sort()).toEqual(["shot-05.mp4", "shot-06.mp4", "shot-08.mp4", "shot-09.mp4"]);
    expect(r.credits).toBe(4 * PE_VIDU_CREDITS_PER_CLIP);
    expect(r.manifest.shots[5]).toMatchObject({ status: "ok", attempts: 1, credits: PE_VIDU_CREDITS_PER_CLIP });
  }, 120_000);

  it("a review failure triggers exactly one stricter retry, then passes", async () => {
    const seen: number[] = [];
    const { deps, video } = mkDeps({
      review: async (i: ClipReviewInput) => {
        if (i.shot.index !== 6) return pass;
        seen.push(i.attempt);
        return i.attempt === 1 ? fail : pass;
      },
    });
    const r = await generatePeClips(plan, stills, deps, [6]);
    const e = r.manifest.shots[6];
    expect(seen).toEqual([1, 2]);
    expect(video.submits).toHaveLength(2);
    expect(e.status).toBe("ok");
    expect(e.attempts).toBe(2);
    expect(e.prompts[0]).not.toContain("camera locked");
    expect(e.prompts[1]).toContain("Only the heating element moves; everything else is completely still; nothing falls, floats or appears; camera locked, no zoom, no pan.");
    expect(e.credits).toBe(2 * PE_VIDU_CREDITS_PER_CLIP);
    expect(e.reviews.map((x) => x.passed)).toEqual([false, true]);
  }, 120_000);

  it("a second failure marks the shot hardcut: no third attempt, no clip file, an edit-sheet note", async () => {
    const { deps, video } = mkDeps({ review: async () => fail });
    const r = await generatePeClips(plan, stills, deps, [8]);
    const e = r.manifest.shots[8];
    expect(video.submits).toHaveLength(2); // original + exactly one retry
    expect(e).toMatchObject({ status: "fallback-hardcut", attempts: 2, editNote: "hold shot-08-start, hard cut to shot-08-end with a 10% zoom bounce, click SFX on the cut" });
    expect(e.clipPath).toBeUndefined();
    expect(existsSync(path.join(jobDir(), "clips", "shot-08.mp4"))).toBe(false);
    expect(existsSync(path.join(peMirrorDirs(deps.outputRoot, 1, "Electric Kettle").clips, "shot-08.mp4"))).toBe(false);
    expect(r.fallbacks).toEqual([8]);
  }, 120_000);

  it("serves repeat runs from the cache at no credit cost", async () => {
    const { deps, video } = mkDeps();
    await generatePeClips(plan, stills, deps, [5]);
    video.submits.length = 0;
    const again = await generatePeClips(plan, stills, deps, [5]);
    expect(video.submits).toHaveLength(0);
    expect(again.manifest.shots[5].credits).toBe(0);
  }, 120_000);

  it("a reroll bypasses the cache", async () => {
    const { deps, video } = mkDeps();
    await generatePeClips(plan, stills, deps, [5]);
    video.submits.length = 0;
    await rerollPeClip(plan, stills, deps, 5);
    expect(video.submits).toHaveLength(1);
    expect((await loadClipsManifest(jobDir(), plan)).rerolls[5]).toBe(1);
    await expect(rerollPeClip(plan, stills, deps, 1)).rejects.toThrow(/not a Vidu hero shot/);
  }, 120_000);

  it("refuses 1080p without approval, and passes the resolution through when approved", async () => {
    const refused = mkDeps({ resolution: "1080p" });
    await expect(generatePeClips(plan, stills, refused.deps, [5])).rejects.toThrow(/1080p clips need approval/);
    expect(refused.video.submits).toHaveLength(0);

    const ok = mkDeps({ resolution: "1080p", approved1080p: true });
    await generatePeClips(plan, stills, ok.deps, [5]);
    expect(ok.video.submits[0].resolution).toBe("1080p");

    const std = mkDeps();
    await generatePeClips(plan, stills, std.deps, [5]);
    expect(std.video.submits[0].resolution).toBe("720p");
  }, 120_000);

  it("the default review passes a clean mock clip and a frame strip can be made", async () => {
    const { deps } = mkDeps({ review: undefined, text: new MockTextProvider(), visionSystem: "sys" });
    const r = await generatePeClips(plan, stills, deps, [9]);
    const e = r.manifest.shots[9];
    expect(e.reviews[0], JSON.stringify(e.reviews[0])).toMatchObject({ passed: true, vision: "done" });
    expect(e.status).toBe("ok");
    const strip = path.join(dir, "strip.png");
    await makeClipStrip(e.clipPath as string, strip);
    expect(existsSync(strip)).toBe(true);
  }, 120_000);

  it("the default review fails a clip whose part did not move, and a clip that ends where it started", async () => {
    const { deps } = mkDeps();
    await generatePeClips(plan, stills, deps, [5]);
    const clip = path.join(jobDir(), "clips", "shot-05.mp4");
    const shot = plan.shots[4];
    const input: ClipReviewInput = { shot, clipPath: clip, startPath: stills.entries["shot-05-start"].path, endPath: stills.entries["shot-05-end"].path, part: shot.orangePart, attempt: 1 };

    const notMoved = {
      name: "v",
      generate: async () => ({ text: JSON.stringify({ namedPartMoved: false, onlyItMoved: false, strayObjects: true, fallingOrFloating: true, notes: "" }), meta: { provider: "v", model: "x", unit: "tokens", units: 1, latencyMs: 0 } }),
    };
    const r = await reviewPeClip(input, { text: notMoved as never });
    expect(r.passed).toBe(false);
    expect(r.issues.join("\n")).toMatch(/did not move/);
    expect(r.issues.join("\n")).toMatch(/stray objects/);
    expect(r.issues.join("\n")).toMatch(/fall or float/);

    // a clip that never changes (first frame == last frame): the motion is "undone"
    const frozen = path.join(dir, "frozen.mp4");
    await runFfmpeg(["-y", "-loop", "1", "-framerate", "30", "-t", "1", "-i", stills.entries["shot-05-start"].path, "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", frozen]);
    const same = await reviewPeClip({ ...input, clipPath: frozen }, {});
    expect(same.passed).toBe(false);
    expect(same.issues.join("\n")).toMatch(/ends where it started/);
  }, 120_000);
});

describe("mock pipeline: Gate 2 -> clips -> CLIP_REVIEW", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe6p-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const brief = { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok" as const], tone: "curious", mode: "pocket-engineer" as const, episodeNumber: 1 };

  it("animates only the vidu shots, forces one stricter retry then a hard cut, and waits at CLIP_REVIEW", async () => {
    const rec = new ConsoleRecorder(false);
    const video = new SpyVideo();
    const jobDir = path.join(dir, "job");
    const attempts: Record<number, number[]> = {};
    const opts = {
      autoApproveGates: false,
      peOutputRoot: path.join(dir, "PE_Outputs"),
      peVideoProvider: video,
      // forced review failure on shot 6 only
      peClipReview: async (i: ClipReviewInput): Promise<PeClipReview> => {
        (attempts[i.shot.index] ??= []).push(i.attempt);
        return i.shot.index === 6 ? fail : pass;
      },
    };

    expect((await runStateMachinePipeline(brief, jobDir, rec, opts)).state).toBe("SCRIPT_REVIEW");
    rec.setGateDecision("SCRIPT_REVIEW", "approved");
    expect((await runStateMachinePipeline(brief, jobDir, rec, opts)).state).toBe("KEYFRAME_REVIEW");
    expect(video.submits).toHaveLength(0); // nothing is animated before Gate 2 is approved

    rec.setGateDecision("KEYFRAME_REVIEW", "approved");
    const res = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(res.state).toBe("CLIP_REVIEW");
    expect(res.waitingGate).toBe("CLIP_REVIEW");

    // only the four vidu shots were animated; shot 6 twice (original + one stricter retry), the rest once
    const bySlot = video.submits.reduce<Record<string, number>>((a, s) => ({ ...a, [s.shot]: (a[s.shot] ?? 0) + 1 }), {});
    expect(bySlot).toEqual({ "shot-05": 1, "shot-06": 2, "shot-08": 1, "shot-09": 1 });
    expect(attempts[6]).toEqual([1, 2]);

    const clips = JSON.parse(await (await import("node:fs/promises")).readFile(path.join(jobDir, "clips.json"), "utf8"));
    expect(clips.shots["6"]).toMatchObject({ status: "fallback-hardcut", attempts: 2 });
    expect(clips.shots["5"].status).toBe("ok");
    expect(clips.shots["7"]).toBeUndefined();

    const stages = rec.events.filter((e) => e.kind === "stage:start").map((e) => e.stage);
    expect(stages).toEqual(["BRIEFED", "SCRIPTING", "ANATOMY", "ART_PLANNING", "ILLUSTRATING", "ANIMATING"]);
    expect(rec.ledger.filter((l) => l.unit === "credits")).toHaveLength(5);
    expect(rec.ledger.filter((l) => l.unit === "credits").every((l) => l.units === PE_VIDU_CREDITS_PER_CLIP)).toBe(true);
  }, 240_000);
});

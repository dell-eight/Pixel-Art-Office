import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFfmpeg } from "../src/server/ffmpeg";
import { readRgbaScaled, type RgbaImage } from "../src/server/pipeline/imagePixels";
import { applyArtPlan, editPePrompt, PeArtPlanSchema } from "../src/server/pipeline/pocketEngineer/artPlan";
import { pePairs, reviewPeImages, runCodeChecks, runVisionChecks, loadImageReview } from "../src/server/pipeline/pocketEngineer/imageReview";
import { ANALYSIS_H, ANALYSIS_W, captionBandEdgeDensity, frameShift, orangeRegions, pairDiff, rgbToHsv } from "../src/server/pipeline/pocketEngineer/pixels";
import type { PeStillEntry, PeStillsManifest } from "../src/server/pipeline/pocketEngineer/stills";
import { MockTextProvider } from "../src/server/providers/mock";
import { PE_MOCK_ART, PE_MOCK_PLAN, PE_MOCK_SHEET } from "../src/server/providers/mock/peFixtures";

const plan = applyArtPlan(PE_MOCK_PLAN, PE_MOCK_SHEET, PeArtPlanSchema.parse(structuredClone(PE_MOCK_ART))).plan;

interface Box { x: number; y: number; w: number; h: number; color: string }
const ORANGE = "0xff5a1f";

/** Draws a slate-gray 1080x1920 test image with the given boxes (the "fixture images"). */
async function makeImage(file: string, boxes: Box[], size = { w: 1080, h: 1920 }) {
  const vf = boxes.map((b) => `drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=${b.color}:t=fill`).join(",") || "null";
  await runFfmpeg(["-y", "-f", "lavfi", "-i", `color=c=0x475569:s=${size.w}x${size.h}`, "-vf", vf, "-frames:v", "1", file]);
}

/** Structured scene (several boxes) so edge maps have something to align on; `dx/dy` shifts the whole scene. */
const scene = (dx = 0, dy = 0): Box[] => [
  { x: 200 + dx, y: 600 + dy, w: 680, h: 700, color: "0xf1f5f9" },
  { x: 260 + dx, y: 700 + dy, w: 200, h: 120, color: "0x94a3b8" },
  { x: 600 + dx, y: 900 + dy, w: 220, h: 260, color: "0x64748b" },
  { x: 300 + dx, y: 1100 + dy, w: 300, h: 90, color: "0xcbd5e1" },
];
const orange = (x: number, y: number): Box => ({ x, y, w: 260, h: 220, color: ORANGE });

function entry(stem: string, file: string, width = 1080, height = 1920): PeStillEntry {
  return { stem, path: file, source: "generated", cacheKey: stem, width, height, updatedAt: "t" };
}
const manifest = (entries: PeStillEntry[]): PeStillsManifest => ({
  machine: "Electric Kettle",
  episodeNumber: 1,
  entries: Object.fromEntries(entries.map((e) => [e.stem, e])),
  rerolls: {},
});

describe("pixel checks", () => {
  const solid = (r: number, g: number, b: number, w = 20, h = 20): RgbaImage => {
    const data = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([r, g, b, 255], i * 4);
    return { width: w, height: h, data };
  };

  it("recognises #FF5A1F as orange and slate as not", () => {
    const o = rgbToHsv(255, 90, 31);
    expect(o.h).toBeGreaterThan(10);
    expect(o.h).toBeLessThan(25);
    expect(orangeRegions(solid(255, 90, 31))).toHaveLength(1);
    expect(orangeRegions(solid(71, 85, 105))).toHaveLength(0);
  });

  it("measures a changed fraction and a shift", () => {
    expect(pairDiff(solid(10, 10, 10), solid(10, 10, 10)).changedFraction).toBe(0);
    expect(pairDiff(solid(10, 10, 10), solid(200, 10, 10)).changedFraction).toBe(1);
    expect(captionBandEdgeDensity(solid(10, 10, 10))).toEqual({ top: 0, bottom: 0 });
    expect(frameShift(solid(10, 10, 10), solid(10, 10, 10)).improvement).toBe(0);
  });
});

describe("code checks on fixture images", () => {
  let dir: string;
  const f = (n: string) => path.join(dir, `${n}.png`);
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe5-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const flagsOf = async (entries: PeStillEntry[], p = plan) => (await runCodeChecks(p, manifest(entries))).flags;
  const has = (flags: { check: string; stem?: string }[], check: string, stem?: string) =>
    flags.some((x) => x.check === check && (stem === undefined || x.stem === stem));

  it("passes a clean start/end pair (one orange part, moves, same framing, empty caption space)", async () => {
    await makeImage(f("ok-start"), [...scene(), orange(300, 750)]);
    await makeImage(f("ok-end"), [...scene(), orange(520, 1000)]);
    const flags = await flagsOf([entry("shot-05-start", f("ok-start")), entry("shot-05-end", f("ok-end"))]);
    expect(flags, JSON.stringify(flags)).toEqual([]);
  });

  it("flags two orange regions", async () => {
    await makeImage(f("two"), [...scene(), orange(300, 750), orange(600, 1200)]);
    const flags = await flagsOf([entry("shot-01", f("two"))]);
    expect(has(flags, "one-orange", "shot-01")).toBe(true);
    expect(flags.find((x) => x.check === "one-orange")?.message).toMatch(/2 orange regions/);
  });

  it("flags no orange region", async () => {
    await makeImage(f("none"), scene());
    expect(has(await flagsOf([entry("shot-01", f("none"))]), "one-orange")).toBe(true);
  });

  it("flags a near-identical start/end pair as a wobble", async () => {
    await makeImage(f("same-a"), [...scene(), orange(300, 750)]);
    await makeImage(f("same-b"), [...scene(), orange(304, 750)]); // 4 px nudge
    const flags = await flagsOf([entry("shot-05-start", f("same-a")), entry("shot-05-end", f("same-b"))]);
    expect(has(flags, "pair-differs", "shot-05-end")).toBe(true);
    expect(flags.find((x) => x.check === "pair-differs")?.message).toMatch(/wobble/);
  });

  it("flags changes in several places", async () => {
    await makeImage(f("multi-a"), [...scene(), orange(300, 750)]);
    await makeImage(f("multi-b"), [
      ...scene(),
      orange(300, 750),
      { x: 100, y: 200, w: 200, h: 200, color: "0x22c55e" },
      { x: 800, y: 1500, w: 200, h: 200, color: "0x3b82f6" },
      { x: 450, y: 1000, w: 120, h: 120, color: "0xa855f7" },
    ]);
    const flags = await flagsOf([entry("shot-05-start", f("multi-a")), entry("shot-05-end", f("multi-b"))]);
    expect(has(flags, "pair-single-change", "shot-05-end")).toBe(true);
  });

  it("flags a shifted pair (framing drift)", async () => {
    await makeImage(f("shift-a"), [...scene(), orange(300, 750)]);
    await makeImage(f("shift-b"), [...scene(40, 28), orange(340, 778), { x: 640, y: 1300, w: 80, h: 80, color: "0x0ea5e9" }]);
    const flags = await flagsOf([entry("shot-05-start", f("shift-a")), entry("shot-05-end", f("shift-b"))]);
    expect(has(flags, "framing-drift", "shot-05-end")).toBe(true);
  });

  it("reports the resolution ceiling", async () => {
    await makeImage(f("small"), [...scene(), orange(300, 750)].map((b) => ({ ...b, x: b.x / 2, y: b.y / 2, w: b.w / 2, h: b.h / 2 })), { w: 540, h: 960 });
    const flags = await flagsOf([entry("shot-01", f("small"), 540, 960)]);
    expect(has(flags, "resolution", "shot-01")).toBe(true);
  });

  it("flags clutter in the top/bottom caption space", async () => {
    const clutter: Box[] = Array.from({ length: 40 }, (_, i) => ({ x: 20 + i * 26, y: 40 + (i % 2) * 30, w: 12, h: 90, color: i % 2 ? "0xffffff" : "0x000000" }));
    await makeImage(f("clutter"), [...scene(), orange(300, 750), ...clutter]);
    expect(has(await flagsOf([entry("shot-01", f("clutter"))]), "caption-space", "shot-01")).toBe(true);
  });

  it("only pairs vidu and hard-cut shots", () => {
    expect(pePairs(plan).map((p) => [p.shot, p.kind])).toEqual([[5, "vidu"], [6, "vidu"], [7, "hardcut"], [8, "vidu"], [9, "vidu"], [10, "hardcut"]]);
  });

  it("analysis copies are the documented size", async () => {
    const img = await readRgbaScaled(f("ok-start"), ANALYSIS_W, ANALYSIS_H);
    expect([img.width, img.height]).toEqual([270, 480]);
  });
});

describe("vision checks + orchestration", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe5v-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function stubManifest(): Promise<PeStillsManifest> {
    const stems = plan.shots.filter((s) => s.kind !== "reverse").flatMap((s) => s.images);
    const entries: PeStillEntry[] = [];
    for (const [i, stem] of stems.entries()) {
      const file = path.join(dir, `${stem}.png`);
      await makeImage(file, [{ x: 200, y: 600, w: 680, h: 700, color: "0xf1f5f9" }, { x: 300 + i * 20, y: 750 + i * 10, w: 160, h: 120, color: ORANGE }]);
      entries.push(entry(stem, file));
    }
    return manifest(entries);
  }

  it("turns vision answers into flags and passes clean answers", async () => {
    const m = await stubManifest();
    const clean = await runVisionChecks(plan, PE_MOCK_SHEET, m, { text: new MockTextProvider(), system: "sys" });
    expect(clean).toEqual([]);

    const bad = {
      name: "bad",
      generate: async (req: { user: string }) => {
        const out = req.user.includes("PE_IMAGE_REVIEW_IMAGE")
          ? { visibleParts: [], misplaced: [{ id: "heating_element", why: "above the water" }], forbiddenSeen: ["circuit board"], extraParts: ["gear"], insideMachine: false, hasText: true }
          : req.user.includes("PE_IMAGE_REVIEW_PAIR")
            ? { whatChanged: "the plate turned silver", onlyPlannedPartChanged: false, matchesPlan: false }
            : { samePosition: false, details: "moves left" };
        return { text: JSON.stringify(out), meta: { provider: "bad", model: "x", unit: "tokens", units: 1, latencyMs: 0 } };
      },
    };
    const flags = await runVisionChecks(plan, PE_MOCK_SHEET, m, { text: bad as never, system: "sys", maxCalls: 200 });
    const checks = new Set(flags.map((x) => x.check));
    for (const c of ["accuracy", "close-up", "text", "pair-matches-plan", "parts-stay-put"]) expect(checks.has(c as never), c).toBe(true);
  });

  it("respects the vision call cap and survives a failing provider", async () => {
    const m = await stubManifest();
    let calls = 0;
    const flaky = { name: "f", generate: async () => { calls++; throw new Error("boom"); } };
    const flags = await runVisionChecks(plan, PE_MOCK_SHEET, m, { text: flaky as never, system: "s", maxCalls: 3 });
    expect(flags).toEqual([]);
    expect(calls).toBeLessThanOrEqual(3 * 2); // 3 asks x up to 2 attempts
  });

  it("writes image-review.json and reuses it while the images are unchanged", async () => {
    const m = await stubManifest();
    const jobDir = path.join(dir, "job");
    const first = await reviewPeImages(plan, m, jobDir, { vision: { text: new MockTextProvider(), system: "s" } });
    expect(first.vision).toBe("done");
    expect((await loadImageReview(jobDir))?.inputsHash).toBe(first.inputsHash);
    const again = await reviewPeImages(plan, m, jobDir, { vision: { text: new MockTextProvider(), system: "s" } });
    expect(again.generatedAt).toBe(first.generatedAt); // reused

    const changed = structuredClone(m);
    changed.entries["shot-01"].updatedAt = "later";
    const next = await reviewPeImages(plan, changed, jobDir, {});
    expect(next.inputsHash).not.toBe(first.inputsHash);
    expect(next.vision).toBe("skipped"); // code-only refresh, vision on request
  });
});

describe("edit prompt", () => {
  it("rebuilds the stored prompt around the new text and lints it", () => {
    const { plan: next, issues } = editPePrompt(plan, "shot-03", "The sliced electric kettle, the flat heating element under the floor highlighted in orange.");
    const p = next.prompts!.gemini.find((x) => x.stem === "shot-03")!;
    expect(p.prompt).toContain("flat heating element under the floor");
    expect(issues).toEqual([]);
    const bad = editPePrompt(plan, "shot-03", "The sliced electric kettle with a circuit board in orange and orange gears.");
    expect(bad.issues.length).toBeGreaterThan(0);
  });

  it("edits the instruction of an -end image", () => {
    const { plan: next } = editPePrompt(plan, "shot-05-end", "the switch snaps all the way down");
    const p = next.prompts!.gemini.find((x) => x.stem === "shot-05-end")!;
    expect(p.editInstruction).toBe("the switch snaps all the way down");
    expect(p.prompt).toContain("change only this: the switch snaps all the way down");
  });

  it("rejects empty text and unknown stems", () => {
    expect(() => editPePrompt(plan, "shot-03", "x")).toThrow();
    expect(() => editPePrompt(plan, "shot-99", "long enough text here")).toThrow(/No prompt/);
  });
});

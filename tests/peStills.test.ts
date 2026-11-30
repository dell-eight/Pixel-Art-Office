import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyArtPlan, PeArtPlanSchema } from "../src/server/pipeline/pocketEngineer/artPlan";
import {
  applyUploadedLabels,
  generatePeStills,
  loadStillsManifest,
  peMirrorDirs,
  planPeStills,
  rerollPeStill,
  uploadPeStill,
  withReferenceSentence,
  type PeStillsDeps,
} from "../src/server/pipeline/pocketEngineer/stills";
import { MockImageProvider, pngSize } from "../src/server/providers/mock";
import { PE_MOCK_ART, PE_MOCK_PLAN, PE_MOCK_SHEET } from "../src/server/providers/mock/peFixtures";
import type { ImageProvider } from "../src/server/providers/types";
import { peClipsDir, peImagesDir } from "../src/shared/pocketEngineer";
import { PeEpisodePlanSchema } from "../src/shared/schemas";

const plan = applyArtPlan(PE_MOCK_PLAN, PE_MOCK_SHEET, PeArtPlanSchema.parse(structuredClone(PE_MOCK_ART))).plan;

type ExtraOpts = { referencePaths?: string[]; imageSize?: string; keepNativeSize?: boolean };

/** Mock provider that records every call (stem, mode, references, size options). */
class SpyImageProvider extends MockImageProvider {
  calls: { stem: string; mode: "t2i" | "edit"; refs: string[]; keepNative?: boolean; imageSize?: string; text: string }[] = [];
  private note(mode: "t2i" | "edit", outPath: string, extra: ExtraOpts, text: string) {
    this.calls.push({
      stem: path.basename(outPath, ".png"),
      mode,
      refs: (extra.referencePaths ?? []).map((r) => path.basename(r, ".png")),
      keepNative: extra.keepNativeSize,
      imageSize: extra.imageSize,
      text,
    });
  }
  async textToImage(req: Parameters<MockImageProvider["textToImage"]>[0] & ExtraOpts) {
    this.note("t2i", req.outPath, req, req.prompt);
    return super.textToImage(req);
  }
  async editImage(req: Parameters<MockImageProvider["editImage"]>[0] & ExtraOpts) {
    this.note("edit", req.outPath, req, req.instruction);
    return super.editImage(req);
  }
}

describe("planning the stills", () => {
  it("plans 16 images, shot 1 first, -end images as edits of their -start", () => {
    const slots = planPeStills(plan);
    expect(slots).toHaveLength(16);
    expect(slots[0].stem).toBe("shot-01");
    expect(slots[0].refStems).toEqual([]);
    const end = slots.find((s) => s.stem === "shot-05-end")!;
    expect(end.mode).toBe("edit");
    expect(end.editOf).toBe("shot-05-start");
    expect(end.refStems).toEqual([]);
  });

  it("attaches shot 1 to every later non-end image, and a wide shot to close-ups", () => {
    const slots = planPeStills(plan);
    const by = (s: string) => slots.find((x) => x.stem === s)!;
    expect(by("shot-02").refStems).toEqual(["shot-01"]);
    expect(by("shot-03").refStems).toEqual(["shot-01"]);
    // shot 5 is a close-up inside the cut-open machine: reference + nearest earlier non-close-up image
    expect(by("shot-05-start").refStems[0]).toBe("shot-01");
    expect(by("shot-05-start").refStems).toHaveLength(2);
    expect(by("shot-05-start").refStems[1]).not.toBe("shot-05-start");
  });

  it("adds the 'same machine, same style, same background' sentence before the avoid line", () => {
    const p = withReferenceSentence(plan.prompts!.gemini[2].prompt, "Electric Kettle");
    expect(p).toContain("Same Electric Kettle, same style and same background as the first image.");
    expect(p.endsWith("blurry, dark background.")).toBe(true);
  });

  it("throws when the plan has no prompts yet", () => {
    expect(() => planPeStills(PE_MOCK_PLAN)).toThrow(/no Gemini prompts/);
  });
});

describe("generating, rerolling and uploading stills", () => {
  let dir: string;
  let deps: PeStillsDeps;
  let provider: SpyImageProvider;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe4-"));
    provider = new SpyImageProvider();
    deps = {
      provider: provider as ImageProvider,
      model: "mock-model",
      cacheDir: path.join(dir, "cache"),
      jobDir: path.join(dir, "job"),
      outputRoot: path.join(dir, "PE_Outputs"),
      imageSize: "2K",
      retry: { maxAttempts: 1, initialDelayMs: 1 },
    };
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("produces the full image set with the playbook names in the job folder and the output folder", async () => {
    const r = await generatePeStills(plan, deps);
    expect(r.generated).toHaveLength(16);
    expect(r.cached).toHaveLength(0);

    const expected = [
      "shot-01", "shot-02", "shot-03", "shot-04", "shot-05-start", "shot-05-end", "shot-06-start", "shot-06-end",
      "shot-07a", "shot-07b", "shot-08-start", "shot-08-end", "shot-09-start", "shot-09-end", "shot-10a", "shot-10b",
    ].map((s) => `${s}.png`);
    expect((await readdir(path.join(deps.jobDir, "images"))).sort()).toEqual([...expected].sort());

    const dirs = peMirrorDirs(deps.outputRoot, 1, "Electric Kettle");
    expect(dirs.images.endsWith(path.join("Episode 1 — Electric Kettle", "images"))).toBe(true);
    expect((await readdir(dirs.images)).sort()).toEqual([...expected].sort());
    expect(existsSync(dirs.clips)).toBe(true);
    if (process.platform === "win32") {
      expect(dirs.images).toBe(peImagesDir(deps.outputRoot, 1, "Electric Kettle"));
      expect(dirs.clips).toBe(peClipsDir(deps.outputRoot, 1, "Electric Kettle"));
    }
  }, 120_000);

  it("generated shot 1 first as text-to-image, with 2K + native size, and used references / edits as planned", () => {
    expect(provider.calls[0]).toMatchObject({ stem: "shot-01", mode: "t2i", refs: [], imageSize: "2K", keepNative: true });
    const by = (s: string) => provider.calls.find((c) => c.stem === s)!;
    expect(by("shot-02").refs).toEqual(["shot-01"]);
    expect(by("shot-05-start").refs[0]).toBe("shot-01");
    expect(by("shot-05-end")).toMatchObject({ mode: "edit", refs: [] });
    expect(by("shot-05-end").text).toContain("pressed down");
    expect(by("shot-02").text).toContain("same style and same background as the first image");
  });

  it("is idempotent: a second run renders nothing", async () => {
    provider.calls.length = 0;
    const r = await generatePeStills(plan, deps);
    expect(r.generated).toEqual([]);
    expect(r.cached).toHaveLength(16);
    expect(provider.calls).toHaveLength(0);
  }, 120_000);

  it("a reroll of shot-05-start regenerates shot-05-start and shot-05-end only", async () => {
    provider.calls.length = 0;
    const r = await rerollPeStill(plan, deps, "shot-05-start");
    expect(r.generated.sort()).toEqual(["shot-05-end", "shot-05-start"]);
    expect(provider.calls.map((c) => c.stem).sort()).toEqual(["shot-05-end", "shot-05-start"]);
    expect(r.cached).toHaveLength(14);
  }, 120_000);

  it("a reroll of a still with no dependents regenerates just that image", async () => {
    provider.calls.length = 0;
    const r = await rerollPeStill(plan, deps, "shot-10b");
    expect(r.generated).toEqual(["shot-10b"]);
  }, 120_000);

  it("an uploaded image replaces a slot, re-renders the generated -end, and updates Images used", async () => {
    // a PNG made "elsewhere": a mock image of a different size
    const other = path.join(dir, "gemini-app.png");
    await new MockImageProvider().textToImage({ prompt: "Clean 3D cutaway illustration uploaded elsewhere", size: { width: 540, height: 960 }, outPath: other });
    const bytes = await readFile(other);

    provider.calls.length = 0;
    const { plan: next, result } = await uploadPeStill(plan, deps, "shot-06-start", bytes);
    expect(await pngSize(path.join(deps.jobDir, "images", "shot-06-start.png"))).toEqual({ width: 540, height: 960 });
    expect(result.generated).toEqual(["shot-06-end"]); // its edit target changed
    expect(provider.calls.map((c) => c.stem)).toEqual(["shot-06-end"]);

    const shot6 = next.shots.find((s) => s.index === 6)!;
    expect(shot6.imagesUsed).toBe("shot-06-start (uploaded) → shot-06-end");
    expect(PeEpisodePlanSchema.safeParse(next).success).toBe(true);

    const manifest = await loadStillsManifest(deps.jobDir, plan);
    expect(manifest.entries["shot-06-start"].source).toBe("uploaded");

    // the plan files on disk carry the new column text
    expect(await readFile(path.join(deps.jobDir, "episode-plan.md"), "utf8")).toContain("shot-06-start (uploaded) → shot-06-end");
    // and the output folder has the uploaded file under the same name
    const mirrored = path.join(peMirrorDirs(deps.outputRoot, 1, "Electric Kettle").images, "shot-06-start.png");
    expect(await pngSize(mirrored)).toEqual({ width: 540, height: 960 });
  }, 120_000);

  it("keeps uploaded slots on later runs, and a reroll turns them back into generated images", async () => {
    provider.calls.length = 0;
    const again = await generatePeStills(plan, deps);
    expect(again.uploaded).toEqual(["shot-06-start"]);
    expect(provider.calls).toHaveLength(0);

    const r = await rerollPeStill(plan, deps, "shot-06-start");
    expect(r.generated.sort()).toEqual(["shot-06-end", "shot-06-start"]);
    expect((await loadStillsManifest(deps.jobDir, plan)).entries["shot-06-start"].source).toBe("generated");
  }, 120_000);

  it("rejects unknown stems and non-image uploads", async () => {
    await expect(rerollPeStill(plan, deps, "shot-99")).rejects.toThrow(/Unknown image/);
    await expect(uploadPeStill(plan, deps, "shot-01", Buffer.from("not an image"))).rejects.toThrow(/PNG or JPEG/);
  });

  it("labels uploaded stems in Images used", () => {
    const next = applyUploadedLabels(PE_MOCK_PLAN, new Set(["shot-07a"]));
    expect(next.shots[6].imagesUsed).toBe("shot-07a (uploaded), hard cut to shot-07b");
  });
});

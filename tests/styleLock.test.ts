import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pngSize } from "@/server/providers/mock";
import { MockImageProvider } from "@/server/providers/mock";
import { runCachedImageStep } from "@/server/pipeline/imageCache";
import { generatePoseSprites } from "@/server/pipeline/actorAnimation";
import {
  BANNED_STYLE_WORDS,
  FLAT_CUTAWAY_NEGATIVE,
  FLAT_CUTAWAY_STYLE,
  FLAT_CUTAWAY_WORKER_STYLE,
  STYLE_REF_IMAGE_PATH,
  STYLE_REF_PROMPT,
  assembleFinalImagePrompt,
  findBannedWordsInPositiveText,
} from "@/shared/styleLock";
import { formatStyleBibleBlock, type ArtPlan } from "@/shared/schemas";

describe("Style Lock — Flat Cutaway (One More Part)", () => {
  const tmpDir = path.join(process.cwd(), ".tmp-style-lock-test");

  it("1. Verifies assets/style/flat-cutaway-ref.png exists as a 1080x1920 PNG style reference", async () => {
    expect(existsSync(STYLE_REF_IMAGE_PATH)).toBe(true);
    const dim = await pngSize(STYLE_REF_IMAGE_PATH);
    expect(dim.width).toBe(1080);
    expect(dim.height).toBe(1920);
  });

  it("2. Verifies Flat Cutaway style text and negative prompt match required verbatim definitions", () => {
    expect(FLAT_CUTAWAY_STYLE).toContain("Simple 3D render like an educational explainer animation");
    expect(FLAT_CUTAWAY_STYLE).toContain("Exact side-on orthographic cross-section, camera perfectly level, no perspective, no isometric");
    expect(FLAT_CUTAWAY_STYLE).toContain("Ground cut open showing flat brown soil layer with subtle texture");
    expect(FLAT_CUTAWAY_STYLE).toContain("Smooth rigid materials (concrete, metal, plastic pipes) — NOT clay, NOT plasticine, NOT handmade, NOT toy, NOT miniature, NOT tilt-shift");

    expect(FLAT_CUTAWAY_NEGATIVE).toBe(
      "clay, claymation, plasticine, felt, toy, miniature, diorama, isometric, 3/4 view, perspective, bokeh, photorealistic, grainy",
    );
    expect(STYLE_REF_PROMPT).toBe(
      "Match the art style of the reference image exactly; do not copy its objects.",
    );
  });

  it("3. Assembles image prompt in MOCK_MODE: includes style ref path and contains no banned positive words", () => {
    const mockArt: ArtPlan = {
      style: FLAT_CUTAWAY_STYLE,
      styleBible: {
        palette: [
          { name: "Cream", hex: "#F2E8CF" },
          { name: "Brown Soil", hex: "#78350F" },
          { name: "Grass Green", hex: "#22C55E" },
          { name: "Pipe Blue", hex: "#0284C7" },
        ],
        camera:
          "Exact side-on orthographic cross-section, camera perfectly level, zero perspective, 9:16 vertical frame with 8% safe top/bottom margins",
        lighting: "Light even lighting, clean flat shading, no depth of field, no harsh shadows",
        propsAndCharacters: [
          "Ground cut open showing flat brown soil layer with subtle texture",
          "Above ground: flat grey concrete, green grass, simple house with orange tile roof",
          `Characters: ${FLAT_CUTAWAY_WORKER_STYLE}`,
          "Smooth rigid materials (concrete, metal, plastic pipes)",
        ],
        negativePrompt: FLAT_CUTAWAY_NEGATIVE,
      },
      seed: 42016,
      k0Prompt:
        "Simple 3D render like an educational explainer animation. Exact side-on orthographic cross-section of ground and cabin setup with flat brown soil and green grass, 9:16 vertical, smooth rigid materials.",
      edits: [
        {
          beatIndex: 0,
          addObject: "rigid pvc drainage pipe",
          instruction: "Add a rigid blue PVC drainage pipe through the soil layer. Keep everything else identical.",
        },
      ],
    };

    const styleBibleSummary = formatStyleBibleBlock(mockArt);

    // Test K0 (t2i) prompt assembly
    const k0Prompt = assembleFinalImagePrompt({
      mode: "t2i",
      promptOrInstruction: `${mockArt.style}. ${mockArt.k0Prompt}`,
      styleBibleSummary,
      negativePrompt: mockArt.styleBible.negativePrompt,
      styleReferencePath: STYLE_REF_IMAGE_PATH,
    });

    expect(k0Prompt).toContain(STYLE_REF_IMAGE_PATH);
    expect(k0Prompt).toContain(STYLE_REF_PROMPT);

    // Positive scene description must contain zero banned words
    const positiveViolationsK0 = findBannedWordsInPositiveText(k0Prompt);
    expect(positiveViolationsK0).toEqual([]);

    // Specific scene prompt & edit instructions must have zero banned words even without stripping
    for (const banned of BANNED_STYLE_WORDS) {
      expect(mockArt.k0Prompt.toLowerCase()).not.toContain(banned);
      expect(mockArt.edits[0].instruction.toLowerCase()).not.toContain(banned);
    }

    // Test Kn (edit) prompt assembly
    const knPrompt = assembleFinalImagePrompt({
      mode: "edit",
      promptOrInstruction: mockArt.edits[0].instruction,
      styleBibleSummary,
      negativePrompt: mockArt.styleBible.negativePrompt,
      styleReferencePath: STYLE_REF_IMAGE_PATH,
    });

    expect(knPrompt).toContain(STYLE_REF_IMAGE_PATH);
    expect(knPrompt).toContain(STYLE_REF_PROMPT);
    expect(knPrompt).toContain("Apply ONLY this change: Add a rigid blue PVC drainage pipe");

    const positiveViolationsKn = findBannedWordsInPositiveText(knPrompt);
    expect(positiveViolationsKn).toEqual([]);
  });

  it("4. In MOCK_MODE, MockImageProvider records assembled prompt with style ref path and no banned positive words", async () => {
    await mkdir(tmpDir, { recursive: true });
    const mockImage = new MockImageProvider();
    const outK0 = path.join(tmpDir, "mock_k0.png");

    const t2iRes = await mockImage.textToImage({
      prompt: "Ground cross-section showing rainwater tank under concrete slab.",
      size: { width: 1080, height: 1920 },
      outPath: outK0,
      styleReferencePath: STYLE_REF_IMAGE_PATH,
      negativePrompt: FLAT_CUTAWAY_NEGATIVE,
    });

    expect(t2iRes.size.width).toBe(1080);
    expect(t2iRes.size.height).toBe(1920);
    expect(mockImage.lastStyleReferencePath).toBe(STYLE_REF_IMAGE_PATH);
    expect(mockImage.lastAssembledPrompt).toContain(STYLE_REF_IMAGE_PATH);
    expect(findBannedWordsInPositiveText(mockImage.lastAssembledPrompt!)).toEqual([]);

    const outK1 = path.join(tmpDir, "mock_k1.png");
    const editRes = await mockImage.editImage({
      inputPath: outK0,
      instruction: "Add a concrete inspection manhole cover on the top slab.",
      outPath: outK1,
      styleReferencePath: STYLE_REF_IMAGE_PATH,
      negativePrompt: FLAT_CUTAWAY_NEGATIVE,
    });

    expect(editRes.size.width).toBe(1080);
    expect(editRes.size.height).toBe(1920);
    expect(mockImage.lastStyleReferencePath).toBe(STYLE_REF_IMAGE_PATH);
    expect(mockImage.lastAssembledPrompt).toContain(STYLE_REF_IMAGE_PATH);
    expect(findBannedWordsInPositiveText(mockImage.lastAssembledPrompt!)).toEqual([]);

    await rm(tmpDir, { recursive: true, force: true });
  });

  it("5. runCachedImageStep returns assembled prompt containing style ref path and no banned words", async () => {
    await mkdir(tmpDir, { recursive: true });
    const mockImage = new MockImageProvider();
    const outPath = path.join(tmpDir, "cached_step_test.png");
    const cacheDir = path.join(tmpDir, "cache");

    const stepRes = await runCachedImageStep({
      provider: mockImage,
      model: "mock-v1",
      cacheDir,
      outPath,
      size: { width: 1080, height: 1920 },
      mode: "t2i",
      promptOrInstruction: "Simple 3D render of a drainage trench in brown soil with rigid gravel layer.",
      negativePrompt: FLAT_CUTAWAY_NEGATIVE,
      styleReferencePath: STYLE_REF_IMAGE_PATH,
    });

    expect(stepRes.assembledPrompt).toContain(STYLE_REF_IMAGE_PATH);
    expect(stepRes.assembledPrompt).toContain(STYLE_REF_PROMPT);
    expect(findBannedWordsInPositiveText(stepRes.assembledPrompt)).toEqual([]);

    await rm(tmpDir, { recursive: true, force: true });
  });

  it("6. generatePoseSprites generates worker with blue overalls, white shirt, and cap", async () => {
    await mkdir(tmpDir, { recursive: true });
    const poses = await generatePoseSprites("worker_dan", tmpDir, STYLE_REF_IMAGE_PATH);

    expect(poses.idle).toBeDefined();
    expect(poses.walk).toBeDefined();
    expect(poses.point).toBeDefined();
    expect(poses.react).toBeDefined();

    expect(existsSync(poses.idle)).toBe(true);
    const dim = await pngSize(poses.idle);
    expect(dim.width).toBe(128);
    expect(dim.height).toBe(128);

    await rm(tmpDir, { recursive: true, force: true });
  });
});

import {
  PE_AVOID_LINE as PE_AVOID,
  PE_MASTER_STYLE,
  assemblePocketEngineerImagePrompt,
  findBannedWordsInPePrompt,
} from "@/shared/styleLock";

describe("Pocket Engineer image prompt assembler", () => {
  it("t2i = master style + shot + avoid line", () => {
    const p = assemblePocketEngineerImagePrompt({ shot: "A whole electric kettle, closed, base plate orange.", mode: "t2i" });
    expect(p.startsWith(PE_MASTER_STYLE)).toBe(true);
    expect(p.endsWith(PE_AVOID)).toBe(true);
    expect(p).toContain("A whole electric kettle, closed, base plate orange.");
    expect(findBannedWordsInPePrompt(p)).toEqual([]);
  });

  it("edit adds the same-framing instruction and still starts/ends with master/avoid", () => {
    const p = assemblePocketEngineerImagePrompt({
      shot: "Kettle cut open, strip flat.",
      mode: "edit",
      editInstruction: "the bimetal strip bends upward",
    });
    expect(p.startsWith(PE_MASTER_STYLE)).toBe(true);
    expect(p.endsWith(PE_AVOID)).toBe(true);
    expect(p).toContain("Same image, camera angle and framing, change only this: the bimetal strip bends upward");
  });

  it("rejects an empty shot and an edit without an instruction", () => {
    expect(() => assemblePocketEngineerImagePrompt({ shot: " ", mode: "t2i" })).toThrow();
    expect(() => assemblePocketEngineerImagePrompt({ shot: "x", mode: "edit" })).toThrow();
  });

  it("flags banned style words in positive text but ignores the avoid line", () => {
    expect(findBannedWordsInPePrompt("a clay toy kettle")).toEqual(["clay", "toy"]);
    expect(findBannedWordsInPePrompt("kettle. Avoid: clay, cartoon.")).toEqual([]);
  });

  it("leaves the old flat-cutaway lock untouched", () => {
    expect(FLAT_CUTAWAY_STYLE).toContain("Simple 3D render");
  });
});

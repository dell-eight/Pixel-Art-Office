import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BriefSchema, PE_REEL, REEL } from "../src/shared/schemas";
import {
  PE_ACCENT_HEX,
  PE_AVOID_LINE,
  PE_CTA_LINE,
  PE_DEFAULT_VOICE_ID,
  PE_END_CARD_TEXT,
  PE_HASHTAGS,
  PE_MASTER_STYLE_PROMPT,
  PE_VOICE_SETTINGS,
  peClipFileName,
  peClipsDir,
  peEpisodeDir,
  PE_FINAL_FOLDER,
  PE_VOICEOVER_FOLDER,
  peEpisodeFolderName,
  peImageFileName,
  peImagesDir,
  peShotStem,
} from "../src/shared/pocketEngineer";

describe("PE_REEL + BriefSchema", () => {
  it("has the series format numbers", () => {
    expect(PE_REEL).toEqual({
      width: 1080,
      height: 1920,
      fps: 30,
      minSeconds: 45,
      targetSeconds: [55, 60],
      maxSeconds: 60,
      shotCount: 10,
      targetWords: 130,
      heroClipRange: [3, 5],
    });
  });

  it("leaves the existing REEL constants alone", () => {
    expect(REEL.minSeconds).toBe(20);
    expect(REEL.maxSeconds).toBe(35);
  });

  it("defaults brief mode to pocket-engineer and still accepts the old modes", () => {
    expect(BriefSchema.parse({ topic: "How a kettle works" }).mode).toBe("pocket-engineer");
    expect(BriefSchema.parse({ topic: "How a kettle works", mode: "standard" }).mode).toBe("standard");
    expect(BriefSchema.parse({ topic: "How a kettle works", mode: "build-up" }).mode).toBe("build-up");
  });

  it("accepts optional episodeNumber, machine and batchId", () => {
    const b = BriefSchema.parse({ topic: "How a kettle works", episodeNumber: 1, machine: "Kettle", batchId: "b1" });
    expect([b.episodeNumber, b.machine, b.batchId]).toEqual([1, "Kettle", "b1"]);
    expect(BriefSchema.parse({ topic: "How a kettle works" }).episodeNumber).toBeUndefined();
  });
});

describe("series constants", () => {
  it("keeps the master style prompt and avoid line verbatim", () => {
    expect(PE_MASTER_STYLE_PROMPT).toBe(
      "Clean 3D cutaway illustration, object sliced cleanly in half to reveal its internal parts, studio product render, matte slate-gray background, soft overhead light, subtle reflections, the key part highlighted in vivid orange (#FF5A1F), all other parts in realistic metal and white plastic, crisp technical-illustration style, simple and easy to read, no text, no labels, vertical 9:16 composition, subject centered with empty space at top and bottom for captions.",
    );
    expect(PE_AVOID_LINE).toBe(
      "Avoid: text, letters, numbers, labels, watermarks, logos, brand names, people, hands, clutter, extra random parts, distorted shapes, blurry, dark background.",
    );
    expect(PE_MASTER_STYLE_PROMPT).toContain(PE_ACCENT_HEX);
  });

  it("has accent, hashtags, CTA, end card and voice settings", () => {
    expect(PE_ACCENT_HEX).toBe("#FF5A1F");
    expect([...PE_HASHTAGS]).toEqual(["#PocketEngineer", "#HowItWorks", "#Engineering", "#ScienceExplained", "#STEM"]);
    expect(PE_CTA_LINE).toBe("Follow Pocket Engineer for more machines, sliced open.");
    expect(PE_END_CARD_TEXT).toBe("Follow for more machines.");
    expect(PE_VOICE_SETTINGS).toEqual({ stability: 0.5, similarity: 0.75, style: 0, speed: 1.0 });
    expect(PE_DEFAULT_VOICE_ID).toBe("uFIXVu9mmnDZ7dTKCBTX");
  });
});

describe("file-naming helpers", () => {
  it("produces shot stems", () => {
    expect(peShotStem(1)).toBe("shot-01");
    expect(peShotStem(10)).toBe("shot-10");
    expect(peShotStem(5, { variant: "b", role: "start" })).toBe("shot-05b-start");
    expect(peShotStem(7, { variant: "a", role: "end" })).toBe("shot-07a-end");
    expect(peShotStem(3, { role: "start" })).toBe("shot-03-start");
  });

  it("adds extensions", () => {
    expect(peImageFileName(1)).toBe("shot-01.png");
    expect(peImageFileName(5, { variant: "b", role: "start" })).toBe("shot-05b-start.png");
    expect(peClipFileName(7, { variant: "a" })).toBe("shot-07a.mp4");
  });

  it("rejects bad input", () => {
    expect(() => peShotStem(0)).toThrow();
    expect(() => peShotStem(1.5)).toThrow();
    expect(() => peShotStem(1, { variant: "B" })).toThrow();
  });

  it("builds the output folder paths", () => {
    const root = "C:\\PocketEngineer_Outputs";
    expect(peEpisodeFolderName(2, "Flush Toilet")).toBe("Episode 2 — Flush Toilet");
    expect(peEpisodeDir(root, 2, "Flush Toilet")).toBe("C:\\PocketEngineer_Outputs\\Episode 2 — Flush Toilet");
    expect(peImagesDir(root, 2, "Flush Toilet")).toBe("C:\\PocketEngineer_Outputs\\Episode 2 — Flush Toilet\\images");
    expect(peClipsDir(root, 2, "Flush Toilet")).toBe("C:\\PocketEngineer_Outputs\\Episode 2 — Flush Toilet\\animated clips");
    expect(peImagesDir(`${root}\\`, 1, "Kettle")).toBe("C:\\PocketEngineer_Outputs\\Episode 1 — Kettle\\images");
  });

  it("uses the voiceover and Final Output folder names", () => {
    expect([PE_VOICEOVER_FOLDER, PE_FINAL_FOLDER]).toEqual(["voiceover", "Final Output"]);
  });

  it("strips characters Windows forbids in folder names", () => {
    expect(peEpisodeFolderName(4, 'Coffee: "Maker"/Brewer?')).toBe("Episode 4 — Coffee MakerBrewer");
    expect(() => peEpisodeFolderName(4, "///")).toThrow();
    expect(() => peEpisodeFolderName(0, "Kettle")).toThrow();
  });
});

describe("env + modal wiring", () => {
  const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");

  it("declares the PE env keys with the requested defaults", () => {
    const src = read("src/server/env.ts");
    expect(src).toContain('PE_OUTPUT_ROOT: z.string().default("C:\\\\PocketEngineer_Outputs")');
    expect(src).toContain('GEMINI_IMAGE_SIZE: z.string().default("2K")');
    expect(src).toContain("PE_LOUDNESS_TARGET_LUFS: z.coerce.number().default(-14)");
    expect(src).toContain("PE_LOUDNESS_FLOOR_LUFS: z.coerce.number().default(-16)");
    expect(src).toContain("BUDGET_CAP_PHP: z.coerce.number().positive().default(5000)");
    expect(src).toContain("TODO(pocket-engineer)");
  });

  it("makes pocket-engineer selectable in the New Reel modal", () => {
    expect(read("src/components/layout/NewReelModal.tsx")).toContain('handleModeChange("pocket-engineer")');
  });
});

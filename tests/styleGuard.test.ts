import { describe, expect, it } from "vitest";
import path from "node:path";
import os from "node:os";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { runFfmpeg } from "@/server/ffmpeg";
import {
  checkStateTransitionLocalized,
  checkStyleRefSimilarity,
  computeImageDifference,
} from "@/server/pipeline/styleGuard";
import { STYLE_REF_IMAGE_PATH } from "@/shared/styleLock";

describe("Style Guard & Transition Validation", () => {
  it("detects exact and near-identical copies of flat-cutaway-ref.png", async () => {
    const tmp = path.join(os.tmpdir(), `style-guard-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const copyPath = path.join(tmp, "copied_ref.png");
      await copyFile(STYLE_REF_IMAGE_PATH, copyPath);

      const res = await checkStyleRefSimilarity(copyPath);
      expect(res.isCopy).toBe(true);
      expect(res.diffPercent).toBeLessThan(5.0);

      // A completely different image (solid green/black) should NOT be flagged as a copy
      const diffPath = path.join(tmp, "unique_scene.png");
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "color=c=0x0F172A:s=720x1280",
        "-frames:v", "1",
        "-y", diffPath,
      ]);

      const res2 = await checkStyleRefSimilarity(diffPath);
      expect(res2.isCopy).toBe(false);
      expect(res2.diffPercent).toBeGreaterThan(25.0);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("distinguishes localized subtractive edits from scene-wide hard cuts", async () => {
    const tmp = path.join(os.tmpdir(), `trans-guard-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const stateA = path.join(tmp, "state_A.png");
      const stateB = path.join(tmp, "state_B.png");
      const hardCut = path.join(tmp, "hard_cut.png");

      // State A: blue background with small red box
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "color=c=0x38BDF8:s=720x1280",
        "-vf", "drawbox=x=100:y=200:w=80:h=80:color=0xDC2626:t=fill",
        "-frames:v", "1",
        "-y", stateA,
      ]);

      // State B: same background, box removed (localized change)
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "color=c=0x38BDF8:s=720x1280",
        "-frames:v", "1",
        "-y", stateB,
      ]);

      // Hard cut: completely different scene (black background)
      await runFfmpeg([
        "-f", "lavfi",
        "-i", "color=c=0x000000:s=720x1280",
        "-frames:v", "1",
        "-y", hardCut,
      ]);

      const locRes = await checkStateTransitionLocalized(stateA, stateB);
      expect(locRes.isLocalized).toBe(true);
      expect(locRes.globalDiffPercent).toBeLessThan(15.0);

      const cutRes = await checkStateTransitionLocalized(stateA, hardCut);
      expect(cutRes.isLocalized).toBe(false);
      expect(cutRes.globalDiffPercent).toBeGreaterThan(25.0);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

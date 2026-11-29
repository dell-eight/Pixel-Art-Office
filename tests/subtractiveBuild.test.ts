import { describe, expect, it } from "vitest";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { WATER_TOWER_SYSTEM } from "@/server/providers/mock/waterTowerSystem";
import { MockImageProvider } from "@/server/providers/mock";
import { runSubtractiveBuild } from "@/server/pipeline/subtractiveBuild";
import { readRgba } from "@/server/pipeline/imagePixels";

describe("Subtractive Build", () => {
  it("generates 1 full scene, removes parts down to empty base, and extracts alpha reveal layers", async () => {
    const tmp = path.join(os.tmpdir(), `subtractive-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const mockImage = new MockImageProvider();
      const recordedCosts: Array<{ units: number; actualUsd: number }> = [];

      const result = await runSubtractiveBuild({
        system: WATER_TOWER_SYSTEM,
        stylePrompt: "Simple 3D render, flat cutaway style",
        outDir: tmp,
        provider: mockImage,
        model: "mock-v1",
        size: { width: 540, height: 960 },
        cacheDir: path.join(tmp, "cache"),
        recordCost: (c) => recordedCosts.push(c),
      });

      // 9 revealed parts (beats 0..8) + 1 source/sink/house base -> 10 states
      expect(result.states).toHaveLength(10);
      expect(result.emptyBasePath).toBe(result.states[0]);
      expect(result.fullScenePath).toBe(result.states[9]);
      expect(result.steps).toHaveLength(10); // 1 full scene + 9 removes
      expect(result.reveals).toHaveLength(9);
      expect(recordedCosts).toHaveLength(10); // 10 image calls recorded in budget

      // Check steps
      expect(result.steps[0].kind).toBe("full");
      expect(result.steps[0].producedState).toBe(9);
      for (let i = 1; i <= 9; i++) {
        expect(result.steps[i].kind).toBe("remove");
      }

      // Check reveal layers
      for (const reveal of result.reveals) {
        expect(reveal.path).toMatch(/\.png$/);
        expect(reveal.bbox.w).toBeGreaterThan(0);
        expect(reveal.bbox.h).toBeGreaterThan(0);
        // Verify with ffmpeg RGBA decoding that reveal image has non-zero alpha pixels
        const rgba = await readRgba(reveal.path, reveal.bbox.w, reveal.bbox.h);
        expect(rgba.width).toBe(reveal.bbox.w);
        expect(rgba.height).toBe(reveal.bbox.h);

        let nonZeroAlpha = 0;
        for (let p = 3; p < rgba.data.length; p += 4) {
          if (rgba.data[p] > 0) nonZeroAlpha++;
        }
        expect(nonZeroAlpha).toBeGreaterThan(0);
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }, 45000);
});

import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  HYDRO_GLB_ASSET_SPECS,
  getGlbCacheDir,
  ensureGlbAsset,
} from "../src/server/pipeline/glbAssetGenerator";

describe("fal.ai Trellis AI-Generated .glb Asset Cache", () => {
  it("defines all required hero 3D specs for Hydroelectric Dam", () => {
    const required = [
      "hydro_turbine_runner",
      "hydro_copper_generator",
      "power_transformer",
      "transmission_pylon",
      "suburban_house_realistic",
    ];
    for (const req of required) {
      expect(HYDRO_GLB_ASSET_SPECS[req]).toBeDefined();
      expect(HYDRO_GLB_ASSET_SPECS[req].slug).toBe(req);
      expect(HYDRO_GLB_ASSET_SPECS[req].prompt.length).toBeGreaterThan(20);
    }
  });

  it("verifies all hero .glb assets exist in assets/glb_cache with valid glTF magic headers and > 500KB size", () => {
    const cacheDir = getGlbCacheDir();
    expect(fs.existsSync(cacheDir)).toBe(true);

    const required = [
      "hydro_turbine_runner",
      "hydro_copper_generator",
      "power_transformer",
      "transmission_pylon",
      "suburban_house_realistic",
    ];

    for (const req of required) {
      const glbPath = path.join(cacheDir, `${req}.glb`);
      expect(fs.existsSync(glbPath), `File ${glbPath} must exist in cache`).toBe(true);

      const stat = fs.statSync(glbPath);
      expect(stat.size).toBeGreaterThan(500 * 1024); // Each real mesh is > 500 KB

      // Verify glTF binary magic header "glTF" (0x46546C67)
      const buffer = Buffer.alloc(4);
      const fd = fs.openSync(glbPath, "r");
      fs.readSync(fd, buffer, 0, 4, 0);
      fs.closeSync(fd);
      expect(buffer.toString("ascii")).toBe("glTF");
    }
  });

  it("re-uses cached assets with $0 cost and cached: true", async () => {
    const spec = HYDRO_GLB_ASSET_SPECS["hydro_turbine_runner"];
    const result = await ensureGlbAsset(spec);
    expect(result.cached).toBe(true);
    expect(result.costUsd).toBe(0.0);
    expect(result.sizeBytes).toBeGreaterThan(500 * 1024);
    expect(fs.existsSync(result.path)).toBe(true);
  });
});

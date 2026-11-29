import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

describe("Kenney CC0 Asset Manifest & Models Verification", () => {
  const manifestPath = path.resolve(process.cwd(), "assets", "blender", "manifest.json");
  const modelsDir = path.resolve(process.cwd(), "assets", "blender", "models");

  it("manifest.json exists and contains genuine Kenney CC0 metadata", () => {
    expect(fs.existsSync(manifestPath)).toBe(true);
    const content = fs.readFileSync(manifestPath, "utf-8");
    const manifest = JSON.parse(content);

    expect(manifest.provider).toContain("Kenney");
    expect(manifest.license).toContain("CC0");
    expect(manifest.models).toBeDefined();

    const keys = Object.keys(manifest.models);
    expect(keys.length).toBeGreaterThanOrEqual(8);

    const requiredKeys = [
      "house.glb",
      "water_tower.glb",
      "tree.glb",
      "bush.glb",
      "rock_large.glb",
      "rock_small.glb",
      "cavern.glb",
    ];

    for (const rk of requiredKeys) {
      expect(manifest.models[rk], `Missing required model ${rk} in manifest`).toBeDefined();
    }
  });

  it("all models in manifest are genuine external artist-made CC0 models from kenney.nl", () => {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));

    for (const [name, meta] of Object.entries<any>(manifest.models)) {
      expect(meta.procedural).toBe(false);
      expect(meta.origin).toContain("Kenney");
      expect(meta.source_pack_url).toMatch(/^https:\/\/kenney\.nl\/assets\//);
      expect(meta.filesize_kb).toBeGreaterThan(1.0);
      expect(meta.triangle_count).toBeGreaterThan(10);

      const filePath = path.join(modelsDir, name);
      expect(fs.existsSync(filePath), `Asset file ${filePath} must exist on disk`).toBe(true);
      const stat = fs.statSync(filePath);
      expect(stat.size).toBeGreaterThan(1024); // at least 1 KB
    }
  });
});

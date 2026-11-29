import fs from "node:fs";
import path from "node:path";
import { env } from "@/server/env";
import { GeminiImageProvider } from "@/server/providers/gemini";
import type { Recorder } from "@/server/pipeline/types";

export interface GlbAssetSpec {
  slug: string;
  prompt: string;
}

export const HYDRO_GLB_ASSET_SPECS: Record<string, GlbAssetSpec> = {
  hydro_turbine_runner: {
    slug: "hydro_turbine_runner",
    prompt:
      "Single isolated industrial hydro turbine runner wheel made of polished brass and cast steel with curved impeller blades, centered, clean 3/4 isometric perspective view, pure solid white background, studio lighting, no shadows, no floor, no text, sharp mechanical silhouette, photorealistic product render.",
  },
  hydro_copper_generator: {
    slug: "hydro_copper_generator",
    prompt:
      "Single isolated cutaway industrial cylindrical electric generator showing bright glowing copper stator coil windings and central steel rotor shaft, centered, clean 3/4 isometric perspective view, pure solid white background, studio lighting, no shadows, no floor, no text, sharp mechanical silhouette, photorealistic product render.",
  },
  power_transformer: {
    slug: "power_transformer",
    prompt:
      "Single isolated industrial high-voltage electrical step-up transformer tank with prominent ribbed metal cooling radiator fins and glazed ceramic insulator bushings on top, centered, clean 3/4 isometric perspective view, pure solid white background, studio lighting, no shadows, no floor, no text, sharp mechanical silhouette, photorealistic product render.",
  },
  transmission_pylon: {
    slug: "transmission_pylon",
    prompt:
      "Single isolated steel lattice electrical transmission tower with cross-arms and ceramic suspension insulators, centered, clean 3/4 isometric perspective view, pure solid white background, studio lighting, no shadows, no floor, no text, sharp mechanical silhouette, photorealistic product render.",
  },
  suburban_house_realistic: {
    slug: "suburban_house_realistic",
    prompt:
      "Single isolated photorealistic two-story suburban house with terracotta shingle roof tiles, detailed brick and stucco exterior walls, framed glass windows with wooden shutters, and a front entry door with small porch, centered, clean 3/4 isometric perspective view, pure solid white background, studio lighting, no shadows, no floor, no text, sharp architectural silhouette, high-end 3D model render.",
  },
};

/**
 * Returns the absolute path to the local glb cache directory: assets/glb_cache
 */
export function getGlbCacheDir(): string {
  const cacheDir = path.resolve(process.cwd(), "assets", "glb_cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  return cacheDir;
}

/**
 * Ensures a .glb 3D asset exists in assets/glb_cache/<slug>.glb:
 * 1. If cache hit (file exists and > 0 bytes): reuses immediately at $0 cost.
 * 2. If cache miss:
 *    a) Generates a clean 1:1 studio reference PNG with Gemini / Imagen.
 *    b) Submits image to FAL_3D_MODEL (fal-ai/trellis), polls queue until complete.
 *    c) Downloads the returned .glb mesh to assets/glb_cache/<slug>.glb.
 *    d) Records actual spend ($0.02) via recorder.
 */
export async function ensureGlbAsset(
  spec: GlbAssetSpec,
  rec?: Recorder,
): Promise<{ path: string; cached: boolean; sizeBytes: number; costUsd: number }> {
  const cacheDir = getGlbCacheDir();
  const glbPath = path.join(cacheDir, `${spec.slug}.glb`);

  // 1. Check persistent cache
  if (fs.existsSync(glbPath)) {
    const stat = fs.statSync(glbPath);
    if (stat.size > 100) {
      console.log(`[GLB Cache HIT] ${spec.slug}.glb (${(stat.size / 1024).toFixed(1)} KB) -> reusing`);
      return { path: glbPath, cached: true, sizeBytes: stat.size, costUsd: 0.0 };
    }
  }

  const e = env();
  const falKey = e.FAL_KEY;
  const falModel = e.FAL_3D_MODEL || "fal-ai/trellis";

  // Mock / offline fallback: if in mock mode or no FAL_KEY, copy fallback mock glb
  if (e.MOCK_MODE || !falKey) {
    console.log(`[GLB Mock Fallback] ${spec.slug} (MOCK_MODE=${e.MOCK_MODE}, hasFalKey=${Boolean(falKey)})`);
    const mockSrc = path.resolve(process.cwd(), "assets", "blender", "kenney", "city_industrial", "Models", "GLB format", "large_tank.glb");
    if (fs.existsSync(mockSrc)) {
      fs.copyFileSync(mockSrc, glbPath);
    } else {
      // create minimal dummy glb header
      fs.writeFileSync(glbPath, Buffer.from("glTF\x02\x00\x00\x00\x14\x00\x00\x00JSON{}", "utf-8"));
    }
    const stat = fs.statSync(glbPath);
    return { path: glbPath, cached: false, sizeBytes: stat.size, costUsd: 0.0 };
  }

  console.log(`\n[GLB Generating] ${spec.slug} via Gemini (1:1 Studio Ref) + fal.ai (${falModel})...`);

  // 2a. Generate 1:1 Studio Reference Image via GeminiImageProvider
  const refPngPath = path.join(cacheDir, `${spec.slug}_ref.png`);
  const imageClient = new GeminiImageProvider();

  const studioPrompt = [
    spec.prompt,
    "Strictly pure solid solid solid plain white background (#FFFFFF).",
    "No floor, no shadows, no ground plane, no drop shadow, no watermark, no text.",
    "Sharp mechanical product silhouette, high resolution photorealistic studio 3D render.",
  ].join("\n");

  const imgResult = await imageClient.textToImage({
    prompt: studioPrompt,
    size: { width: 1024, height: 1024 },
    outPath: refPngPath,
  });

  if (rec && typeof rec.recordCost === "function") {
    await rec.recordCost({
      provider: "gemini",
      model: imgResult.meta?.model || "gemini-2.5-flash-image",
      units: 1,
      estUsd: 0.039,
      actualUsd: 0.039,
    });
  }

  const pngBytes = fs.readFileSync(refPngPath);
  const base64Data = `data:image/png;base64,${pngBytes.toString("base64")}`;

  // 2b. Submit to fal.ai queue
  console.log(`[fal.ai Trellis] Submitting image for ${spec.slug} to ${falModel}...`);
  const submitRes = await fetch(`https://queue.fal.run/${falModel}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${falKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      image_url: base64Data,
      texture_size: 1024,
      mesh_simplify: 0.95,
    }),
  });

  if (!submitRes.ok) {
    const errText = await submitRes.text();
    throw new Error(`fal.ai Trellis submission failed (${submitRes.status}): ${errText}`);
  }

  const submitJson = (await submitRes.json()) as {
    request_id: string;
    status_url: string;
    response_url: string;
  };

  const statusUrl = submitJson.status_url;
  const responseUrl = submitJson.response_url;

  // 2c. Poll queue until completed
  const t0 = Date.now();
  const timeoutMs = 180_000;
  let completed = false;

  while (Date.now() - t0 < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const statusRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${falKey}` },
    });

    if (!statusRes.ok) continue;
    const statusJson = (await statusRes.json()) as { status: string };

    if (statusJson.status === "COMPLETED") {
      completed = true;
      break;
    }
    if (statusJson.status === "FAILED") {
      throw new Error(`fal.ai Trellis generation failed for ${spec.slug}: ${JSON.stringify(statusJson)}`);
    }
  }

  if (!completed) {
    throw new Error(`fal.ai Trellis generation timed out after ${timeoutMs / 1000}s for ${spec.slug}`);
  }

  // 2d. Fetch response and extract model_mesh.url
  const respRes = await fetch(responseUrl, {
    headers: { Authorization: `Key ${falKey}` },
  });

  if (!respRes.ok) {
    const errText = await respRes.text();
    throw new Error(`fal.ai Trellis result fetch failed (${respRes.status}): ${errText}`);
  }

  const respJson = (await respRes.json()) as {
    model_mesh?: { url: string };
  };

  const glbUrl = respJson.model_mesh?.url;
  if (!glbUrl) {
    throw new Error(`fal.ai Trellis response missing model_mesh.url: ${JSON.stringify(respJson)}`);
  }

  console.log(`[fal.ai Trellis] Downloading 3D mesh from ${glbUrl}...`);
  const glbDownloadRes = await fetch(glbUrl);
  if (!glbDownloadRes.ok) {
    throw new Error(`Failed to download GLB from ${glbUrl}: status ${glbDownloadRes.status}`);
  }

  const glbBuffer = Buffer.from(await glbDownloadRes.arrayBuffer());
  fs.writeFileSync(glbPath, glbBuffer);
  const stat = fs.statSync(glbPath);
  console.log(`[fal.ai Trellis] Saved ${spec.slug}.glb (${(stat.size / 1024).toFixed(1)} KB)`);

  const falCostUsd = 0.02;
  if (rec && typeof rec.recordCost === "function") {
    await rec.recordCost({
      provider: "fal",
      model: falModel,
      units: 1,
      estUsd: falCostUsd,
      actualUsd: falCostUsd,
    });
  }

  return { path: glbPath, cached: false, sizeBytes: stat.size, costUsd: falCostUsd };
}

/**
 * Ensures all 5 Hydroelectric Dam hero 3D .glb assets are cached locally:
 * 1. hydro_turbine_runner
 * 2. hydro_copper_generator
 * 3. power_transformer
 * 4. transmission_pylon
 * 5. suburban_house_realistic
 */
export async function ensureHydroGlbAssets(
  rec?: Recorder,
): Promise<Record<string, { path: string; cached: boolean; sizeBytes: number; costUsd: number }>> {
  const results: Record<string, { path: string; cached: boolean; sizeBytes: number; costUsd: number }> = {};
  for (const [key, spec] of Object.entries(HYDRO_GLB_ASSET_SPECS)) {
    results[key] = await ensureGlbAsset(spec, rec);
  }
  return results;
}

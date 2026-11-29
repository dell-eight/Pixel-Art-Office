import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FlowPath, SystemGraph } from "@/shared/schemas";
import type { TextProvider } from "@/server/providers/types";

export interface PipeVisionParams {
  finalScenePath: string;
  system: SystemGraph;
  textProvider: TextProvider;
  model?: string;
  log?: (msg: string) => void | Promise<void>;
}

interface VisionPipeOutput {
  confidence: number;
  flowPaths: Array<{
    id: string;
    medium: string;
    terminal: string;
    points: Array<{ x: number; y: number }>;
  }>;
}

/**
 * Checks whether an (x, y) point on the 2160x3840 canvas is in open sky.
 * Open sky is defined as above ground (y < groundY) and outside any above-ground structure
 * (such as the water tower or the house).
 */
export function isPointInOpenSky(x: number, y: number, system: SystemGraph): boolean {
  const groundY = system.groundY || 2000;
  if (y >= groundY - 40) return false; // In underground or surface zone

  // Check if inside or touching any above-ground part
  for (const p of system.parts) {
    if (p.layer === "above" || p.kind.toLowerCase() === "tower" || p.kind.toLowerCase() === "house" || p.kind.toLowerCase() === "tank") {
      const margin = 80;
      if (
        x >= p.bbox.x - margin &&
        x <= p.bbox.x + p.bbox.w + margin &&
        y >= p.bbox.y - margin &&
        y <= p.bbox.y + p.bbox.h + margin
      ) {
        return false;
      }
    }
  }

  // Not inside any structure and above ground: in open sky!
  return true;
}

/**
 * Filters polyline points to remove any points that float in open sky.
 */
export function filterSkyPoints(points: Array<{ x: number; y: number }>, system: SystemGraph): Array<{ x: number; y: number }> {
  return points.filter((pt) => !isPointInOpenSky(pt.x, pt.y, system));
}

/**
 * Uses Gemini vision to inspect final-scene.png and extract the exact normalized
 * polyline coordinates of the drawn water pipes from source to sink.
 */
export async function extractPipeFlowPathsWithVision(params: PipeVisionParams): Promise<FlowPath[]> {
  const { finalScenePath, system, textProvider, log = () => undefined } = params;

  try {
    const imgBytes = await readFile(finalScenePath);
    const base64Data = imgBytes.toString("base64");

    const prompt = `You are inspecting a 9:16 vertical 3D cutaway diagram of a mechanical or fluid system.
Trace the centerline polyline of the visible open cutaway conduits/pipes carrying fluid or medium from the primary source to the output terminal.
Return JSON only in this exact format:
{
  "confidence": 0.85,
  "flowPaths": [
    {
      "id": "main_flow",
      "medium": "water",
      "terminal": "sink",
      "points": [
        {"x": 0.06, "y": 0.56},
        {"x": 0.28, "y": 0.56},
        {"x": 0.50, "y": 0.35},
        {"x": 0.85, "y": 0.53}
      ]
    }
  ]
}
Where x and y are normalized [0.0..1.0] coordinates along the exact centerline inside the visible conduits.
Strict rules:
1. Every point MUST lie inside a clearly visible pipe, channel, or chamber inlet/outlet.
2. NEVER return points in open sky, empty background, or outside the apparatus.
3. If no conduit is clearly visible in an area, do not add points there.`;

    const res = await textProvider.generateText({
      prompt,
      model: params.model,
      inlineImages: [{ mimeType: "image/png", data: base64Data }],
      temperature: 0.1,
    });

    // Parse JSON
    const jsonMatch = res.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      await log("[PIPE VISION] No JSON detected in vision response; using aligned system paths");
      return sanitizeSystemFlowPaths(system);
    }

    const parsed: VisionPipeOutput = JSON.parse(jsonMatch[0]);
    if (parsed.confidence >= 0.5 && parsed.flowPaths && parsed.flowPaths.length > 0) {
      const canvasWidth = 2160;
      const canvasHeight = 3840;

      const converted: FlowPath[] = [];
      for (const fp of parsed.flowPaths) {
        const rawPoints = fp.points.map((pt) => ({
          x: Math.round(pt.x * canvasWidth),
          y: Math.round(pt.y * canvasHeight),
        }));

        // Filter out any points in open sky
        const validPoints = filterSkyPoints(rawPoints, system);
        if (validPoints.length >= 2) {
          // Always ensure path originates at system source and reaches terminal
          validPoints.unshift({ x: system.source.x, y: system.source.y });
          if (!fp.terminal || fp.terminal === "sink") {
            validPoints.push({ x: system.sink.x, y: system.sink.y });
          }
          converted.push({
            id: fp.id || "vision_flow",
            medium: "water",
            terminal: fp.terminal || "sink",
            points: validPoints,
          });
        }
      }

      if (converted.length > 0) {
        await log(`[PIPE VISION] Extracted ${converted.length} flow path(s) aligned to drawn pipes (confidence: ${parsed.confidence})`);
        return converted;
      }
    }
  } catch (err: any) {
    await log(`[PIPE VISION] Vision alignment skipped: ${err?.message || err}`);
  }

  return sanitizeSystemFlowPaths(system);
}

/**
 * Sanitizes Dan's original flow paths so no points float in open sky.
 */
export function sanitizeSystemFlowPaths(system: SystemGraph): FlowPath[] {
  const result: FlowPath[] = [];
  for (const fp of system.flowPaths) {
    const cleanPoints = filterSkyPoints(fp.points, system);
    if (cleanPoints.length >= 2) {
      result.push({
        ...fp,
        points: cleanPoints,
      });
    }
  }
  return result.length > 0 ? result : system.flowPaths;
}

import fs from "node:fs";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { templatesDir } from "@/server/env";

export const HeroTemplateBeatSchema = z.object({
  id: z.string(),
  start: z.number().int().min(1),
  end: z.number().int().min(1),
  camera: z.string().default("HeroCamera"),
  purpose: z.string(),
});
export type HeroTemplateBeat = z.infer<typeof HeroTemplateBeatSchema>;

export const HeroTemplateManifestSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  topicKeywords: z.array(z.string()).min(1),
  blendFile: z.string(),
  previewStrip: z.string().optional(),
  previewVideo: z.string().optional(),
  fps: z.number().int().positive().default(30),
  totalFrames: z.number().int().positive(),
  brandPaletteVersion: z.string().default("1.0"),
  animatedObjects: z.array(z.string()).default([]),
  beats: z.array(HeroTemplateBeatSchema).min(1),
  templateDir: z.string().optional(),
});
export type HeroTemplateManifest = z.infer<typeof HeroTemplateManifestSchema>;

export function getTemplateBlendPath(manifest: HeroTemplateManifest): string {
  return path.join(manifest.templateDir || templatesDir(), manifest.blendFile);
}

export function getTemplatePreviewStripPath(manifest: HeroTemplateManifest): string | null {
  if (!manifest.previewStrip) return null;
  return path.join(manifest.templateDir || templatesDir(), manifest.previewStrip);
}

export function getTemplatePreviewVideoPath(manifest: HeroTemplateManifest): string | null {
  if (!manifest.previewVideo) return null;
  return path.join(manifest.templateDir || templatesDir(), manifest.previewVideo);
}

export interface BeatRetime {
  beatIndex: number;
  id: string;
  originalStart: number;
  originalEnd: number;
  originalFrames: number;
  originalDurationSec: number;
  targetDurationSec: number;
  scaleFactor: number;
  scaledFrames: number;
  newStart: number;
  newEnd: number;
  clamped: boolean;
}

export interface TemplateRetimePlan {
  templateId: string;
  fps: number;
  originalTotalFrames: number;
  newTotalFrames: number;
  beats: BeatRetime[];
}

let cachedManifests: HeroTemplateManifest[] | null = null;

export async function loadTemplateManifests(dir?: string): Promise<HeroTemplateManifest[]> {
  const searchDir = dir ?? templatesDir();
  if (!fs.existsSync(searchDir)) {
    return [];
  }
  const manifests: HeroTemplateManifest[] = [];

  async function scanDirectory(currentDir: string) {
    try {
      const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          await scanDirectory(fullPath);
        } else if (entry.isFile() && entry.name.endsWith(".template.json")) {
          try {
            const content = await readFile(fullPath, "utf-8");
            const json = JSON.parse(content);
            const parsed = HeroTemplateManifestSchema.parse(json);
            parsed.templateDir = currentDir;
            manifests.push(parsed);
          } catch (err) {
            console.warn(`[TemplateRegistry] Failed parsing manifest ${entry.name}:`, err);
          }
        }
      }
    } catch (err) {
      console.warn(`[TemplateRegistry] Failed scanning directory ${currentDir}:`, err);
    }
  }

  await scanDirectory(searchDir);
  cachedManifests = manifests;
  return manifests;
}

export async function getTemplateById(id: string, dir?: string): Promise<HeroTemplateManifest | null> {
  const manifests = await loadTemplateManifests(dir);
  return manifests.find((m) => m.id === id) ?? null;
}

export function matchTopicKeywords(topic: string, manifest: HeroTemplateManifest): boolean {
  const cleanTopic = topic.toLowerCase();
  for (const kw of manifest.topicKeywords) {
    const cleanKw = kw.toLowerCase().trim();
    if (!cleanKw) continue;
    // Word boundary or substring match
    if (cleanTopic.includes(cleanKw)) {
      return true;
    }
    const kwWords = cleanKw.split(/\s+/).filter(Boolean);
    if (kwWords.length > 1 && kwWords.every((w) => cleanTopic.includes(w))) {
      return true;
    }
  }
  return false;
}

export async function matchTopicToTemplate(
  topic: string,
  options?: { dir?: string; textProvider?: any },
): Promise<HeroTemplateManifest | null> {
  const manifests = await loadTemplateManifests(options?.dir);
  if (manifests.length === 0) return null;

  // 1. Keyword / alias match
  for (const manifest of manifests) {
    if (matchTopicKeywords(topic, manifest)) {
      return manifest;
    }
  }

  // 2. Simple LLM check if keyword didn't match and provider is available
  if (options?.textProvider && typeof options.textProvider.generate === "function") {
    try {
      const summaryList = manifests.map(
        (m) =>
          `ID: ${m.id}, Name: ${m.name || m.id}, Keywords: [${m.topicKeywords.join(", ")}], Description/Beats: ${m.beats.map((b) => b.purpose).join("; ")}`,
      );
      const prompt = `You are evaluating whether an explainer reel topic matches an existing pre-built 3D template.
Topic: "${topic}"

Available Templates:
${summaryList.join("\n")}

Respond ONLY with JSON: {"matched": true, "templateId": "<template_id>"} if the topic is directly about that mechanism, or {"matched": false, "templateId": null} if it is a different mechanism (e.g. coffee machine vs toilet).`;

      const res = await options.textProvider.generate({
        messages: [{ role: "user", content: prompt }],
      });
      const match = res.text?.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (parsed.matched && parsed.templateId) {
          const found = manifests.find((m) => m.id === parsed.templateId);
          if (found) return found;
        }
      }
    } catch {
      // LLM check optional fallback
    }
  }

  return null;
}

export const MIN_SPEED_SCALE = 0.8;
export const MAX_SPEED_SCALE = 1.3;

export function calculateRetime(
  beats: HeroTemplateBeat[],
  voiceDurationsSec: number[],
  fps = 30,
  limits: { minScale?: number; maxScale?: number } = {},
): TemplateRetimePlan {
  const minScale = limits.minScale ?? MIN_SPEED_SCALE;
  const maxScale = limits.maxScale ?? MAX_SPEED_SCALE;

  const retimeBeats: BeatRetime[] = [];
  let currentStart = 1;

  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i];
    const origFrames = beat.end - beat.start + 1;
    const origDurationSec = origFrames / fps;
    const targetDurSec = voiceDurationsSec[i] && voiceDurationsSec[i] > 0
      ? voiceDurationsSec[i]
      : origDurationSec;

    const rawScale = targetDurSec / origDurationSec;
    let scaleFactor = rawScale;
    let clamped = false;

    if (scaleFactor < minScale) {
      scaleFactor = minScale;
      clamped = true;
    } else if (scaleFactor > maxScale) {
      scaleFactor = maxScale;
      clamped = true;
    }

    const scaledFrames = Math.max(15, Math.round(origFrames * scaleFactor));
    const newStart = currentStart;
    const newEnd = currentStart + scaledFrames - 1;
    currentStart = newEnd + 1;

    retimeBeats.push({
      beatIndex: i,
      id: beat.id,
      originalStart: beat.start,
      originalEnd: beat.end,
      originalFrames: origFrames,
      originalDurationSec: Number(origDurationSec.toFixed(3)),
      targetDurationSec: Number(targetDurSec.toFixed(3)),
      scaleFactor: Number(scaleFactor.toFixed(3)),
      scaledFrames,
      newStart,
      newEnd,
      clamped,
    });
  }

  const origTotalFrames = beats.length > 0 ? beats[beats.length - 1].end : 0;
  const newTotalFrames = retimeBeats.length > 0 ? retimeBeats[retimeBeats.length - 1].newEnd : 0;

  return {
    templateId: beats[0]?.id ? beats[0].id.split("_")[0] : "template",
    fps,
    originalTotalFrames: origTotalFrames,
    newTotalFrames,
    beats: retimeBeats,
  };
}

export function remapFrame(f: number, retimePlan: TemplateRetimePlan): number {
  if (retimePlan.beats.length === 0) return f;
  const first = retimePlan.beats[0];
  if (f <= first.originalStart) return first.newStart;
  const last = retimePlan.beats[retimePlan.beats.length - 1];
  if (f >= last.originalEnd) return last.newEnd;

  for (const b of retimePlan.beats) {
    if (f >= b.originalStart && f <= b.originalEnd) {
      const origSpan = b.originalEnd - b.originalStart;
      if (origSpan <= 0) return b.newStart;
      const u = (f - b.originalStart) / origSpan;
      return b.newStart + u * (b.newEnd - b.newStart);
    }
  }
  return f;
}

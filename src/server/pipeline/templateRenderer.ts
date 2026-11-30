import fs from "node:fs";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import { detectBlender } from "./blenderRenderer";
import type { HeroTemplateManifest, TemplateRetimePlan } from "./templateRegistry";
import type { Recorder } from "./types";

const execFileAsync = promisify(execFile);

export interface RenderTemplateHeroParams {
  template: HeroTemplateManifest;
  blendPath: string;
  retimePlan: TemplateRetimePlan;
  outVideoPath: string;
  jobDir: string;
  fps?: number;
  samples?: number;
  rec?: Recorder;
  stageRunId?: string;
}

export interface RenderTemplateHeroResult {
  videoPath: string;
  renderTimeSec: number;
  totalFrames: number;
}

export async function renderTemplateHeroVideo(
  params: RenderTemplateHeroParams,
): Promise<RenderTemplateHeroResult> {
  const fps = params.fps ?? params.template.fps ?? 30;
  const totalFrames = params.retimePlan.newTotalFrames;
  const durSec = totalFrames / fps;
  const e = env();
  const bInfo = await detectBlender();

  await mkdir(path.dirname(params.outVideoPath), { recursive: true });

  if (e.MOCK_MODE || !bInfo.available) {
    // Mock mode: generate clean video
    await runFfmpeg([
      "-f", "lavfi",
      "-i", `color=c=0x1B2A3A:s=1080x1920:r=${fps}:d=${durSec.toFixed(2)}`,
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-y", params.outVideoPath,
    ]);
    return { videoPath: params.outVideoPath, renderTimeSec: 0.1, totalFrames };
  }

  const retimeJsonPath = path.join(params.jobDir, "retime_plan.json");
  await writeFile(retimeJsonPath, JSON.stringify(params.retimePlan, null, 2), "utf-8");

  const framesDir = path.join(params.jobDir, "template_frames");
  await mkdir(framesDir, { recursive: true });

  const retimeScriptPath = path.resolve(process.cwd(), "scripts", "blender", "retime_and_render_template.py");
  const samples = params.samples ?? 4;

  const tStart = Date.now();
  await execFileAsync(
    bInfo.executablePath,
    [
      "--background",
      "--python-exit-code", "1",
      params.blendPath,
      "--python", retimeScriptPath,
      "--",
      "--retime-json", retimeJsonPath,
      "--frames-dir", framesDir,
      "--out-video", params.outVideoPath,
      "--fps", String(fps),
      "--samples", String(samples),
    ],
    { timeout: 600000, maxBuffer: 10 * 1024 * 1024 },
  );

  const framePattern = path.join(framesDir, "frame_%04d.png");
  await runFfmpeg([
    "-framerate", String(fps),
    "-i", framePattern,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "18",
    "-pix_fmt", "yuv420p",
    "-y", params.outVideoPath,
  ]);

  const renderTimeSec = (Date.now() - tStart) / 1000;
  return { videoPath: params.outVideoPath, renderTimeSec, totalFrames };
}

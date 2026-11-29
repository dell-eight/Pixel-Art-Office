import { readFile, writeFile } from "node:fs/promises";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { assembleVideoReel } from "./videoAssembly";
import { runCachedVideoStep } from "./videoCache";
import { resolveVideoProvider } from "@/server/providers/videoResolver";
import { buildExportBundle } from "./exportBundle";
import { SocialSchema, type ShotPlan } from "@/shared/schemas";

export async function rerollVideoShot(params: {
  jobId: string;
  shotIndex: number;
  motionPrompt?: string;
  cameraMove?: string;
}): Promise<{
  clipPath: string;
  finalMp4Path: string;
  draftMp4Path: string;
  posterJpgPath: string;
  durationSec: number;
}> {
  const { jobId, shotIndex, motionPrompt, cameraMove } = params;
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: { artifacts: true, stageRuns: true },
  });
  if (!job) {
    throw new Error(`Job not found: ${jobId}`);
  }

  const jobDir = path.join(dataDir(), "jobs", jobId);
  const videoDir = path.join(jobDir, "video");
  const clipsDir = path.join(jobDir, "clips");
  const kfDir = path.join(jobDir, "keyframes");
  const audioDir = path.join(jobDir, "audio");
  const cacheDir = path.join(dataDir(), "jobs", ".video-cache");

  // Load existing shotPlan
  const planPath = path.join(jobDir, "shotPlan.json");
  const planRaw = await readFile(planPath, "utf-8");
  const shotPlan = JSON.parse(planRaw) as ShotPlan;

  const targetShot = shotPlan.shots.find((s) => s.index === shotIndex);
  if (!targetShot) {
    throw new Error(`Shot index ${shotIndex} not found in shotPlan (0..${shotPlan.shots.length - 1})`);
  }

  if (motionPrompt) targetShot.motionPrompt = motionPrompt;
  if (cameraMove && ["push-in", "pan", "orbit", "static"].includes(cameraMove)) {
    targetShot.cameraMove = cameraMove as "push-in" | "pan" | "orbit" | "static";
  }

  const firstFramePath = path.join(kfDir, `k${String(targetShot.firstKeyframeIndex).padStart(2, "0")}.png`);
  const lastFramePath = path.join(kfDir, `k${String(targetShot.lastKeyframeIndex).padStart(2, "0")}.png`);
  const outClipPath = path.join(clipsDir, `shot${shotIndex}.mp4`);

  const videoProvider = resolveVideoProvider();
  const model = env().VIDU_MODEL || "viduq1";

  // Re-render single shot
  const stepRes = await runCachedVideoStep({
    provider: videoProvider,
    model,
    cacheDir,
    outPath: outClipPath,
    firstFramePath,
    lastFramePath,
    prompt: targetShot.motionPrompt,
    seconds: targetShot.durationSec,
    cameraMove: targetShot.cameraMove,
    timeoutMs: env().VIDEO_TIMEOUT_MS,
  });

  // Collect all clip paths
  const clipPaths = shotPlan.shots.map((s) => path.join(clipsDir, `shot${s.index}.mp4`));
  const voiceoverPath = path.join(audioDir, "voiceover.mp3");
  const captionsAssPath = path.join(audioDir, "captions.ass");

  // Re-assemble draft.mp4, final.mp4, and poster.jpg
  const assembly = await assembleVideoReel({
    jobVideoDir: videoDir,
    shots: shotPlan.shots,
    clipPaths,
    voiceoverPath,
    captionsAssPath,
    totalDurationSec: shotPlan.totalDurationSec,
  });

  // Update artifacts
  await prisma.artifact.create({
    data: {
      jobId,
      kind: "clip",
      path: outClipPath,
      mime: "video/mp4",
      metaJson: JSON.stringify({
        beat: targetShot.beatIndex,
        seconds: targetShot.durationSec,
        cached: stepRes.cached,
        rerolled: true,
      }),
    },
  });

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "final_video",
      path: assembly.finalMp4Path,
      mime: "video/mp4",
      metaJson: JSON.stringify({ durationSec: assembly.totalDurationSec }),
    },
  });

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "draft_video",
      path: assembly.draftMp4Path,
      mime: "video/mp4",
      metaJson: JSON.stringify({ durationSec: assembly.totalDurationSec }),
    },
  });

  await prisma.logEntry.create({
    data: {
      jobId,
      employeeId: "animator",
      level: "info",
      message: `Rerolled video shot ${shotIndex}: "${targetShot.motionPrompt.slice(0, 40)}..." (${targetShot.durationSec}s)`,
    },
  });

  // If export bundle already exists, rebuild it with the re-rendered final.mp4 and updated poster/cover
  const exportDir = path.join(jobDir, "export");
  if (fs.existsSync(exportDir)) {
    try {
      const socialPath = path.join(jobDir, "social.json");
      if (fs.existsSync(socialPath)) {
        const raw = await readFile(socialPath, "utf-8");
        const parsedSocial = SocialSchema.parse(JSON.parse(raw));
        await buildExportBundle({
          jobId,
          jobDir,
          social: parsedSocial,
        });
      }
    } catch (err) {
      console.warn("Failed to rebuild export bundle after shot reroll:", err);
    }
  }

  return {
    clipPath: outClipPath,
    finalMp4Path: assembly.finalMp4Path,
    draftMp4Path: assembly.draftMp4Path,
    posterJpgPath: assembly.posterJpgPath,
    durationSec: assembly.totalDurationSec,
  };
}

export async function updateJobShotPlan(params: {
  jobId: string;
  shotPlan: ShotPlan;
}): Promise<{
  planPath: string;
  shotPlan: ShotPlan;
}> {
  const { jobId, shotPlan } = params;
  const jobDir = path.join(dataDir(), "jobs", jobId);
  const planPath = path.join(jobDir, "shotPlan.json");

  await writeFile(planPath, JSON.stringify(shotPlan, null, 2), "utf-8");

  await prisma.logEntry.create({
    data: {
      jobId,
      employeeId: "animator",
      level: "info",
      message: `Updated ShotPlan: saved version with ${shotPlan.shots.length} shots (${shotPlan.totalDurationSec}s total)`,
    },
  });

  return { planPath, shotPlan };
}

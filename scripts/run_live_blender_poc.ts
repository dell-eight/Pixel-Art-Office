import path from "node:path";
import { existsSync } from "node:fs";
import { copyFile as cpAsync, readFile as readAsync } from "node:fs/promises";
import { prisma } from "@/server/db";
import { dataDir } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { detectBlender } from "@/server/pipeline/blenderRenderer";
import { runFfprobe } from "@/server/ffmpeg";
import { markJobFinished, markJobRunning } from "@/server/pipeline/queue";
import type { Brief } from "@/shared/schemas";

async function main() {
  const blenderInfo = await detectBlender();
  console.log("================ BLENDER DETECTION ================");
  console.log(`Blender Available: ${blenderInfo.available}`);
  console.log(`Blender Path: ${blenderInfo.executablePath}`);
  console.log(`Blender Version: ${blenderInfo.version}`);
  console.log(`Render Engine: ${blenderInfo.engine}`);

  const topic = process.env.TOPIC || "How a Hydroelectric Dam Turns a River Into Electricity";
  const targetSeconds = process.env.TARGET_SECONDS ? parseInt(process.env.TARGET_SECONDS, 10) : 28;

  const brief: Brief & { standalone?: boolean; cli?: boolean } = {
    topic,
    mode: "build-up",
    renderer: "blender",
    targetSeconds,
    audience: "general",
    tone: "curious, friendly",
    platforms: ["tiktok", "instagram", "youtube", "facebook"],
    standalone: true,
    cli: true,
  };

  const title = `${topic} (Blender 3D)`;
  console.log("\nCreating fresh live Blender Build-Up job in database...");

  const job = await prisma.job.create({
    data: {
      title,
      briefJson: JSON.stringify(brief),
      mode: "build-up",
      state: "BRIEFED",
      mock: false,
    },
  });

  const jobId = job.id;
  markJobRunning(jobId);
  const jobDir = path.join(dataDir(), "jobs", jobId);
  console.log(`Job created: ${jobId}`);
  console.log(`Directory: ${jobDir}`);

  const rec = new DbRecorder(prisma, jobId, true, true, title, false);

  const tStart = Date.now();
  console.log("Starting pipeline execution (live API, Blender 30fps headless)...");
  let result: any;
  try {
    result = await runStateMachinePipeline(brief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: true,
      forceDraftTier: false,
    });
  } finally {
    markJobFinished(jobId);
  }
  const tEnd = Date.now();
  const pipelineTimeSec = ((tEnd - tStart) / 1000).toFixed(1);

  console.log("\n================ PIPELINE FINISHED ================");
  console.log(`Result state: ${result.state}`);
  console.log(`Total Pipeline Time: ${pipelineTimeSec}s`);

  const updatedJob = await prisma.job.findUnique({
    where: { id: jobId },
    include: { ledger: true },
  });

  const totalActual = updatedJob?.ledger?.reduce((acc: number, l: any) => acc + Number(l.actualUsd || 0), 0) ?? 0;
  const totalEst = updatedJob?.ledger?.reduce((acc: number, l: any) => acc + Number(l.estUsd || 0), 0) ?? 0;

  console.log(`Job ID: ${jobId}`);
  console.log(`Final State: ${updatedJob?.state}`);
  console.log(`Reel Duration: ${result.durationSec ?? "unknown"}s`);
  console.log(`Total Actual Cost USD: $${totalActual.toFixed(4)} (~₱${(totalActual * 57).toFixed(2)})`);
  console.log(`Total Est Cost USD: $${totalEst.toFixed(4)}`);

  console.log("\nCost Breakdown:");
  for (const l of updatedJob?.ledger || []) {
    console.log(`- ${l.provider} (${l.stage}): $${Number(l.actualUsd || 0).toFixed(4)} (${l.units} ${l.unit})`);
  }

  const finalMp4 = path.join(jobDir, "video", "final.mp4");
  const voiceoverMp3 = path.join(jobDir, "audio", "voiceover.mp3");
  const contactSheet = path.join(jobDir, "contact-sheet.jpg");
  const qcReportPath = existsSync(path.join(jobDir, "out", "qc-report.json"))
    ? path.join(jobDir, "out", "qc-report.json")
    : path.join(jobDir, "qc-report.json");
  console.log(`\nFinal MP4: ${finalMp4}`);
  console.log(`Voiceover MP3: ${voiceoverMp3}`);
  console.log(`Contact Sheet: ${contactSheet}`);

  if (existsSync(finalMp4)) {
    try {
      const probeVideo = await runFfprobe(finalMp4);
      console.log(`Video probe duration: ${probeVideo.durationSec}s`);
    } catch (err) {
      console.error("Video probe failed:", err);
    }
  }
  if (existsSync(voiceoverMp3)) {
    try {
      const probeAudio = await runFfprobe(voiceoverMp3);
      console.log(`Audio probe duration: ${probeAudio.durationSec}s`);
    } catch (err) {
      console.error("Audio probe failed:", err);
    }
  }

  if (existsSync(qcReportPath)) {
    try {
      const qc = JSON.parse(await readAsync(qcReportPath, "utf-8"));
      console.log("\nAutomated QC Results:");
      for (const check of qc.checks) {
        console.log(`- [${check.passed ? "PASS" : "FAIL"}] ${check.name}: ${check.actual} (${check.details ?? ""})`);
      }
    } catch {}
  }

  // Copy to brain artifact directory
  const brainDir = "C:\\Users\\User\\.gemini\\antigravity\\brain\\3bdd8384-fc54-4b69-bebf-8f171a3f6a21";
  if (existsSync(finalMp4)) {
    await cpAsync(finalMp4, path.join(brainDir, "final.mp4"));
    console.log("Copied final.mp4 to brain artifacts");
  }
  if (existsSync(contactSheet)) {
    await cpAsync(contactSheet, path.join(brainDir, "contact-sheet.jpg"));
    console.log("Copied contact-sheet.jpg to brain artifacts");
  }
}

main().catch((err) => {
  console.error("Pipeline run failed:", err);
  process.exit(1);
});

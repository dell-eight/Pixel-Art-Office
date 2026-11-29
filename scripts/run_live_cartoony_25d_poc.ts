import path from "node:path";
import { existsSync } from "node:fs";
import { copyFile as cpAsync, readFile as readAsync } from "node:fs/promises";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { runFfprobe } from "@/server/ffmpeg";
import { markJobFinished, markJobRunning } from "@/server/pipeline/queue";
import type { Brief } from "@/shared/schemas";

async function main() {
  const e = env();
  const falKey = e.FAL_KEY || process.env.FAL_KEY;
  console.log("================ CARTOONY 2.5D CUTAWAY RENDERER ================");
  console.log(`FAL_KEY configured: ${Boolean(falKey)}`);
  console.log(`OPENAI_API_KEY configured: ${Boolean(e.OPENAI_API_KEY || process.env.OPENAI_API_KEY)}`);
  console.log(`GEMINI_API_KEY configured: ${Boolean(e.GEMINI_API_KEY || process.env.GEMINI_API_KEY)}`);
  console.log(`Mode: Cartoony 2.5D Cutaway (OpenAI Scripting/Blueprint/QA + Nano Banana 2 2K Backwards Editing + 30fps Canvas)`);
  console.log(`Target Cost: ~₱32-₱35 ($0.58 USD) with ZERO video API spend`);

  const topic = process.env.TOPIC || "How an Espresso Machine Turns Cold Water Into Crema-Topped Espresso";
  const targetSeconds = process.env.TARGET_SECONDS ? parseInt(process.env.TARGET_SECONDS, 10) : 28;

  const brief: Brief & { standalone?: boolean; cli?: boolean } = {
    topic,
    mode: "build-up",
    renderer: "cartoony-25d-cutaway",
    targetSeconds,
    audience: "general",
    tone: "curious, friendly",
    platforms: ["tiktok", "instagram", "youtube", "facebook"],
    standalone: true,
    cli: true,
  };

  const title = `${topic} (Cartoony 2.5D Cutaway)`;
  console.log("\nCreating fresh live Cartoony 2.5D Cutaway Build-Up job in database...");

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
  console.log("Starting pipeline execution (live API: Nano Banana 2 2K + Gemini Vision + Canvas 2.5D)...");
  let result: any;
  try {
    result = await runStateMachinePipeline(brief, jobDir, rec, {
      autoApproveGates: true,
      enableCache: false,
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
    const probe = await runFfprobe(finalMp4);
    console.log(`Video probe duration: ${probe.durationSec}s`);
  }
  if (existsSync(voiceoverMp3)) {
    const probe = await runFfprobe(voiceoverMp3);
    console.log(`Audio probe duration: ${probe.durationSec}s`);
  }

  if (existsSync(qcReportPath)) {
    try {
      const qcJson = JSON.parse(await readAsync(qcReportPath, "utf-8"));
      console.log("\nAutomated QC Results:");
      for (const check of qcJson.checks || []) {
        console.log(`- [${check.passed ? "PASS" : "FAIL"}] ${check.name}: ${check.details} (${check.recommendation})`);
      }
    } catch (e) {
      console.warn("Could not parse qc report:", e);
    }
  }

  // Copy artifacts to brain artifacts directory for direct user inspection
  const brainDir = "C:/Users/User/.gemini/antigravity/brain/3bdd8384-fc54-4b69-bebf-8f171a3f6a21";
  if (existsSync(brainDir)) {
    if (existsSync(finalMp4)) {
      await cpAsync(finalMp4, path.join(brainDir, "final.mp4"));
      console.log("Copied final.mp4 to brain artifacts");
    }
    if (existsSync(contactSheet)) {
      await cpAsync(contactSheet, path.join(brainDir, "contact-sheet.jpg"));
      console.log("Copied contact-sheet.jpg to brain artifacts");
    }
    const rotorSprite = path.join(jobDir, "rotor_sprite.png");
    if (existsSync(rotorSprite)) {
      await cpAsync(rotorSprite, path.join(brainDir, "rotor_sprite.png"));
      console.log("Copied rotor_sprite.png to brain artifacts");
    }
    for (let i = 1; i <= 4; i++) {
      const kfPath = path.join(jobDir, `beat${i}.png`);
      if (existsSync(kfPath)) {
        await cpAsync(kfPath, path.join(brainDir, `beat${i}.png`));
        console.log(`Copied beat${i}.png to brain artifacts`);
      }
    }
  }
}

main().catch((err) => {
  console.error("FATAL ERROR in run_live_cartoony_25d_poc:", err);
  process.exit(1);
});

import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import type { Brief } from "@/shared/schemas";

async function main() {
  const brief: Brief = {
    topic: "How a water tower keeps your tap running",
    mode: "build-up",
    targetSeconds: 25,
    audience: "general",
    tone: "curious, friendly",
    platforms: ["tiktok", "instagram", "youtube", "facebook"],
  };

  const title = "How a water tower keeps your tap running";
  console.log("Creating fresh live Build-Up job in database...");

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
  const jobDir = path.join(dataDir(), "jobs", jobId);
  console.log(`Job created: ${jobId}`);
  console.log(`Directory: ${jobDir}`);

  const rec = new DbRecorder(prisma, jobId, true, true, title, false);

  console.log("Starting pipeline execution (live API, cache enabled)...");
  const result = await runStateMachinePipeline(brief, jobDir, rec, {
    autoApproveGates: true,
    enableCache: true, // Reuse cached images if available, generate if new
    forceDraftTier: false,
  });

  console.log("\n================ PIPELINE FINISHED ================");
  console.log(`Result state: ${result.state}`);

  const updatedJob = await prisma.job.findUnique({
    where: { id: jobId },
    include: { ledger: true },
  });

  const totalActual = updatedJob?.ledger?.reduce((acc: number, l: any) => acc + Number(l.actualUsd || 0), 0) ?? 0;
  const totalEst = updatedJob?.ledger?.reduce((acc: number, l: any) => acc + Number(l.estUsd || 0), 0) ?? 0;

  console.log(`Job ID: ${jobId}`);
  console.log(`Final State: ${updatedJob?.state}`);
  console.log(`Duration: ${result.durationSec ?? "unknown"}s`);
  console.log(`Total Actual Cost USD: $${totalActual.toFixed(4)} (~₱${(totalActual * 57).toFixed(2)})`);
  console.log(`Total Est Cost USD: $${totalEst.toFixed(4)}`);

  console.log("\nCost Breakdown:");
  for (const l of updatedJob?.ledger || []) {
    console.log(`- ${l.provider} (${l.stage}): $${Number(l.actualUsd || 0).toFixed(4)} (${l.units} ${l.unit})`);
  }

  const finalMp4 = path.join(jobDir, "video", "final.mp4");
  const voiceoverMp3 = path.join(jobDir, "audio", "voiceover.mp3");
  const contactSheet = path.join(jobDir, "contact-sheet.jpg");
  const qcReportPath = path.join(jobDir, "qc-report.json");
  console.log(`\nFinal MP4: ${finalMp4}`);
  console.log(`Voiceover MP3: ${voiceoverMp3}`);
  console.log(`Contact Sheet: ${contactSheet}`);

  const { existsSync } = await import("node:fs");
  const { runFfprobe } = await import("@/server/ffmpeg");
  if (existsSync(finalMp4)) {
    try {
      const probeVideo = await runFfprobe(finalMp4);
      console.log(`Video probe duration: ${probeVideo.format.duration}s`);
    } catch {}
  }
  if (existsSync(voiceoverMp3)) {
    try {
      const probeAudio = await runFfprobe(voiceoverMp3);
      console.log(`Audio probe duration: ${probeAudio.format.duration}s`);
    } catch {}
  }

  const { readFile: readAsync } = await import("node:fs/promises");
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
  const { copyFile: cpAsync } = await import("node:fs/promises");
  if (existsSync(finalMp4)) {
    await cpAsync(finalMp4, path.join(brainDir, "final.mp4"));
    console.log("Copied final.mp4 to brain artifacts");
  }
  if (existsSync(contactSheet)) {
    await cpAsync(contactSheet, path.join(brainDir, "contact-sheet.jpg"));
    console.log("Copied contact-sheet.jpg to brain artifacts");
  }
}

main()
  .catch((err) => {
    console.error("Pipeline run failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

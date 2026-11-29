import path from "node:path";
import { existsSync } from "node:fs";
import { copyFile, readFile } from "node:fs/promises";
import { prisma } from "@/server/db";
import { env, outputDir } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { runFfprobe } from "@/server/ffmpeg";
import { markJobFinished, markJobRunning } from "@/server/pipeline/queue";
import type { Brief } from "@/shared/schemas";

async function main() {
  const e = env();
  console.log("================ AI-GUIDED BLENDER 3D CUTAWAY (blender-cartoony-cutaway) ================");
  console.log(`OPENAI_API_KEY configured: ${Boolean(e.OPENAI_API_KEY || process.env.OPENAI_API_KEY)}`);
  console.log(`ELEVENLABS_API_KEY configured: ${Boolean(e.ELEVENLABS_API_KEY || process.env.ELEVENLABS_API_KEY)}`);

  const topic = process.env.TOPIC || "How an Espresso Machine Turns Cold Water Into Crema-Topped Espresso";
  const targetSeconds = process.env.TARGET_SECONDS ? parseInt(process.env.TARGET_SECONDS, 10) : 28;
  const artifactDir = process.env.ARTIFACT_DIR || "";

  const brief: Brief & { standalone?: boolean; cli?: boolean } = {
    topic,
    mode: "build-up",
    renderer: "blender-cartoony-cutaway",
    targetSeconds,
    audience: "general",
    tone: "curious, friendly",
    platforms: ["tiktok", "instagram", "youtube", "facebook"],
    standalone: true,
    cli: true,
  };

  const title = `${topic} (Blender Cartoony Cutaway)`;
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
  const jobDir = path.join(outputDir(), "jobs", jobId);
  console.log(`Job ID: ${jobId}`);
  console.log(`Job Dir: ${jobDir}`);

  const rec = new DbRecorder(prisma, jobId, true, true, title, false);
  const tStart = Date.now();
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
  const pipelineTimeSec = ((Date.now() - tStart) / 1000).toFixed(1);

  const updatedJob = await prisma.job.findUnique({
    where: { id: jobId },
    include: { ledger: true, artifacts: true },
  });

  const totalActual = updatedJob?.ledger?.reduce((acc: number, l: any) => acc + Number(l.actualUsd || 0), 0) ?? 0;
  console.log("\n================ PIPELINE FINISHED ================");
  console.log(`Result State: ${result.state} (DB: ${updatedJob?.state})`);
  console.log(`Pipeline Time: ${pipelineTimeSec}s`);
  console.log(`Reel Duration: ${result.durationSec ?? "unknown"}s`);
  console.log(`Total Actual Cost USD: $${totalActual.toFixed(4)} (~₱${(totalActual * 57).toFixed(2)})`);

  for (const l of updatedJob?.ledger || []) {
    console.log(`- ${l.provider} (${l.model}): $${Number(l.actualUsd || 0).toFixed(4)} (${l.units} ${l.unit})`);
  }

  const previewArtifact = updatedJob?.artifacts?.find((a: any) => a.kind === "preview_grid");
  if (previewArtifact?.metaJson) {
    console.log(`Preview Grid Meta: ${previewArtifact.metaJson}`);
  }

  const finalMp4 = path.join(jobDir, "video", "final.mp4");
  const previewGrid = path.join(jobDir, "preview_grid.jpg");
  const contactSheet = path.join(jobDir, "contact-sheet.jpg");
  const qcReportPath = existsSync(path.join(jobDir, "out", "qc-report.json"))
    ? path.join(jobDir, "out", "qc-report.json")
    : path.join(jobDir, "qc-report.json");

  if (existsSync(finalMp4)) {
    const probe = await runFfprobe(finalMp4);
    console.log(`Video Probe: ${probe.width}x${probe.height} @ ${probe.fps}fps, ${probe.durationSec}s`);
  }

  if (existsSync(qcReportPath)) {
    const qcJson = JSON.parse(await readFile(qcReportPath, "utf-8"));
    console.log(`\nAutomated QC (${qcJson.passed ? "ALL PASSED" : "ISSUES"}):`);
    for (const check of qcJson.checks || []) {
      console.log(`[${check.passed ? "PASS" : "FAIL"}] ${check.name}: ${check.actual}`);
    }
  }

  if (artifactDir) {
    if (existsSync(finalMp4)) await copyFile(finalMp4, path.join(artifactDir, "final.mp4"));
    if (existsSync(previewGrid)) await copyFile(previewGrid, path.join(artifactDir, "preview_grid.jpg"));
    if (existsSync(contactSheet)) await copyFile(contactSheet, path.join(artifactDir, "contact-sheet.jpg"));
    const videoReviewMd = path.join(jobDir, "video_review.md");
    if (existsSync(videoReviewMd)) await copyFile(videoReviewMd, path.join(artifactDir, "video_review.md"));
    console.log(`Copied artifacts to ${artifactDir}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

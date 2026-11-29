import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { outputDir } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { runFinalVideoCritic } from "@/server/pipeline/finalVideoCritic";

async function main() {
  const jobId = process.argv[2] || process.env.JOB_ID;
  if (!jobId) throw new Error("Usage: tsx scripts/run_final_critic_on_job.ts <jobId>");
  const jobDir = path.join(outputDir(), "jobs", jobId);
  const artifactDir = process.env.ARTIFACT_DIR || "";

  console.log(`[critic] Reviewing job ${jobId} in ${jobDir}...`);
  const script = JSON.parse(fs.readFileSync(path.join(jobDir, "script.json"), "utf-8"));
  const scenePlanPath = path.join(jobDir, "blender_scene_plan.json");
  const scenePlanJson = fs.existsSync(scenePlanPath) ? JSON.parse(fs.readFileSync(scenePlanPath, "utf-8")) : undefined;

  let beatStartsFrames: number[] | undefined;
  let beatEndsFrames: number[] | undefined;
  const scenePyPath = path.join(jobDir, "scene.py");
  if (fs.existsSync(scenePyPath)) {
    const pySrc = fs.readFileSync(scenePyPath, "utf-8");
    const bs = pySrc.match(/^BEAT_STARTS\s*=\s*(\[.*\])/m);
    const be = pySrc.match(/^BEAT_ENDS\s*=\s*(\[.*\])/m);
    if (bs) beatStartsFrames = JSON.parse(bs[1]);
    if (be) beatEndsFrames = JSON.parse(be[1]);
  }

  const rec = new DbRecorder(prisma, jobId, false, true, "Final Video Critic", false);
  const run = await prisma.stageRun.create({
    data: { jobId, stage: "QC", employeeId: "editor", status: "COMPLETED", inputHash: `critic-${Date.now()}` },
  });

  const review = await runFinalVideoCritic({
    jobId,
    jobDir,
    finalMp4Path: path.join(jobDir, "video", "final.mp4"),
    script,
    scenePlanJson,
    beatStartsFrames,
    beatEndsFrames,
    rec,
    stageRunId: run.id,
  });

  if (artifactDir && fs.existsSync(path.join(jobDir, "video_review.md"))) {
    fs.copyFileSync(path.join(jobDir, "video_review.md"), path.join(artifactDir, "video_review.md"));
  }
  console.log(JSON.stringify(review, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

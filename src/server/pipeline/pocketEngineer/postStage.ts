/**
 * Pocket Engineer post (Phase 9), run after Gate 3: SOCIAL (Sol) -> export bundle -> READY_TO_POST -> DONE.
 * Sol writes only the one-line answer; the app assembles the exact post text, fixes the five hashtags, turns the AI
 * label on and reserves the next free daily slot (same time every day, Asia/Manila). Posting stays manual in Meta Planner.
 */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import { computeGeminiTextActualUsd, GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { createZipArchive } from "@/server/pipeline/exportBundle";
import { generateValidated, sha256 } from "@/server/pipeline/llm";
import { PE_DEFAULT_POST_TIME, PE_POST_PROMPT_LINE } from "@/shared/pocketEngineer";
import { buildPePost, nextFreeSlot, orderPlatforms, toSocialPackage, type PePlatform, type PePost } from "@/shared/peSocial";
import { SocialSchema, type PeEpisodePlan, type Social } from "@/shared/schemas";
import { findPeExport } from "./editKit";
import type { PeEpisodeContext } from "./runEpisode";
import { loadStillsManifest, peMirrorDirs } from "./stills";
import type { PipelineResult } from "../stateMachine";

export interface PePostContext extends PeEpisodeContext {
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  /** daily slot "HH:mm" (Asia/Manila) */
  postTime: string;
  /** clock override (tests) */
  now?: () => Date;
}

const PeSocialLlmSchema = z.object({
  answer: z.string().min(8).max(220),
  pinnedComment: z.string().optional(),
});

export interface PePostStageOutput {
  post: PePost;
  social: Social;
}

export const postJsonPath = (jobDir: string) => path.join(jobDir, "post.json");

function buildBundleReadme(post: PePost): string {
  return [
    `Pocket Engineer - Episode ${post.episodeNumber}: ${post.machine}`,
    "============================================================",
    "",
    "Files:",
    "- final.mp4: the CapCut export",
    "- cover.jpg: shot 1, 1080x1920",
    "- post.txt: paste this into Meta Planner (Facebook first), then reuse it on TikTok, Shorts and Instagram",
    "- captions.srt: one word per cue",
    "- episode-plan.md: script, shot list, prompts, parts sheet",
    "",
    `Scheduled: ${post.scheduledFor} (${post.timezone}; the time is a hypothesis to test).`,
    `REMINDER: ${post.aiLabelReminder}`,
    "",
  ].join("\n");
}

/** final.mp4 + cover.jpg + post.txt + captions.srt + episode-plan.md -> <jobDir>/export/export.zip (and into the episode folder). */
export async function buildPeExportBundle(args: { plan: PeEpisodePlan; post: PePost; jobDir: string; outputRoot: string }) {
  const { plan, post, jobDir, outputRoot } = args;
  const episodeDir = path.dirname(peMirrorDirs(outputRoot, plan.episodeNumber, plan.machine).images);
  const exportDir = path.join(jobDir, "export");
  await mkdir(exportDir, { recursive: true });

  const finalSrc = await findPeExport(episodeDir);
  if (!finalSrc) throw new Error("There is no CapCut export to bundle");
  const stills = await loadStillsManifest(jobDir, plan);
  const coverSrc = stills.entries[plan.shots[0].images[0]]?.path;

  const files: Array<{ filePath: string; nameInZip: string }> = [];
  const add = (filePath: string, nameInZip: string) => files.push({ filePath, nameInZip });

  const finalDest = path.join(exportDir, "final.mp4");
  await copyFile(finalSrc, finalDest);
  add(finalDest, "final.mp4");

  if (coverSrc) {
    const cover = path.join(exportDir, "cover.jpg");
    await runFfmpeg(["-y", "-i", coverSrc, "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2", "-frames:v", "1", "-q:v", "2", cover]);
    add(cover, "cover.jpg");
  }

  const postTxt = path.join(exportDir, "post.txt");
  await writeFile(postTxt, post.postText + "\n");
  add(postTxt, "post.txt");

  const srt = path.join(jobDir, "audio", "captions.srt");
  const srtDest = path.join(exportDir, "captions.srt");
  await copyFile(srt, srtDest).catch(() => writeFile(srtDest, ""));
  add(srtDest, "captions.srt");

  const planMd = path.join(exportDir, "episode-plan.md");
  await copyFile(path.join(jobDir, "episode-plan.md"), planMd).catch(() => writeFile(planMd, ""));
  add(planMd, "episode-plan.md");

  const readme = path.join(exportDir, "README.txt");
  await writeFile(readme, buildBundleReadme(post));
  add(readme, "README.txt");

  const zipPath = path.join(exportDir, "export.zip");
  await createZipArchive(files, zipPath);
  // post text + schedule next to the media in the episode folder too
  await mkdir(episodeDir, { recursive: true });
  await writeFile(path.join(episodeDir, "post.txt"), post.postText + "\n");
  await writeFile(path.join(episodeDir, "post.json"), JSON.stringify(post, null, 2));
  await copyFile(zipPath, path.join(episodeDir, "post-pack.zip"));
  return { exportDir, zipPath, coverPath: coverSrc ? path.join(exportDir, "cover.jpg") : null, finalPath: finalDest, fileCount: files.length + 1 };
}

export async function runPeEpisodePost(ctx: PePostContext, plan: PeEpisodePlan): Promise<{ result: PipelineResult }> {
  const { rec, jobDir } = ctx;
  const skill = await ctx.loadSkill("socialManager");
  const platforms = orderPlatforms((ctx.brief.platforms ?? []) as PePlatform[]);

  /* ---------------- SOCIAL (Sol) ---------------- */
  const res = await ctx.executeStage<PePostStageOutput>(
    "SOCIAL",
    "socialManager",
    { pe: true, skillVersion: skill.version, hook: plan.hook, script: sha256(plan.script), platforms, time: ctx.postTime },
    async (runId) => {
      await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const user = [
        "PE_MODE: pocket-engineer",
        "PE_SOCIAL",
        `Episode ${plan.episodeNumber}: ${plan.machine}. Hook: ${plan.hook}`,
        `Script: ${plan.script}`,
        'Return JSON: {"answer": string (ONE line, the answer to the hook question, no hashtags), "pinnedComment": string (optional)}.',
        `The app adds the hook question, the line "${PE_POST_PROMPT_LINE}" and the hashtags itself.`,
      ].join("\n");
      const out = await generateValidated(ctx.text, { role: "socialManager", system: skill.prompt, user, params: skill.params }, PeSocialLlmSchema, { maxAttempts: 3, initialDelayMs: 200 });
      await rec.recordCost?.({
        stageRunId: runId,
        provider: out.meta.provider,
        model: out.meta.model,
        units: out.meta.units || 1,
        unit: out.meta.unit || "tokens",
        estUsd: GEMINI_TEXT_CALL_EST_USD,
        actualUsd: computeGeminiTextActualUsd(out.meta),
      });
      const now = ctx.now?.() ?? new Date();
      const scheduledFor = rec.reservePostSlot
        ? await rec.reservePostSlot((taken) => nextFreeSlot({ now, taken, time: ctx.postTime }))
        : nextFreeSlot({ now, time: ctx.postTime });
      const post = buildPePost(plan, out.value.answer, scheduledFor, out.value.pinnedComment);
      const social = SocialSchema.parse(toSocialPackage(post, platforms));
      return { post, social };
    },
  );
  const { post, social } = res.value;
  await mkdir(path.join(jobDir, "out"), { recursive: true });
  await writeFile(postJsonPath(jobDir), JSON.stringify(post, null, 2));
  await writeFile(path.join(jobDir, "social.json"), JSON.stringify(social, null, 2));
  await writeFile(path.join(jobDir, "out", "social.json"), JSON.stringify(social, null, 2));
  if (!res.cached) {
    await rec.artifact("social", path.join(jobDir, "social.json"), "application/json", { episodeNumber: post.episodeNumber });
    await rec.log("info", "socialManager", `[PE POST] episode ${post.episodeNumber} scheduled for ${post.scheduledFor} (${post.timezone}); AI label ON`);
  }

  /* ---------------- export bundle ---------------- */
  const bundle = await buildPeExportBundle({ plan, post, jobDir, outputRoot: ctx.outputRoot });
  if (!res.cached) {
    await rec.artifact("export_zip", bundle.zipPath, "application/zip", { fileCount: bundle.fileCount });
    if (bundle.coverPath) await rec.artifact("cover", bundle.coverPath, "image/jpeg");
    await ctx.handoff("socialManager", "POSTED", "Post pack ready → Meta Planner (by hand)");
  }

  /* ---------------- READY_TO_POST -> DONE ---------------- */
  await rec.setState("READY_TO_POST");
  await rec.setState("DONE");
  return { result: { state: "DONE", reelPath: bundle.finalPath, thumbnailPath: bundle.coverPath ?? undefined } };
}

/** Resolves the post settings from env. */
export function pePostSettings(options: { peOutputRoot?: string; pePostTime?: string; peNow?: () => Date }): Pick<PePostContext, "outputRoot" | "postTime" | "now"> {
  let outputRoot = "C:\\PocketEngineer_Outputs";
  let postTime = PE_DEFAULT_POST_TIME;
  try {
    const e = env();
    outputRoot = e.PE_OUTPUT_ROOT;
    postTime = e.PE_POST_TIME;
  } catch {
    // defaults
  }
  return { outputRoot: options.peOutputRoot ?? outputRoot, postTime: options.pePostTime ?? postTime, now: options.peNow };
}

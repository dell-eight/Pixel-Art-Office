/** Server glue for the Pocket Engineer stills routes: loads a job's plan + builds the generation deps. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { DbRecorder } from "@/server/pipeline/dbRecorder";
import { GEMINI_IMAGE_MODEL_DEFAULT } from "@/server/pipeline/budget";
import { getEmployeeSkill } from "@/server/pipeline/skills";
import { providers } from "@/server/providers/registry";
import { reviewPeImages, type PeImageReview } from "./imageReview";
import { PeEpisodePlanSchema, type PeEpisodePlan } from "@/shared/schemas";
import { loadStillsManifest, peMirrorDirs, type PeStillsDeps, type PeStillsManifest } from "./stills";
import { peVoiceSettings } from "./voiceStage";
import type { PeVoiceDeps } from "./voice";
import { peClipSettings } from "./clipsStage";
import type { PeClipsDeps } from "./clips";

export interface PeJobContext {
  plan: PeEpisodePlan;
  jobDir: string;
  deps: PeStillsDeps;
}

export async function loadPeJobContext(jobId: string): Promise<PeJobContext> {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw new Error("Job not found");
  const jobDir = path.join(dataDir(), "jobs", jobId);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path.join(jobDir, "episode-plan.json"), "utf8"));
  } catch {
    throw new Error("This job has no Pocket Engineer episode plan yet");
  }
  const parsed = PeEpisodePlanSchema.safeParse(raw);
  if (!parsed.success) throw new Error("episode-plan.json is invalid");
  const plan = parsed.data;
  if (!plan.prompts || plan.prompts.gemini.length === 0) throw new Error("The episode plan has no image prompts yet (anatomy/art planning not finished)");

  const e = env();
  const rec = new DbRecorder(prisma, jobId, false, false, job.title);
  return {
    plan,
    jobDir,
    deps: {
      provider: providers.image(),
      model: e.GEMINI_IMAGE_MODEL || GEMINI_IMAGE_MODEL_DEFAULT,
      cacheDir: path.join(dataDir(), "jobs", ".keyframe-cache"),
      jobDir,
      outputRoot: e.PE_OUTPUT_ROOT,
      imageSize: e.GEMINI_IMAGE_SIZE,
      timeoutMs: e.IMAGE_TIMEOUT_MS,
      checkBudget: rec.checkBudget,
      recordCost: (entry) => rec.recordCost(entry),
    },
  };
}

export async function readStillsView(jobId: string): Promise<{ plan: PeEpisodePlan; manifest: PeStillsManifest }> {
  const ctx = await loadPeJobContext(jobId);
  return { plan: ctx.plan, manifest: await loadStillsManifest(ctx.jobDir, ctx.plan) };
}

/** The Gate 2 review for a job. Code checks are re-run for free whenever the images changed; vision only on request. */
export async function reviewForJob(
  jobId: string,
  plan: PeEpisodePlan,
  manifest: PeStillsManifest,
  opts: { vision?: boolean; force?: boolean } = {},
): Promise<PeImageReview> {
  const jobDir = path.join(dataDir(), "jobs", jobId);
  if (!opts.vision) return reviewPeImages(plan, manifest, jobDir, { force: opts.force });
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  const rec = new DbRecorder(prisma, jobId, false, false, job?.title ?? "");
  const skill = await getEmployeeSkill("artDirector");
  return reviewPeImages(plan, manifest, jobDir, { force: opts.force, vision: { text: providers.text(), system: skill.prompt, rec } });
}

/** Everything the clip routes need: the plan, the stills, and the generation deps (Vidu only; mock in MOCK_MODE). */
export async function loadPeClipContext(jobId: string) {
  const base = await loadPeJobContext(jobId);
  const e = env();
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  const rec = new DbRecorder(prisma, jobId, false, false, job?.title ?? "");
  const settings = peClipSettings({}, path.join(dataDir(), "jobs", ".video-cache"), e.VIDEO_TIMEOUT_MS);
  const skill = await getEmployeeSkill("animator");
  const stills = await loadStillsManifest(base.jobDir, base.plan);
  const deps: PeClipsDeps = {
    provider: settings.video,
    model: settings.videoModel,
    cacheDir: settings.videoCacheDir,
    jobDir: base.jobDir,
    outputRoot: settings.outputRoot,
    resolution: settings.clipResolution,
    timeoutMs: settings.videoTimeoutMs,
    checkBudget: rec.checkBudget,
    recordCost: (entry) => rec.recordCost(entry),
    text: providers.text(),
    visionSystem: skill.prompt,
  };
  return { plan: base.plan, jobDir: base.jobDir, stills, deps };
}

/** The plan + generation deps for the voice route (ElevenLabs only; mock in MOCK_MODE). */
export async function loadPeVoiceContext(jobId: string) {
  const base = await loadPeJobContext(jobId);
  const e = env();
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  const rec = new DbRecorder(prisma, jobId, false, false, job?.title ?? "");
  const s = peVoiceSettings({}, path.join(dataDir(), "jobs", ".tts-cache"), e.AUDIO_TIMEOUT_MS);
  const deps: PeVoiceDeps = {
    provider: s.tts,
    model: s.ttsModel,
    cacheDir: s.ttsCacheDir,
    jobDir: base.jobDir,
    outputRoot: s.outputRoot,
    timeoutMs: s.audioTimeoutMs,
    checkBudget: rec.checkBudget,
    recordCost: (entry) => rec.recordCost(entry),
  };
  return { plan: base.plan, jobDir: base.jobDir, deps, jobState: job?.state ?? "" };
}

/** The episode folder (<PE_OUTPUT_ROOT>\Episode N <machine>) for a job. */
export async function peEpisodeDirFor(jobId: string): Promise<{ plan: PeEpisodePlan; jobDir: string; episodeDir: string; jobState: string }> {
  const base = await loadPeJobContext(jobId);
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  const dirs = peMirrorDirs(env().PE_OUTPUT_ROOT, base.plan.episodeNumber, base.plan.machine);
  return { plan: base.plan, jobDir: base.jobDir, episodeDir: path.dirname(dirs.images), jobState: job?.state ?? "" };
}

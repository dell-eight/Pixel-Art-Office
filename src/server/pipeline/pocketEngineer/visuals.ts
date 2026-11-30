/**
 * Pocket Engineer visuals (Phases 3-4), run after Gate 1 is approved:
 *   ANATOMY (Dan) -> ART_PLANNING (Dan) -> ILLUSTRATING (Mia) -> Gate 2 (KEYFRAME_REVIEW)
 * Gate 2 here only pauses for a human; the automated image review arrives in Phase 5.
 */
import { env } from "@/server/env";
import { GEMINI_IMAGE_MODEL_DEFAULT } from "@/server/pipeline/budget";
import type { ImageProvider } from "@/server/providers/types";
import type { PeEpisodePlan } from "@/shared/schemas";
import { runAnatomy } from "./anatomy";
import { runPeArtPlanning } from "./artPlan";
import { mirrorPlanToPlanning, writeEpisodePlanFiles } from "./episodePlan";
import { verifyAndReviseStills } from "./imageVerify";
import type { PeEpisodeContext } from "./runEpisode";
import type { PeEpisodeOutcome } from "./runEpisode";
import { reviewPeImages } from "./imageReview";
import { generatePeStills, loadStillsManifest, planPeStills, type PeStillEntry } from "./stills";

function isMockMode(): boolean {
  try {
    return env().MOCK_MODE;
  } catch {
    return false;
  }
}

export interface PeVisualsContext extends PeEpisodeContext {
  image: ImageProvider;
  imageCacheDir: string;
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  imageSize: string;
  imageModel?: string;
  imageTimeoutMs?: number;
  imageRetry?: { maxAttempts?: number; initialDelayMs?: number; backoffFactor?: number };
  /** Run the vision part of the Phase 5 image review (costs text-model calls). Default true. */
  imageVisionReview?: boolean;
}

interface StillsStageOutput {
  generated: string[];
  cached: string[];
  uploaded: string[];
  entries: Record<string, PeStillEntry>;
}

export async function runPeEpisodeVisuals(ctx: PeVisualsContext, approvedPlan: PeEpisodePlan): Promise<PeEpisodeOutcome> {
  const { rec, jobDir, handoff } = ctx;

  /* ---------------- ANATOMY ---------------- */
  const anatomy = await runAnatomy(ctx, approvedPlan);
  if (!anatomy.cached) await handoff("SCRIPT_REVIEW", "artDirector", "Gate 1 approved → Anatomy");

  /* ---------------- ART_PLANNING ---------------- */
  const art = await runPeArtPlanning(ctx, approvedPlan, anatomy.sheet);
  let plan = art.plan;
  const { mdPath, jsonPath } = await writeEpisodePlanFiles(jobDir, plan);
  await mirrorPlanToPlanning(ctx.outputRoot, plan);
  if (!art.cached) {
    await rec.artifact("episode-plan", mdPath, "text/markdown", { episodeNumber: plan.episodeNumber, machine: plan.machine });
    await rec.artifact("episode-plan-json", jsonPath, "application/json", { episodeNumber: plan.episodeNumber, machine: plan.machine });
    await rec.log("info", "artDirector", `[PE ART PLAN] ${plan.prompts?.gemini.length ?? 0} image prompts, ${plan.prompts?.vidu.length ?? 0} Vidu prompts, ${plan.partsSheet?.parts.length ?? 0} parts`);
    await handoff("artDirector", "illustrator", "Prompts ready → Illustrator");
  }

  /* ---------------- ILLUSTRATING (Mia) ---------------- */
  const stills = await ctx.executeStage<StillsStageOutput>(
    "ILLUSTRATING",
    "illustrator",
    { pe: true, prompts: plan.prompts, imageSize: ctx.imageSize },
    async (runId) => {
      const result = await generatePeStills(plan, {
        provider: ctx.image,
        model: ctx.imageModel ?? GEMINI_IMAGE_MODEL_DEFAULT,
        cacheDir: ctx.imageCacheDir,
        jobDir,
        outputRoot: ctx.outputRoot,
        imageSize: ctx.imageSize,
        timeoutMs: ctx.imageTimeoutMs,
        retry: ctx.imageRetry,
        checkBudget: ctx.rec.checkBudget,
        recordCost: ctx.rec.recordCost ? (e) => ctx.rec.recordCost!({ ...e, stageRunId: runId }) : undefined,
      });
      return {
        generated: result.generated,
        cached: result.cached,
        uploaded: result.uploaded,
        entries: result.manifest.entries,
      };
    },
  );
  if (!stills.cached) {
    for (const e of Object.values(stills.value.entries)) {
      await rec.artifact("pe-still", e.path, "image/png", { stem: e.stem, source: e.source, width: e.width, height: e.height });
    }
    await rec.log("info", "illustrator", `[PE STILLS] ${stills.value.generated.length} rendered, ${stills.value.cached.length} from cache, ${stills.value.uploaded.length} uploaded`);
    await handoff("illustrator", "KEYFRAME_REVIEW", "Stills ready → Gate 2 (Image Review)");
  }

  /* ---------------- Verify and revise (AI review, at most 2 revision rounds, before Gate 2 and before any clip credits) ---------------- */
  const skill = await ctx.loadSkill("artDirector");
  const stillsDeps = {
    provider: ctx.image,
    model: ctx.imageModel ?? GEMINI_IMAGE_MODEL_DEFAULT,
    cacheDir: ctx.imageCacheDir,
    jobDir,
    outputRoot: ctx.outputRoot,
    imageSize: ctx.imageSize,
    timeoutMs: ctx.imageTimeoutMs,
    retry: ctx.imageRetry,
    checkBudget: ctx.rec.checkBudget,
    recordCost: ctx.rec.recordCost ? (e: Parameters<NonNullable<typeof ctx.rec.recordCost>>[0]) => ctx.rec.recordCost!(e) : undefined,
  };
  let review;
  if (ctx.imageVisionReview === false || isMockMode()) {
    // Mock runs (mock image + text providers) keep the plain one-pass review: nothing to verify or revise.
    review = await reviewPeImages(plan, await loadStillsManifest(jobDir, plan), jobDir, {
      vision: ctx.imageVisionReview === false ? undefined : { text: ctx.text, system: skill.prompt, rec: ctx.rec },
    });
  } else {
    const verified = await verifyAndReviseStills(plan, stillsDeps, { text: ctx.text, system: skill.prompt, rec: ctx.rec }, {
      log: (m) => rec.log("info", "illustrator", m),
    });
    plan = verified.plan;
    review = verified.review;
    await rec.log(
      verified.passed ? "info" : "warn",
      "illustrator",
      `[PE IMAGE VERIFY] ${verified.passed ? "verified" : `${verified.remaining.length} issue(s) left`} after ${verified.revisionsUsed} revision(s)`,
    );
  }
  const manifest = await loadStillsManifest(jobDir, plan);
  if (review.flags.length > 0) {
    const list = review.flags.map((f) => `- ${f.message}`).join("\n").slice(0, 1200);
    await rec.log("warn", "illustrator", `[PE IMAGE REVIEW] ${review.flags.length} flag(s):\n${list}`);
  } else {
    await rec.log("info", "illustrator", "[PE IMAGE REVIEW] no flags");
  }

  /* ---------------- Gate 2 (human) ---------------- */
  let decision = rec.getGateDecision ? await rec.getGateDecision("KEYFRAME_REVIEW") : null;
  if (!decision && ctx.autoApprove) decision = { decision: "approved", comment: "Auto-approved stills" };
  if (decision?.decision === "rejected") {
    const reason = `Stills rejected at gate: ${decision.comment ?? "No feedback given"}`;
    await rec.log("warn", "illustrator", reason);
    await rec.setState("REJECTED", reason);
    return { proceed: false, result: { state: "REJECTED", error: reason } };
  }
  if (!decision || decision.decision === "waiting" || decision.decision === "request_changes") {
    await rec.setState("KEYFRAME_REVIEW");
    await rec.gateWaiting?.(
      "KEYFRAME_REVIEW",
      decision?.decision === "request_changes" ? "Revised stills ready for Gate 2 review" : "Waiting for human approval at KEYFRAME_REVIEW",
    );
    await rec.log("info", "illustrator", "Pipeline paused at KEYFRAME_REVIEW human gate (Pocket Engineer stills)");
    return { proceed: false, result: { state: "KEYFRAME_REVIEW", waitingGate: "KEYFRAME_REVIEW" } };
  }
  // Approving is blocked only by a missing image; every flag is a warning the reviewer can override with a note.
  const missing = planPeStills(plan).filter((s) => !manifest.entries[s.stem]).map((s) => s.stem);
  if (missing.length > 0) {
    await rec.setState("KEYFRAME_REVIEW");
    await rec.gateWaiting?.("KEYFRAME_REVIEW", `Cannot approve: missing images ${missing.join(", ")}`);
    return { proceed: false, result: { state: "KEYFRAME_REVIEW", waitingGate: "KEYFRAME_REVIEW" } };
  }
  await rec.log("info", null, `Gate KEYFRAME_REVIEW passed: ${decision.comment ?? "Approved"}`);
  return { proceed: true, plan };
}


/** Resolves the PE image settings from pipeline options + env (env() may be unavailable in minimal test contexts). */
export function peVisualSettings(
  options: { peOutputRoot?: string; imageRetry?: PeVisualsContext["imageRetry"] },
  imageCacheDir: string,
  imageTimeoutMs: number,
  imageModel: string,
): Pick<PeVisualsContext, "imageCacheDir" | "outputRoot" | "imageSize" | "imageModel" | "imageTimeoutMs" | "imageRetry"> {
  let outputRoot = "C:\PocketEngineer_Outputs";
  let imageSize = "2K";
  try {
    const e = env();
    outputRoot = e.PE_OUTPUT_ROOT;
    imageSize = e.GEMINI_IMAGE_SIZE;
  } catch {
    // fall back to the defaults above
  }
  return {
    imageCacheDir,
    outputRoot: options.peOutputRoot ?? outputRoot,
    imageSize,
    imageModel,
    imageTimeoutMs,
    imageRetry: options.imageRetry,
  };
}

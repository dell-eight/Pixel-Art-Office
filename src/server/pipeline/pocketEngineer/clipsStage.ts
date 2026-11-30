/**
 * Pocket Engineer clips (Phase 6), run after Gate 2 is approved:
 *   ANIMATING (Kai: hero shots only) -> CLIP_REVIEW (human gate, after the automated clip review)
 */
import { env } from "@/server/env";
import { sha256 } from "@/server/pipeline/llm";
import { MockVideoProvider } from "@/server/providers/mock";
import { ViduStartEndVideoProvider } from "@/server/providers/vidu";
import type { VideoProvider } from "@/server/providers/types";
import type { PeEpisodePlan } from "@/shared/schemas";
import { generatePeClips, loadClipsManifest, type ClipReviewInput, type PeClipEntry, type PeClipResolution, type PeClipReview } from "./clips";
import type { PeEpisodeContext, PeEpisodeOutcome } from "./runEpisode";
import { loadStillsManifest } from "./stills";

export interface PeClipsContext extends PeEpisodeContext {
  video: VideoProvider;
  videoModel: string;
  videoCacheDir: string;
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  clipResolution: PeClipResolution;
  approved1080p?: boolean;
  videoTimeoutMs?: number;
  videoRetry?: { maxAttempts?: number; initialDelayMs?: number; backoffFactor?: number };
  /** replace the clip review (tests) */
  clipReview?: (input: ClipReviewInput) => Promise<PeClipReview>;
  /** run the vision part of the clip review (default true) */
  clipVisionReview?: boolean;
}

interface ClipsStageOutput {
  generated: number[];
  fallbacks: number[];
  reversed: number[];
  credits: number;
  shots: Record<number, PeClipEntry>;
}

export async function runPeEpisodeClips(ctx: PeClipsContext, plan: PeEpisodePlan): Promise<PeEpisodeOutcome> {
  const { rec, jobDir, handoff } = ctx;
  const stills = await loadStillsManifest(jobDir, plan);
  const stillsKey = sha256(Object.values(stills.entries).map((e) => [e.stem, e.source, e.cacheKey ?? "", e.updatedAt]));
  const rev = await rec.getLatestRevision?.("CLIP_REVIEW");
  const skill = await ctx.loadSkill("animator");
  // At 80% of the monthly cap the draft tier applies: 720p only, no clip retries.
  const draft = Boolean(await rec.shouldUseDraftTier?.());

  /* ---------------- ANIMATING (Kai) ---------------- */
  const stage = await ctx.executeStage<ClipsStageOutput>(
    "ANIMATING",
    "animator",
    { pe: true, vidu: plan.prompts?.vidu ?? [], stills: stillsKey, resolution: ctx.clipResolution, model: ctx.videoModel, revisionId: rev?.id ?? null, draft },
    async (runId) => {
      const result = await generatePeClips(plan, stills, {
        provider: ctx.video,
        model: ctx.videoModel,
        cacheDir: ctx.videoCacheDir,
        jobDir,
        outputRoot: ctx.outputRoot,
        resolution: ctx.clipResolution,
        approved1080p: ctx.approved1080p,
        draft,
        timeoutMs: ctx.videoTimeoutMs,
        retry: ctx.videoRetry,
        checkBudget: rec.checkBudget,
        recordCost: rec.recordCost ? (e) => rec.recordCost!({ ...e, stageRunId: runId }) : undefined,
        reviewerNote: rev?.comment ?? null,
        review: ctx.clipReview,
        text: ctx.clipVisionReview === false ? undefined : ctx.text,
        visionSystem: skill.prompt,
      });
      return { generated: result.generated, fallbacks: result.fallbacks, reversed: result.reversed, credits: result.credits, shots: result.manifest.shots };
    },
  );

  if (!stage.cached) {
    const out = stage.value;
    for (const e of Object.values(out.shots)) {
      if (e.clipPath) await rec.artifact("pe-clip", e.clipPath, "video/mp4", { shot: e.shot, attempts: e.attempts, credits: e.credits });
    }
    await rec.log(
      "info",
      "animator",
      `[PE CLIPS] ${out.generated.length} hero clip(s), ${out.credits} credits, ${out.fallbacks.length} hard-cut fallback(s)${out.fallbacks.length ? ` (shots ${out.fallbacks.join(", ")})` : ""}, ${out.reversed.length} reversed`,
    );
    if (out.fallbacks.length) await rec.log("warn", "animator", `[PE CLIPS] shots ${out.fallbacks.join(", ")} failed review twice: using a free CapCut hard cut instead`);
    await handoff("animator", "CLIP_REVIEW", "Clips ready → Clip Review");
  }

  /* ---------------- CLIP_REVIEW gate ---------------- */
  let decision = rec.getGateDecision ? await rec.getGateDecision("CLIP_REVIEW") : null;
  if (!decision && ctx.autoApprove) decision = { decision: "approved", comment: "Auto-approved clips" };
  if (decision?.decision === "rejected") {
    const reason = `Clips rejected at gate: ${decision.comment ?? "No feedback given"}`;
    await rec.log("warn", "animator", reason);
    await rec.setState("REJECTED", reason);
    return { proceed: false, result: { state: "REJECTED", error: reason } };
  }
  if (!decision || decision.decision === "waiting" || decision.decision === "request_changes") {
    await rec.setState("CLIP_REVIEW");
    await rec.gateWaiting?.(
      "CLIP_REVIEW",
      decision?.decision === "request_changes" ? "Revised clips ready for review" : "Waiting for human approval at CLIP_REVIEW",
    );
    await rec.log("info", "animator", "Pipeline paused at CLIP_REVIEW human gate (Pocket Engineer clips)");
    return { proceed: false, result: { state: "CLIP_REVIEW", waitingGate: "CLIP_REVIEW" } };
  }
  await rec.log("info", null, `Gate CLIP_REVIEW passed: ${decision.comment ?? "Approved"}`);
  return { proceed: true, plan };
}

/** Resolves the PE video settings from pipeline options + env. Real mode: Vidu only (no Veo, no Ken Burns fallback). */
export function peClipSettings(
  options: {
    peOutputRoot?: string;
    peVideoProvider?: VideoProvider;
    peClipResolution?: PeClipResolution;
    peApprove1080p?: boolean;
    videoRetry?: PeClipsContext["videoRetry"];
  },
  videoCacheDir: string,
  videoTimeoutMs: number,
): Pick<PeClipsContext, "video" | "videoModel" | "videoCacheDir" | "outputRoot" | "clipResolution" | "approved1080p" | "videoTimeoutMs" | "videoRetry"> {
  let mock = true;
  let model = "viduq1"; // TODO(pocket-engineer): switch to the verified Q2-pro-fast model id via VIDU_MODEL
  let outputRoot = "C:\\PocketEngineer_Outputs";
  try {
    const e = env();
    mock = e.MOCK_MODE;
    model = e.VIDU_MODEL || model;
    outputRoot = e.PE_OUTPUT_ROOT;
  } catch {
    // minimal test context: defaults above
  }
  return {
    video: options.peVideoProvider ?? (mock ? new MockVideoProvider() : new ViduStartEndVideoProvider()),
    videoModel: mock && !options.peVideoProvider ? "mock" : model,
    videoCacheDir,
    outputRoot: options.peOutputRoot ?? outputRoot,
    clipResolution: options.peClipResolution ?? "720p",
    approved1080p: options.peApprove1080p,
    videoTimeoutMs,
    videoRetry: options.videoRetry,
  };
}

export { loadClipsManifest };

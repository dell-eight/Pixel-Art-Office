import { existsSync } from "node:fs";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import nodeCrypto from "node:crypto";
import { healSystemGraph, planSystemWithRetries } from "./systemPlanning";
import { revealedParts, runSubtractiveBuild } from "./subtractiveBuild";
import { extractPipeFlowPathsWithVision } from "./pipeVision";
import { generateContactSheet, renderBuildUpBeatClip } from "./buildUpCompositor";
import { formatSystemIssues, SYSTEM_GRAPH_PROMPT_HINT } from "@/shared/systemValidator";
import { WATER_TOWER_SYSTEM } from "@/server/providers/mock/waterTowerSystem";
import { env } from "@/server/env";
import { ffPath, runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import { providers } from "@/server/providers/registry";
import { waitForVideo, type VideoProvider, type WordTimestamp } from "@/server/providers/types";
import type { Role } from "@/shared/roster";
import { FLAT_CUTAWAY_NEGATIVE, FLAT_CUTAWAY_STYLE, STYLE_REF_IMAGE_PATH } from "@/shared/styleLock";
import {
  ArtPlanSchema,
  buildDefaultShotPlan,
  formatStyleBibleBlock,
  prepareNarrationLines,
  ProducerPlanSchema,
  REEL,
  ScriptSchema,
  ShotPlanSchema,
  SocialSchema,
  systemToLayoutParts,
  type ArtPlan,
  type Brief,
  type ProducerPlan,
  type Script,
  type ShotPlan,
  type Social,
} from "@/shared/schemas";
import {
  BudgetExceededError,
  PerReelBudgetExceededError,
  computeGeminiTextActualUsd,
  ELEVENLABS_MODEL_DEFAULT,
  GEMINI_IMAGE_MODEL_DEFAULT,
  GEMINI_TEXT_CALL_EST_USD,
  getSettingValue,
} from "./budget";
import { assembleVoiceAndCaptions, type VoiceTakeInput } from "./audioAssembly";
import { getConfiguredVoiceSettings } from "./voiceSettings";
import { assembleVideoReel } from "./videoAssembly";
import { runCachedImageStep } from "./imageCache";
import { runCachedTtsStep } from "./ttsCache";
import { runCachedVideoStep } from "./videoCache";
import { generateValidated, sha256 } from "./llm";
import { runPeEpisodePlanning } from "./pocketEngineer/runEpisode";
import { peClipSettings, runPeEpisodeClips } from "./pocketEngineer/clipsStage";
import { peEditSettings, runPeEpisodeEdit } from "./pocketEngineer/editStage";
import { pePostSettings, runPeEpisodePost } from "./pocketEngineer/postStage";
import { peVoiceSettings, runPeEpisodeVoice } from "./pocketEngineer/voiceStage";
import { peVisualSettings, runPeEpisodeVisuals } from "./pocketEngineer/visuals";
import type { Recorder } from "./recorder";
import { getEmployeeSkill, type LoadedSkill } from "./skills";
import { REROLL_CAPS, type JobState } from "./types";
import { runAutomatedQcCheck } from "./qcEngine";
import { buildExportBundle } from "./exportBundle";
import { generatePoseSprites, renderActorLayeredClip } from "./actorAnimation";
import { logStyleReferenceStatus } from "./styleRef";
import {
  detectBlender,
  planBlenderSceneFromSystem,
  generateBlenderSceneScript,
  renderBlenderScene,
  validateDominoChainScript,
} from "./blenderRenderer";
import {
  generateFalKeyframes,
  generateFalVideoClips,
} from "./falKeyframeVideoRenderer";
import {
  generateCartoonyKeyframes,
  detectCutawayTargetsAndPaths,
  renderCartoony25dVideo,
} from "./cartoony25dCutawayRenderer";
import {
  MissingKitPartError,
  generateBlenderCartoonyScenePlan,
  generateBlenderCartoonyPythonScript,
  renderPreviewAndAutoFixWithVision,
  renderFullBlenderCartoonyVideo,
} from "./blenderCartoonyCutawayRenderer";
import {
  MAX_FINAL_CRITIC_ATTEMPTS,
  MAX_REEL_SPEND_PHP,
  appendTeamFeedbackLog,
  detectCriticKitGap,
  determineRedoStartStage,
  formatEmployeeCriticFeedback,
  passesFinalVideoCriticGate,
  routeCriticIssuesToEmployees,
  runFinalVideoCritic,
  selectBestCriticAttempt,
  type CriticAttemptRecord,
  type CriticFeedbackByEmployee,
  type CriticStopReason,
  type FinalVideoReview,
  type RedoStartStage,
} from "./finalVideoCritic";
import {
  matchTopicToTemplate,
  calculateRetime,
  type HeroTemplateManifest,
} from "./templateRegistry";
import { renderTemplateHeroVideo } from "./templateRenderer";
import { templatesDir } from "@/server/env";
import { OpenAiTextProvider } from "@/server/providers/openai";
import { ensureHydroGlbAssets } from "./glbAssetGenerator";
import type { ProviderRetryOptions } from "@/server/providers/retry";

export interface PipelineOptions {
  autoApproveGates?: boolean;
  enableCache?: boolean;
  /** When true, only reuse cached stage runs belonging to the same job (e.g. when resuming after a gate). */
  sameJobCacheOnly?: boolean;
  /** Artificial minimum duration per stage (ms) so UI animations are observable in mock mode. */
  stageDelayMs?: number;
  /** Optional skill loader override (for unit tests). */
  loadSkill?: (role: Role) => Promise<LoadedSkill>;
  /** Content-addressed keyframe cache directory override. */
  imageCacheDir?: string;
  /** Per-frame timeout override (ms) for real/mocked image generation calls. */
  imageTimeoutMs?: number;
  /** Retry/backoff overrides for image generation (useful in fast tests). */
  imageRetry?: { maxAttempts?: number; initialDelayMs?: number; backoffFactor?: number };
  /** Content-addressed TTS audio cache directory override. */
  ttsCacheDir?: string;
  /** Timeout override (ms) for voice generation calls. */
  audioTimeoutMs?: number;
  /** Retry/backoff overrides for voice generation. */
  ttsRetry?: { maxAttempts?: number; initialDelayMs?: number; backoffFactor?: number };
  /** Content-addressed video cache directory override. */
  videoCacheDir?: string;
  /** Timeout override (ms) for video generation calls. */
  videoTimeoutMs?: number;
  /** Retry/backoff overrides for video generation. */
  videoRetry?: { maxAttempts?: number; initialDelayMs?: number; backoffFactor?: number };
  /** Force draft tiers (free Ken Burns video & Gemini TTS). */
  forceDraftTier?: boolean;
  /** Explicit voice ID override for this reel. */
  voiceId?: string;
  /** When true, burns in the semi-transparent 'AI Generated' label on the video (off by default). */
  burnAiBadge?: boolean;
  /** Explicit approval for per-reel soft cap override. */
  softCapApproved?: boolean;
  /** Fast mock video generation for lightning-fast test suite execution. */
  fastMockVideo?: boolean;
  /** Maximum total attempts (1 original + N-1 redos) for the FINAL_VIDEO_REVIEW gate. Defaults to 5. */
  maxCriticAttempts?: number;
  /** Maximum per-reel spend cap (PHP) before stopping the FINAL_VIDEO_REVIEW redo loop. Defaults to 60. */
  maxCriticSpendPhp?: number;
  /** Optional override for Final Video Critic (used in unit tests). */
  runFinalCriticOverride?: typeof runFinalVideoCritic;
  /** Optional override path for team_feedback.jsonl (used in unit tests). */
  teamFeedbackLogPath?: string;
  /** Pocket Engineer output root override (defaults to PE_OUTPUT_ROOT). */
  peOutputRoot?: string;
  /** Pocket Engineer video provider override (tests); default: mock in MOCK_MODE, otherwise Vidu only. */
  peVideoProvider?: VideoProvider;
  /** Pocket Engineer clip resolution (default 720p). 1080p also needs peApprove1080p. */
  peClipResolution?: "720p" | "1080p";
  peApprove1080p?: boolean;
  /** Daily post slot override, "HH:mm" Asia/Manila (default PE_POST_TIME). */
  pePostTime?: string;
  /** Clock override for post scheduling (tests). */
  peNow?: () => Date;
  /** Pocket Engineer voice provider override (tests); default: mock in MOCK_MODE, otherwise ElevenLabs only. */
  peTtsProvider?: import("@/server/providers/types").TtsProvider;
  /** Render the rough-cut animatic.mp4 with the edit kit (default true). */
  peAnimatic?: boolean;
  /** Run the vision caption check on the export (default true). */
  peExportVisionQc?: boolean;
  /** Replace the automated clip review (tests). */
  peClipReview?: (input: import("./pocketEngineer/clips").ClipReviewInput) => Promise<import("./pocketEngineer/clips").PeClipReview>;
}

export interface PipelineResult {
  state: JobState;
  reelPath?: string;
  thumbnailPath?: string;
  durationSec?: number;
  keyframes?: string[];
  clips?: string[];
  waitingGate?: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW";
  error?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Robust State Machine Pipeline Runner:
 * BRIEFED -> SCRIPTING -> SCRIPT_REVIEW (human gate)
 * -> parallel [ART_PLANNING -> ILLUSTRATING] and [VOICING] -> KEYFRAME_REVIEW (human gate)
 * -> ANIMATING -> EDITING -> SOCIAL -> READY_TO_POST -> DONE
 *
 * Supports idempotent stage execution (input hash caching), retry with backoff,
 * human approval gates (Approve / Request changes / Reject + single-frame reroll),
 * versioned employee skills, reroll caps, courier handoffs, and visible stage timing in mock mode.
 */
export function ensureHookInBeatZeroNarration(hook: string | undefined, beat0Narration: string): string {
  const hookTrim = (hook || "").trim();
  const b0Trim = beat0Narration.trim();
  if (hookTrim.length <= 5) return b0Trim;

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const hNorm = norm(hookTrim);
  const bNorm = norm(b0Trim);
  const hookWords = hNorm.split(" ").filter(Boolean);
  const firstPhrase = hookWords.slice(0, 3).join(" ");
  if (firstPhrase && bNorm.includes(firstPhrase)) {
    return b0Trim;
  }
  const sigWords = hookWords.filter((w) => w.length >= 4);
  if (sigWords.length > 0) {
    const hits = sigWords.filter((w) => bNorm.includes(w)).length;
    if (hits / sigWords.length >= 0.6) {
      return b0Trim;
    }
  }
  const sep = /[.!?]$/.test(hookTrim) ? " " : ". ";
  return `${hookTrim}${sep}${b0Trim}`;
}

export async function runStateMachinePipeline(
  brief: Brief,
  jobDir: string,
  rec: Recorder,
  options: PipelineOptions = {},
): Promise<PipelineResult> {
  const autoApprove = options.autoApproveGates ?? false;
  const enableCache = options.enableCache ?? true;
  const sameJobCacheOnly = options.sameJobCacheOnly ?? true;
  const stageDelayMs = Math.max(0, options.stageDelayMs ?? 0);
  const loadSkill = options.loadSkill ?? getEmployeeSkill;

  let runtimeTimeoutMs = 45_000;
  let runtimeImageModel = GEMINI_IMAGE_MODEL_DEFAULT;
  try {
    const e = env();
    runtimeTimeoutMs = e.IMAGE_TIMEOUT_MS;
    if (e.GEMINI_IMAGE_MODEL) runtimeImageModel = e.GEMINI_IMAGE_MODEL;
  } catch {
    // fallback if env() called in minimal isolated test context
  }
  const imageTimeoutMs = options.imageTimeoutMs ?? runtimeTimeoutMs;
  const audioTimeoutMs = options.audioTimeoutMs ?? 60000;
  let runtimeVideoTimeoutMs = 300_000;
  try {
    const e = env();
    if (e.VIDEO_TIMEOUT_MS) runtimeVideoTimeoutMs = e.VIDEO_TIMEOUT_MS;
  } catch {}
  const videoTimeoutMs = options.videoTimeoutMs ?? runtimeVideoTimeoutMs;

  const imageCacheDir =
    options.imageCacheDir ??
    (path.basename(path.dirname(jobDir)) === "jobs"
      ? path.join(path.dirname(jobDir), ".keyframe-cache")
      : path.join(jobDir, ".keyframe-cache"));
  const ttsCacheDir =
    options.ttsCacheDir ??
    (path.basename(path.dirname(jobDir)) === "jobs"
      ? path.join(path.dirname(jobDir), ".tts-cache")
      : path.join(jobDir, ".tts-cache"));
  const videoCacheDir =
    options.videoCacheDir ??
    (path.basename(path.dirname(jobDir)) === "jobs"
      ? path.join(path.dirname(jobDir), ".video-cache")
      : path.join(jobDir, ".video-cache"));

  await mkdir(jobDir, { recursive: true });
  const dirs = {
    kf: path.join(jobDir, "keyframes"),
    clips: path.join(jobDir, "clips"),
    voice: path.join(jobDir, "voice"),
    audio: path.join(jobDir, "audio"),
    video: path.join(jobDir, "video"),
    out: path.join(jobDir, "out"),
  };
  await Promise.all(Object.values(dirs).map((d) => mkdir(d, { recursive: true })));

  const rerollsUsed: Record<string, number> = {};
  let totalReelSpendUsd = 0;
  if (rec.recordCost) {
    const origRecordCost = rec.recordCost.bind(rec);
    rec.recordCost = async (entry) => {
      totalReelSpendUsd += entry.actualUsd ?? entry.estUsd ?? 0;
      return origRecordCost(entry);
    };
  }
  const maxCriticAttempts = Math.max(1, options.maxCriticAttempts ?? MAX_FINAL_CRITIC_ATTEMPTS);
  const maxCriticSpendPhp = options.maxCriticSpendPhp ?? MAX_REEL_SPEND_PHP;
  let fxUsdPhp = 58;
  try {
    fxUsdPhp = env().FX_USD_PHP || 58;
  } catch {}
  const maxCriticSpendUsd = maxCriticSpendPhp / fxUsdPhp;
  const runCriticFn = options.runFinalCriticOverride ?? runFinalVideoCritic;
  const criticAttempts: CriticAttemptRecord[] = [];
  let criticAttempt = 1;
  let redoFromStage: RedoStartStage | null = null;
  let feedbackByEmployee: CriticFeedbackByEmployee = {};

  let plan!: ProducerPlan;
  let script!: Script;
  let art!: ArtPlan;
  let keyframes!: string[];
  let voiceTakes!: { beat?: number; path: string; durationSec: number; words: WordTimestamp[] }[];
  let shotPlan!: ShotPlan;
  let clips!: string[];
  let reelPath = "";
  let thumbnailPath = "";
  let durationSec = 0;
  let editCached = false;
  let finalRev: Awaited<ReturnType<NonNullable<Recorder["getLatestRevision"]>>> = null;
  let qc!: Awaited<ReturnType<typeof runAutomatedQcCheck>>;
  let failedQc: typeof qc.checks = [];

  const stageOrder: Record<RedoStartStage, number> = {
    BRIEFED: 1,
    SCRIPTING: 2,
    VOICING: 3,
    ILLUSTRATING: 4,
    EDITING: 5,
  };
  const shouldRunStage = (stage: RedoStartStage): boolean => {
    if (!redoFromStage) return true;
    return stageOrder[stage] >= stageOrder[redoFromStage];
  };

  async function runWithVisibleDuration<T>(
    stageName: string,
    employee: Role,
    action: () => Promise<T>,
  ): Promise<T> {
    if (stageDelayMs <= 0) {
      return action();
    }
    const tStart = Date.now();
    const checkpoints = [25, 50, 75];
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const pct of checkpoints) {
      const at = Math.round((stageDelayMs * pct) / 100);
      timers.push(
        setTimeout(() => {
          void rec.stageProgress?.(stageName, employee, pct, `${stageName} (${pct}%)`);
        }, at),
      );
    }
    try {
      const result = await action();
      const elapsed = Date.now() - tStart;
      if (elapsed < stageDelayMs) {
        await sleep(stageDelayMs - elapsed);
      }
      return result;
    } finally {
      for (const t of timers) clearTimeout(t);
    }
  }

  async function executeStage<T>(
    stageName: string,
    employee: Role,
    input: unknown,
    action: (runId: string) => Promise<T>,
    opts: { setState?: boolean } = {},
  ): Promise<{ value: T; cached: boolean; inputHash: string }> {
    const inputHash = sha256({ stageName, input });

    if (enableCache && rec.findCachedRun) {
      const cached = await rec.findCachedRun(stageName, inputHash, { sameJobOnly: sameJobCacheOnly });
      if (cached && cached.outputJson) {
        await rec.log("info", employee, `Stage ${stageName} retrieved from idempotent cache (${inputHash.slice(0, 8)})`);
        return { value: JSON.parse(cached.outputJson) as T, cached: true, inputHash };
      }
    }

    if (opts.setState !== false) {
      await rec.setState(stageName);
    }

    const runId = await rec.stageStart(stageName, employee, inputHash);
    const maxRerolls = (REROLL_CAPS[employee] ?? 3) + (criticAttempt - 1);
    rerollsUsed[employee] = (rerollsUsed[employee] ?? 0) + 1;

    if (rerollsUsed[employee] > maxRerolls) {
      const err = `Reroll cap exceeded for employee ${employee} (max: ${maxRerolls})`;
      await rec.stageEnd(runId, "error", undefined, err);
      await rec.setState("ERROR", err);
      throw new Error(err);
    }

    try {
      const out = await runWithVisibleDuration(stageName, employee, () => action(runId));
      await rec.stageEnd(runId, "done", out);
      return { value: out, cached: false, inputHash };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await rec.stageEnd(runId, "error", undefined, msg);
      if (e instanceof BudgetExceededError || e instanceof PerReelBudgetExceededError) {
        await rec.setState("PAUSED_BUDGET", msg);
      } else {
        await rec.setState("ERROR", `${stageName}: ${msg}`);
      }
      throw e;
    }
  }

  async function handoff(fromDesk: string, toDesk: string, message: string) {
    await rec.handoff?.(fromDesk, toDesk, message);
    if (stageDelayMs > 0) {
      await sleep(Math.min(900, Math.max(250, Math.round(stageDelayMs * 0.25))));
    }
  }

  const text = providers.text();
  const isBuildUp = brief.mode === "build-up";
  const isBlenderRenderer = isBuildUp && brief.renderer === "blender";
  const isAiKeyframeVideoRenderer = isBuildUp && brief.renderer === "ai-keyframe-video";
  const isCartoony25d = isBuildUp && brief.renderer === "cartoony-25d-cutaway";
  const isBlenderCartoony = isBuildUp && brief.renderer === "blender-cartoony-cutaway";
  let falKeyframeUrls: string[] = [];
  if (isBuildUp) {
    try {
      const refBuf = await readFile(STYLE_REF_IMAGE_PATH);
      const hash = nodeCrypto.createHash("sha256").update(refBuf).digest("hex");
      await rec.log?.("info", "producer", `[BUILD-UP STYLE REF] size=${refBuf.length} bytes, sha256=${hash}`);
    } catch (e) {
      await rec.log?.("warn", "producer", `[BUILD-UP STYLE REF] Reference image check: ${e}`);
    }
  }

  try {
  if (brief.mode === "pocket-engineer") {
    // Phase 2: Pip + Sam produce the 10-shot episode plan and stop at Gate 1. Later phases will replace the fall-through below.
    const peCtx = { brief, jobDir, rec, text, loadSkill, executeStage, handoff, autoApprove, outputRoot: options.peOutputRoot ?? env().PE_OUTPUT_ROOT, requireResearch: !autoApprove && !env().MOCK_MODE };
    const pe = await runPeEpisodePlanning(peCtx);
    if (!pe.proceed) return pe.result;
    // Phases 3-4: anatomy -> art prompts -> stills -> Gate 2. After Gate 2 the standard pipeline still runs (until later phases).
    const vis = await runPeEpisodeVisuals(
      { ...peCtx, ...peVisualSettings(options, imageCacheDir, imageTimeoutMs, runtimeImageModel), image: providers.image() },
      pe.plan,
    );
    if (!vis.proceed) return vis.result;
    // Phase 6: hero clips only (Vidu, no Veo / Ken Burns fallback) -> CLIP_REVIEW. After that the standard pipeline still runs.
    const clips = await runPeEpisodeClips(
      { ...peCtx, ...peClipSettings(options, videoCacheDir, videoTimeoutMs), clipReview: options.peClipReview },
      vis.plan,
    );
    if (!clips.proceed) return clips.result;
    // Phases 7-8: one-take voice -> CapCut edit kit -> AWAITING_EDIT -> export QC -> Gate 3.
    await runPeEpisodeVoice({ ...peCtx, ...peVoiceSettings(options, ttsCacheDir, audioTimeoutMs) }, clips.plan);
    const edit = await runPeEpisodeEdit({ ...peCtx, ...peEditSettings(options) }, clips.plan);
    if (!edit.proceed) return edit.result;
    // Phase 9: Sol writes the post, the bundle is built, the job is READY_TO_POST -> DONE. Pocket Engineer jobs never fall through to the standard pipeline.
    return (await runPeEpisodePost({ ...peCtx, ...pePostSettings(options) }, edit.plan)).result;
  }
  while (true) {
  const needBrief = shouldRunStage("BRIEFED");
  const needScript = shouldRunStage("SCRIPTING");
  const needArt = !redoFromStage || redoFromStage === "BRIEFED" || redoFromStage === "SCRIPTING" || redoFromStage === "ILLUSTRATING";
  const needVoice = !redoFromStage || redoFromStage === "BRIEFED" || redoFromStage === "SCRIPTING" || redoFromStage === "VOICING";
  const needAnimate = needArt || needVoice;

  // 1. BRIEFED -> Producer
  let matchedTemplate: HeroTemplateManifest | null = null;
  try {
    matchedTemplate = await matchTopicToTemplate(brief.topic, { textProvider: text });
  } catch (err) {
    await rec.log?.("warn", "producer", `Template match check failed: ${err}`);
  }

  if (needBrief) {
  const producerSkill = await loadSkill("producer");
  const producerCriticNote = formatEmployeeCriticFeedback("producer", feedbackByEmployee);
  const planRes = await executeStage<ProducerPlan>(
    "BRIEFED",
    "producer",
    { brief, skillVersion: producerSkill.version, criticAttempt: producerCriticNote ? criticAttempt : 1, criticNote: producerCriticNote, isTemplate: Boolean(matchedTemplate) },
    async (runId) => {
      await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      if (matchedTemplate) {
        await rec.log?.(
          "info",
          "producer",
          `[HERO TEMPLATE MATCHED] Matched template "${matchedTemplate.id}" for topic "${brief.topic}". Mode set to TEMPLATE. Skipping procedural kit-part scene building.`,
        );
        return {
          workingTitle: brief.topic,
          angle: "Physical hands-on 3D cutaway",
          targetSeconds: Math.round(matchedTemplate.totalFrames / matchedTemplate.fps),
          beatCount: matchedTemplate.beats.length,
          mode: "TEMPLATE",
          templateId: matchedTemplate.id,
        };
      }
      const isTestBuildUp = isBuildUp && Boolean(brief.targetSeconds && brief.targetSeconds < 45);
      const isHydroDam = isBuildUp && /\b(hydro|hydroelectric|dam|penstock)\b/i.test(brief.topic);
      const schemaHint = isBuildUp
        ? isTestBuildUp
          ? 'Return JSON matching: {"workingTitle": string, "angle": string, "targetSeconds": number (20..30), "beatCount": integer (4..5)}.'
          : isHydroDam
            ? 'Return JSON matching: {"workingTitle": string, "angle": string, "targetSeconds": number (60..75), "beatCount": 8}.'
            : 'Return JSON matching: {"workingTitle": string, "angle": string, "targetSeconds": number (60..85), "beatCount": integer (8..10)}.'
        : 'Return JSON matching: {"workingTitle": string, "angle": string, "targetSeconds": number (20..35), "beatCount": integer (3..8)}.';
      const basePromptText = isBuildUp
        ? `${schemaHint}\nBrief mode: build-up explainer${isTestBuildUp ? " (test mode: 20-30s, 4-5 beats)" : isHydroDam ? " (production mode: 60-75s, exactly 8 beats)" : " (production mode: 60-80s, 8-10 beats)"}\nBrief topic: ${brief.topic}\nAudience: ${brief.audience}\nPlatforms: ${brief.platforms.join(", ")}\nTone: ${brief.tone}`
        : `${schemaHint}\nBrief topic: ${brief.topic}\nAudience: ${brief.audience}\nPlatforms: ${brief.platforms.join(", ")}\nTone: ${brief.tone}`;
      const promptText = producerCriticNote
        ? `${basePromptText}\n\nPrevious attempt feedback:\n${producerCriticNote}`
        : basePromptText;
      const res = await generateValidated(
        text,
        {
          role: "producer",
          system: producerSkill.prompt,
          user: promptText,
          params: producerSkill.params,
        },
        ProducerPlanSchema,
        { maxAttempts: 3, initialDelayMs: 200 },
      );
      if (isBuildUp) {
        const minTarget = isTestBuildUp ? 18 : 55;
        const maxTarget = isTestBuildUp ? 35 : 89;
        const minBeats = isTestBuildUp ? 4 : 8;
        const maxBeats = isTestBuildUp ? 6 : 13;
        if (res.value.targetSeconds < minTarget || res.value.targetSeconds > maxTarget) {
          throw new Error(`Build-Up plan targetSeconds must be between ${minTarget} and ${maxTarget}, got ${res.value.targetSeconds}`);
        }
        if (res.value.beatCount < minBeats || res.value.beatCount > maxBeats) {
          throw new Error(`Build-Up plan beatCount must be between ${minBeats} and ${maxBeats}, got ${res.value.beatCount}`);
        }
      }
      await rec.recordCost?.({
        stageRunId: runId,
        provider: res.meta.provider,
        model: res.meta.model,
        units: res.meta.units || 1,
        unit: res.meta.unit || "tokens",
        estUsd: GEMINI_TEXT_CALL_EST_USD,
        actualUsd: computeGeminiTextActualUsd(res.meta),
      });
      return res.value;
    },
  );
  plan = planRes.value;
  if (matchedTemplate) {
    plan.mode = "TEMPLATE";
    plan.templateId = matchedTemplate.id;
  }
  if (!planRes.cached) {
    await handoff("producer", "scriptwriter", "Brief ready → Scriptwriter");
  }
  }

  // 2. SCRIPTING -> Scriptwriter (incorporating Gate 1 / Gate 3 revision note if request_changes was submitted)
  finalRev = (await rec.getLatestRevision?.("FINAL_REVIEW")) ?? null;
  if (needScript) {
  const scriptSkill = await loadSkill("scriptwriter");
  const scriptRev = await rec.getLatestRevision?.("SCRIPT_REVIEW");
  const effectiveScriptRev =
    finalRev?.targetStage === "script"
      ? { id: finalRev.id, comment: finalRev.comment }
      : scriptRev;
  const scriptCriticNote = formatEmployeeCriticFeedback("scriptwriter", feedbackByEmployee);

  const scriptInput = {
    plan,
    skillVersion: scriptSkill.version,
    revisionId: effectiveScriptRev?.id ?? null,
    revisionNote: effectiveScriptRev?.comment ?? null,
    criticAttempt: scriptCriticNote ? criticAttempt : 1,
    criticNote: scriptCriticNote,
  };
  const SAM_BUILD_UP_DOMINO_SYSTEM_PROMPT = `You are Sam, the Scriptwriter for **Pocket Engineer** ("Everyday machines, sliced open in 30 seconds" — vertical 9:16 3D cutaway explainers).

BRAND & TONE:
- Hook Beat 1 with the everyday magic or curiosity gap (e.g., "Press one button and cold water becomes crema—here's the hidden trick inside"), NEVER a dry textbook intro ("Today we will learn about...").
- Conversational, nerdy-friendly builder tone: short sentences, contractions (it's, that's, don't, you'll, you're, there's), active present-tense verbs synced to visible on-screen motion. Zero hype words (no "mind-blowing", "insane", "game-changing").

DOMINO-CHAIN FORMULA (EVERY BEAT):
[everyday trigger / problem] -> [add one visible 3D part] -> [punchy naming line: "This is the ___."] -> [immediate next cause-and-effect link], ending on the satisfying working payoff.

TOPIC PILLARS SUPPORTED (100% TOPIC-AGNOSTIC):
- Everyday Objects (espresso machine, toaster latch, toilet siphon, padlock, ballpoint clicker)
- Pocket-Sized Infrastructure (hydro dam, storm drain, elevator brake, water tower)
- Clever Mechanical / Zero-Electricity Tricks (fire sprinkler bulb, kettle bimetallic switch, check valve)

STRICT 1:1 VISUAL-TO-SCRIPT LOCK:
- Beat 1's 'narration' MUST start directly with the spoken 'hook' line at 0.0s (before introducing the first part) AND stay snappy (~14–18 words total including hook, ~6–7s) so total reel length is ~28–32s!
- Every beat's narration MUST explicitly name and describe the EXACT physical 3D component revealed in that beat ('so_you_add').
- Keep spoken narration tight (~2.3–2.8 words/sec) so bold mobile captions stay crisp and never crowd the screen.
- Optionally include "socialCaption" (short ready-to-paste caption) and "pinnedComment" (e.g., "What should we slice open next?") in the JSON metadata—NEVER speak them in the voiceover.`;

  const scriptRes = await executeStage<Script>("SCRIPTING", "scriptwriter", scriptInput, async (runId) => {
    await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
    const isTemplateMode = plan.mode === "TEMPLATE" && Boolean(matchedTemplate);
    const isTestBuildUp = isBuildUp && Boolean(brief.targetSeconds && brief.targetSeconds < 45);
    const isHydroDam = isBuildUp && /\b(hydro|hydroelectric|dam|penstock)\b/i.test(plan.workingTitle + " " + (plan.angle || "") + " " + brief.topic);
    let schemaHint = "";
    if (isTemplateMode && matchedTemplate) {
      const templateBeatsList = matchedTemplate.beats
        .map((b, i) => {
          const dur = ((b.end - b.start + 1) / matchedTemplate.fps).toFixed(1);
          const maxW = Math.round(Number(dur) * 2.3);
          return `[Beat ${i + 1}] Marker: ${b.id}, Camera: ${b.camera}, Duration: ${dur}s (max ~${maxW} words). Purpose: ${b.purpose}`;
        })
        .join("\n");
      schemaHint = `Return JSON matching: {"title": string, "hook": string, "socialCaption": string (optional), "pinnedComment": string (optional), "beats": [{"index": integer, "you_do": string, "problem": string, "so_you_add": string, "narration": string, "seconds": number}]}.
Pocket Engineer HERO TEMPLATE MODE:
The 3D cutaway animation is pre-built with exactly ${matchedTemplate.beats.length} beats matching the timeline markers.
You MUST output exactly ${matchedTemplate.beats.length} beats matching each beat's purpose and duration.
Write punchy, conversational spoken narration for each beat.
Spoken speed must fit each beat's duration (~2.3 words/sec max):
${templateBeatsList}`;
    } else if (isBuildUp) {
      schemaHint = isTestBuildUp
        ? isHydroDam
          ? 'Return JSON matching: {"title": string, "hook": string, "socialCaption": string (optional), "pinnedComment": string (optional), "beats": [{"index": integer, "you_do": string, "problem": string, "so_you_add": string, "narration": string, "seconds": number (6..8), "sfxTag": string}]}. Pocket Engineer 4-beat Hydro Dam test mode: Exactly 4 beats (25-30s total). Follow the strict domino-chain formula across 4 parts: [1] Curved concrete dam wall & rising reservoir ("This is a dam.") -> [2] Steep cutaway penstock pressure tunnel ("This is the penstock.") -> [3] Spinning hydro turbine runner ("This is the hydro turbine.") -> [4] Copper generator, transmission line & energized home ("This is the generator."). Active present-tense conversational narration with contractions (14 to 20 words per beat, 6 to 7.5 seconds each), zero hype words. Explicitly name the 3D part in each beat.'
          : 'Return JSON matching: {"title": string, "hook": string, "socialCaption": string (optional), "pinnedComment": string (optional), "beats": [{"index": integer, "you_do": string, "problem": string, "so_you_add": string, "narration": string, "seconds": number (5..8), "sfxTag": string}]}. Pocket Engineer 4-beat mode: Exactly 4 beats (25-30s total). Follow the strict domino-chain formula (everyday curiosity hook -> part 1 -> part 2 -> satisfying payoff). Active present-tense conversational narration with contractions (14 to 20 words per beat, 6 to 7 seconds each), zero hype words. Explicitly name the 3D part in each beat.'
        : isHydroDam
          ? 'Return JSON matching: {"title": string, "hook": string, "socialCaption": string (optional), "pinnedComment": string (optional), "beats": [{"index": integer, "you_do": string, "problem": string, "so_you_add": string, "narration": string, "seconds": number (7..9), "sfxTag": string}]}. Build-Up Hydro Dam mode: Exactly 8 beats (~66s total). Follow the strict domino-chain formula across the 8 parts: [1] Dam wall & rising reservoir ("This is a dam.") -> [2] Steel trash rack & intake gate ("This is a trash rack.") -> [3] Penstock pressure tunnel ("This is the penstock.") -> [4] Hydro turbine runner ("This is the hydro turbine.") -> [5] Flared draft tube & tailrace chute ("This is the draft tube.") -> [6] Copper coil generator ("This is the generator.") -> [7] Step-up transformer & transmission pylon ("This is the step-up transformer.") -> [8] Overflow spillway & energized home ("This is the spillway."). Active present-tense conversational narration with contractions (16 to 22 words per beat, 7 to 9 seconds each), zero hype words.'
          : 'Return JSON matching: {"title": string, "hook": string, "socialCaption": string (optional), "pinnedComment": string (optional), "beats": [{"index": integer, "you_do": string, "problem": string, "so_you_add": string, "narration": string, "seconds": number (6..10), "sfxTag": string}]}. Build-Up production mode: Exactly 8 to 10 beats (60-80s total). Follow the strict domino-chain formula: [problem from previous step] -> [add one specific part] -> ["This is a ___."] -> [immediate next problem]. Active present-tense conversational narration with contractions (16 to 24 words per beat, 7 to 9 seconds each), zero hype words. Explicitly name the 3D part in each beat.';
    } else {
      schemaHint = 'Return JSON matching: {"title": string, "hook": string, "socialCaption": string (optional), "pinnedComment": string (optional), "beats": [{"index": integer, "you_do": string, "problem": string, "so_you_add": string, "narration": string, "seconds": number (4..8)}]}. Sum of beat seconds must be between 20 and 35.';
    }
    const baseScriptPrompt = effectiveScriptRev?.comment
      ? `${schemaHint}\nPlan: ${JSON.stringify(plan)}\n\nHuman reviewer requested changes:\n${effectiveScriptRev.comment}`
      : `${schemaHint}\nPlan: ${JSON.stringify(plan)}`;
    const userPrompt = scriptCriticNote
      ? `${baseScriptPrompt}\n\nPrevious attempt feedback:\n${scriptCriticNote}`
      : baseScriptPrompt;
    const systemPrompt = isBuildUp ? SAM_BUILD_UP_DOMINO_SYSTEM_PROMPT : scriptSkill.prompt;
    const scriptTextProvider =
      (isCartoony25d || isBlenderCartoony) && (env().OPENAI_API_KEY || process.env.OPENAI_API_KEY) && !env().MOCK_MODE
        ? new OpenAiTextProvider("gpt-4.1")
        : text;
    const res = await generateValidated(
      scriptTextProvider,
      {
        role: "scriptwriter",
        system: systemPrompt,
        user: userPrompt,
        params: scriptSkill.params,
      },
      ScriptSchema,
      { maxAttempts: 3, initialDelayMs: 200 },
    );
    if (isTemplateMode && matchedTemplate) {
      if (res.value.beats.length !== matchedTemplate.beats.length) {
        while (res.value.beats.length < matchedTemplate.beats.length) {
          const idx = res.value.beats.length;
          const tb = matchedTemplate.beats[idx];
          const sec = (tb.end - tb.start + 1) / matchedTemplate.fps;
          res.value.beats.push({
            index: idx + 1,
            you_do: "Observe the mechanism",
            problem: "Water completes the cycle",
            so_you_add: tb.purpose,
            narration: tb.purpose,
            seconds: Math.round(sec * 10) / 10,
          });
        }
        res.value.beats = res.value.beats.slice(0, matchedTemplate.beats.length);
      }
      const overLimitBeats: Array<{ index: number; maxWords: number; currentWords: number; narration: string }> = [];
      for (let i = 0; i < matchedTemplate.beats.length; i++) {
        const tb = matchedTemplate.beats[i];
        const sec = (tb.end - tb.start + 1) / matchedTemplate.fps;
        res.value.beats[i].seconds = Math.round(sec * 10) / 10;
        const words = res.value.beats[i].narration.trim().split(/\s+/);
        const maxWords = Math.max(5, Math.round(sec * 2.3 * 1.3));
        if (words.length > maxWords) {
          overLimitBeats.push({
            index: i + 1,
            maxWords,
            currentWords: words.length,
            narration: res.value.beats[i].narration,
          });
        }
      }
      if (overLimitBeats.length > 0) {
        await rec.log?.(
          "warn",
          "scriptwriter",
          `[HERO TEMPLATE] ${overLimitBeats.length} beat(s) exceed 1.3x retime word ceiling; asking scriptwriter to trim.`,
        );
        try {
          const trimPrompt = `Trim ONLY the following beats so each narration is a complete, natural spoken sentence within its maxWords limit (for a 0.8x-1.3x video retime). Return the full ScriptSchema JSON with all ${res.value.beats.length} beats.\n\nBeats to trim:\n${overLimitBeats
            .map((b) => `- Beat ${b.index}: currently ${b.currentWords} words, MUST be <= ${b.maxWords} words. Current: "${b.narration}"`)
            .join("\n")}\n\nFull current script JSON:\n${JSON.stringify(res.value)}`;
          const trimmedRes = await generateValidatedJson(
            text,
            {
              role: "scriptwriter",
              system: systemPrompt,
              user: trimPrompt,
              params: scriptSkill.params,
            },
            ScriptSchema,
            { maxAttempts: 2, initialDelayMs: 200 },
          );
          if (trimmedRes.value.beats.length === matchedTemplate.beats.length) {
            res.value = trimmedRes.value;
          }
        } catch (trimErr) {
          await rec.log?.("warn", "scriptwriter", `[HERO TEMPLATE] Trim retry failed (${trimErr}); falling back to hard word cap.`);
        }
        for (let i = 0; i < matchedTemplate.beats.length; i++) {
          const tb = matchedTemplate.beats[i];
          const sec = (tb.end - tb.start + 1) / matchedTemplate.fps;
          res.value.beats[i].seconds = Math.round(sec * 10) / 10;
          const words = res.value.beats[i].narration.trim().split(/\s+/);
          const maxWords = Math.max(5, Math.round(sec * 2.3 * 1.3));
          if (words.length > maxWords) {
            res.value.beats[i].narration = words.slice(0, maxWords).join(" ");
          }
        }
      }
    } else if (isBuildUp) {
      const minBeats = isTestBuildUp ? 4 : 8;
      const maxBeats = isTestBuildUp ? 6 : 12;
      const minSec = isTestBuildUp ? 18 : 55;
      const maxSec = isTestBuildUp ? 36 : 89;
      if (res.value.beats.length < minBeats || res.value.beats.length > maxBeats) {
        throw new Error(`Build-Up mode requires ${minBeats}-${maxBeats} beats, got ${res.value.beats.length}`);
      }
      const totalSec = res.value.beats.reduce((s, b) => s + b.seconds, 0);
      if (totalSec < minSec || totalSec > maxSec) {
        throw new Error(`Build-Up mode total duration must be between ${minSec} and ${maxSec} seconds, got ${totalSec}s`);
      }
      const validation = validateDominoChainScript(res.value, {
        isTestMode: isTestBuildUp,
        renderer: brief.renderer,
      });
      if (!validation.valid) {
        await rec.log?.("warn", "scriptwriter", `[DOMINO VALIDATION] Script warnings:\n${validation.issues.join("\n")}`);
      } else {
        await rec.log?.("info", "scriptwriter", `[DOMINO VALIDATION] Passed strict domino-chain and 1:1 visual lock checks.`);
      }
    }
    await rec.recordCost?.({
      stageRunId: runId,
      provider: res.meta.provider,
      model: res.meta.model,
      units: res.meta.units || 1,
      unit: res.meta.unit || "tokens",
      estUsd: GEMINI_TEXT_CALL_EST_USD,
      actualUsd: computeGeminiTextActualUsd(res.meta),
    });
    return res.value;
  });
  script = scriptRes.value;
  // Guarantee the Pocket Engineer opening hook is ALWAYS spoken at 0.0s without duplicating it
  if (isBuildUp && script.hook && script.beats.length > 0) {
    script.beats[0].narration = ensureHookInBeatZeroNarration(script.hook, script.beats[0].narration);
  }
  await writeFile(path.join(jobDir, "script.json"), JSON.stringify(script, null, 2));
  if (!scriptRes.cached) {
    await handoff("scriptwriter", "SCRIPT_REVIEW", "Script ready → Gate 1 (Script Review)");
  }

  if (criticAttempt === 1) {
  // 3. SCRIPT_REVIEW Gate
  let scriptDecision = rec.getGateDecision ? await rec.getGateDecision("SCRIPT_REVIEW") : null;
  if (!scriptDecision && autoApprove) {
    scriptDecision = { decision: "approved", comment: "Auto-approved script" };
  }

  if (scriptDecision?.decision === "rejected") {
    const reason = `Script rejected at gate: ${scriptDecision.comment ?? "No feedback given"}`;
    await rec.log("warn", "scriptwriter", reason);
    await rec.setState("REJECTED", reason);
    return { state: "REJECTED", error: reason };
  }

  if (!scriptDecision || scriptDecision.decision === "waiting" || scriptDecision.decision === "request_changes") {
    await rec.setState("SCRIPT_REVIEW");
    await rec.gateWaiting?.(
      "SCRIPT_REVIEW",
      scriptDecision?.decision === "request_changes"
        ? "Revised script ready for Gate 1 review"
        : "Waiting for human approval at SCRIPT_REVIEW",
    );
    await rec.log("info", "scriptwriter", "Pipeline paused at SCRIPT_REVIEW human gate");
    return { state: "SCRIPT_REVIEW", waitingGate: "SCRIPT_REVIEW" };
  }

  await rec.log("info", null, `Gate SCRIPT_REVIEW passed: ${scriptDecision.comment ?? "Approved"}`);
  }
  }

  // Gate 2 revision check (whole set vs single-frame)
  const kfRev = await rec.getLatestRevision?.("KEYFRAME_REVIEW");
  const artSkill = await loadSkill("artDirector");
  const illSkill = await loadSkill("illustrator");
  const voiceSkill = await loadSkill("voiceActor");

  const isWholeSetKfRev = (kfRev && kfRev.frameIndex === undefined) || (finalRev?.targetStage === "keyframe");
  const artCriticNote = formatEmployeeCriticFeedback("artDirector", feedbackByEmployee);
  const illCriticNote = formatEmployeeCriticFeedback("illustrator", feedbackByEmployee);
  const animCriticNote = formatEmployeeCriticFeedback("animator", feedbackByEmployee);
  const combined3dCriticNote = [artCriticNote, illCriticNote, animCriticNote].filter(Boolean).join("\n\n") || null;
  const artInput = {
    script,
    skillVersion: artSkill.version,
    revisionId: isWholeSetKfRev ? (kfRev?.id ?? finalRev?.id ?? null) : null,
    revisionNote: isWholeSetKfRev ? (kfRev?.comment ?? finalRev?.comment ?? null) : null,
    criticAttempt: artCriticNote ? criticAttempt : 1,
    criticNote: artCriticNote,
  };

  const artAlreadyCached =
    enableCache && rec.findCachedRun
      ? Boolean(await rec.findCachedRun("ART_PLANNING", sha256({ stageName: "ART_PLANNING", input: artInput }), { sameJobOnly: sameJobCacheOnly }))
      : false;
  if (needArt && !artAlreadyCached && !kfRev && finalRev?.targetStage !== "keyframe") {
    await handoff("SCRIPT_REVIEW", "artDirector", "Gate 1 approved → Art & Voice");
  }

  // 4. PARALLEL BRANCHES:
  // Branch A: ART_PLANNING -> ILLUSTRATING
  // Branch B: VOICING
  if (needArt) {
    await logStyleReferenceStatus(rec);
  }
  const artBranchPromise = needArt ? (async () => {
    const artRes = await executeStage<ArtPlan>("ART_PLANNING", "artDirector", artInput, async (runId) => {
      if (plan.mode === "TEMPLATE" && matchedTemplate) {
        await rec.recordCost?.({ stageRunId: runId, provider: "blender", model: `hero-template-${matchedTemplate.id}`, units: 1, unit: "plan", estUsd: 0, actualUsd: 0 });
        await rec.log?.("info", "artDirector", `[HERO TEMPLATE] Mode TEMPLATE active (${matchedTemplate.id}): skipping procedural kit-part scene building.`);
        return {
          style: "Pocket Engineer Hero Template",
          styleBible: {
            palette: [
              { name: "Brand Orange", hex: "#F26A2E" },
              { name: "Navy Dark Accent", hex: "#1B2A3A" },
              { name: "Steel Blue-Gray", hex: "#7F95A3" },
              { name: "Porcelain White", hex: "#F8F8F5" },
              { name: "Water Cyan", hex: "#2EC4F0" },
            ],
            lighting: "Clean workshop diorama lighting with warm key and cool fill",
            camera: "Hero 6-beat camera rig with dynamic push-in and section close-ups",
            propsAndCharacters: matchedTemplate.animatedObjects,
            negativePrompt: "low quality, procedural blocks, glitch",
          },
          edits: matchedTemplate.beats.map((b, i) => ({
            index: i + 1,
            title: b.id,
            description: b.purpose,
          })),
        };
      }

      if (isBlenderCartoony) {
        await rec.recordCost?.({ stageRunId: runId, provider: "blender", model: "scene-director-deferred", units: 1, unit: "plan", estUsd: 0, actualUsd: 0 });
        return {
          style: "Pocket Engineer 3D Cutaway",
          styleBible: {
            palette: [
              { name: "Crimson Shell", hex: "#C83E3B" },
              { name: "Cutaway Rim", hex: "#E2E6EC" },
              { name: "Chamber", hex: "#232B36" },
              { name: "Cyan Fluid", hex: "#22C6FF" },
            ],
            lighting: "3-point bright daylight studio",
            camera: "10-degree elevated front-isometric 32mm",
            propsAndCharacters: ["Cutaway appliance housing on warm countertop"],
            negativePrompt: "text, labels, watermark, dark muddy lighting",
          },
          seed: 42,
          k0Prompt: script.title,
          edits: script.beats.map((b) => ({
            beatIndex: b.index,
            addObject: b.so_you_add,
            instruction: `Reveal ${b.so_you_add}`,
          })),
        };
      }
      await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const schemaHint = isBuildUp
        ? `Brief mode: build-up explainer.\nReturn JSON matching: {"style": string, "styleBible": {"palette": [{"name": string, "hex": "#RRGGBB"}], "lighting": string, "camera": string, "propsAndCharacters": [string], "negativePrompt": string}, "seed": integer, "k0Prompt": string, "layout": {"baseScene": {"description": string}, "parts": [], "system": <see below>, "beatActors": {}}, "edits": [{"beatIndex": integer, "addObject": string (the part name revealed on that beat), "instruction": string}]}. Locked orthographic side cutaway cross-section. Generate 1 edit per beat (${script.beats.length} edits total).\n${SYSTEM_GRAPH_PROMPT_HINT}\n\nReference exemplar of valid system layout structure:\n${JSON.stringify(WATER_TOWER_SYSTEM)}`
        : `Return JSON matching: {"style": string, "styleBible": {"palette": [{"name": string, "hex": "#RRGGBB"}], "lighting": string, "camera": string, "propsAndCharacters": [string], "negativePrompt": string}, "seed": integer, "k0Prompt": string, "edits": [{"beatIndex": integer, "addObject": string, "instruction": string}]}. Generate 1 edit per beat (${script.beats.length} edits total).`;
      const rawUserPrompt =
        isWholeSetKfRev && kfRev?.comment
          ? `${schemaHint}\n\nScript:\n${JSON.stringify(script)}\n\nHuman reviewer requested changes:\n${kfRev.comment}`
          : `${schemaHint}\n\nScript:\n${JSON.stringify(script)}`;
      const baseUserPrompt = artCriticNote
        ? `${rawUserPrompt}\n\nPrevious attempt feedback:\n${artCriticNote}`
        : rawUserPrompt;
      const danSystemPrompt = isBuildUp
        ? `You are Dan, the 3D Scene Director for **Pocket Engineer** ("Everyday machines, sliced open in 30 seconds").
Target Visual Style: Clean, bright, playful flat-shaded / matte-clay stylized 3D cutaway diorama; crisp #E2E6EC cutaway wall rims; deep #232B36 recessed interior chambers; bright 3-point studio daylight with soft contact shadows. Zero dark/muddy lighting, zero 2D ink outlines, zero photorealism.
Spatial Engineering Rules:
- Side-on cutaway cross-section on a 2160x3840 9:16 canvas (ground at y=2000 for terrain scenes, full-bleed base down to y=3840—zero gray void, zero sky-dropping spawns).
- Strict port-to-port connectivity: left-to-right or top-to-bottom flow; every inlet/outlet port touches its neighbor cleanly with zero phantom rooms, zero floating pipes, and zero clipping.
- Invent a fresh, topic-appropriate setting, housing, and mechanism for every subject. Never reuse generic placeholder scenery from unrelated topics.
Return JSON only matching the schema.`
        : artSkill.prompt;

      const generateArtPlan = async (feedback: string | null): Promise<ArtPlan> => {
        const res = await generateValidated(
          text,
          {
            role: "artDirector",
            system: danSystemPrompt,
            user: feedback ? `${baseUserPrompt}\n\n${feedback}` : baseUserPrompt,
            params: artSkill.params,
          },
          ArtPlanSchema,
          { maxAttempts: 3, initialDelayMs: 200 },
        );
        if (res.value.edits.length !== script.beats.length) {
          throw new Error(`Art plan has ${res.value.edits.length} edits for ${script.beats.length} beats`);
        }
        await rec.recordCost?.({
          stageRunId: runId,
          provider: res.meta.provider,
          model: res.meta.model,
          units: res.meta.units || 1,
          unit: res.meta.unit || "tokens",
          estUsd: GEMINI_TEXT_CALL_EST_USD,
          actualUsd: computeGeminiTextActualUsd(res.meta),
        });
        return res.value;
      };
      if (!isBuildUp || isAiKeyframeVideoRenderer || isCartoony25d || isBlenderCartoony) return generateArtPlan(null);

      // Build-Up: Dan plans a physically connected system graph; invalid graphs are rejected and retried.
      try {
        const planned = await planSystemWithRetries(generateArtPlan, {
          beats: script.beats.map((b) => ({ index: b.index, narration: b.narration })),
          maxRetries: 4,
          onAttempt: async ({ attempt, ok, issues }) => {
            await rec.log?.(
              ok ? "info" : "warn",
              "artDirector",
              ok
                ? `[SYSTEM VALIDATOR] attempt ${attempt}: graph valid`
                : `[SYSTEM VALIDATOR] attempt ${attempt} rejected (${issues.length} issues):\n${formatSystemIssues(issues)}`,
            );
          },
        });
        // Keep the flat part list in sync with the validated graph.
        planned.value.layout = {
          ...planned.value.layout!,
          parts: systemToLayoutParts(planned.system),
        };
        return planned.value;
      } catch (err) {
        if (isBlenderRenderer) {
          await rec.log?.(
            "warn",
            "artDirector",
            `System graph validation skipped for Blender 3D: ${(err as Error).message}. Using WATER_TOWER_SYSTEM fallback.`,
          );
          const fallbackPlan = await generateArtPlan(null);
          const fallbackSystem = JSON.parse(JSON.stringify(WATER_TOWER_SYSTEM));
          healSystemGraph(fallbackSystem, {
            beats: script.beats.map((b) => ({ index: b.index, narration: b.narration })),
          });
          fallbackPlan.layout = {
            ...fallbackPlan.layout,
            system: fallbackSystem,
            parts: systemToLayoutParts(fallbackSystem),
          };
          return fallbackPlan;
        }
        throw err;
      }
    });
    const art = artRes.value;
    await writeFile(path.join(jobDir, "art-plan.json"), JSON.stringify(art, null, 2));
    if (!artRes.cached) {
      await handoff("artDirector", "illustrator", "Style bible & plan → Illustrator");
    }

    const image = providers.image();
    const illInput = {
      art,
      skillVersion: illSkill.version,
      revisionId: kfRev?.id ?? (finalRev?.targetStage === "keyframe" ? finalRev.id : null),
      revisionNote: kfRev?.comment ?? (finalRev?.targetStage === "keyframe" ? finalRev.comment : null),
      frameIndex: kfRev?.frameIndex ?? null,
      criticAttempt: combined3dCriticNote ? criticAttempt : 1,
      criticNote: combined3dCriticNote,
    };

    const resolvedModel =
      image.name === "mock"
        ? "mock-v1"
        : illSkill.model && !illSkill.model.startsWith("env:")
          ? illSkill.model
          : runtimeImageModel;
    const styleBibleSummary = formatStyleBibleBlock(art);
    const seed = art.seed;

    const kfRes = await executeStage<string[]>("ILLUSTRATING", "illustrator", illInput, async (runId) => {
      const size = { width: REEL.width, height: REEL.height };
      const expectedPaths = [
        path.join(dirs.kf, "k00.png"),
        ...art.edits.map((_, i) => path.join(dirs.kf, `k${String(i + 1).padStart(2, "0")}.png`)),
      ];
      const totalFrames = expectedPaths.length;
      const targetFrame =
        kfRev?.frameIndex !== undefined &&
        kfRev.frameIndex >= 0 &&
        kfRev.frameIndex < totalFrames
          ? kfRev.frameIndex
          : undefined;

      const allExist =
        targetFrame !== undefined
          ? (await Promise.all(expectedPaths.map(fileExists))).every(Boolean)
          : false;

      const stepCallbacks = {
        cacheDir: imageCacheDir,
        provider: image,
        model: resolvedModel,
        size,
        seed,
        negativePrompt: art.styleBible.negativePrompt,
        styleBibleSummary,
        styleReferencePath: STYLE_REF_IMAGE_PATH,
        timeoutMs: imageTimeoutMs,
        retry: {
          maxAttempts: options.imageRetry?.maxAttempts ?? 3,
          initialDelayMs: options.imageRetry?.initialDelayMs ?? 1000,
          backoffFactor: options.imageRetry?.backoffFactor ?? 2,
          onRetry: async (attempt: number, err: unknown, waitMs: number) => {
            await rec.log(
              "warn",
              "illustrator",
              `Retry ${attempt} in ${waitMs}ms: ${err instanceof Error ? err.message : String(err)}`,
            );
          },
        },
        checkBudget: rec.checkBudget ? (estUsd: number) => rec.checkBudget!(estUsd) : undefined,
        recordCost: rec.recordCost
          ? (entry: { provider: string; model: string; units: number; unit: string; estUsd: number; actualUsd: number }) =>
              rec.recordCost!({ stageRunId: runId, ...entry })
          : undefined,
      };

      if (targetFrame !== undefined && allExist) {
        const note = kfRev?.comment ? ` Revision note: ${kfRev.comment}` : "";
        if (targetFrame === 0) {
          const stepRes = await runCachedImageStep({
            ...stepCallbacks,
            mode: "t2i",
            outPath: expectedPaths[0],
            promptOrInstruction: `${art.style}. ${art.k0Prompt}.${note}`,
          });
          await rec.log?.("info", "illustrator", `[IMAGE PROMPT K0] ${stepRes.assembledPrompt}`);
          await rec.artifact("keyframe", expectedPaths[0], "image/png", {
            index: 0,
            revised: true,
            revisionId: kfRev?.id,
            provider: stepRes.provider,
            model: stepRes.model,
            seed,
            cached: stepRes.cached,
            costEstUsd: stepRes.estUsd,
            costActualUsd: stepRes.actualUsd,
            latencyMs: stepRes.latencyMs,
          });
        } else {
          const edit = art.edits[targetFrame - 1];
          const nextNeighbor = targetFrame + 1 < expectedPaths.length ? expectedPaths[targetFrame + 1] : undefined;
          const stepRes = await runCachedImageStep({
            ...stepCallbacks,
            mode: "edit",
            inputPath: expectedPaths[targetFrame - 1],
            neighborAfterPath: nextNeighbor,
            outPath: expectedPaths[targetFrame],
            promptOrInstruction: `${edit.instruction}${note}`,
          });
          await rec.log?.("info", "illustrator", `[IMAGE PROMPT K${targetFrame}] ${stepRes.assembledPrompt}`);
          await rec.artifact("keyframe", expectedPaths[targetFrame], "image/png", {
            index: targetFrame,
            addObject: edit.addObject,
            revised: true,
            revisionId: kfRev?.id,
            provider: stepRes.provider,
            model: stepRes.model,
            seed,
            cached: stepRes.cached,
            costEstUsd: stepRes.estUsd,
            costActualUsd: stepRes.actualUsd,
            latencyMs: stepRes.latencyMs,
          });
        }
        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Revised keyframe K${targetFrame}`);
        return expectedPaths;
      }

      // Full generation (first run or whole-set revision)
      const note = kfRev?.comment ? ` Revision note: ${kfRev.comment}` : "";

      if (isAiKeyframeVideoRenderer) {
        await rec.log?.("info", "illustrator", "Master-Frame Edit-in-Place active: generating 4 locked 9:16 keyframes via Nano Banana 2");
        const falKfResult = await generateFalKeyframes({
          jobDir,
          rec,
          script,
        });
        falKeyframeUrls = falKfResult.keyframeUrls;
        for (let i = 0; i < falKfResult.keyframePaths.length; i++) {
          const kp = falKfResult.keyframePaths[i];
          await rec.artifact("keyframe", kp, "image/png", {
            index: i,
            provider: "fal",
            model: i === 0 ? "fal-ai/nano-banana-2" : "fal-ai/nano-banana-2/edit",
            seed: 42,
            cached: false,
            costEstUsd: 0.08,
            costActualUsd: 0.08,
          });
        }
        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Nano Banana 2 edit-in-place keyframes ready (${falKfResult.keyframePaths.length} frames)`);
        return falKfResult.keyframePaths;
      }

      if (isCartoony25d) {
        await rec.log?.("info", "illustrator", "Cartoony 2.5D Cutaway active: generating 4 locked 2K keyframes via Nano Banana 2");
        const cartoonyKfResult = await generateCartoonyKeyframes({
          jobDir,
          rec,
          script,
        });
        for (let i = 0; i < cartoonyKfResult.keyframePaths.length; i++) {
          const kp = cartoonyKfResult.keyframePaths[i];
          await rec.artifact("keyframe", kp, "image/png", {
            index: i,
            provider: "fal",
            model: i === 0 ? "fal-ai/nano-banana-2" : "fal-ai/nano-banana-2/edit",
            seed: 42,
            cached: false,
            costEstUsd: 0.12,
            costActualUsd: 0.12,
          });
        }
        if (cartoonyKfResult.rotorSpritePath && existsSync(cartoonyKfResult.rotorSpritePath)) {
          await rec.artifact("rotor_sprite", cartoonyKfResult.rotorSpritePath, "image/png", {
            provider: "fal",
            model: "fal-ai/nano-banana-2+birefnet",
            costEstUsd: 0.082,
            costActualUsd: 0.082,
          });
        }
        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Cartoony 2.5D 2K keyframes ready (${cartoonyKfResult.keyframePaths.length} frames)`);
        return cartoonyKfResult.keyframePaths;
      }

      if (plan.mode === "TEMPLATE" && matchedTemplate) {
        await rec.log?.("info", "illustrator", `[HERO TEMPLATE] Loading keyframes from template preview assets (${matchedTemplate.id}).`);
        const tDir = matchedTemplate.templateDir || templatesDir();
        const previewMp4 = matchedTemplate.previewVideo ? path.join(tDir, matchedTemplate.previewVideo) : "";
        const previewStrip = matchedTemplate.previewStrip ? path.join(tDir, matchedTemplate.previewStrip) : "";
        const previewGridPath = path.join(jobDir, "preview_grid.jpg");

        if (previewStrip && existsSync(previewStrip)) {
          await copyFile(previewStrip, previewGridPath).catch(() => {});
        }

        const kfs: string[] = [];
        for (let i = 0; i < expectedPaths.length; i++) {
          const kp = expectedPaths[i];
          await mkdir(path.dirname(kp), { recursive: true });
          const b = matchedTemplate.beats[i] ?? matchedTemplate.beats[matchedTemplate.beats.length - 1];
          const midFrame = Math.round((b.start + b.end) / 2);
          const midSec = midFrame / matchedTemplate.fps;

          if (previewMp4 && existsSync(previewMp4)) {
            await runFfmpeg([
              "-ss", String(midSec),
              "-i", previewMp4,
              "-vframes", "1",
              "-q:v", "2",
              "-y", kp,
            ]).catch(() => {});
          }

          if (!existsSync(kp) && previewStrip && existsSync(previewStrip)) {
            await copyFile(previewStrip, kp).catch(() => {});
          }

          await rec.artifact("keyframe", kp, "image/png", {
            index: i,
            provider: "blender",
            model: "hero-template",
            seed,
            cached: false,
            costEstUsd: 0,
            costActualUsd: 0,
          });
          kfs.push(kp);
        }

        if (existsSync(previewGridPath)) {
          await rec.artifact("preview_grid", previewGridPath, "image/jpeg", {
            templateId: matchedTemplate.id,
            visionPassed: true,
          });
        }

        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Hero template keyframes ready (${kfs.length} frames)`);
        return kfs;
      }

      if (isBlenderCartoony) {
        await rec.log?.("info", "illustrator", "AI-Guided Blender 3D Cutaway active: planning 3D scene & running 4-still Vision QA");
        const kitDir = path.resolve(process.cwd(), "scripts", "blender").replace(/\\/g, "/");
        const scenePlan = await generateBlenderCartoonyScenePlan({
          topic: brief.topic || script.title,
          script,
          rec,
          stageRunId: runId,
          criticFeedback: combined3dCriticNote,
        });
        await writeFile(path.join(jobDir, "blender_scene_plan.json"), JSON.stringify(scenePlan, null, 2), "utf-8");

        const defaultBeatStarts: number[] = [];
        const defaultBeatEnds: number[] = [];
        let cursor = 1;
        for (const b of script.beats) {
          const f = Math.max(15, Math.round(b.seconds * 30));
          defaultBeatStarts.push(cursor);
          defaultBeatEnds.push(cursor + f - 1);
          cursor += f;
        }
        const defaultTotalFrames = Math.max(30, cursor - 1);

        const initialPy = await generateBlenderCartoonyPythonScript({
          plan: scenePlan,
          beatStartFrames: defaultBeatStarts,
          beatEndFrames: defaultBeatEnds,
          totalFrames: defaultTotalFrames,
          kitDir,
          rec,
          stageRunId: runId,
        });

        const previewRes = await renderPreviewAndAutoFixWithVision({
          jobDir,
          plan: scenePlan,
          initialScenePy: initialPy,
          rec,
          stageRunId: runId,
          maxRepairRounds: 2,
        });

        await rec.artifact("preview_grid", previewRes.previewGridPath, "image/jpeg", {
          repairRoundsUsed: previewRes.repairRoundsUsed,
          visionPassed: previewRes.visionPassed,
        });

        const kfs: string[] = [];
        for (let i = 0; i < Math.min(expectedPaths.length, previewRes.previewPaths.length); i++) {
          const kp = expectedPaths[i];
          await mkdir(path.dirname(kp), { recursive: true });
          await copyFile(previewRes.previewPaths[i], kp);
          await rec.artifact("keyframe", kp, "image/png", {
            index: i,
            provider: "blender",
            model: "blender-cartoony-cutaway",
            seed,
            cached: false,
            costEstUsd: 0,
            costActualUsd: 0,
          });
          kfs.push(kp);
        }
        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Blender 3D preview & Vision QA ready (repairs: ${previewRes.repairRoundsUsed})`);
        return kfs;
      }

      if (isBlenderRenderer) {
        await rec.log?.("info", "illustrator", "Blender 3D mode: generating 3D cutaway preview keyframes (₱0 API cost)");
        const k0 = expectedPaths[0];
        const previewScript = path.join(jobDir, "preview_k0.py");
        const bInfo = await detectBlender();
        const kitDir = path.resolve(process.cwd(), "scripts", "blender").replace(/\\/g, "/");
        const scriptCode = [
          `import sys, os, bpy`,
          `sys.path.insert(0, r"${kitDir}")`,
          `import kit`,
          `kit.clear_scene()`,
          `kit.build_environment(total_frames=10, engine="${bInfo.engine}")`,
          `kit.add_house(x=3.8, start_frame=1)`,
          `kit.add_water_tower(x=-0.5, start_frame=1)`,
          `kit.add_pump(x=-2.2, start_frame=1)`,
          `kit.add_valve(x=1.5, z=-1.2, start_frame=1)`,
          `kit.setup_camera_rig([{"start_frame": 1, "end_frame": 10}], total_frames=10)`,
          `bpy.context.scene.render.filepath = r"${k0.replace(/\\/g, "/")}"`,
          `bpy.ops.render.render(write_still=True)`,
        ].join("\n");
        await writeFile(previewScript, scriptCode, "utf-8");
        if (bInfo.available && !env().MOCK_MODE) {
          const { execFile } = await import("node:child_process");
          const { promisify } = await import("node:util");
          await promisify(execFile)(bInfo.executablePath, ["--background", "--python-exit-code", "1", "--python", previewScript], { timeout: 30000 });
        } else {
          await runFfmpeg(["-f", "lavfi", "-i", "color=c=0x1a365d:s=1080x1920:d=0.1", "-vframes", "1", "-y", k0]);
        }
        if (!existsSync(k0)) {
          await runFfmpeg(["-f", "lavfi", "-i", "color=c=0x1a365d:s=1080x1920:d=0.1", "-vframes", "1", "-y", k0]);
        }

        await rec.artifact("keyframe", k0, "image/png", {
          index: 0,
          provider: "blender",
          model: bInfo.version,
          seed,
          cached: false,
          costEstUsd: 0,
          costActualUsd: 0,
          latencyMs: 0,
        });

        const kfs = [k0];
        for (let i = 0; i < art.edits.length; i++) {
          const kp = expectedPaths[i + 1];
          await copyFile(k0, kp);
          await rec.artifact("keyframe", kp, "image/png", {
            index: i + 1,
            addObject: art.edits[i]?.addObject || "part",
            provider: "blender",
            model: bInfo.version,
            seed,
            cached: true,
            costEstUsd: 0,
            costActualUsd: 0,
            latencyMs: 0,
          });
          kfs.push(kp);
        }
        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Blender 3D cutaway preview ready (${kfs.length} frames)`);
        return kfs;
      }

      if (isBuildUp && art.layout?.system) {
        // Build-Up Mode with System Graph: Mia runs subtractive build so connected parts line up pixel-for-pixel.
        // 1 complete final scene is generated, then parts removed in reverse order to build empty base.
        const stylePrompt = `${art.style}. ${art.k0Prompt}.${note}`;
        await rec.stageProgress?.(
          "ILLUSTRATING",
          "illustrator",
          5,
          "Starting subtractive build (full scene -> intermediate states -> reveals)",
        );
        const subRes = await runSubtractiveBuild({
          ...stepCallbacks,
          system: art.layout.system,
          stylePrompt,
          topic: brief.topic,
          outDir: jobDir,
          log: async (msg) => {
            await rec.log?.("info", "illustrator", msg);
          },
        });

        // Register subtractive-build manifest artifact
        await rec.artifact("manifest", subRes.manifestPath, "application/json", {
          type: "subtractive-build",
          imageCalls: subRes.imageCalls,
          editCalls: subRes.editCalls,
          totalActualUsd: subRes.totalActualUsd,
        });

        // Register reveal layers as artifacts
        for (const r of subRes.reveals) {
          await rec.artifact("reveal_layer", r.path, "image/png", {
            beat: r.beat,
            partId: r.partId,
            bbox: r.bbox,
            canvasBbox: r.canvasBbox,
          });
        }

        // Align flow path coordinates with vision to trace inside drawn pipes
        try {
          const alignedPaths = await extractPipeFlowPathsWithVision({
            finalScenePath: subRes.fullScenePath,
            system: art.layout.system,
            textProvider: text,
            model: brief.textModel,
            log: async (msg) => {
              await rec.log?.("info", "illustrator", msg);
            },
          });
          art.layout.system.flowPaths = alignedPaths;
          healSystemGraph(art.layout.system, {
            beats: script.beats.map((b) => ({ index: b.index, narration: b.narration })),
          });
        } catch (err: any) {
          await rec.log?.("warn", "illustrator", `[PIPE VISION] Pipe flow vision alignment skipped: ${err?.message || err}`);
        }

        // K0 is the empty base scene (state_00), locked for the entire reel
        await copyFile(subRes.emptyBasePath, expectedPaths[0]);
        await rec.artifact("keyframe", expectedPaths[0], "image/png", {
          index: 0,
          provider: stepCallbacks.provider.name,
          model: stepCallbacks.model,
          seed,
          cached: false,
          costEstUsd: 0,
          costActualUsd: 0,
          latencyMs: 0,
        });

        const kfs = [expectedPaths[0]];
        for (let i = 0; i < art.edits.length; i++) {
          const kp = expectedPaths[i + 1];
          await copyFile(subRes.emptyBasePath, kp);
          await rec.artifact("keyframe", kp, "image/png", {
            index: i + 1,
            addObject: art.edits[i]?.addObject || "part",
            provider: stepCallbacks.provider.name,
            model: stepCallbacks.model,
            seed,
            cached: true,
            costEstUsd: 0,
            costActualUsd: 0,
            latencyMs: 0,
          });
          kfs.push(kp);
        }

        await rec.stageProgress?.(
          "ILLUSTRATING",
          "illustrator",
          100,
          `Subtractive build complete (${subRes.states.length} states, ${subRes.reveals.length} reveals)`,
        );
        return kfs;
      }

      const k0 = expectedPaths[0];
      const k0Res = await runCachedImageStep({
        ...stepCallbacks,
        mode: "t2i",
        outPath: k0,
        promptOrInstruction: `${art.style}. ${art.k0Prompt}.${note}`,
      });
      await rec.log?.("info", "illustrator", `[IMAGE PROMPT K0${isBuildUp ? " (LOCKED BASE)" : ""}] ${k0Res.assembledPrompt}`);
      await rec.artifact("keyframe", k0, "image/png", {
        index: 0,
        provider: k0Res.provider,
        model: k0Res.model,
        seed,
        cached: k0Res.cached,
        costEstUsd: k0Res.estUsd,
        costActualUsd: k0Res.actualUsd,
        latencyMs: k0Res.latencyMs,
      });
      await rec.stageProgress?.(
        "ILLUSTRATING",
        "illustrator",
        Math.round((1 / totalFrames) * 100),
        `K0/${totalFrames - 1}${k0Res.cached ? " (cached)" : ""}`,
      );
      const kfs = [k0Res.path];

      if (isBuildUp) {
        // Build-Up Mode: Exactly ONE base scene is generated, locked for the entire reel.
        // Scene NEVER morphs or regenerates across beats. Re-use base image for all keyframe slots.
        for (let i = 0; i < art.edits.length; i++) {
          const kp = expectedPaths[i + 1];
          await copyFile(k0, kp);
          await rec.artifact("keyframe", kp, "image/png", {
            index: i + 1,
            addObject: art.edits[i]?.addObject || "part",
            provider: k0Res.provider,
            model: k0Res.model,
            seed,
            cached: true,
            costEstUsd: 0,
            costActualUsd: 0,
            latencyMs: 0,
          });
          kfs.push(kp);
        }
        await rec.stageProgress?.("ILLUSTRATING", "illustrator", 100, `Locked base cutaway plate ready (${totalFrames} frames)`);
        return kfs;
      }

      for (const [i, edit] of art.edits.entries()) {
        const kp = expectedPaths[i + 1];
        const editRes = await runCachedImageStep({
          ...stepCallbacks,
          mode: "edit",
          inputPath: kfs[i],
          outPath: kp,
          promptOrInstruction: `${edit.instruction}${note}`,
        });
        await rec.log?.("info", "illustrator", `[IMAGE PROMPT K${i + 1}] ${editRes.assembledPrompt}`);
        await rec.artifact("keyframe", kp, "image/png", {
          index: i + 1,
          addObject: edit.addObject,
          provider: editRes.provider,
          model: editRes.model,
          seed,
          cached: editRes.cached,
          costEstUsd: editRes.estUsd,
          costActualUsd: editRes.actualUsd,
          latencyMs: editRes.latencyMs,
        });
        await rec.stageProgress?.(
          "ILLUSTRATING",
          "illustrator",
          Math.round(((i + 2) / totalFrames) * 100),
          `K${i + 1}/${totalFrames - 1}${editRes.cached ? " (cached)" : ""}`,
        );
        kfs.push(editRes.path);
      }
      return kfs;
    });

    if (!kfRes.cached) {
      await handoff("illustrator", "KEYFRAME_REVIEW", "Keyframes ready → Gate 2 (Keyframe Review)");
    }

    // Generate pose sprites for any character actors defined in art.edits
    const actorsDir = path.join(jobDir, "actors");
    for (const edit of art.edits) {
      if (edit.actors) {
        for (const actor of edit.actors) {
          if (actor.type === "character" && !actor.spritePoses) {
            actor.spritePoses = await generatePoseSprites(actor.name, actorsDir, STYLE_REF_IMAGE_PATH);
          }
        }
      }
    }

    return { art, keyframes: kfRes.value };
  })() : Promise.resolve({ art, keyframes });

  const voiceCriticNote = formatEmployeeCriticFeedback("voiceActor", feedbackByEmployee);
  const voiceBranchPromise = needVoice ? (async () => {
    const isDraftVoice = options.forceDraftTier || (await rec.shouldUseDraftTier?.()) || false;
    const tts = isDraftVoice ? providers.tts("gemini") : providers.tts();
    if (isDraftVoice) {
      await rec.log("warn", "voiceActor", "Draft tier active: using Gemini TTS fallback");
    }
    if (voiceCriticNote) {
      await rec.log("info", "voiceActor", `Applying Previous attempt feedback:\n${voiceCriticNote}`);
    }
    // VOICING input incorporates Gate 3 voice revision if requested
    const voiceInput = {
      narrations: script.beats.map((b) => b.narration),
      skillVersion: voiceSkill.version,
      revisionId: finalRev?.targetStage === "voice" ? finalRev.id : null,
      revisionNote: finalRev?.targetStage === "voice" ? finalRev.comment : null,
      criticAttempt: voiceCriticNote ? criticAttempt : 1,
      criticNote: voiceCriticNote,
    };
    const voiceRes = await executeStage(
      "VOICING",
      "voiceActor",
      voiceInput,
      async (runId) => {
        const configuredVoice = await getConfiguredVoiceSettings();
        const baseVoiceSpec: VoiceSpec = {
          voiceId: options.voiceId,
          stability: configuredVoice.stability,
          similarity: configuredVoice.similarity,
          style: configuredVoice.style,
          speakingRate: configuredVoice.speed,
          speed: configuredVoice.speed,
        };
        const narrationLines = prepareNarrationLines(script, baseVoiceSpec);
        const takes: VoiceTakeInput[] = [];
        for (let i = 0; i < narrationLines.length; i++) {
          const line = narrationLines[i];
          const previousText = i > 0 ? narrationLines[i - 1].text : undefined;
          const nextText = i < narrationLines.length - 1 ? narrationLines[i + 1].text : undefined;
          const p = path.join(dirs.voice, `beat${line.beatIndex}.wav`);
          const stepRes = await runCachedTtsStep({
            provider: tts,
            model: env().ELEVENLABS_MODEL || ELEVENLABS_MODEL_DEFAULT,
            cacheDir: ttsCacheDir,
            outPath: p,
            text: line.text,
            previousText,
            nextText,
            voiceSpec: line.voiceSpec,
            voiceId: options.voiceId || line.voiceSpec?.voiceId,
            timeoutMs: audioTimeoutMs,
            retry: options.ttsRetry,
            checkBudget: rec.checkBudget ? (estUsd: number) => rec.checkBudget!(estUsd) : undefined,
            recordCost: async (entry) => {
              await rec.recordCost?.({
                stageRunId: runId,
                provider: entry.provider,
                model: entry.model,
                units: entry.units,
                unit: entry.unit,
                estUsd: entry.estUsd,
                actualUsd: entry.actualUsd,
                voiceId: entry.voiceId,
              });
            },
          });

          if (stepRes.durationSec > line.targetSeconds) {
            await rec.log(
              "warn",
              "voiceActor",
              `Beat ${line.beatIndex} voice ${stepRes.durationSec}s exceeds beat ${line.targetSeconds}s; will be trimmed`,
            );
          }
          await rec.artifact("voice", p, "audio/wav", {
            beat: line.beatIndex,
            durationSec: stepRes.durationSec,
            words: stepRes.words,
            cached: stepRes.cached,
            costUsd: stepRes.actualUsd,
          });
          takes.push({
            beat: line.beatIndex,
            path: stepRes.path,
            durationSec: stepRes.durationSec,
            words: stepRes.words,
          });
        }

        // Assemble master voiceover.mp3 + captions.srt + captions.ass
        const assembly = await assembleVoiceAndCaptions({
          jobAudioDir: dirs.audio,
          takes,
          voiceId: options.voiceId,
          voiceSettings: {
            stability: configuredVoice.stability,
            similarity: configuredVoice.similarity,
            style: configuredVoice.style,
            speed: configuredVoice.speed,
          },
          mode: isBuildUp ? "build-up" : "standard",
        });

        await rec.artifact("voiceover", assembly.voiceoverMp3Path, "audio/mp3", {
          durationSec: assembly.totalDurationSec,
        });
        await rec.artifact("captions_srt", assembly.srtPath, "text/plain", {
          chunks: assembly.chunks.length,
        });
        await rec.artifact("captions_ass", assembly.assPath, "text/plain", {
          chunks: assembly.chunks.length,
        });

        return takes;
      },
      { setState: false },
    );
    return voiceRes.value;
  })() : Promise.resolve(voiceTakes);

  try {
    const [artOut, voiceOut] = await Promise.all([artBranchPromise, voiceBranchPromise]);
    art = artOut.art;
    keyframes = artOut.keyframes;
    voiceTakes = voiceOut;
  } catch (err) {
    await Promise.allSettled([artBranchPromise, voiceBranchPromise]);
    if (err instanceof BudgetExceededError || err instanceof PerReelBudgetExceededError) {
      return { state: "PAUSED_BUDGET", error: err.message };
    }
    if (err instanceof MissingKitPartError) {
      const kitReason = `KIT_GAP: ${err.missingPart}`;
      await appendTeamFeedbackLog({
        jobId: path.basename(jobDir),
        attempt: criticAttempt,
        review: {
          overallScore: 0,
          verdict: "REJECT",
          scores: { hook: 0, beatSync: 0, camera: 0, connectivityAndRealism: 0, motion: 0, captionsAndAudio: 0, styleMatch: 0, scrollStop: 0 },
          issues: [{ timestamp: "0:00", category: "geometry", severity: "critical", description: kitReason }],
          topFixes: [{ title: "Add missing kit part", targetFileOrSkill: "scripts/blender/cartoony_kit.py", fixDescription: `Implement ${err.missingPart}` }],
          summary: kitReason,
        },
        routed: { illustrator: [{ timestamp: "0:00", category: "geometry", severity: "critical", description: kitReason }] },
        logFilePath: options.teamFeedbackLogPath,
      }).catch(() => {});
      await writeFile(
        path.join(jobDir, "critic_stop_reason.json"),
        JSON.stringify({ stopReason: "KIT_GAP", detail: kitReason }, null, 2),
        "utf-8",
      ).catch(() => {});
      await rec.log("warn", "illustrator", `${kitReason}. Skipping redo; marked NEEDS_HUMAN_REVIEW.`);
      await rec.setState("NEEDS_HUMAN_REVIEW", kitReason);
      await rec.gateWaiting?.("FINAL_REVIEW", kitReason);
      return { state: "NEEDS_HUMAN_REVIEW", error: kitReason };
    }
    throw err;
  }

  if (criticAttempt === 1) {
  // Gate 2: KEYFRAME_REVIEW (checked only after both parallel branches complete to avoid DB state race)
  let kfDecision = rec.getGateDecision ? await rec.getGateDecision("KEYFRAME_REVIEW") : null;
  if (!kfDecision && autoApprove) {
    kfDecision = { decision: "approved", comment: "Auto-approved keyframes" };
  }

  if (kfDecision?.decision === "rejected") {
    const reason = `Keyframes rejected at gate: ${kfDecision.comment ?? "No comment"}`;
    await rec.log("warn", "illustrator", reason);
    await rec.setState("REJECTED", reason);
    return { state: "REJECTED", error: reason };
  }

  if (!kfDecision || kfDecision.decision === "waiting" || kfDecision.decision === "request_changes") {
    await rec.setState("KEYFRAME_REVIEW");
    await rec.gateWaiting?.(
      "KEYFRAME_REVIEW",
      kfDecision?.decision === "request_changes"
        ? "Revised keyframes ready for Gate 2 review"
        : "Waiting for human approval at KEYFRAME_REVIEW",
    );
    await rec.log("info", "illustrator", "Pipeline paused at KEYFRAME_REVIEW human gate");
    return { state: "KEYFRAME_REVIEW", waitingGate: "KEYFRAME_REVIEW", keyframes };
  }

  await rec.log("info", null, `Gate KEYFRAME_REVIEW passed: ${kfDecision.comment ?? "Approved"}`);
  }

  // Build or load ShotPlan (aligned with voice narration durations)
  if (needAnimate) {
  const shotPlanPath = path.join(jobDir, "shotPlan.json");
  try {
    if (needScript || needVoice) {
      throw new Error("Rebuild shotPlan for updated script/voice");
    }
    const raw = await readFile(shotPlanPath, "utf-8");
    shotPlan = JSON.parse(raw);
    if ((isBlenderRenderer || isAiKeyframeVideoRenderer || isCartoony25d) && voiceTakes && voiceTakes.length > 0) {
      for (const shot of shotPlan.shots) {
        const take = voiceTakes.find((v: any) => v.beat === shot.beatIndex || v.beat === shot.beatIndex + 1);
        if (take && take.durationSec > 0) shot.durationSec = take.durationSec;
      }
      shotPlan.totalDurationSec = Math.round(shotPlan.shots.reduce((a, s) => a + s.durationSec, 0) * 100) / 100;
      await writeFile(shotPlanPath, JSON.stringify(shotPlan, null, 2));
    }
  } catch {
    const cameraMotion = ((await getSettingValue("cameraMotion")) as any) || "reference";
    shotPlan = buildDefaultShotPlan({
      script,
      voiceManifestTakes: voiceTakes.map((v: any) => ({ beat: v.beat, durationSec: v.durationSec })),
      artPlan: art,
      cameraMotion,
      maxTotalDurationSec: isBuildUp ? 89.0 : undefined,
    });
    await writeFile(shotPlanPath, JSON.stringify(shotPlan, null, 2));
  }
  await rec.artifact("shot_plan", shotPlanPath, "application/json", {
    shots: shotPlan.shots.length,
    totalDurationSec: shotPlan.totalDurationSec,
  });

  const animSkill = await loadSkill("animator");
  const animInput = {
    keyframes,
    shotPlanVersion: 1,
    skillVersion: animSkill.version,
    revisionId: finalRev?.targetStage === "shot" ? finalRev.id : null,
    revisionNote: finalRev?.targetStage === "shot" ? finalRev.comment : null,
    criticAttempt: animCriticNote ? criticAttempt : 1,
    criticNote: animCriticNote,
  };
  const animAlreadyCached =
    enableCache && rec.findCachedRun
      ? Boolean(await rec.findCachedRun("ANIMATING", sha256({ stageName: "ANIMATING", input: animInput }), { sameJobOnly: sameJobCacheOnly }))
      : false;
  if (!animAlreadyCached) {
    await handoff("KEYFRAME_REVIEW", "animator", "Gate 2 approved → Animator");
  }

  // 5. ANIMATING -> Animator (Kai)
  const isDraftVideo = options.forceDraftTier || (await rec.shouldUseDraftTier?.()) || false;
  const video = isDraftVideo ? providers.video("mock") : providers.video();
  if (isDraftVideo) {
    await rec.log("warn", "animator", "Draft tier active: using Ken Burns zoompan draft video (₱0)");
  }
  const clipsRes = await executeStage<string[]>("ANIMATING", "animator", animInput, async (runId) => {
    const generatedClips: string[] = [];
    if (options.fastMockVideo) {
      for (let i = 0; i < shotPlan.shots.length; i++) {
        const shot = shotPlan.shots[i];
        const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);
        await runFfmpeg(["-f", "lavfi", "-i", "color=c=black:s=1080x1920:r=30:d=0.1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-y", cp]);
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: shot.durationSec,
          cached: false,
          costUsd: 0,
        });
        generatedClips.push(cp);
      }
      return generatedClips;
    }

    if (isAiKeyframeVideoRenderer) {
      await rec.log?.("info", "animator", "Kling Video Pro active: generating 4 start-to-end video clips");
      const videoClips = await generateFalVideoClips({
        jobDir,
        keyframeUrls: falKeyframeUrls.length > 0 ? falKeyframeUrls : keyframes.map((k) => `file://${k.replace(/\\/g, "/")}`),
        shotPlan,
        rec,
      });
      for (let i = 0; i < videoClips.length; i++) {
        const cp = videoClips[i];
        const shot = shotPlan.shots[i] ?? { beatIndex: i + 1, index: i, durationSec: 5.0 };
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: 5.0,
          provider: "fal",
          model: "fal-ai/kling-video/v2.6/pro/image-to-video",
          cached: false,
          costUsd: 0.35,
        });
        generatedClips.push(cp);
      }
      return generatedClips;
    }

    if (isCartoony25d) {
      await rec.log?.("info", "animator", "Cartoony 2.5D Cutaway active: rendering 30fps moving camera + animated overlays (zero video API cost)");
      const beat4Path = path.join(jobDir, "keyframes", "beat4.png");
      const detectedLayout = await detectCutawayTargetsAndPaths({
        beat4Path,
        topic: script.title || brief.topic,
        rec,
        mockMode: env().MOCK_MODE,
      });

      const beatStarts: number[] = [0];
      let accumulated = 0;
      for (let i = 0; i < shotPlan.shots.length - 1; i++) {
        accumulated += shotPlan.shots[i].durationSec;
        beatStarts.push(accumulated);
      }
      const totalDuration = shotPlan.totalDurationSec;
      const rawVideoPath = path.join(dirs.video, "cartoony_raw.mp4");
      const rotorSpritePath = path.join(jobDir, "rotor_sprite.png");

      await renderCartoony25dVideo({
        keyframePaths: keyframes,
        beatStarts,
        totalDuration,
        layout: detectedLayout,
        outputPath: rawVideoPath,
        rotorSpritePath: existsSync(rotorSpritePath) ? rotorSpritePath : undefined,
        rec,
      });

      let shotStartSec = 0;
      for (let i = 0; i < shotPlan.shots.length; i++) {
        const shot = shotPlan.shots[i];
        const dur = shot.durationSec;
        const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);
        await runFfmpeg([
          "-ss", String(shotStartSec),
          "-i", rawVideoPath,
          "-t", String(dur),
          "-c", "copy",
          "-an",
          "-y",
          cp,
        ]);
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: dur,
          provider: "cartoony-25d",
          cached: false,
          costUsd: 0,
        });
        generatedClips.push(cp);
        shotStartSec += dur;
      }
      return generatedClips;
    }

    if (plan.mode === "TEMPLATE" && matchedTemplate) {
      await rec.setState?.("TEMPLATE_RENDER");
      await rec.log?.("info", "animator", `[TEMPLATE_RENDER] Retiming and rendering hero template ${matchedTemplate.id}`);
      const blenderOutVideo = path.join(dirs.video, "template_raw.mp4");
      const beatDurationsSec = script.beats.map((b) => {
        const take = voiceTakes.find((v) => v.beat === b.index);
        return take && take.durationSec > 0 ? take.durationSec : b.seconds;
      });

      const retimePlan = calculateRetime(matchedTemplate.beats, beatDurationsSec, matchedTemplate.fps, {
        minScale: 0.8,
        maxScale: 1.3,
      });

      for (const b of retimePlan.beats) {
        await rec.log?.("info", "animator", `[RETIME] Beat ${b.beatIndex + 1} (${b.id}): orig ${b.originalDurationSec}s -> target ${b.targetDurationSec}s (scale ${b.scaleFactor}x, frames ${b.newStart}..${b.newEnd})${b.clamped ? " [CLAMPED]" : ""}`);
      }

      const templateBlendPath = path.join(matchedTemplate.templateDir || templatesDir(), matchedTemplate.blendFile);
      await rec.stageProgress?.("ANIMATING", "animator", 25, "Rendering full 1080x1920 @ 30fps hero template animation...");
      const renderRes = await renderTemplateHeroVideo({
        template: matchedTemplate,
        blendPath: templateBlendPath,
        retimePlan,
        outVideoPath: blenderOutVideo,
        jobDir,
        fps: matchedTemplate.fps,
        samples: 8,
        rec,
        stageRunId: runId,
      });

      await rec.recordCost?.({
        stageRunId: runId,
        provider: "blender",
        model: "hero-template-eevee",
        units: renderRes.totalFrames,
        unit: "frames",
        estUsd: 0,
        actualUsd: 0,
      });

      await rec.log?.(
        "info",
        "animator",
        `Hero template cutaway rendered ${renderRes.totalFrames} frames in ${renderRes.renderTimeSec.toFixed(1)}s`,
      );

      const rawVideoProbe = await runFfprobe(renderRes.videoPath).catch(() => ({ durationSec: 0 }));
      let shotStartSec = 0;
      for (let i = 0; i < shotPlan.shots.length; i++) {
        const shot = shotPlan.shots[i];
        const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);
        const isLastShot = i === shotPlan.shots.length - 1;
        const dur = isLastShot && rawVideoProbe.durationSec > shotStartSec
          ? Math.max(shot.durationSec, Math.round((rawVideoProbe.durationSec - shotStartSec) * 100) / 100)
          : shot.durationSec;
        await runFfmpeg([
          "-ss", String(shotStartSec),
          "-i", renderRes.videoPath,
          "-t", String(dur),
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-pix_fmt", "yuv420p",
          "-an",
          "-y", cp,
        ]);
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: dur,
          costUsd: 0,
        });
        generatedClips.push(cp);
        shotStartSec += dur;
      }
      return generatedClips;
    }

    if (isBlenderCartoony) {
      await rec.log?.("info", "animator", "AI-Guided Blender 3D Cutaway: rendering 1080x1920 @ 30fps EEVEE animation synced to voiceover");
      const scenePyPath = path.join(jobDir, "scene.py");
      const blenderOutVideo = path.join(dirs.video, "blender_raw.mp4");
      const beatDurationsSec = script.beats.map((b) => {
        const take = voiceTakes.find((v) => v.beat === b.index);
        return take && take.durationSec > 0 ? take.durationSec : b.seconds;
      });
      await rec.stageProgress?.("ANIMATING", "animator", 25, "Rendering full 1080x1920 @ 30fps Blender EEVEE animation...");
      const renderRes = await renderFullBlenderCartoonyVideo({
        scenePyPath,
        outVideoPath: blenderOutVideo,
        beatDurationsSec,
        fps: 30,
      });
      await rec.recordCost?.({
        stageRunId: runId,
        provider: "blender",
        model: "blender-eevee",
        units: renderRes.totalFrames,
        unit: "frames",
        estUsd: 0,
        actualUsd: 0,
      });
      await rec.log?.(
        "info",
        "animator",
        `Blender 3D cutaway rendered ${renderRes.totalFrames} frames in ${renderRes.renderTimeSec.toFixed(1)}s`,
      );

      const rawVideoProbe = await runFfprobe(renderRes.videoPath).catch(() => ({ durationSec: 0 }));
      let shotStartSec = 0;
      for (let i = 0; i < shotPlan.shots.length; i++) {
        const shot = shotPlan.shots[i];
        const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);
        const isLastShot = i === shotPlan.shots.length - 1;
        const dur = isLastShot && rawVideoProbe.durationSec > shotStartSec
          ? Math.max(shot.durationSec, Math.round((rawVideoProbe.durationSec - shotStartSec) * 100) / 100)
          : shot.durationSec;
        await runFfmpeg([
          "-ss", String(shotStartSec),
          "-i", renderRes.videoPath,
          "-t", String(dur),
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-pix_fmt", "yuv420p",
          "-an",
          "-y", cp,
        ]);
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: dur,
          provider: "blender",
          cached: false,
          costUsd: 0,
        });
        generatedClips.push(cp);
        shotStartSec += dur;
      }
      return generatedClips;
    }

    if (isBlenderRenderer) {
      await rec.log?.("info", "animator", "Build-Up Blender 3D renderer active: generating 3D cutaway scene");
      const isHydroDam = /\b(hydro|hydroelectric|dam|penstock|water turbine|hydro turbine)\b/i.test(
        `${brief.title || ""} ${brief.topic || ""} ${script.hook || ""}`,
      );
      if (isHydroDam) {
        await ensureHydroGlbAssets(rec).catch((err) => {
          console.warn("[stateMachine] ensureHydroGlbAssets non-fatal:", err);
        });
      }
      const blenderSceneSpec = planBlenderSceneFromSystem({
        script,
        system: art?.layout?.system,
        voiceTakes: voiceTakes.map((v) => ({ beat: v.beat, durationSec: v.durationSec })),
        targetSeconds: brief.targetSeconds,
      });

      const scenePyPath = path.join(jobDir, "scene.py");
      const blenderOutVideo = path.join(dirs.video, "blender_raw.mp4");
      const scriptContent = generateBlenderSceneScript(blenderSceneSpec, {
        outputPath: blenderOutVideo,
      });
      await writeFile(scenePyPath, scriptContent, "utf-8");
      await rec.artifact("scene_script", scenePyPath, "text/x-python", {
        totalFrames: blenderSceneSpec.totalFrames,
        parts: blenderSceneSpec.parts.length,
        pipes: blenderSceneSpec.pipes.length,
      });

      await rec.stageProgress?.("ANIMATING", "animator", 30, "Rendering 3D cutaway in headless Blender (EEVEE 30fps)...");
      const renderRes = await renderBlenderScene(scenePyPath, blenderOutVideo);
      await rec.log?.(
        "info",
        "animator",
        `Blender 3D animation rendered in ${renderRes.renderTimeSec.toFixed(1)}s: ${path.basename(renderRes.videoPath)}`,
      );

      // Slice the rendered 30fps video into individual shot clips corresponding to shotPlan.shots
      const rawVideoProbe = await runFfprobe(renderRes.videoPath).catch(() => ({ durationSec: 0 }));
      let shotStartSec = 0;
      for (let i = 0; i < shotPlan.shots.length; i++) {
        const shot = shotPlan.shots[i];
        const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);
        const isLastShot = i === shotPlan.shots.length - 1;
        const dur = isLastShot && rawVideoProbe.durationSec > shotStartSec
          ? Math.max(shot.durationSec, Math.round((rawVideoProbe.durationSec - shotStartSec) * 100) / 100)
          : shot.durationSec;
        await runFfmpeg([
          "-ss",
          String(shotStartSec),
          "-i",
          renderRes.videoPath,
          "-t",
          String(dur),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-an",
          "-y",
          cp,
        ]);
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: dur,
          provider: "blender",
          cached: false,
          costUsd: 0,
        });
        generatedClips.push(cp);
        shotStartSec += dur;
      }
      return generatedClips;
    }

    const model =
      video.name === "mock" || video.name === "ken-burns"
        ? "mock-v1"
        : env().VIDU_MODEL || "viduq1";
    for (let i = 0; i < shotPlan.shots.length; i++) {
      const shot = shotPlan.shots[i];
      const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);

      // Check if beat has layered actors (build-up animated actors)
      const beatActors =
        art?.edits?.find((e) => e.beatIndex === shot.beatIndex)?.actors ??
        (art?.layout?.beatActors ? art.layout.beatActors[String(shot.beatIndex)] : undefined) ??
        [];
      const hasComplexEvent = beatActors.some((a) => a.isComplexEventBeat);
      const isLayeredBeat = isBuildUp || (beatActors.length > 0 && !hasComplexEvent);

      if (isLayeredBeat && !hasComplexEvent) {
        if (isBuildUp && art.layout?.system) {
          // Eve renders Build-Up explainer beat clip with clean progressive base state, pop-in bounce, and centroid camera push-in
          const allRevealedParts = revealedParts(art.layout.system);
          const partIdx = allRevealedParts.findIndex((p) => p.beat === shot.beatIndex);
          const currentPart = partIdx >= 0 ? allRevealedParts[partIdx] : undefined;

          // The base for shot k is state_{partIdx} (i.e. all parts up to k-1 already on screen)
          const baseStateIdx = partIdx >= 0 ? partIdx : 0;
          const statePath = path.join(jobDir, "states", `state_${String(baseStateIdx).padStart(2, "0")}.png`);
          const baseImagePath = (await fileExists(statePath)) ? statePath : keyframes[0];

          // Locate reveal layer by beat number or part ID
          let revealInfo: { path: string; bbox: { x: number; y: number; w: number; h: number } } | undefined;
          let revealCentroid: { x: number; y: number } | undefined;

          if (currentPart) {
            const beatNum = currentPart.beat ?? shot.beatIndex;
            const candidatePaths = [
              path.join(jobDir, "reveals", `reveal_${String(beatNum).padStart(2, "0")}_${currentPart.id}.png`),
              path.join(jobDir, "reveals", `reveal_${String(partIdx).padStart(2, "0")}_${currentPart.id}.png`),
            ];
            for (const cand of candidatePaths) {
              if (await fileExists(cand)) {
                revealInfo = { path: cand, bbox: currentPart.bbox, kind: currentPart.kind };
                revealCentroid = {
                  x: Math.round(currentPart.bbox.x + currentPart.bbox.w / 2),
                  y: Math.round(currentPart.bbox.y + currentPart.bbox.h / 2),
                };
                break;
              }
            }
          }

          // Vidu is used (max 1 shot on 20-30s test runs) ONLY on the final payoff beat of the already-complete scene
          // for subtle environmental motion (water flowing, cloud drift). Never used to invent or transition structural parts!
          const isFinalPayoffBeat = i === shotPlan.shots.length - 1;
          const completeScenePath = keyframes[keyframes.length - 1];
          let renderedViaVidu = false;
          const canRunVidu =
            isFinalPayoffBeat &&
            (video.name === "vidu" || video.name === "mock") &&
            (await fileExists(completeScenePath));

          if (canRunVidu) {
            try {
              await rec.log?.("info", "animator", `[FINAL PAYOFF VIDU] Rendering subtle water flow & environmental motion on complete scene`);
              const viduRes = await runCachedVideoStep({
                provider: video,
                model,
                cacheDir: videoCacheDir,
                outPath: cp,
                firstFramePath: completeScenePath,
                prompt: `keep all buildings, towers, and pipes 100% locked in size and position; animate only water flow, subtle water rippling, gentle cloud drift`,
                cameraMove: shot.cameraMove,
                seconds: shot.durationSec,
                timeoutMs: videoTimeoutMs,
                retry: options.videoRetry,
                checkBudget: rec.checkBudget ? (estUsd) => rec.checkBudget!(estUsd) : undefined,
                recordCost: async (entry) => {
                  await rec.recordCost?.({
                    stageRunId: runId,
                    provider: entry.provider,
                    model: entry.model,
                    units: entry.units,
                    unit: entry.unit,
                    estUsd: entry.estUsd,
                    actualUsd: entry.actualUsd,
                  });
                },
              });
              renderedViaVidu = Boolean(viduRes && (await fileExists(cp)));
            } catch (err) {
              await rec.log?.("warn", "animator", `Vidu final payoff motion failed; falling back to Eve build animation: ${err instanceof Error ? err.message : String(err)}`);
            }
          }

          if (!renderedViaVidu) {
            await renderBuildUpBeatClip({
              baseImagePath,
              durationSec: shot.durationSec,
              camera: shot.camera,
              partEntryTimeSec: 0.3,
              reveal: revealInfo,
              centroid: revealCentroid,
              enableFlowDashes: false, // Disabled by default to prevent floating lines in sky
              system: art.layout.system,
              beatIndex: shot.beatIndex,
              actors: beatActors,
              outClipPath: cp,
              tmpDir: path.join(jobDir, ".build_up_tmp"),
            });
          }
        } else {
          // Eve renders layered actor animation under virtual camera
          await renderActorLayeredClip({
            baseImagePath: keyframes[shot.firstKeyframeIndex],
            actors: beatActors,
            durationSec: shot.durationSec,
            cameraMove: shot.cameraMove,
            camera: shot.camera,
            outClipPath: cp,
          });
        }
        await rec.artifact("clip", cp, "video/mp4", {
          beat: shot.beatIndex,
          index: shot.index,
          seconds: shot.durationSec,
          cached: false,
          costUsd: 0,
        });
        generatedClips.push(cp);
        await rec.stageProgress?.(
          "ANIMATING",
          "animator",
          Math.round(((i + 1) / shotPlan.shots.length) * 100),
          `Shot ${shot.index + 1}/${shotPlan.shots.length} (build-up composite)`,
        );
        continue;
      }

      const stepRes = await runCachedVideoStep({
        provider: video,
        model,
        cacheDir: videoCacheDir,
        outPath: cp,
        firstFramePath: keyframes[shot.firstKeyframeIndex],
        lastFramePath: keyframes[shot.lastKeyframeIndex],
        prompt: shot.motionPrompt,
        cameraMove: shot.cameraMove,
        seconds: shot.durationSec,
        timeoutMs: videoTimeoutMs,
        retry: options.videoRetry,
        checkBudget: rec.checkBudget ? (estUsd) => rec.checkBudget!(estUsd) : undefined,
        recordCost: async (entry) => {
          await rec.recordCost?.({
            stageRunId: runId,
            provider: entry.provider,
            model: entry.model,
            units: entry.units,
            unit: entry.unit,
            estUsd: entry.estUsd,
            actualUsd: entry.actualUsd,
          });
        },
      });
      await rec.artifact("clip", stepRes.path, "video/mp4", {
        beat: shot.beatIndex,
        index: shot.index,
        seconds: shot.durationSec,
        cached: stepRes.cached,
        costUsd: stepRes.actualUsd,
      });
      await rec.stageProgress?.(
        "ANIMATING",
        "animator",
        Math.round(((i + 1) / shotPlan.shots.length) * 100),
        `Shot ${shot.index + 1}/${shotPlan.shots.length}${stepRes.cached ? " (cached)" : ""}`,
      );
      generatedClips.push(stepRes.path);
    }
    return generatedClips;
  });
  clips = clipsRes.value;
  if (!clipsRes.cached) {
    await handoff("animator", "editor", "Animated clips → Editor");
  }
  }

  // 6. EDITING -> Editor
  const editorSkill = await loadSkill("editor");
  const burnAiBadgeVal = await getSettingValue("burnAiBadge");
  const shouldBurnAiBadge = options.burnAiBadge ?? (burnAiBadgeVal === "true");
  const editorCriticNote = formatEmployeeCriticFeedback("editor", feedbackByEmployee);
  if (editorCriticNote) {
    await rec.log("info", "editor", `Applying Previous attempt feedback:\n${editorCriticNote}`);
  }

  const editRes = await executeStage(
    "EDITING",
    "editor",
    {
      clips,
      voice: voiceTakes.map((v) => v.path),
      skillVersion: editorSkill.version,
      criticAttempt,
      criticNote: editorCriticNote,
    },
    async () => {
      if (options.fastMockVideo) {
        const draftOut = path.join(dirs.video, "draft.mp4");
        const finalOut = path.join(dirs.video, "final.mp4");
        const posterOut = path.join(dirs.video, "poster.jpg");
        await runFfmpeg([
          "-f", "lavfi", "-i", "color=c=blue:s=1080x1920:r=30:d=15.0",
          "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
          "-c:v", "libx264", "-c:a", "aac",
          "-t", "15.0",
          "-y", finalOut,
        ]);
        await copyFile(finalOut, draftOut);
        await copyFile(keyframes[0], posterOut);
        await copyFile(draftOut, path.join(dirs.out, "draft.mp4"));
        await copyFile(finalOut, path.join(dirs.out, "final.mp4"));
        await copyFile(posterOut, path.join(dirs.out, "poster.jpg"));

        await rec.artifact("draft_video", draftOut, "video/mp4", { durationSec: 15 });
        await rec.artifact("final_video", finalOut, "video/mp4", { durationSec: 15 });
        await rec.artifact("poster", posterOut, "image/jpeg");
        await rec.artifact("reel", finalOut, "video/mp4", { durationSec: 15, width: 1080, height: 1920, fps: 30 });
        await rec.artifact("thumbnail", posterOut, "image/jpeg");

        return {
          reelPath: finalOut,
          draftPath: draftOut,
          thumbnailPath: posterOut,
          durationSec: 15,
        };
      }

      const voiceoverPath = path.join(dirs.audio, "voiceover.mp3");
      const captionsAssPath = path.join(dirs.audio, "captions.ass");

      const sfxCues: { timeSec: number; sfxTag: string; volume?: number }[] = [];
      let cumulativeSec = 0;
      for (let i = 0; i < shotPlan.shots.length; i++) {
        const shot = shotPlan.shots[i];
        const shotStart = cumulativeSec;
        cumulativeSec += shot.durationSec;

        if (isBuildUp && (art?.layout?.system || isBlenderRenderer || isAiKeyframeVideoRenderer || isCartoony25d || isBlenderCartoony)) {
          const revealedPart = art?.layout?.system?.parts.find((p) => p.beat === shot.beatIndex);
          const k = revealedPart?.kind?.toLowerCase() ?? "";
          if (k.includes("pipe") || k.includes("main") || k.includes("line") || k.includes("riser")) {
            sfxCues.push({ timeSec: shotStart + 0.3, sfxTag: "pipe-whoosh", volume: 0.60 });
          } else if (k.includes("tower") || k.includes("tank") || k.includes("structure")) {
            sfxCues.push({ timeSec: shotStart + 0.3, sfxTag: "heavy-drop", volume: 0.60 });
          } else {
            sfxCues.push({ timeSec: shotStart + 0.3, sfxTag: "build-clunk", volume: 0.60 });
          }
          // Ducked water flow on active water beats or final payoff (-22 dBFS)
          if (i >= 0 || i === shotPlan.shots.length - 1) {
            sfxCues.push({ timeSec: shotStart + 0.6, sfxTag: "water-flow", volume: 0.16 });
          }
        } else {
          const beat = script.beats.find((b) => b.index === shot.beatIndex);
          if (beat?.sfxTag) {
            sfxCues.push({ timeSec: shotStart + 0.3, sfxTag: beat.sfxTag });
          }
        }
      }

      const voProbe = await runFfprobe(voiceoverPath).catch(() => ({ durationSec: shotPlan.totalDurationSec }));
      const effectiveDurationSec = (isBlenderRenderer || isAiKeyframeVideoRenderer || isCartoony25d || isBlenderCartoony) && voProbe.durationSec > 0
        ? voProbe.durationSec
        : (isBuildUp ? Math.min(shotPlan.totalDurationSec, 89.0) : shotPlan.totalDurationSec);
      const assembly = await assembleVideoReel({
        jobVideoDir: dirs.video,
        shots: shotPlan.shots,
        clipPaths: clips,
        continuousVideoPath: (isBlenderRenderer || isBlenderCartoony)
          ? path.join(dirs.video, "blender_raw.mp4")
          : isCartoony25d
            ? path.join(dirs.video, "cartoony_raw.mp4")
            : undefined,
        voiceoverPath,
        captionsAssPath,
        totalDurationSec: effectiveDurationSec,
        aiDisclosure: shouldBurnAiBadge,
        sfxCues: sfxCues.length > 0 ? sfxCues : undefined,
      });

      if (assembly.sfxTrackPath) {
        await rec.artifact("sfx_track", assembly.sfxTrackPath, "audio/wav", {
          cues: sfxCues.length,
        });
      }

      // Keep draft & final in dirs.out for backwards compatibility or easy delivery
      const draftOut = path.join(dirs.out, "draft.mp4");
      const finalOut = path.join(dirs.out, "final.mp4");
      const posterOut = path.join(dirs.out, "poster.jpg");
      await copyFile(assembly.draftMp4Path, draftOut);
      await copyFile(assembly.finalMp4Path, finalOut);
      await copyFile(assembly.posterJpgPath, posterOut);

      await rec.artifact("draft_video", assembly.draftMp4Path, "video/mp4", {
        durationSec: assembly.totalDurationSec,
      });
      await rec.artifact("final_video", assembly.finalMp4Path, "video/mp4", {
        durationSec: assembly.totalDurationSec,
      });
      await rec.artifact("poster", assembly.posterJpgPath, "image/jpeg");

      // Backwards compat artifacts
      await rec.artifact("reel", assembly.finalMp4Path, "video/mp4", {
        durationSec: assembly.totalDurationSec,
        width: REEL.width,
        height: REEL.height,
        fps: REEL.fps,
      });
      await rec.artifact("thumbnail", assembly.posterJpgPath, "image/jpeg");

      return {
        reelPath: assembly.finalMp4Path,
        draftPath: assembly.draftMp4Path,
        thumbnailPath: assembly.posterJpgPath,
        durationSec: assembly.totalDurationSec,
      };
    },
  );

  reelPath = editRes.value.reelPath;
  thumbnailPath = editRes.value.thumbnailPath;
  durationSec = editRes.value.durationSec;
  editCached = editRes.cached;

  // 1. Write contact sheet (one frame per beat sampled directly from final MP4) to job folder
  const contactSheetPath = path.join(jobDir, "contact-sheet.jpg");
  await generateContactSheet({
    videoPath: reelPath,
    shots: shotPlan.shots,
    clipPaths: clips,
    outPath: contactSheetPath,
  });
  await copyFile(contactSheetPath, path.join(dirs.out, "contact-sheet.jpg")).catch(() => {});
  await rec.artifact("contact_sheet", contactSheetPath, "image/jpeg", {
    beats: clips.length,
  });

  // 2. Run automated QC checklist (including contact sheet Vision QA) before Gate 3
  const qcReportPath = path.join(dirs.out, "qc-report.json");
  const sfxTrackPath = path.join(dirs.video, "sfx_track.wav");
  qc = await runAutomatedQcCheck({
    jobId: path.basename(jobDir),
    filePath: reelPath,
    captionsAssPath: path.join(dirs.audio, "captions.ass"),
    aiDisclosureExpected: shouldBurnAiBadge,
    system: isBuildUp && !isBlenderRenderer && !isAiKeyframeVideoRenderer && !isCartoony25d && !isBlenderCartoony ? art?.layout?.system : undefined,
    beats: script.beats,
    sfxTrackPath: (await fileExists(sfxTrackPath)) ? sfxTrackPath : undefined,
    keyframePaths: isBuildUp ? keyframes : undefined,
    contactSheetPath: (await fileExists(contactSheetPath)) ? contactSheetPath : undefined,
    voiceoverPath: (await fileExists(path.join(dirs.audio, "voiceover.mp3")))
      ? path.join(dirs.audio, "voiceover.mp3")
      : undefined,
    textProvider:
      (isCartoony25d || isBlenderCartoony) && (env().OPENAI_API_KEY || process.env.OPENAI_API_KEY)
        ? new OpenAiTextProvider("gpt-4.1")
        : (text.name === "mock" ? undefined : text),
  });
  await writeFile(qcReportPath, JSON.stringify(qc, null, 2), "utf-8");
  await copyFile(qcReportPath, path.join(jobDir, "qc-report.json")).catch(() => {});
  failedQc = qc.checks.filter((c) => !c.passed);
  await rec.artifact("qc_report", qcReportPath, "application/json", {
    passed: qc.passed,
    issues: failedQc.length,
    score: `${qc.checks.length - failedQc.length}/${qc.checks.length}`,
  });

  // In Build-Up mode, fail job if physical system graph is invalid (for 2D image mode)
  const systemIssue = failedQc.find((c) => c.id === "system_graph");
  if (systemIssue && !isBlenderRenderer && !isAiKeyframeVideoRenderer && !isCartoony25d && !isBlenderCartoony) {
    const err = `Build-Up system graph validation failed in QA:\n${systemIssue.details}`;
    await rec.log("error", "qc", err);
    await rec.setState("FAILED", err);
    throw new Error(err);
  }

  // Gate: FINAL_VIDEO_REVIEW (AI Final Video Critic with automatic targeted redo loop)
  await rec.setState("FINAL_VIDEO_REVIEW");
  let criticReview: FinalVideoReview | null = null;
  try {
    let scenePlanJson: unknown;
    const scenePlanFile = path.join(jobDir, "blender_scene_plan.json");
    if (existsSync(scenePlanFile)) {
      scenePlanJson = JSON.parse(await readFile(scenePlanFile, "utf-8"));
    } else if (art?.layout?.system) {
      scenePlanJson = art.layout.system;
    }
    let beatStartsFrames: number[] | undefined;
    let beatEndsFrames: number[] | undefined;
    const scenePyFile = path.join(jobDir, "scene.py");
    if (existsSync(scenePyFile)) {
      const pySrc = await readFile(scenePyFile, "utf-8");
      const bsMatch = pySrc.match(/^BEAT_STARTS\s*=\s*(\[.*\])/m);
      const beMatch = pySrc.match(/^BEAT_ENDS\s*=\s*(\[.*\])/m);
      if (bsMatch) beatStartsFrames = JSON.parse(bsMatch[1]);
      if (beMatch) beatEndsFrames = JSON.parse(beMatch[1]);
    }
    criticReview = await runCriticFn({
      jobId: path.basename(jobDir),
      jobDir,
      finalMp4Path: reelPath,
      script,
      scenePlanJson,
      beatStartsFrames,
      beatEndsFrames,
      rec,
    });
  } catch (err) {
    await rec.log?.("warn", "editor", `Final Video Critic error (continuing): ${err instanceof Error ? err.message : String(err)}`);
  }

  if (criticReview) {
    const attemptDir = path.join(jobDir, `attempt-${criticAttempt}`);
    await mkdir(attemptDir, { recursive: true });
    const attemptMp4Path = path.join(attemptDir, "final.mp4");
    const attemptReviewJsonPath = path.join(attemptDir, "video_review.json");
    const attemptReviewMdPath = path.join(attemptDir, "video_review.md");
    await copyFile(reelPath, attemptMp4Path).catch(() => {});
    if (existsSync(path.join(jobDir, "video_review.json"))) {
      await copyFile(path.join(jobDir, "video_review.json"), attemptReviewJsonPath).catch(() => {});
    } else {
      await writeFile(attemptReviewJsonPath, JSON.stringify(criticReview, null, 2), "utf-8");
    }
    if (existsSync(path.join(jobDir, "video_review.md"))) {
      await copyFile(path.join(jobDir, "video_review.md"), attemptReviewMdPath).catch(() => {});
    }

    const isTemplateMode = plan.mode === "TEMPLATE";
    const gatePassed = criticReview.verdict === "SKIPPED" ? true : passesFinalVideoCriticGate(criticReview);
    const kitGapReason = isTemplateMode || gatePassed ? null : detectCriticKitGap(criticReview);
    const routed = routeCriticIssuesToEmployees(criticReview);
    let nextRedoStage = gatePassed || kitGapReason ? undefined : determineRedoStartStage(routed);

    // In TEMPLATE mode the redo may only change narration, captions, and timing, never the 3D geometry.
    if (isTemplateMode && nextRedoStage && (nextRedoStage === "ILLUSTRATING" || nextRedoStage === "BRIEFED")) {
      nextRedoStage = "SCRIPTING";
    }

    await appendTeamFeedbackLog({
      jobId: path.basename(jobDir),
      attempt: criticAttempt,
      review: criticReview,
      routed,
      logFilePath: options.teamFeedbackLogPath,
      mode: isTemplateMode ? "TEMPLATE" : "PROCEDURAL",
      templateId: isTemplateMode ? plan.templateId : undefined,
    }).catch(() => {});

    const spendPhp = totalReelSpendUsd * fxUsdPhp;
    const hitAttemptCap = criticAttempt >= maxCriticAttempts;
    const hitSpendCap = totalReelSpendUsd >= maxCriticSpendUsd;
    let stopReason: CriticStopReason | undefined;
    let stopDetail: string | undefined;
    if (gatePassed) {
      stopReason = "PASSED";
      stopDetail = `Passed on attempt ${criticAttempt}/${maxCriticAttempts} (${criticReview.overallScore.toFixed(1)}/10)`;
    } else if (kitGapReason) {
      stopReason = "KIT_GAP";
      stopDetail = kitGapReason;
    } else if (hitSpendCap) {
      stopReason = "SPEND_CAP";
      stopDetail = `Spend cap reached (₱${spendPhp.toFixed(2)} >= ₱${maxCriticSpendPhp})`;
    } else if (hitAttemptCap) {
      stopReason = "MAX_ATTEMPTS";
      stopDetail = `Max ${maxCriticAttempts} attempts reached`;
    }

    criticAttempts.push({
      attempt: criticAttempt,
      overallScore: criticReview.overallScore,
      verdict: criticReview.verdict,
      passedGate: gatePassed,
      ...(stopReason ? { stopReason, stopDetail } : {}),
      videoPath: attemptMp4Path,
      reviewJsonPath: attemptReviewJsonPath,
      reviewMdPath: attemptReviewMdPath,
      routedEmployees: Object.keys(routed) as Role[],
      redoFromStage: nextRedoStage,
      costUsd: Number(totalReelSpendUsd.toFixed(4)),
      issuesCount: criticReview.issues.length,
    });
    await writeFile(path.join(jobDir, "critic_attempts.json"), JSON.stringify(criticAttempts, null, 2), "utf-8");
    if (stopReason) {
      await writeFile(
        path.join(jobDir, "critic_stop_reason.json"),
        JSON.stringify({
          stopReason,
          detail: stopDetail,
          mode: isTemplateMode ? "TEMPLATE" : "PROCEDURAL",
          templateId: isTemplateMode ? plan.templateId : undefined,
        }, null, 2),
        "utf-8",
      ).catch(() => {});
    }

    if (gatePassed) {
      await rec.log(
        "info",
        "editor",
        `Gate FINAL_VIDEO_REVIEW PASSED on attempt ${criticAttempt}/${maxCriticAttempts} (score=${criticReview.overallScore.toFixed(1)}/10, verdict=${criticReview.verdict})`,
      );
      break;
    }

    if (kitGapReason || hitAttemptCap || hitSpendCap) {
      const best = selectBestCriticAttempt(criticAttempts);
      if (best) {
        if (existsSync(best.videoPath)) {
          await copyFile(best.videoPath, reelPath).catch(() => {});
          await copyFile(best.videoPath, path.join(dirs.out, "final.mp4")).catch(() => {});
        }
        if (existsSync(best.reviewJsonPath)) {
          await copyFile(best.reviewJsonPath, path.join(jobDir, "video_review.json")).catch(() => {});
        }
        if (existsSync(best.reviewMdPath)) {
          await copyFile(best.reviewMdPath, path.join(jobDir, "video_review.md")).catch(() => {});
        }
      }
      const msg = kitGapReason
        ? `${kitGapReason}. Skipping redo; marked NEEDS_HUMAN_REVIEW (best attempt #${best?.attempt ?? criticAttempt}: ${best?.overallScore.toFixed(1) ?? "?"}/10).`
        : `FINAL_VIDEO_REVIEW did not reach 9.0 (${stopDetail}). Selected best attempt #${best?.attempt ?? criticAttempt} (${best?.overallScore.toFixed(1) ?? "?"}/10). Marked NEEDS_HUMAN_REVIEW.`;
      await rec.log("warn", "editor", msg);
      await rec.setState("NEEDS_HUMAN_REVIEW", msg);
      await rec.gateWaiting?.("FINAL_REVIEW", msg);
      return {
        state: "NEEDS_HUMAN_REVIEW",
        reelPath,
        thumbnailPath,
        durationSec,
        keyframes,
        clips,
        error: kitGapReason ?? undefined,
      };
    }

    feedbackByEmployee = routed;
    if (isTemplateMode && (nextRedoStage === "ILLUSTRATING" || !nextRedoStage)) {
      redoFromStage = "SCRIPTING";
    } else {
      redoFromStage = nextRedoStage ?? "ILLUSTRATING";
    }
    criticAttempt += 1;
    await rec.log(
      "warn",
      "editor",
      `Gate FINAL_VIDEO_REVIEW FAILED on attempt ${criticAttempt - 1}/${maxCriticAttempts} (score=${criticReview.overallScore.toFixed(1)}/10, issues=${criticReview.issues.length}). Auto-redoing from ${redoFromStage}...`,
    );
    continue;
  }

  break;
  } // end FINAL_VIDEO_REVIEW redo loop

  // Gate 3: FINAL_REVIEW (Human review of final cut & automated QC results)
  let finalDecision = rec.getGateDecision ? await rec.getGateDecision("FINAL_REVIEW") : null;
  if (!finalDecision && autoApprove) {
    finalDecision = { decision: "approved", comment: "Auto-approved final cut" };
  }

  if (finalDecision?.decision === "rejected") {
    const reason = `Final cut rejected at Gate 3: ${finalDecision.comment ?? "No comment"}`;
    await rec.log("warn", "editor", reason);
    await rec.setState("REJECTED", reason);
    return { state: "REJECTED", error: reason };
  }

  if (!finalDecision || finalDecision.decision === "waiting" || finalDecision.decision === "request_changes") {
    await rec.setState("FINAL_REVIEW");
    await rec.gateWaiting?.(
      "FINAL_REVIEW",
      finalDecision?.decision === "request_changes"
        ? "Revised final cut ready for Gate 3 review"
        : `Final Cut ready for human review (QC: ${qc.passed ? "PASSED" : failedQc.length + " issues"})`,
    );
    await rec.log("info", "editor", "Pipeline paused at FINAL_REVIEW human gate");
    return {
      state: "FINAL_REVIEW",
      waitingGate: "FINAL_REVIEW",
      reelPath,
      thumbnailPath,
      durationSec,
      keyframes,
      clips,
    };
  }

  await rec.log("info", null, `Gate FINAL_REVIEW passed: ${finalDecision.comment ?? "Approved"}`);
  if (!editCached) {
    await handoff("editor", "socialManager", "Gate 3 approved → Social Manager");
  }

  // 7. SOCIAL -> Social Manager (4 platforms: TikTok, Instagram, YouTube, Facebook)
  const socialSkill = await loadSkill("socialManager");
  const socialRes = await executeStage<Social>(
    "SOCIAL",
    "socialManager",
    {
      script: script.title,
      platforms: brief.platforms,
      skillVersion: socialSkill.version,
      finalReviewRevId: finalRev?.id ?? null,
    },
    async (runId) => {
      await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const schemaHint =
        'Return JSON matching: {"posts": [{"platform": "tiktok"|"instagram"|"youtube"|"facebook", "title": string (optional for youtube), "caption": string, "hashtags": ["#tag1","#tag2","#tag3"], "pinnedComment": string (optional), "aiDisclosure": string, "aiLabelFlag": true, "plannedPostTime": string (optional ISO)}]}. Every post MUST include non-empty aiDisclosure, aiLabelFlag: true, and 3-8 #hashtags.';
      const res = await generateValidated(
        text,
        {
          role: "socialManager",
          system: socialSkill.prompt,
          user: `${schemaHint}\n${JSON.stringify({
            title: script.title,
            platforms: brief.platforms,
            ...(script.socialCaption ? { suggestedCaption: script.socialCaption } : {}),
            ...(script.pinnedComment ? { suggestedPinnedComment: script.pinnedComment } : {}),
          })}`,
          params: socialSkill.params,
        },
        SocialSchema,
        { maxAttempts: 3, initialDelayMs: 200 },
      );
      // Validate AI disclosure on all posts
      for (const post of res.value.posts) {
        if (!post.aiDisclosure || post.aiDisclosure.trim().length === 0) {
          throw new Error(`Social Manager generated post for ${post.platform} without AI disclosure`);
        }
      }
      await rec.recordCost?.({
        stageRunId: runId,
        provider: res.meta.provider,
        model: res.meta.model,
        units: res.meta.units || 1,
        unit: res.meta.unit || "tokens",
        estUsd: GEMINI_TEXT_CALL_EST_USD,
        actualUsd: computeGeminiTextActualUsd(res.meta),
      });
      return res.value;
    },
  );
  const social = socialRes.value;

  await writeFile(path.join(dirs.out, "social.json"), JSON.stringify(social, null, 2));
  await writeFile(path.join(jobDir, "social.json"), JSON.stringify(social, null, 2));
  await rec.artifact("social", path.join(dirs.out, "social.json"), "application/json");

  // 8. Build export bundle under <DATA_DIR>/jobs/<jobId>/export/
  const exportBundle = await buildExportBundle({
    jobId: path.basename(jobDir),
    jobDir,
    social,
  });
  await rec.artifact("export_zip", exportBundle.exportZipPath, "application/zip", {
    fileCount: exportBundle.fileCount,
  });
  await rec.artifact("cover", exportBundle.coverJpgPath, "image/jpeg");

  if (!socialRes.cached) {
    await handoff("socialManager", "POSTED", "Post pack & export bundle ready → Outbox");
  }

  // 9. READY_TO_POST -> DONE
  await rec.setState("READY_TO_POST");
  if (stageDelayMs > 0) {
    await sleep(Math.min(700, Math.max(200, Math.round(stageDelayMs * 0.2))));
  }
  await rec.setState("DONE");

  return {
    state: "DONE",
    reelPath,
    thumbnailPath,
    durationSec,
    keyframes,
    clips,
  };
  } catch (err) {
    if (err instanceof BudgetExceededError || err instanceof PerReelBudgetExceededError) {
      return { state: "PAUSED_BUDGET", error: err.message };
    }
    throw err;
  }
}

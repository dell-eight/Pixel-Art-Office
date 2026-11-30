/**
 * Pocket Engineer voice (Phase 7), run after CLIP_REVIEW (playbook order, so a script change at an earlier gate never
 * wastes a take): VOICING (Vox) = one ElevenLabs take, then the shot timings. No gate.
 */
import { env } from "@/server/env";
import { ELEVENLABS_MODEL_DEFAULT } from "@/server/pipeline/budget";
import { sha256 } from "@/server/pipeline/llm";
import { MockTtsProvider } from "@/server/providers/mock";
import { ElevenLabsTTSProvider } from "@/server/providers/elevenlabs";
import type { TtsProvider } from "@/server/providers/types";
import { mergeRespellings } from "@/shared/peVoice";
import type { PeEpisodePlan } from "@/shared/schemas";
import type { PeEpisodeContext } from "./runEpisode";
import { generatePeVoice, loadEpisodeRespellings, resolvePeVoiceId, type PeVoiceResult } from "./voice";

export interface PeVoiceContext extends PeEpisodeContext {
  tts: TtsProvider;
  ttsModel: string;
  ttsCacheDir: string;
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  audioTimeoutMs?: number;
  ttsRetry?: { maxAttempts?: number; initialDelayMs?: number; backoffFactor?: number };
}

export async function runPeEpisodeVoice(ctx: PeVoiceContext, plan: PeEpisodePlan): Promise<{ voice: PeVoiceResult; cached: boolean }> {
  const { rec, jobDir } = ctx;
  const skill = await ctx.loadSkill("voiceActor");
  const respellings = mergeRespellings(await loadEpisodeRespellings(jobDir));
  const res = await ctx.executeStage<PeVoiceResult>(
    "VOICING",
    "voiceActor",
    {
      pe: true,
      skillVersion: skill.version,
      script: sha256(plan.shots.map((s) => s.narration)),
      respellings,
      voiceId: resolvePeVoiceId(),
      model: ctx.ttsModel,
      provider: ctx.tts.name,
    },
    async (runId) =>
      generatePeVoice(plan, {
        provider: ctx.tts,
        model: ctx.ttsModel,
        cacheDir: ctx.ttsCacheDir,
        jobDir,
        outputRoot: ctx.outputRoot,
        timeoutMs: ctx.audioTimeoutMs,
        retry: ctx.ttsRetry,
        checkBudget: rec.checkBudget,
        recordCost: rec.recordCost ? (e) => rec.recordCost!({ ...e, stageRunId: runId }) : undefined,
      }),
  );
  if (!res.cached) {
    const v = res.value;
    await rec.artifact("pe-voiceover", v.voicePath, "audio/mpeg", { durationSec: v.durationSec, voiceId: v.voiceId });
    await rec.artifact("pe-captions", v.voicePath.replace(/voiceover\.mp3$/, "captions.srt"), "application/x-subrip", { words: v.words.length });
    await rec.log("info", "voiceActor", `[PE VOICE] one take, ${v.characters} characters, ${v.durationSec}s, ${v.shotTimings.length} shot timings, voice ${v.voiceId}`);
    const longest = [...v.shotTimings].sort((a, b) => Math.abs(b.driftSec) - Math.abs(a.driftSec))[0];
    if (longest && Math.abs(longest.driftSec) > 2) {
      await rec.log("warn", "voiceActor", `[PE VOICE] shot ${longest.shot} runs ${longest.driftSec > 0 ? "long" : "short"} by ${Math.abs(longest.driftSec).toFixed(1)}s against the plan`);
    }
  }
  return { voice: res.value, cached: res.cached };
}

/** Real mode: ElevenLabs only. Mock mode: the offline mock voice. There is never a Gemini TTS fallback. */
export function peVoiceSettings(
  options: { peOutputRoot?: string; peTtsProvider?: TtsProvider; ttsRetry?: PeVoiceContext["ttsRetry"] },
  ttsCacheDir: string,
  audioTimeoutMs: number,
): Pick<PeVoiceContext, "tts" | "ttsModel" | "ttsCacheDir" | "outputRoot" | "audioTimeoutMs" | "ttsRetry"> {
  let mock = true;
  let model: string = ELEVENLABS_MODEL_DEFAULT;
  let outputRoot = "C:\\PocketEngineer_Outputs";
  try {
    const e = env();
    mock = e.MOCK_MODE;
    model = e.ELEVENLABS_MODEL || model;
    outputRoot = e.PE_OUTPUT_ROOT;
  } catch {
    // minimal test context
  }
  return {
    tts: options.peTtsProvider ?? (mock ? new MockTtsProvider() : new ElevenLabsTTSProvider()),
    ttsModel: model,
    ttsCacheDir,
    outputRoot: options.peOutputRoot ?? outputRoot,
    audioTimeoutMs,
    ttsRetry: options.ttsRetry,
  };
}

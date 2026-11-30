/**
 * Phase 7 - Vox: ONE take of the whole script (never per-shot), fixed voice, ElevenLabs only (no fallback voice),
 * respellings applied to the spoken text only. The take is then split into per-shot time ranges for the edit sheet.
 * Files: audio/voiceover.mp3, audio/words.json, audio/captions.srt (one word per cue), audio/shot-timings.json.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runCachedTtsStep } from "@/server/pipeline/ttsCache";
import type { ProviderRetryOptions } from "@/server/providers/retry";
import type { TtsProvider } from "@/server/providers/types";
import { PE_DEFAULT_VOICE_ID, PE_VOICE_SETTINGS, PE_VOICEOVER_FOLDER } from "@/shared/pocketEngineer";
import {
  applyRespellings,
  mergeRespellings,
  restoreOriginalWords,
  splitShotTimings,
  validateRespelling,
  type PeShotTiming,
  type PeWord,
} from "@/shared/peVoice";
import { VoiceSpecSchema, type PeEpisodePlan } from "@/shared/schemas";
import { formatSrtTime } from "../captions";
import { peMirrorDirs } from "./stills";

export interface PeVoiceDeps {
  provider: TtsProvider;
  model: string;
  cacheDir: string;
  jobDir: string;
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  /** defaults to ELEVENLABS_VOICE_ID when set, otherwise the series voice */
  voiceId?: string;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider" | "timeoutMs">;
  checkBudget?: (estUsd: number) => Promise<void>;
  recordCost?: (entry: { provider: string; model: string; units: number; unit: string; estUsd: number; actualUsd: number; voiceId?: string }) => Promise<void>;
}

export interface PeVoiceResult {
  voicePath: string;
  durationSec: number;
  words: PeWord[];
  shotTimings: PeShotTiming[];
  /** the text that was actually sent to the voice (respelled) */
  spokenText: string;
  /** effective respellings (series defaults + this episode's) */
  respellings: Record<string, string>;
  voiceId: string;
  cached: boolean;
  characters: number;
}

export const audioDir = (jobDir: string) => path.join(jobDir, "audio");
export const respellingsPath = (jobDir: string) => path.join(jobDir, "respellings.json");
export const voiceJsonPath = (jobDir: string) => path.join(audioDir(jobDir), "voice.json");

export async function loadEpisodeRespellings(jobDir: string): Promise<Record<string, string>> {
  try {
    return JSON.parse(await readFile(respellingsPath(jobDir), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Adds one respelling for this episode (the "sounds wrong" button). The caller re-generates the whole take. */
export async function addEpisodeRespelling(jobDir: string, word: string, respelling: string): Promise<Record<string, string>> {
  const bad = validateRespelling(word, respelling);
  if (bad) throw new Error(bad);
  const cur = await loadEpisodeRespellings(jobDir);
  cur[word.trim().toLowerCase()] = respelling.trim();
  await mkdir(jobDir, { recursive: true });
  await writeFile(respellingsPath(jobDir), JSON.stringify(cur, null, 2));
  return cur;
}

/** One word per cue, for CapCut's caption import. Cues never overlap. */
export function buildWordSrt(words: PeWord[]): string {
  return (
    words
      .map((w, i) => {
        const next = words[i + 1];
        let end = Math.max(w.end, w.start + 0.1);
        if (next && end > next.start) end = Math.max(w.start + 0.05, next.start);
        return `${i + 1}\n${formatSrtTime(w.start)} --> ${formatSrtTime(end)}\n${w.word}\n`;
      })
      .join("\n") + "\n"
  );
}

/** The ElevenLabs request settings: stability 0.50, similarity 0.75, style 0, speed 1.0. */
export function peVoiceSpec(voiceId: string) {
  return VoiceSpecSchema.parse({
    voiceId,
    stability: PE_VOICE_SETTINGS.stability,
    similarity: PE_VOICE_SETTINGS.similarity,
    style: PE_VOICE_SETTINGS.style,
    speed: PE_VOICE_SETTINGS.speed,
    speakingRate: PE_VOICE_SETTINGS.speed,
    pronunciationHints: {},
  });
}

export function resolvePeVoiceId(explicit?: string): string {
  if (explicit?.trim()) return explicit.trim();
  const fromEnv = process.env.ELEVENLABS_VOICE_ID?.trim();
  return fromEnv || PE_DEFAULT_VOICE_ID;
}

/** Generates (or re-uses from cache) the single take and writes all voice files. */
export async function generatePeVoice(plan: PeEpisodePlan, deps: PeVoiceDeps): Promise<PeVoiceResult> {
  const respellings = mergeRespellings(await loadEpisodeRespellings(deps.jobDir));
  const narrations = plan.shots.map((s) => applyRespellings(s.narration.trim(), respellings));
  const spokenText = narrations.join(" ");
  const voiceId = resolvePeVoiceId(deps.voiceId);
  const outPath = path.join(audioDir(deps.jobDir), "voiceover.mp3");

  let take;
  try {
    take = await runCachedTtsStep({
      provider: deps.provider,
      model: deps.model,
      cacheDir: deps.cacheDir,
      outPath,
      text: spokenText,
      voiceId,
      voiceSpec: peVoiceSpec(voiceId),
      timeoutMs: deps.timeoutMs,
      retry: deps.retry,
      checkBudget: deps.checkBudget,
      recordCost: deps.recordCost,
    });
  } catch (e) {
    // One voice, always: no fallback. The job stops with a clear message instead of switching voices.
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`Voiceover failed with ${deps.provider.name} (voice ${voiceId}); there is no fallback voice in Pocket Engineer mode. ${msg}`);
  }

  const words = restoreOriginalWords(take.words, plan.script);
  const shotTimings = splitShotTimings(take.words, narrations, plan.shots.map((s) => s.seconds), take.durationSec);

  const dir = audioDir(deps.jobDir);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "words.json"), JSON.stringify({ durationSec: take.durationSec, words }, null, 2));
  await writeFile(path.join(dir, "captions.srt"), buildWordSrt(words));
  await writeFile(path.join(dir, "shot-timings.json"), JSON.stringify(shotTimings, null, 2));
  const result: PeVoiceResult = {
    voicePath: outPath,
    durationSec: take.durationSec,
    words,
    shotTimings,
    spokenText,
    respellings,
    voiceId,
    cached: take.cached,
    characters: spokenText.length,
  };
  await writeFile(voiceJsonPath(deps.jobDir), JSON.stringify(result, null, 2));

  // Mirror to <PE_OUTPUT_ROOT>\Episode N — <machine>\voiceover
  const episodeDir = path.dirname(peMirrorDirs(deps.outputRoot, plan.episodeNumber, plan.machine).images);
  const mirror = path.join(episodeDir, PE_VOICEOVER_FOLDER);
  await mkdir(mirror, { recursive: true });
  await copyFile(outPath, path.join(mirror, "voiceover.mp3"));
  await copyFile(path.join(dir, "captions.srt"), path.join(mirror, "captions.srt"));
  return result;
}

export async function loadPeVoice(jobDir: string): Promise<PeVoiceResult | null> {
  try {
    return JSON.parse(await readFile(voiceJsonPath(jobDir), "utf8")) as PeVoiceResult;
  } catch {
    return null;
  }
}

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { runFfmpeg } from "@/server/ffmpeg";
import type { WordTimestamp } from "@/server/providers/types";
import { resolveVoiceId } from "@/server/providers/elevenlabs";
import {
  chunkWordTimestamps,
  generateAss,
  generateSrt,
  type CaptionChunk,
} from "./captions";

export interface VoiceTakeInput {
  beat: number;
  path: string;
  durationSec: number;
  words: WordTimestamp[];
}

export interface VoiceAssemblyResult {
  voiceoverMp3Path: string;
  manifestPath: string;
  srtPath: string;
  assPath: string;
  totalDurationSec: number;
  voiceId: string;
  takes: VoiceTakeInput[];
  chunks: CaptionChunk[];
  allWords: WordTimestamp[];
}

/**
 * Concatenates beat voice takes into a single 44.1kHz -16 LUFS normalized voiceover.mp3
 * and generates matching word-level captions (.srt and .ass).
 */
export async function assembleVoiceAndCaptions(params: {
  jobAudioDir: string;
  takes: VoiceTakeInput[];
  voiceId?: string;
  mode?: "build-up" | "standard";
  voiceSettings?: {
    stability?: number;
    similarity?: number;
    style?: number;
    speed?: number;
  };
}): Promise<VoiceAssemblyResult> {
  const { jobAudioDir, takes, voiceId, mode, voiceSettings } = params;
  const isBuildUp = mode === "build-up";
  const resolvedVoiceId = resolveVoiceId(voiceId);
  await mkdir(jobAudioDir, { recursive: true });

  const sortedTakes = [...takes].sort((a, b) => a.beat - b.beat);
  if (sortedTakes.length === 0) {
    throw new Error("Cannot assemble audio from empty voice takes");
  }

  const voiceoverMp3Path = path.join(jobAudioDir, "voiceover.mp3");
  const manifestPath = path.join(jobAudioDir, "voiceManifest.json");
  const srtPath = path.join(jobAudioDir, "captions.srt");
  const assPath = path.join(jobAudioDir, "captions.ass");

  // 1. Build continuous word timestamps across all beats
  const allWords: WordTimestamp[] = [];
  let currentOffset = 0;

  for (const take of sortedTakes) {
    for (const w of take.words) {
      allWords.push({
        word: w.word,
        start: Math.round((w.start + currentOffset) * 1000) / 1000,
        end: Math.round((w.end + currentOffset) * 1000) / 1000,
      });
    }
    currentOffset += take.durationSec;
  }
  const totalDurationSec = Math.round(currentOffset * 1000) / 1000;

  // 2. Generate chunks, SRT, and ASS
  // Build-Up mode: 1-2 words at a time, center screen bold white captions
  const chunks = chunkWordTimestamps(
    allWords,
    isBuildUp ? { maxWordsPerChunk: 2, maxCharsPerChunk: 14 } : {},
  );
  const srtContent = generateSrt(chunks);
  const assContent = generateAss(chunks, { mode: isBuildUp ? "build-up" : "standard" });

  await Promise.all([
    writeFile(srtPath, srtContent, "utf-8"),
    writeFile(assPath, assContent, "utf-8"),
    writeFile(
      manifestPath,
      JSON.stringify(
        {
          voiceId: resolvedVoiceId,
          voiceSettings: {
            stability: voiceSettings?.stability ?? 0.5,
            similarity_boost: voiceSettings?.similarity ?? 0.75,
            style: voiceSettings?.style ?? 0.05,
            use_speaker_boost: true,
            speed: voiceSettings?.speed ?? 1.0,
          },
          totalDurationSec,
          takes: sortedTakes.map((t) => ({ beat: t.beat, durationSec: t.durationSec, path: t.path })),
          chunks,
        },
        null,
        2,
      ),
      "utf-8",
    ),
  ]);

  // 3. Assemble and normalize audio with ffmpeg loudnorm to -16 LUFS 44.1kHz stereo
  const inputs = sortedTakes.flatMap((t) => ["-i", t.path]);
  const n = sortedTakes.length;
  const concatLabels = sortedTakes.map((_, i) => `[${i}:a]`).join("");
  const filterComplex = `${concatLabels}concat=n=${n}:v=0:a=1[cat];[cat]loudnorm=I=-16:TP=-1.5:LRA=11,aformat=sample_rates=44100:channel_layouts=stereo[out]`;

  await runFfmpeg([
    ...inputs,
    "-filter_complex",
    filterComplex,
    "-map",
    "[out]",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    voiceoverMp3Path,
  ]);

  return {
    voiceoverMp3Path,
    manifestPath,
    srtPath,
    assPath,
    totalDurationSec,
    voiceId: resolvedVoiceId,
    takes: sortedTakes,
    chunks,
    allWords,
  };
}

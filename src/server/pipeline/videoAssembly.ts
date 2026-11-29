import { mkdir, writeFile } from "node:fs/promises";
import fs from "node:fs";
import path from "node:path";
import { ffPath, runFfmpeg } from "@/server/ffmpeg";
import type { ShotItem } from "@/shared/schemas";
import { ensureCachedSfxFiles } from "./sfxGenerator";

export interface SfxCue {
  sfxTag: string; // "pop" | "clunk" | "splash" | "flush" | "gurgle" | "whoosh"
  timeSec: number;
  volume?: number;
}

export interface VideoAssemblyParams {
  jobVideoDir: string;
  shots: ShotItem[];
  clipPaths: string[];
  continuousVideoPath?: string;
  voiceoverPath: string;
  captionsAssPath?: string;
  totalDurationSec?: number;
  aiDisclosure?: boolean; // default false
  musicBedPath?: string;
  sfxCues?: SfxCue[];
}

export interface VideoAssemblyResult {
  draftMp4Path: string;
  finalMp4Path: string;
  posterJpgPath: string;
  sfxTrackPath?: string;
  totalDurationSec: number;
}

/**
 * Creates a synchronized multi-cue SFX audio track (.wav) using cached ElevenLabs SFX foley.
 * Mixes punchy build/clunk/whoosh cues at -8 dB and ducked water flow at -22 dB with zero static hiss.
 */
export async function createSfxTrack(params: {
  sfxCues: SfxCue[];
  totalDurationSec: number;
  outPath: string;
}): Promise<string | null> {
  const { sfxCues, totalDurationSec, outPath } = params;
  if (!sfxCues || sfxCues.length === 0) return null;

  await mkdir(path.dirname(outPath), { recursive: true });

  const cachedFiles = await ensureCachedSfxFiles();
  const sfxDir = path.resolve(process.cwd(), "assets", "sfx");
  const inputs: string[] = [];
  const filterNodes: string[] = [];
  let validCueCount = 0;

  for (let i = 0; i < sfxCues.length; i++) {
    const cue = sfxCues[i];
    const tag = cue.sfxTag.toLowerCase();
    let candidate = cachedFiles[tag];
    if (!candidate || !fs.existsSync(candidate)) {
      if (tag.includes("heavy") || tag.includes("drop") || tag.includes("tank") || tag.includes("tower")) {
        candidate = cachedFiles["heavy-drop"];
      } else if (tag.includes("pipe") || tag.includes("whoosh") || tag.includes("main") || tag.includes("line")) {
        candidate = cachedFiles["pipe-whoosh"];
      } else if (tag.includes("water") || tag.includes("flow") || tag.includes("spigot")) {
        candidate = cachedFiles["water-flow"];
      } else {
        candidate = cachedFiles["build-clunk"];
      }
    }
    if (!candidate || !fs.existsSync(candidate)) {
      candidate = path.join(sfxDir, `${cue.sfxTag}.wav`);
    }
    if (!candidate || !fs.existsSync(candidate)) continue;

    const delayMs = Math.max(0, Math.round(cue.timeSec * 1000));
    // Volumes: -8 to -6 dBFS (~0.60 - 0.70) for punchy one-shot beat transition hits with clean silence between
    const vol = cue.volume ?? 0.65;
    inputs.push("-i", candidate);
    filterNodes.push(`[${validCueCount}:a]adelay=${delayMs}|${delayMs},volume=${vol}[cue${validCueCount}]`);
    validCueCount++;
  }

  if (validCueCount === 0) return null;

  const mixInputs = Array.from({ length: validCueCount }, (_, i) => `[cue${i}]`).join("");
  const dur = Math.max(1, Math.round(totalDurationSec));
  // amix with normalize=0 keeps distinct punchy cues without volume attenuation or static noise bed
  const filterComplex = `${filterNodes.join(";")};${mixInputs}amix=inputs=${validCueCount}:duration=longest:normalize=0,apad=whole_dur=${dur}[outa]`;

  await runFfmpeg([
    ...inputs,
    "-filter_complex", filterComplex,
    "-map", "[outa]",
    "-t", String(totalDurationSec),
    "-c:a", "pcm_s16le",
    "-ar", "44100",
    "-ac", "2",
    "-y", outPath,
  ]);

  return outPath;
}

/** Escapes filesystem paths for ffmpeg video filter syntax on Windows */
export function escapeFilterPath(p: string): string {
  return ffPath(p).replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Normalizes shot clips, concatenates them, mixes in voiceover audio,
 * burns captions.ass and AI disclosure badge, and produces draft.mp4, final.mp4 and poster.jpg.
 */
export async function assembleVideoReel(
  params: VideoAssemblyParams,
): Promise<VideoAssemblyResult> {
  const {
    jobVideoDir,
    shots,
    clipPaths,
    voiceoverPath,
    captionsAssPath,
    aiDisclosure = false,
  } = params;

  await mkdir(jobVideoDir, { recursive: true });

  const draftMp4Path = path.join(jobVideoDir, "draft.mp4");
  const finalMp4Path = path.join(jobVideoDir, "final.mp4");
  const posterJpgPath = path.join(jobVideoDir, "poster.jpg");

  if (clipPaths.length === 0) {
    throw new Error("Cannot assemble video with zero shot clips");
  }

  // Calculate total duration from shots
  const durationSec =
    params.totalDurationSec ??
    Math.round(shots.reduce((acc, s) => acc + s.durationSec, 0) * 100) / 100;

  // 1. Normalize each shot clip or single continuous video stream
  const trimmedClipsDir = path.join(jobVideoDir, ".trimmed_clips");
  await mkdir(trimmedClipsDir, { recursive: true });
  const normalizedClipPaths: string[] = [];

  if (params.continuousVideoPath && fs.existsSync(params.continuousVideoPath)) {
    // If a single continuous video was rendered (e.g. Headless Blender 30fps reel),
    // use it directly without slicing or concatenation cuts between beats!
    const vf = "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p";
    const continuousNormalized = path.join(trimmedClipsDir, "continuous_normalized.mp4");
    const cArgs = ["-i", params.continuousVideoPath];
    if (typeof durationSec === "number" && durationSec > 0) {
      cArgs.push("-t", String(durationSec));
    }
    cArgs.push(
      "-vf", vf,
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "20",
      "-an",
      "-y",
      continuousNormalized,
    );
    await runFfmpeg(cArgs);
    normalizedClipPaths.push(continuousNormalized);
  } else {
    for (let i = 0; i < clipPaths.length; i++) {
      const rawClip = clipPaths[i];
      const targetShot = shots[i];
      const targetDuration = targetShot?.durationSec;
      const trimmedPath = path.join(trimmedClipsDir, `trimmed_shot_${i}.mp4`);

      // Ensure exact frame count and duration by freeze-extending short clips with tpad, then trimming with -t
      const vf = "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,tpad=stop_mode=clone:stop=-1,format=yuv420p";
      const args = ["-i", rawClip];
      if (typeof targetDuration === "number" && targetDuration > 0) {
        args.push("-t", String(targetDuration));
      }
      args.push(
        "-vf", vf,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "20",
        "-an",
        "-y",
        trimmedPath,
      );
      await runFfmpeg(args);
      normalizedClipPaths.push(trimmedPath);
    }
  }

  // 2. Write concat manifest
  const concatFile = path.join(jobVideoDir, "concat.txt");
  const concatContent = normalizedClipPaths.map((p) => `file '${ffPath(p)}'`).join("\n");
  await writeFile(concatFile, concatContent, "utf-8");

  // 2b. Synthesize/mix synchronized SFX track if sfxCues provided
  let sfxTrackPath: string | null = null;
  if (params.sfxCues && params.sfxCues.length > 0) {
    sfxTrackPath = await createSfxTrack({
      sfxCues: params.sfxCues,
      totalDurationSec: durationSec,
      outPath: path.join(jobVideoDir, "sfx_track.wav"),
    });
  }

  // 3. Synthesize Master Audio (voiceover + SFX track) once to guarantee identical audio in draft and final
  const masterAudioWav = path.join(jobVideoDir, "master_audio.wav");
  if (sfxTrackPath && fs.existsSync(sfxTrackPath)) {
    const sfxMixAudioFilter = "[0:a]volume=1.0[vo];[1:a]volume=1.0[sfx];[vo][sfx]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:attack=5:release=50[a]";
    await runFfmpeg([
      "-i", voiceoverPath,
      "-i", sfxTrackPath,
      "-filter_complex", sfxMixAudioFilter,
      "-map", "[a]",
      "-c:a", "pcm_s16le",
      "-ar", "44100",
      "-ac", "2",
      "-t", String(durationSec),
      "-y", masterAudioWav,
    ]);
  } else {
    await runFfmpeg([
      "-i", voiceoverPath,
      "-c:a", "pcm_s16le",
      "-ar", "44100",
      "-ac", "2",
      "-t", String(durationSec),
      "-y", masterAudioWav,
    ]);
  }

  // 4. Build draft.mp4 (normalized 1080x1920 30fps H.264 + master audio, no captions)
  const draftVf = "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p";

  await runFfmpeg([
    "-f", "concat", "-safe", "0", "-i", concatFile,
    "-i", masterAudioWav,
    "-vf", draftVf,
    "-map", "0:v",
    "-map", "1:a",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "20",
    "-c:a", "aac",
    "-b:a", "192k",
    "-movflags", "+faststart",
    "-t", String(durationSec),
    "-y",
    draftMp4Path,
  ]);

  // 5. Build final.mp4 with burned captions.ass, AI disclosure label, and exact master audio
  const filterParts: string[] = [draftVf];

  if (captionsAssPath) {
    const escapedAss = escapeFilterPath(captionsAssPath);
    filterParts.push(`ass='${escapedAss}'`);
  }

  if (aiDisclosure) {
    // Top-left safe area AI disclosure watermark
    filterParts.push(
      "drawtext=text='AI Generated':x=44:y=68:fontsize=22:fontcolor=white@0.85:box=1:boxcolor=black@0.4:boxborderw=6",
    );
  }

  const finalVf = filterParts.join(",");

  await runFfmpeg([
    "-f", "concat", "-safe", "0", "-i", concatFile,
    "-i", masterAudioWav,
    "-vf", finalVf,
    "-map", "0:v",
    "-map", "1:a",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "20",
    "-c:a", "aac",
    "-b:a", "192k",
    "-movflags", "+faststart",
    "-t", String(durationSec),
    "-y",
    finalMp4Path,
  ]);

  // 4. Extract poster thumbnail from first frame (full 1080x1920 resolution)
  await runFfmpeg([
    "-i", finalMp4Path,
    "-vf", "scale=1080:1920",
    "-frames:v", "1",
    "-q:v", "2",
    "-y",
    posterJpgPath,
  ]);

  return {
    draftMp4Path,
    finalMp4Path,
    posterJpgPath,
    sfxTrackPath: sfxTrackPath ?? undefined,
    totalDurationSec: durationSec,
  };
}

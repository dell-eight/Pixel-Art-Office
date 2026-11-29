import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { assembleVoiceAndCaptions, type VoiceTakeInput } from "./audioAssembly";
import { ELEVENLABS_MODEL_DEFAULT } from "./budget";
import { generateAss, generateSrt, type CaptionChunk } from "./captions";
import { runCachedTtsStep } from "./ttsCache";
import { resolveTtsProvider } from "@/server/providers/ttsResolver";
import type { Script, VoiceSpec } from "@/shared/schemas";

export async function rerollVoiceLine(params: {
  jobId: string;
  beatIndex: number;
  newText?: string;
  voiceSpec?: VoiceSpec;
}): Promise<{
  takes: VoiceTakeInput[];
  voiceoverMp3Path: string;
  totalDurationSec: number;
  chunks: CaptionChunk[];
}> {
  const { jobId, beatIndex, newText, voiceSpec } = params;
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: { artifacts: true, stageRuns: true },
  });
  if (!job) {
    throw new Error(`Job not found: ${jobId}`);
  }

  const scriptRun = job.stageRuns.find((sr) => sr.stage === "SCRIPTING" && sr.status === "done");
  if (!scriptRun?.outputJson) {
    throw new Error("Cannot reroll voice line: script has not been generated for this job");
  }
  const script = JSON.parse(scriptRun.outputJson) as Script;
  const beat = script.beats.find((b) => b.index === beatIndex);
  if (!beat) {
    throw new Error(`Beat index ${beatIndex} not found in script beats (0..${script.beats.length - 1})`);
  }

  const jobDir = path.join(dataDir(), "jobs", jobId);
  const voiceDir = path.join(jobDir, "voice");
  const audioDir = path.join(jobDir, "audio");
  const cacheDir = path.join(dataDir(), "jobs", ".tts-cache");

  const lineText = newText?.trim() || beat.narration;
  const outPath = path.join(voiceDir, `beat${beatIndex}.wav`);

  const tts = resolveTtsProvider();
  const model = env().ELEVENLABS_MODEL || ELEVENLABS_MODEL_DEFAULT;

  // Synthesize single line
  const stepRes = await runCachedTtsStep({
    provider: tts,
    model,
    cacheDir,
    outPath,
    text: lineText,
    voiceSpec,
    timeoutMs: env().AUDIO_TIMEOUT_MS,
  });

  // Re-read or discover all takes
  const existingVoiceArtifacts = job.artifacts.filter((a) => a.kind === "voice");
  const takes: VoiceTakeInput[] = [];

  for (const b of script.beats) {
    if (b.index === beatIndex) {
      takes.push({
        beat: b.index,
        path: stepRes.path,
        durationSec: stepRes.durationSec,
        words: stepRes.words,
      });
    } else {
      const art = existingVoiceArtifacts.find((a) => {
        try {
          const meta = a.metaJson ? JSON.parse(a.metaJson) : {};
          return meta.beat === b.index;
        } catch {
          return false;
        }
      });
      const takePath = art?.path || path.join(voiceDir, `beat${b.index}.wav`);
      let dur = b.seconds;
      let words = [];
      try {
        const meta = art?.metaJson ? JSON.parse(art.metaJson) : {};
        if (typeof meta.durationSec === "number") dur = meta.durationSec;
        if (Array.isArray(meta.words)) words = meta.words;
      } catch {
        // use fallback
      }
      takes.push({
        beat: b.index,
        path: takePath,
        durationSec: dur,
        words,
      });
    }
  }

  // Rebuild master voiceover.mp3 and captions
  const assembly = await assembleVoiceAndCaptions({
    jobAudioDir: audioDir,
    takes,
  });

  // Update artifacts
  await prisma.artifact.create({
    data: {
      jobId,
      kind: "voice",
      path: stepRes.path,
      mime: "audio/wav",
      metaJson: JSON.stringify({
        beat: beatIndex,
        durationSec: stepRes.durationSec,
        words: stepRes.words,
        cached: stepRes.cached,
        costUsd: stepRes.actualUsd,
      }),
    },
  });

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "voiceover",
      path: assembly.voiceoverMp3Path,
      mime: "audio/mp3",
      metaJson: JSON.stringify({ durationSec: assembly.totalDurationSec }),
    },
  });

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "captions_srt",
      path: assembly.srtPath,
      mime: "text/plain",
      metaJson: JSON.stringify({ chunks: assembly.chunks.length }),
    },
  });

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "captions_ass",
      path: assembly.assPath,
      mime: "text/plain",
      metaJson: JSON.stringify({ chunks: assembly.chunks.length }),
    },
  });

  await prisma.logEntry.create({
    data: {
      jobId,
      employeeId: "voiceActor",
      level: "info",
      message: `Rerolled voice line beat ${beatIndex}: "${lineText.slice(0, 40)}..." (${stepRes.durationSec}s)`,
    },
  });

  return {
    takes: assembly.takes,
    voiceoverMp3Path: assembly.voiceoverMp3Path,
    totalDurationSec: assembly.totalDurationSec,
    chunks: assembly.chunks,
  };
}

export async function updateJobCaptions(params: {
  jobId: string;
  chunks: CaptionChunk[];
}): Promise<{
  srtPath: string;
  assPath: string;
  chunks: CaptionChunk[];
}> {
  const { jobId, chunks } = params;
  const jobDir = path.join(dataDir(), "jobs", jobId);
  const audioDir = path.join(jobDir, "audio");

  const srtPath = path.join(audioDir, "captions.srt");
  const assPath = path.join(audioDir, "captions.ass");

  const srtContent = generateSrt(chunks);
  const assContent = generateAss(chunks);

  await Promise.all([
    writeFile(srtPath, srtContent, "utf-8"),
    writeFile(assPath, assContent, "utf-8"),
  ]);

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "captions_srt",
      path: srtPath,
      mime: "text/plain",
      metaJson: JSON.stringify({ chunks: chunks.length, edited: true }),
    },
  });

  await prisma.artifact.create({
    data: {
      jobId,
      kind: "captions_ass",
      path: assPath,
      mime: "text/plain",
      metaJson: JSON.stringify({ chunks: chunks.length, edited: true }),
    },
  });

  await prisma.logEntry.create({
    data: {
      jobId,
      employeeId: "voiceActor",
      level: "info",
      message: `Updated captions table: saved new version with ${chunks.length} chunks`,
    },
  });

  return { srtPath, assPath, chunks };
}

import { mkdir, writeFile } from "node:fs/promises";
import fs from "node:fs";
import path from "node:path";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";

export interface SfxSpec {
  tag: string;
  filename: string;
  prompt: string;
  durationSec: number;
  fallbackSource: string;
  fallbackFilters: string[];
}

export const CACHED_SFX_SPECS: Record<string, SfxSpec> = {
  "build-clunk": {
    tag: "build-clunk",
    filename: "build-clunk.mp3",
    prompt: "crisp matte-mechanical part locking cleanly into housing, tight tactile latch foley, 1.2s dry studio sound effect",
    durationSec: 1.2,
    fallbackSource: "clunk.wav",
    fallbackFilters: ["volume=8.0", "asetrate=44100*0.9", "aresample=44100", "apad=pad_dur=1.0", "aecho=0.8:0.7:40|80:0.4|0.2", "bass=g=6:f=120"],
  },
  "heavy-drop": {
    tag: "heavy-drop",
    filename: "heavy-drop.mp3",
    prompt: "solid heavy mechanical housing seating onto workbench surface, clean punchy low thud, 1.4s dry studio foley",
    durationSec: 1.4,
    fallbackSource: "clunk.wav",
    fallbackFilters: ["volume=3.5", "asetrate=44100*0.65", "aresample=44100", "apad=pad_dur=1.2", "aecho=0.8:0.8:50|100:0.5|0.3", "bass=g=10:f=80"],
  },
  "pipe-whoosh": {
    tag: "pipe-whoosh",
    filename: "pipe-whoosh.mp3",
    prompt: "clean pressurized valve click and short air whoosh through open cutaway tube, 1.0s crisp studio foley",
    durationSec: 1.0,
    fallbackSource: "whoosh.wav",
    fallbackFilters: ["volume=18.0", "asetrate=44100*0.95", "aresample=44100", "apad=pad_dur=0.8", "aecho=0.7:0.6:30|60:0.3|0.15"],
  },
  "water-flow": {
    tag: "water-flow",
    filename: "water-flow.mp3",
    prompt: "clean pressurized liquid flowing steadily through an open cutaway conduit into vessel, 4s crisp studio foley",
    durationSec: 4.0,
    fallbackSource: "gurgle.wav",
    fallbackFilters: ["volume=1.5", "lowpass=f=3000", "afade=t=in:ss=0:d=0.3", "afade=t=out:st=3.7:d=0.3"],
  },
};

/**
 * Ensures the 4 required real SFX files are cached under assets/sfx/.
 * Tries ElevenLabs POST /v1/sound-generation once if ELEVENLABS_API_KEY is available.
 * If the file already exists and is full length (> 12KB), skips API call (0 cost).
 * If ElevenLabs is missing sound_generation permission or offline, generates clean studio MP3 from foley assets.
 */
export async function ensureCachedSfxFiles(forceRegenerate = false): Promise<Record<string, string>> {
  const sfxDir = path.resolve(process.cwd(), "assets", "sfx");
  await mkdir(sfxDir, { recursive: true });

  const resultPaths: Record<string, string> = {};
  const e = env();
  const apiKey = e.ELEVENLABS_API_KEY;

  for (const [tag, spec] of Object.entries(CACHED_SFX_SPECS)) {
    const targetPath = path.join(sfxDir, spec.filename);
    resultPaths[tag] = targetPath;

    // Skip if already cached with adequate duration/size (at least 12KB)
    if (!forceRegenerate && fs.existsSync(targetPath) && fs.statSync(targetPath).size >= 12000) {
      continue;
    }

    let generatedViaElevenLabs = false;
    if (!e.MOCK_MODE && apiKey && apiKey.trim().length > 0) {
      try {
        const res = await fetch("https://api.elevenlabs.io/v1/sound-generation", {
          method: "POST",
          headers: {
            "xi-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            text: spec.prompt,
            duration_seconds: spec.durationSec,
            prompt_influence: 0.3,
          }),
        });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 1000) {
            await writeFile(targetPath, Buffer.from(buf));
            generatedViaElevenLabs = true;
          }
        }
      } catch {
        // Fallback to studio foley rendering below
      }
    }

    if (!generatedViaElevenLabs) {
      const sourceWav = path.join(sfxDir, spec.fallbackSource);
      if (fs.existsSync(sourceWav)) {
        await runFfmpeg([
          "-i", sourceWav,
          "-af", spec.fallbackFilters.join(","),
          "-t", String(spec.durationSec),
          "-c:a", "libmp3lame",
          "-b:a", "192k",
          "-ar", "44100",
          "-ac", "2",
          "-y", targetPath,
        ]);
      }
    }
  }

  return resultPaths;
}

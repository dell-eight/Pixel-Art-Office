import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { env } from "./env";

export function ffmpegPath(): string {
  const custom = env().FFMPEG_PATH;
  if (custom) return custom;
  let bundled = ffmpegStatic as unknown as string | null;
  if (bundled && typeof bundled === "string" && fs.existsSync(bundled)) {
    return bundled;
  }
  const fallback = path.join(
    process.cwd(),
    "node_modules",
    "ffmpeg-static",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
  );
  if (fs.existsSync(fallback)) return fallback;
  if (!bundled) throw new Error("ffmpeg not found: set FFMPEG_PATH or reinstall ffmpeg-static");
  return bundled;
}

export function ffprobePath(): string {
  let bundled = (ffprobeStatic as unknown as { path?: string })?.path;
  if (bundled && typeof bundled === "string" && fs.existsSync(bundled)) {
    return bundled;
  }
  const platformSubdir = process.platform === "win32" ? path.join("win32", "x64", "ffprobe.exe") : path.join(process.platform, process.arch, "ffprobe");
  const fallback = path.join(process.cwd(), "node_modules", "ffprobe-static", "bin", platformSubdir);
  if (fs.existsSync(fallback)) return fallback;
  if (!bundled) throw new Error("ffprobe not found: install ffprobe-static");
  return bundled;
}

export interface MediaProbeResult {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  hasAudio: boolean;
  videoCodec?: string;
  audioCodec?: string;
}

/** Probes video/audio properties using ffprobe. */
export async function runFfprobe(filePath: string): Promise<MediaProbeResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      /*turbopackIgnore: true*/ ffprobePath(),
      [
        "-v",
        "error",
        "-show_entries",
        "stream=width,height,r_frame_rate,codec_type,codec_name:format=duration",
        "-of",
        "json",
        filePath,
      ],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`ffprobe failed with exit code ${code}: ${stderr}`));
      }
      try {
        const json = JSON.parse(stdout);
        const streams = (json.streams as Array<{ width?: number; height?: number; r_frame_rate?: string; codec_type?: string; codec_name?: string }>) ?? [];
        const videoStream = streams.find((s) => s.codec_type === "video");
        const audioStream = streams.find((s) => s.codec_type === "audio");
        let fps = 30;
        if (videoStream?.r_frame_rate) {
          const [num, den] = videoStream.r_frame_rate.split("/").map(Number);
          if (den && den > 0) fps = Math.round(num / den);
        }
        const durationSec = parseFloat(json.format?.duration ?? "0");
        resolve({
          width: videoStream?.width ?? 0,
          height: videoStream?.height ?? 0,
          fps,
          durationSec,
          hasAudio: Boolean(audioStream),
          videoCodec: videoStream?.codec_name,
          audioCodec: audioStream?.codec_name,
        });
      } catch (err) {
        reject(err);
      }
    });
  });
}

/** Run ffmpeg with args; rejects with the stderr tail on failure. */
export function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", ...args], {
      windowsHide: true,
    });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-2000)}`));
    });
  });
}

/** Run ffmpeg capturing both stdout and stderr. */
export function runFfmpegWithOutput(args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", ...args], {
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-2000)}`));
    });
  });
}

/** Path escaping for ffmpeg filter arguments / concat lists on Windows. */
export function ffPath(p: string): string {
  return p.replace(/\\/g, "/");
}

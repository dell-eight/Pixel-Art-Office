import { spawn } from "node:child_process";
import { ffmpegPath } from "@/server/ffmpeg";

export interface RgbaImage {
  width: number;
  height: number;
  data: Buffer; // width*height*4
}

/** Decodes any image ffmpeg can read into raw RGBA (used by reveal QA and tests). */
export async function readRgba(file: string, width?: number, height?: number): Promise<RgbaImage> {
  const dim = width && height ? { width, height } : await probeSize(file);
  const args = ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgba", "-"];
  const data = await new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(/*turbopackIgnore: true*/ ffmpegPath(), args, { windowsHide: true });
    const chunks: Buffer[] = [];
    let err = "";
    proc.stdout.on("data", (d: Buffer) => chunks.push(d));
    proc.stderr.on("data", (d) => (err += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg decode failed: ${err.slice(-300)}`))));
  });
  return { ...dim, data };
}

async function probeSize(file: string): Promise<{ width: number; height: number }> {
  const { runFfprobe } = await import("@/server/ffmpeg");
  const p = await runFfprobe(file);
  return { width: p.width, height: p.height };
}

/** Decodes an image scaled to exactly width x height (stretch) into raw RGBA: a cheap, size-independent analysis copy. */
export async function readRgbaScaled(file: string, width: number, height: number): Promise<RgbaImage> {
  const args = ["-v", "error", "-i", file, "-vf", `scale=${width}:${height}:flags=area`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"];
  const data = await new Promise<Buffer>((resolve, reject) => {
    const proc = spawn(/*turbopackIgnore: true*/ ffmpegPath(), args, { windowsHide: true });
    const chunks: Buffer[] = [];
    let err = "";
    proc.stdout.on("data", (d: Buffer) => chunks.push(d));
    proc.stderr.on("data", (d) => (err += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg decode failed: ${err.slice(-300)}`))));
  });
  if (data.length !== width * height * 4) throw new Error(`unexpected decoded size for ${file}: ${data.length}`);
  return { width, height, data };
}

import fs from "node:fs";
import path from "node:path";
import { ffmpegPath } from "@/server/ffmpeg";
import { envWithFfmpeg, run } from "../exec";
import { lemoLibDir } from "../stagePlan";
import type { WordTime } from "./estimate";

/** Still frames of a film page, and the contact sheets built from them. */

export interface StillsResult {
  /** frame files, in the order of the times asked for */
  files: string[];
  /** page errors and other problems the renderer printed */
  errors: string[];
}

export type RenderStills = (dir: string, times: number[], outDir: string) => Promise<StillsResult>;

/** Render JPEG stills with the Lemo library (headless browser). A page error makes still.mjs exit non-zero: it comes back in `errors`. */
export const renderStills: RenderStills = async (dir, times, outDir) => {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const r = await run(
    process.execPath,
    [path.join(lemoLibDir(), "core", "render", "still.mjs"), dir, ...times.map((t) => t.toFixed(2)), "--out", outDir, "--prefix", "t_", "--size", "1080x1920"],
    { cwd: lemoLibDir(), env: envWithFfmpeg(), timeoutMs: 120_000 },
  );
  const files = times.map((t) => path.join(outDir, `t_${t.toFixed(2)}.jpg`)).filter((f) => fs.existsSync(f));
  const errors = r.code === 0 && files.length === times.length ? [] : r.tail.filter((l) => !/^(w\d|done)/.test(l)).slice(-6);
  if (r.timedOut) errors.push("The still renderer timed out.");
  if (!errors.length && files.length !== times.length) errors.push(`Only ${files.length} of ${times.length} frames were drawn.`);
  return { files, errors };
};

/** Tile frames into one JPEG (cols wide) so a model can look at the whole film in one image. */
export async function contactSheet(files: string[], outFile: string, opts: { cols?: number; width?: number } = {}): Promise<void> {
  const cols = Math.max(1, Math.min(opts.cols ?? 3, files.length));
  const w = opts.width ?? 320;
  const rows = Math.ceil(files.length / cols);
  const args = ["-y", "-loglevel", "error"];
  for (const f of files) args.push("-i", f);
  const filters = files.map((_, i) => `[${i}:v]scale=${w}:-1[s${i}]`);
  const layout = files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * Math.round((w * 1920) / 1080)}`).join("|");
  const stack = files.length === 1 ? "[s0]copy[o]" : `${files.map((_, i) => `[s${i}]`).join("")}xstack=inputs=${files.length}:layout=${layout}:fill=0x171B22[o]`;
  args.push("-filter_complex", `${filters.join(";")};${stack}`, "-map", "[o]", "-frames:v", "1", "-q:v", "4", outFile);
  const r = await run(ffmpegPath(), args, { cwd: path.dirname(outFile), timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`contact sheet failed (${rows} rows): ${r.tail.slice(-2).join(" | ")}`);
}

/**
 * Moments worth looking at: the hook, each labelled part a little after its pill appears, and the end card.
 * Capped so the contact sheet stays small.
 */
export function probeTimes(words: WordTime[], labelAt: Record<string, string>, endStart: number, max = 8): number[] {
  const times: number[] = [1.0];
  for (const [line, word] of Object.entries(labelAt)) {
    const w = words.find((x) => x.line === Number(line) && x.text === word);
    if (w) times.push(w.s + 0.7);
  }
  times.sort((a, b) => a - b);
  const picked = times.length > max - 1 ? times.filter((_, i) => i % Math.ceil(times.length / (max - 1)) === 0) : times;
  picked.push(endStart + 0.6);
  return [...new Set(picked.map((t) => +t.toFixed(2)))];
}

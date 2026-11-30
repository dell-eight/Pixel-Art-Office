/**
 * Phase 8b - check the CapCut EXPORT file (not the app's own render). The Episode 1 failure profile is
 * 720x1280, H.265, 60 fps and -21.7 LUFS: each of those is caught here.
 *
 *  Resolution exactly 1080x1920 | Codec H.264 (warn on H.265) | 30 fps constant, progressive | Duration 45-60 s
 *  Audio AAC LC 48 kHz stereo >= 128 kbps | Loudness -14..-16 LUFS, true peak -1..-4 dBFS | Bitrate (warn < ~10 Mbps)
 *  Captions >= 10% clear of the bottom (vision) | black / frozen frames
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { ffprobePath, runFfmpeg, runFfmpegWithOutput } from "@/server/ffmpeg";
import { GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { generateValidated } from "@/server/pipeline/llm";
import type { Recorder } from "@/server/pipeline/recorder";
import type { TextProvider } from "@/server/providers/types";
import { PE_REEL } from "@/shared/schemas";

export type PeQcStatus = "pass" | "warn" | "fail" | "skip";

export interface PeQcCheck {
  id: string;
  name: string;
  status: PeQcStatus;
  actual: string;
  expected: string;
  details?: string;
}

export interface PeExportProbe {
  width: number;
  height: number;
  videoCodec: string;
  fieldOrder: string;
  fps: number;
  rFps: number;
  durationSec: number;
  videoBitrate: number;
  audio: { codec: string; profile: string; sampleRate: number; channels: number; bitrate: number } | null;
}

export interface PeExportQc {
  file: string;
  /** size + mtime: the QC is reused while the file is unchanged */
  fileKey: string;
  checkedAt: string;
  /** no check failed (warnings allowed) */
  passed: boolean;
  checks: PeQcCheck[];
  probe: PeExportProbe;
  loudness: { integratedLufs: number; truePeakDb: number } | null;
}

export const LOUDNESS_TOLERANCE_LU = 0.5;
const num = (v: unknown, d = 0) => (v === undefined || v === null || v === "N/A" || Number.isNaN(Number(v)) ? d : Number(v));
const parseRate = (r?: string) => {
  const [a, b] = (r ?? "0/1").split("/").map(Number);
  return b ? a / b : a || 0;
};

/* ---------------- probing ---------------- */

export async function probeExport(file: string): Promise<PeExportProbe> {
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn(ffprobePath(), ["-v", "error", "-show_streams", "-show_format", "-of", "json", file], { windowsHide: true });
    let so = "", se = "";
    p.stdout.on("data", (d) => (so += d));
    p.stderr.on("data", (d) => (se += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve(so) : reject(new Error(`ffprobe failed: ${se}`))));
  });
  const j = JSON.parse(out);
  const streams = (j.streams ?? []) as Record<string, string | number>[];
  const v = streams.find((s) => s.codec_type === "video");
  const a = streams.find((s) => s.codec_type === "audio");
  if (!v) throw new Error("The file has no video stream");
  const fmtBitrate = num(j.format?.bit_rate);
  const audioBitrate = a ? num(a.bit_rate) : 0;
  return {
    width: num(v.width),
    height: num(v.height),
    videoCodec: String(v.codec_name ?? "unknown"),
    fieldOrder: String(v.field_order ?? "unknown"),
    fps: parseRate(String(v.avg_frame_rate)),
    rFps: parseRate(String(v.r_frame_rate)),
    durationSec: num(j.format?.duration),
    videoBitrate: num(v.bit_rate) || Math.max(0, fmtBitrate - audioBitrate),
    audio: a
      ? { codec: String(a.codec_name), profile: String(a.profile ?? ""), sampleRate: num(a.sample_rate), channels: num(a.channels), bitrate: audioBitrate }
      : null,
  };
}

export interface LoudnessMeasure {
  integratedLufs: number;
  truePeakDb: number;
  lra: number;
  threshold: number;
  offset: number;
}

/** EBU R128 measurement via loudnorm's analysis pass. */
export async function measureLoudness(file: string): Promise<LoudnessMeasure> {
  const out = await runFfmpegWithOutput(["-i", file, "-vn", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"]);
  const m = out.stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) throw new Error("Could not measure loudness (no audio stream?)");
  const p = JSON.parse(m[0]);
  return {
    integratedLufs: parseFloat(p.input_i),
    truePeakDb: parseFloat(p.input_tp),
    lra: parseFloat(p.input_lra),
    threshold: parseFloat(p.input_thresh),
    offset: parseFloat(p.target_offset),
  };
}

/* ---------------- vision: caption position ---------------- */

const CaptionVisionSchema = z.object({
  captionsPresent: z.boolean().default(false),
  /** lowest caption pixel as a fraction of the frame height from the top (0 = top, 1 = bottom edge) */
  lowestCaptionBottom: z.number().min(0).max(1).default(0),
});

async function sampleFrames(file: string, durationSec: number, n = 3): Promise<{ mimeType: string; data: string }[]> {
  const dir = path.join(os.tmpdir(), `pe-qc-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  await mkdir(dir, { recursive: true });
  try {
    const frames: { mimeType: string; data: string }[] = [];
    for (let i = 0; i < n; i++) {
      const out = path.join(dir, `f${i}.png`);
      await runFfmpeg(["-y", "-ss", String(Math.max(0, durationSec * ((i + 1) / (n + 1)))), "-i", file, "-vf", "scale=540:-2", "-frames:v", "1", out]);
      frames.push({ mimeType: "image/png", data: (await readFile(out)).toString("base64") });
    }
    return frames;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ---------------- the checks ---------------- */

export interface PeQcOptions {
  text?: TextProvider;
  visionSystem?: string;
  rec?: Pick<Recorder, "checkBudget" | "recordCost">;
  /** loudness window (LUFS); defaults to the PE_LOUDNESS_* values: -14 target, -16 floor */
  targetLufs?: number;
  floorLufs?: number;
}

export function evaluateChecks(probe: PeExportProbe, loud: LoudnessMeasure | null, opts: Pick<PeQcOptions, "targetLufs" | "floorLufs"> = {}): PeQcCheck[] {
  const target = opts.targetLufs ?? -14;
  const floor = opts.floorLufs ?? -16;
  const c: PeQcCheck[] = [];
  const add = (id: string, name: string, ok: boolean | "warn", actual: string, expected: string, details?: string) =>
    c.push({ id, name, status: ok === true ? "pass" : ok === "warn" ? "warn" : "fail", actual, expected, details });

  add("resolution", "Resolution", probe.width === PE_REEL.width && probe.height === PE_REEL.height, `${probe.width}x${probe.height}`, `${PE_REEL.width}x${PE_REEL.height}`,
    probe.width === 720 ? "720x1280 is the Episode 1 mistake: set the export resolution to 1080p" : undefined);

  const codec = probe.videoCodec.toLowerCase();
  add("codec", "Video codec", codec === "h264" ? true : codec === "hevc" || codec === "h265" ? "warn" : false, probe.videoCodec, "H.264",
    codec === "hevc" ? "H.265 is allowed but not the safe path for uploads: export H.264" : undefined);

  const fpsOk = Math.abs(probe.fps - PE_REEL.fps) <= 0.05 || Math.abs(probe.fps - 29.97) <= 0.05;
  add("frame-rate", "Frame rate", fpsOk, `${probe.fps.toFixed(2)} fps`, `${PE_REEL.fps} fps`, !fpsOk && probe.fps > 50 ? "60 fps: set the export frame rate to 30" : undefined);
  const vfr = Math.abs(probe.rFps - probe.fps) > 0.5;
  add("constant-fps", "Constant frame rate", vfr ? "warn" : true, vfr ? `variable (${probe.rFps.toFixed(2)} / ${probe.fps.toFixed(2)})` : "constant", "constant");
  const interlaced = ["tt", "bb", "tb", "bt"].includes(probe.fieldOrder);
  add("progressive", "Progressive scan", !interlaced, interlaced ? `interlaced (${probe.fieldOrder})` : "progressive", "progressive");

  const durOk = probe.durationSec >= PE_REEL.minSeconds - 0.5 && probe.durationSec <= PE_REEL.maxSeconds + 0.5;
  add("duration", "Duration", durOk, `${probe.durationSec.toFixed(1)} s`, `${PE_REEL.minSeconds}-${PE_REEL.maxSeconds} s`);

  const au = probe.audio;
  if (!au) {
    add("audio", "Audio format", false, "no audio stream", "AAC LC, 48 kHz, stereo, >= 128 kbps");
  } else {
    const profileOk = !au.profile || /^LC$/i.test(au.profile);
    const okAudio = au.codec === "aac" && profileOk && au.sampleRate === 48000 && au.channels === 2 && (au.bitrate === 0 || au.bitrate >= 126_000);
    add("audio", "Audio format", okAudio, `${au.codec}${au.profile ? ` ${au.profile}` : ""}, ${au.sampleRate / 1000} kHz, ${au.channels} ch, ${au.bitrate ? Math.round(au.bitrate / 1000) : "?"} kbps`, "AAC LC, 48 kHz, stereo, >= 128 kbps");
  }

  if (loud) {
    const lo = floor - LOUDNESS_TOLERANCE_LU;
    const hi = target + LOUDNESS_TOLERANCE_LU;
    add("loudness", "Integrated loudness", loud.integratedLufs >= lo && loud.integratedLufs <= hi, `${loud.integratedLufs.toFixed(1)} LUFS`, `${floor} to ${target} LUFS`,
      loud.integratedLufs < lo ? "too quiet: use the one-click loudness fix" : loud.integratedLufs > hi ? "too loud: use the one-click loudness fix" : undefined);
    add("true-peak", "True peak", loud.truePeakDb >= -4 && loud.truePeakDb <= -1, `${loud.truePeakDb.toFixed(1)} dBFS`, "-4 to -1 dBFS");
  } else {
    add("loudness", "Integrated loudness", false, "not measurable", `${floor} to ${target} LUFS`);
  }

  const mbps = probe.videoBitrate / 1_000_000;
  add("bitrate", "Video bitrate", mbps >= 10 ? true : "warn", `${mbps.toFixed(1)} Mbps`, ">= ~10 Mbps (Higher / 15-20 Mbps in CapCut)");
  return c;
}

async function blackFreezeCheck(file: string): Promise<PeQcCheck> {
  try {
    const out = await runFfmpegWithOutput(["-i", file, "-an", "-vf", "blackdetect=d=1.0:pic_th=0.98,freezedetect=n=0.003:d=2.5", "-f", "null", "-"]);
    const black = /black_duration:\s*([1-9]\d*(\.\d+)?)/i.test(out.stderr);
    const freeze = /freeze_duration:\s*([2-9]\d*(\.\d+)?)/i.test(out.stderr);
    return {
      id: "black-freeze",
      name: "Black / frozen frames",
      status: black || freeze ? "fail" : "pass",
      actual: black ? "black segment >= 1 s" : freeze ? "frozen segment >= 2.5 s" : "none",
      expected: "none",
    };
  } catch {
    return { id: "black-freeze", name: "Black / frozen frames", status: "skip", actual: "detector failed", expected: "none" };
  }
}

async function captionCheck(file: string, probe: PeExportProbe, opts: PeQcOptions): Promise<PeQcCheck> {
  const base = { id: "caption-position", name: "Caption position", expected: "captions present, bottom edge >= 10% above the frame bottom" };
  if (!opts.text) return { ...base, status: "skip", actual: "skipped (no vision provider)" };
  try {
    await opts.rec?.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
    const inlineImages = await sampleFrames(file, probe.durationSec);
    const res = await generateValidated(
      { name: opts.text.name, generate: (req) => (opts.text as TextProvider).generate({ ...req, inlineImages }) },
      {
        role: "editor",
        system: opts.visionSystem ?? "You check video exports.",
        user: [
          "PE_MODE: pocket-engineer",
          "PE_EXPORT_CAPTIONS",
          "Three frames from a vertical video with burned-in word captions.",
          'Return JSON: {"captionsPresent": boolean, "lowestCaptionBottom": number (0 = top of frame, 1 = bottom edge: where the lowest caption text ends, over all frames)}.',
        ].join("\n"),
        params: { temperature: 0.1, json: true, vision: true },
      },
      CaptionVisionSchema,
      { maxAttempts: 2, initialDelayMs: 100 },
    );
    await opts.rec?.recordCost?.({ provider: res.meta.provider, model: res.meta.model, units: res.meta.units || 1, unit: res.meta.unit || "tokens", estUsd: GEMINI_TEXT_CALL_EST_USD, actualUsd: GEMINI_TEXT_CALL_EST_USD });
    const v = res.value;
    if (!v.captionsPresent) return { ...base, status: "fail", actual: "no captions detected" };
    const clear = 1 - v.lowestCaptionBottom;
    return { ...base, status: clear >= 0.1 ? "pass" : "fail", actual: `${(clear * 100).toFixed(0)}% clear of the bottom` };
  } catch {
    return { ...base, status: "skip", actual: "vision check failed" };
  }
}

export async function fileKeyOf(file: string): Promise<string> {
  const s = await stat(file);
  return `${s.size}-${Math.round(s.mtimeMs)}`;
}

/** Runs every check on an export file. */
export async function runPeExportQc(file: string, opts: PeQcOptions = {}): Promise<PeExportQc> {
  const probe = await probeExport(file);
  let loud: LoudnessMeasure | null = null;
  if (probe.audio) {
    try {
      loud = await measureLoudness(file);
    } catch {
      loud = null;
    }
  }
  const checks = evaluateChecks(probe, loud, opts);
  checks.push(await captionCheck(file, probe, opts));
  checks.push(await blackFreezeCheck(file));
  return {
    file,
    fileKey: await fileKeyOf(file),
    checkedAt: new Date().toISOString(),
    passed: !checks.some((x) => x.status === "fail"),
    checks,
    probe,
    loudness: loud ? { integratedLufs: loud.integratedLufs, truePeakDb: loud.truePeakDb } : null,
  };
}

/**
 * The one-click fix that rescued Episode 1: loudnorm to -14 LUFS (two-pass, linear), video stream copied, audio
 * re-encoded to AAC 48 kHz stereo. Writes `final-fixed.mp4` next to the export.
 */
export async function fixLoudness(file: string, outPath: string, targetLufs = -14): Promise<void> {
  const m = await measureLoudness(file);
  const filter = `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11:measured_I=${m.integratedLufs}:measured_TP=${m.truePeakDb}:measured_LRA=${m.lra}:measured_thresh=${m.threshold}:offset=${m.offset}:linear=true:print_format=summary`;
  await mkdir(path.dirname(outPath), { recursive: true });
  await runFfmpeg(["-y", "-i", file, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-af", filter, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", outPath]);
}


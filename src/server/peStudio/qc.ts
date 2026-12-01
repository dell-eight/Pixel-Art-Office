import fs from "node:fs";
import path from "node:path";
import { runFfmpeg, runFfmpegWithOutput, runFfprobe } from "@/server/ffmpeg";
import type { QcCheck, QcReport } from "@/shared/peStudio";

export type Measured = QcReport["measured"];

export interface QcLimits {
  width: number;
  height: number;
  fps: number;
  /** below / above these the length is a warning; beyond the hard limits it fails */
  minSec: number;
  maxSec: number;
  hardMinSec: number;
  hardMaxSec: number;
  lufsLow: number;
  lufsHigh: number;
  truePeakMax: number;
}

/** House limits for a Pocket Engineer reel (1080x1920, 30 fps, about 55 s, loudness around -14 LUFS). */
export const REEL_LIMITS: QcLimits = {
  width: 1080,
  height: 1920,
  fps: 30,
  minSec: 25,
  maxSec: 75,
  hardMinSec: 5,
  hardMaxSec: 90,
  lufsLow: -16,
  lufsHigh: -12,
  truePeakMax: -1,
};

/** Pure: turn measurements into pass / warn / fail checks. Loudness and length only warn; size, fps and audio fail. */
export function evaluateQc(m: Measured, limits: QcLimits = REEL_LIMITS): QcReport["checks"] {
  const checks: QcCheck[] = [];
  const add = (id: string, label: string, status: QcCheck["status"], detail: string) => checks.push({ id, label, status, detail });

  add(
    "size",
    "Frame size",
    m.width === limits.width && m.height === limits.height ? "pass" : "fail",
    `${m.width}x${m.height} (need ${limits.width}x${limits.height})`,
  );
  add("fps", "Frame rate", Math.abs(m.fps - limits.fps) <= 0.5 ? "pass" : "fail", `${m.fps} fps (need ${limits.fps})`);

  const d = m.durationSec;
  add(
    "length",
    "Length",
    d < limits.hardMinSec || d > limits.hardMaxSec ? "fail" : d < limits.minSec || d > limits.maxSec ? "warn" : "pass",
    `${d.toFixed(1)} s (usual ${limits.minSec}-${limits.maxSec} s)`,
  );

  add("audio", "Audio track", m.hasAudio ? "pass" : "fail", m.hasAudio ? "present" : "no audio stream");

  if (m.lufs === null) {
    add("loudness", "Loudness", m.hasAudio ? "warn" : "fail", "could not measure");
  } else {
    add(
      "loudness",
      "Loudness",
      m.lufs >= limits.lufsLow && m.lufs <= limits.lufsHigh ? "pass" : "warn",
      `${m.lufs.toFixed(1)} LUFS (target ${limits.lufsLow} to ${limits.lufsHigh})`,
    );
  }
  if (m.truePeakDb !== null) {
    add("peak", "True peak", m.truePeakDb <= limits.truePeakMax ? "pass" : "warn", `${m.truePeakDb.toFixed(1)} dBTP (max ${limits.truePeakMax})`);
  }
  return checks;
}

export function verdictOf(checks: QcCheck[]): QcReport["verdict"] {
  return checks.some((c) => c.status === "fail") ? "fail" : checks.some((c) => c.status === "warn") ? "warn" : "pass";
}

/** Pure: read integrated loudness and true peak from ffmpeg's ebur128 summary (the last "I:" and "Peak:" lines). */
export function parseEbur128(stderr: string): { lufs: number | null; truePeakDb: number | null } {
  const grab = (re: RegExp): number | null => {
    const all = [...stderr.matchAll(re)];
    const last = all.at(-1);
    return last ? Number(last[1]) : null;
  };
  const lufs = grab(/^\s*I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/gm);
  const peak = grab(/^\s*Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/gm);
  return { lufs: lufs !== null && Number.isFinite(lufs) ? lufs : null, truePeakDb: peak !== null && Number.isFinite(peak) ? peak : null };
}

/** Measure the final video, write the contact sheet (qc/contact.jpg) and return the report. */
export async function runQc(filmDir: string, video: string, limits: QcLimits = REEL_LIMITS): Promise<QcReport> {
  const probe = await runFfprobe(video);
  let lufs: number | null = null;
  let truePeakDb: number | null = null;
  if (probe.hasAudio) {
    try {
      const { stderr } = await runFfmpegWithOutput(["-nostats", "-i", video, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]);
      ({ lufs, truePeakDb } = parseEbur128(stderr));
    } catch {
      /* reported as "could not measure" */
    }
  }
  const measured: Measured = {
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    durationSec: probe.durationSec,
    hasAudio: probe.hasAudio,
    lufs,
    truePeakDb,
  };

  // 12 frames spread over the film, 4 across, so a person (or the model, later) can look at the whole film in one picture
  const qcDir = path.join(filmDir, "qc");
  fs.mkdirSync(qcDir, { recursive: true });
  const every = Math.max(1, probe.durationSec / 12);
  await runFfmpeg([
    "-i",
    video,
    "-vf",
    `fps=1/${every.toFixed(3)},scale=270:-1,tile=4x3:padding=4:color=0x171B22`,
    "-frames:v",
    "1",
    "-q:v",
    "3",
    path.join(qcDir, "contact.jpg"),
  ]);

  const checks = evaluateQc(measured, limits);
  return { at: new Date().toISOString(), verdict: verdictOf(checks), checks, measured };
}

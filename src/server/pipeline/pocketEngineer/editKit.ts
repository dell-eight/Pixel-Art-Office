/**
 * Phase 8a - the CapCut edit kit. The app does everything up to the edit; the edit itself happens in CapCut.
 * Writes into <PE_OUTPUT_ROOT>\Episode N — <machine>\ :
 *   images\  animated clips\  voiceover\voiceover.mp3  voiceover\captions.srt  (already mirrored by earlier phases)
 *   Final Output\ (the CapCut export goes here)
 *   edit-sheet.md / edit-sheet.csv   capcut-checklist.md   animatic.mp4 (optional rough cut)
 */
import { copyFile, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { runFfmpeg } from "@/server/ffmpeg";
import { PE_CTA_LINE, PE_END_CARD_TEXT, PE_FINAL_FOLDER, PE_HASHTAGS, PE_VOICEOVER_FOLDER, peClipFileName, peReverseNote } from "@/shared/pocketEngineer";
import type { PeShotTiming } from "@/shared/peVoice";
import type { PeEpisodePlan, PeShot } from "@/shared/schemas";
import type { PeClipEntry, PeClipsManifest } from "./clips";
import { peMirrorDirs, type PeStillsManifest } from "./stills";
import type { PeVoiceResult } from "./voice";

export interface PeEditRow {
  n: number;
  timeIn: string;
  timeOut: string;
  startSec: number;
  endSec: number;
  imagesUsed: string;
  kind: PeShot["kind"];
  /** what to do with the footage in CapCut */
  action: string;
  /** file edits such as "flip horizontally" */
  fileEdits: string;
  narration: string;
  onScreenCaption: string;
  orangeKeywords: string;
  sfx: string;
}

export const fmtTime = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
};

const DEFAULT_STILL_MOVES = ["slow push-in 5%", "slow pan left to right", "slow push-in 5%", "slow pan right to left"];

/** SFX cue when Sam gave none: whoosh on the slice, bubbling on the boil, sharp click on a snap, softer click on contacts. */
export function defaultSfx(shot: PeShot): string {
  if (shot.sfx.length) return shot.sfx.join(", ");
  const text = `${shot.narration} ${shot.orangePart}`.toLowerCase();
  if (shot.section === "slice" && !/switch|contact/.test(text) && shot.index <= 3) return "whoosh";
  if (/boil|bubbl|water/.test(text)) return "bubbling";
  if (/snap|bend/.test(text)) return "sharp click";
  if (/switch|contact|press/.test(text)) return "softer click";
  if (shot.kind === "hardcut") return "click on the cut";
  return "";
}

function actionFor(shot: PeShot, clip: PeClipEntry | undefined, stillIdx: number): string {
  const n = String(shot.index).padStart(2, "0");
  switch (shot.kind) {
    case "vidu":
      if (clip?.status === "ok") return `Vidu clip ${peClipFileName(shot.index)} (animated clips folder)`;
      if (clip?.status === "fallback-hardcut") return clip.editNote ?? `hold shot-${n}-start, hard cut to shot-${n}-end with a 10% zoom bounce, click SFX on the cut`;
      return `Vidu clip ${peClipFileName(shot.index)} (not generated yet)`;
    case "hardcut":
      return `Hold ${shot.images[0]}, hard cut to ${shot.images[1] ?? shot.images[0]} with a 10% zoom bounce on the cut`;
    case "reverse":
      return clip?.editNote ?? peReverseNote(shot.images[0]);
    default:
      return `Still ${shot.images[0]}: ${shot.capcutEdits[0] ?? DEFAULT_STILL_MOVES[stillIdx % DEFAULT_STILL_MOVES.length]}`;
  }
}

/** The timeline rows in CapCut order (voiceover is placed first, separately). */
export function buildEditSheetRows(plan: PeEpisodePlan, timings: PeShotTiming[], clips: PeClipsManifest | null): PeEditRow[] {
  let stillIdx = 0;
  return plan.shots.map((shot) => {
    const t = timings.find((x) => x.shot === shot.index);
    if (!t) throw new Error(`No timing for shot ${shot.index}`);
    const row: PeEditRow = {
      n: shot.index,
      timeIn: fmtTime(t.startSec),
      timeOut: fmtTime(t.endSec),
      startSec: t.startSec,
      endSec: t.endSec,
      imagesUsed: shot.imagesUsed,
      kind: shot.kind,
      action: actionFor(shot, clips?.shots[shot.index], shot.kind === "still" ? stillIdx : 0),
      // the motion for stills is already the action; list only the other edits here
      fileEdits: shot.kind === "still" ? shot.capcutEdits.slice(1).join("; ") : shot.capcutEdits.join("; "),
      narration: shot.narration,
      onScreenCaption: shot.onScreenCaption ?? "",
      orangeKeywords: shot.keywordsOrange.join(", "),
      sfx: defaultSfx(shot),
    };
    if (shot.kind === "still") stillIdx++;
    return row;
  });
}

const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
const mdCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function renderEditSheetCsv(rows: PeEditRow[], endCardStart: number): string {
  const head = ["#", "In", "Out", "Images used", "Kind", "Action in CapCut", "File edits", "Narration", "On-screen caption", "Orange keywords", "SFX"];
  const lines = [head.map(csvCell).join(",")];
  lines.push(["voiceover", "0:00.00", "", "", "voiceover", "Place voiceover/voiceover.mp3 first, import voiceover/captions.srt", "", "", "", "", ""].map(csvCell).join(","));
  for (const r of rows) {
    lines.push([r.n, r.timeIn, r.timeOut, r.imagesUsed, r.kind, r.action, r.fileEdits, r.narration, r.onScreenCaption, r.orangeKeywords, r.sfx].map(csvCell).join(","));
  }
  lines.push(["end card", fmtTime(endCardStart), fmtTime(endCardStart + 2), "", "end-card", `2 s end card: "${PE_END_CARD_TEXT}"`, "", "", "", "", ""].map(csvCell).join(","));
  return lines.join("\n") + "\n";
}

export function renderEditSheetMd(plan: PeEpisodePlan, rows: PeEditRow[], voice: PeVoiceResult): string {
  const end = rows[rows.length - 1].endSec;
  const out = [
    `# Edit sheet: Episode ${plan.episodeNumber}, ${plan.machine}`,
    "",
    `Voiceover: **${voice.durationSec.toFixed(1)} s**, one take (${voice.voiceId}). Timeline order in CapCut: voiceover, shots, word captions, SFX, music, film grain, end card.`,
    "",
    "1. Place `audio\\voiceover.mp3` on the timeline at 0:00. Import `audio\\captions.srt` (one word per cue).",
    "2. Lay the shots below in order, using the In / Out times.",
    "",
    "| # | In | Out | Images used | Kind | Action in CapCut | File edits | Narration | On-screen caption | Orange keywords | SFX |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.n} | ${r.timeIn} | ${r.timeOut} | ${mdCell(r.imagesUsed)} | ${r.kind} | ${mdCell(r.action)} | ${mdCell(r.fileEdits)} | ${mdCell(r.narration)} | ${mdCell(r.onScreenCaption)} | ${mdCell(r.orangeKeywords)} | ${mdCell(r.sfx)} |`),
    `| end | ${fmtTime(end)} | ${fmtTime(end + 2)} | | end-card | 2 s end card: "${PE_END_CARD_TEXT}" | | | | | |`,
    "",
    `Closing line (verbatim): "${PE_CTA_LINE}"`,
    "",
    `Post hashtags: ${PE_HASHTAGS.join(" ")}`,
    "",
  ];
  return out.join("\n");
}

export function renderCapcutChecklist(plan: PeEpisodePlan): string {
  return [
    `# CapCut checklist: Episode ${plan.episodeNumber}, ${plan.machine}`,
    "",
    "## Edit",
    "- [ ] Voiceover first, then shots in the order of `edit-sheet.md`",
    "- [ ] Captions one word at a time, bold white with a black outline",
    "- [ ] Keywords in orange (#FF5A1F), as listed in the sheet",
    "- [ ] Captions about 10% clear of the bottom of the frame",
    "- [ ] SFX on the cues in the sheet (whoosh, bubbling, sharp click on a snap, softer click when contacts part)",
    "- [ ] Music well under the voice, from CapCut's commercial-use library",
    "- [ ] Light film grain over the whole timeline",
    `- [ ] 2 s end card: "${PE_END_CARD_TEXT}"`,
    "- [ ] Watch once with the sound off: does it still make sense?",
    "",
    "## Export",
    "- [ ] Canvas 9:16 **and** export resolution 1080p (not 720p)",
    "- [ ] Frame rate 30 fps",
    "- [ ] Codec H.264, MP4",
    "- [ ] Bitrate Higher (15-20 Mbps)",
    "- [ ] Loudness normalisation on",
    "- [ ] Save the file, then drop it on Eve's desk (or into the `export` folder of this episode)",
    "",
    "The app checks the exported file: 1080x1920, H.264, 30 fps, 45-60 s, AAC 48 kHz stereo, -14 to -16 LUFS, true peak -1 to -4 dBFS, captions clear of the bottom.",
    "",
  ].join("\n");
}

/* ---------------- animatic ---------------- */

/**
 * A quick FFmpeg rough cut (stills + clips + voice, no captions) at 540x960 so timing can be sanity-checked before
 * opening CapCut. Free; never blocks the kit if it fails.
 */
export async function renderAnimatic(args: {
  plan: PeEpisodePlan;
  timings: PeShotTiming[];
  clips: PeClipsManifest | null;
  stills: PeStillsManifest;
  voicePath: string;
  outPath: string;
}): Promise<void> {
  const { plan, timings, clips, stills, voicePath, outPath } = args;
  const dir = path.join(path.dirname(outPath), ".animatic");
  await rm(dir, { recursive: true, force: true }).catch(() => {});
  await mkdir(dir, { recursive: true });
  const W = 540, H = 960;
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30,format=yuv420p`;
  const enc = ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-pix_fmt", "yuv420p", "-an"];
  const still = (stem: string) => stills.entries[stem]?.path;
  const segs: string[] = [];

  for (const shot of plan.shots) {
    const t = timings.find((x) => x.shot === shot.index) as PeShotTiming;
    const dur = Math.max(0.2, t.endSec - t.startSec);
    const seg = path.join(dir, `seg-${String(shot.index).padStart(2, "0")}.mp4`);
    const clip = clips?.shots[shot.index];
    const clipPath = clip?.status === "ok" ? clip.clipPath : undefined;
    const pair = () => {
      const a = still(shot.images.find((i) => i.endsWith("-start")) ?? shot.images[0]);
      const b = still(shot.images.find((i) => i.endsWith("-end")) ?? shot.images[1] ?? shot.images[0]);
      return [a, b] as const;
    };

    if (shot.kind === "vidu" && clipPath) {
      await runFfmpeg(["-y", "-i", clipPath, "-vf", `${fit},tpad=stop_mode=clone:stop_duration=${dur}`, "-t", dur.toFixed(3), ...enc, seg]);
    } else if (shot.kind === "reverse") {
      const srcShot = Number(/^shot-(\d{2})/.exec(shot.images[0])?.[1] ?? 0);
      const srcClip = clips?.shots[srcShot];
      if (srcClip?.status === "ok" && srcClip.clipPath) {
        await runFfmpeg(["-y", "-i", srcClip.clipPath, "-vf", `reverse,${fit},tpad=stop_mode=clone:stop_duration=${dur}`, "-t", dur.toFixed(3), ...enc, seg]);
      } else {
        await runFfmpeg(["-y", "-loop", "1", "-framerate", "30", "-t", dur.toFixed(3), "-i", still(shot.images[0]) as string, "-vf", fit, ...enc, seg]);
      }
    } else if (shot.kind === "hardcut" || shot.kind === "vidu") {
      const [a, b] = pair();
      await runFfmpeg([
        "-y", "-loop", "1", "-framerate", "30", "-t", (dur / 2).toFixed(3), "-i", a as string,
        "-loop", "1", "-framerate", "30", "-t", (dur / 2).toFixed(3), "-i", b as string,
        "-filter_complex", `[0:v]${fit}[a];[1:v]${fit}[b];[a][b]concat=n=2:v=1:a=0[v]`, "-map", "[v]", ...enc, seg,
      ]);
    } else {
      await runFfmpeg(["-y", "-loop", "1", "-framerate", "30", "-t", dur.toFixed(3), "-i", still(shot.images[0]) as string, "-vf", fit, ...enc, seg]);
    }
    segs.push(seg);
  }

  const list = path.join(dir, "list.txt");
  await writeFile(list, segs.map((s) => `file '${s.replace(/\\/g, "/")}'`).join("\n"));
  const joined = path.join(dir, "joined.mp4");
  await runFfmpeg(["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
  await runFfmpeg(["-y", "-i", joined, "-i", voicePath, "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-shortest", outPath]);
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}

/* ---------------- the kit ---------------- */

export interface BuildEditKitDeps {
  jobDir: string;
  outputRoot: string;
  stills: PeStillsManifest;
  clips: PeClipsManifest | null;
  voice: PeVoiceResult;
  /** render animatic.mp4 (default true) */
  animatic?: boolean;
}

export interface EditKitResult {
  episodeDir: string;
  files: string[];
  rows: PeEditRow[];
  animatic: "done" | "skipped" | "failed";
}

export async function buildEditKit(plan: PeEpisodePlan, deps: BuildEditKitDeps): Promise<EditKitResult> {
  const dirs = peMirrorDirs(deps.outputRoot, plan.episodeNumber, plan.machine);
  const episodeDir = path.dirname(dirs.images);
  await mkdir(episodeDir, { recursive: true });
  await mkdir(path.join(episodeDir, PE_VOICEOVER_FOLDER), { recursive: true });
  await mkdir(path.join(episodeDir, PE_FINAL_FOLDER), { recursive: true });

  // make sure the media folders are complete (idempotent: earlier phases already mirrored them)
  await mkdir(dirs.images, { recursive: true });
  await mkdir(dirs.clips, { recursive: true });
  for (const e of Object.values(deps.stills.entries)) await copyFile(e.path, path.join(dirs.images, `${e.stem}.png`)).catch(() => {});
  for (const c of Object.values(deps.clips?.shots ?? {})) if (c.clipPath) await copyFile(c.clipPath, path.join(dirs.clips, peClipFileName(c.shot))).catch(() => {});
  await copyFile(deps.voice.voicePath, path.join(episodeDir, PE_VOICEOVER_FOLDER, "voiceover.mp3"));
  await copyFile(path.join(path.dirname(deps.voice.voicePath), "captions.srt"), path.join(episodeDir, PE_VOICEOVER_FOLDER, "captions.srt"));

  const rows = buildEditSheetRows(plan, deps.voice.shotTimings, deps.clips);
  const endCard = rows[rows.length - 1].endSec;
  const files = {
    md: path.join(episodeDir, "edit-sheet.md"),
    csv: path.join(episodeDir, "edit-sheet.csv"),
    checklist: path.join(episodeDir, "capcut-checklist.md"),
    plan: path.join(episodeDir, "episode-plan.md"),
  };
  await writeFile(files.md, renderEditSheetMd(plan, rows, deps.voice));
  await writeFile(files.csv, renderEditSheetCsv(rows, endCard));
  await writeFile(files.checklist, renderCapcutChecklist(plan));
  await copyFile(path.join(deps.jobDir, "episode-plan.md"), files.plan).catch(() => {});

  const out: EditKitResult = { episodeDir, files: Object.values(files), rows, animatic: "skipped" };
  if (deps.animatic !== false) {
    const animaticPath = path.join(episodeDir, "animatic.mp4");
    try {
      await renderAnimatic({ plan, timings: deps.voice.shotTimings, clips: deps.clips, stills: deps.stills, voicePath: deps.voice.voicePath, outPath: animaticPath });
      out.files.push(animaticPath);
      out.animatic = "done";
    } catch {
      out.animatic = "failed";
    }
  }
  return out;
}

/** Newest .mp4 in the episode's Final Output folder (the CapCut export, or final-fixed.mp4 after the loudness fix). */
export async function findPeExport(episodeDir: string): Promise<string | null> {
  const dir = path.join(episodeDir, PE_FINAL_FOLDER);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => /\.mp4$/i.test(n) && !n.startsWith("."));
  } catch {
    return null;
  }
  let best: { f: string; t: number } | null = null;
  for (const n of names) {
    const f = path.join(dir, n);
    const t = (await stat(f)).mtimeMs;
    if (!best || t > best.t) best = { f, t };
  }
  return best?.f ?? null;
}

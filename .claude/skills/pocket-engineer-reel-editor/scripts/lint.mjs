// House-style linter: refuses an episode config that would break the Episode 2 look.
//   node lint.mjs <edit.json>          (render.mjs runs this automatically and stops on errors)
// Episode 2 (posted 2026-11-30, FINAL v5 clean) is the visual contract. Every episode must feel like it.
// The ONLY way past an ERROR is an explicit, user-requested override: add its code to "_allow": ["CODE"] in the config
// and say so in your report. Never add an override on your own.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const STYLE = {
  fps: 30,
  maxTransitions: 5,
  allowedTransitions: ["wipeleft", "fade", "dissolve"], // never fadewhite / fadeblack / flashy ones
  transitionFrames: [4, 10],
  maxCrop: 1.2, // warn above 1.1
  clipSpeed: [0.9, 1.6], // warn outside; error outside the wider band below
  clipSpeedHard: [0.8, 1.75],
  hookLine1Max: 28,
  hookLine2Max: 10,
  keywords: [6, 14],
  labelDur: [1.4, 3.0],
  labelTextMax: 14,
  endCardSec: [1.6, 2.6],
  sfxGainRange: [-14, 20],
};

export function lintConfig(cfg, totalSec) {
  const issues = [];
  const allow = new Set(cfg._allow || []);
  const add = (level, code, msg) => issues.push({ level: allow.has(code) && level === "ERROR" ? "ALLOWED" : level, code, msg });
  const FPS = STYLE.fps;

  // forbidden by decision
  if (cfg.grain) add("ERROR", "GRAIN", "film grain is off in the house style (5x bitrate, turns to mush on Facebook). Only on explicit user request.");
  if (cfg.music) add("ERROR", "MUSIC", "no background music in the house style. Only on explicit user request.");

  // shots
  const shots = cfg.shots || [];
  if (shots.length < 8 || shots.length > 14) add("WARN", "SHOT_COUNT", `${shots.length} shots; the series shape is about 10-11.`);
  if (shots.length && shots[0].start !== 0) add("ERROR", "FIRST_START", "first shot must start at 0.");
  for (let i = 1; i < shots.length; i++) if (!(shots[i].start > shots[i - 1].start)) add("ERROR", "ORDER", `shot ${shots[i].id} does not start after ${shots[i - 1].id}.`);
  if (shots[0] && shots[0].zoom !== "pushbig") add("WARN", "HOOK_ZOOM", "opening shot should use zoom \"pushbig\" (faster push-in for the hook).");
  const clipSec = cfg.clipSec || 5.125;
  shots.forEach((s, i) => {
    if (s.crop) {
      if (s.crop[0] > STYLE.maxCrop) add("ERROR", "CROP_BIG", `${s.id}: crop ${s.crop[0]}x exceeds ${STYLE.maxCrop}x (source art is only 720-768 px wide). Fix the art, not the zoom.`);
      else if (s.crop[0] > 1.1) add("WARN", "CROP_SOFT", `${s.id}: crop ${s.crop[0]}x is above the 1.1x house value; it will look softer.`);
    }
    if (s.kind === "clip") {
      const end = i + 1 < shots.length ? shots[i + 1].start : totalSec;
      const speed = clipSec / (end - s.start);
      const [lo, hi] = STYLE.clipSpeed, [hlo, hhi] = STYLE.clipSpeedHard;
      if (speed < hlo || speed > hhi) add("ERROR", "CLIP_SPEED", `${s.id}: clip plays at ${speed.toFixed(2)}x; keep ${lo}-${hi}x (hard limit ${hlo}-${hhi}x). Move a neighbouring cut.`);
      else if (speed < lo || speed > hi) add("WARN", "CLIP_SPEED_WARN", `${s.id}: clip plays at ${speed.toFixed(2)}x (house range ${lo}-${hi}x).`);
    }
  });

  // transitions
  const tr = cfg.transitions || {};
  const keys = Object.keys(tr);
  if (keys.length > STYLE.maxTransitions) add("ERROR", "TRANS_COUNT", `${keys.length} transitions; the house maximum is ${STYLE.maxTransitions}.`);
  for (const k of keys) {
    const [type, frames] = tr[k];
    if (!STYLE.allowedTransitions.includes(type)) add("ERROR", "TRANS_TYPE", `boundary ${k}: "${type}" is not allowed (use ${STYLE.allowedTransitions.join("/")}; never a white flash).`);
    if (frames < STYLE.transitionFrames[0] || frames > STYLE.transitionFrames[1]) add("ERROR", "TRANS_FRAMES", `boundary ${k}: ${frames} frames; keep ${STYLE.transitionFrames.join("-")}.`);
    const a = shots[+k], b = shots[+k + 1];
    if (!a || !b) add("ERROR", "TRANS_BOUNDARY", `boundary ${k} does not exist.`);
    else if (a.kind === "clip" && b.kind === "clip") add("WARN", "TRANS_CONTINUOUS", `boundary ${k}: ${a.id} -> ${b.id} are both clips (continuous action reads best as a hard cut).`);
  }

  // hook
  if (!cfg.hook) add("ERROR", "HOOK_MISSING", "a hook title is required (two lines over the opening shot).");
  else {
    if (cfg.hook.line1.length > STYLE.hookLine1Max) add("ERROR", "HOOK_LEN", `hook line1 is ${cfg.hook.line1.length} chars; max ${STYLE.hookLine1Max} or it clips at the screen edges.`);
    if (cfg.hook.line2.length > STYLE.hookLine2Max) add("ERROR", "HOOK_LEN", `hook line2 is ${cfg.hook.line2.length} chars; max ${STYLE.hookLine2Max} at the big size.`);
    if (!(cfg.hook.until >= 2.8 && cfg.hook.until <= 3.8)) add("WARN", "HOOK_TIME", "hook title normally runs to about 3.4 s.");
  }

  // end card
  if (!cfg.endCard) add("ERROR", "ENDCARD_MISSING", "an end card is required.");
  else {
    const len = totalSec - cfg.endCard.start;
    if (len < STYLE.endCardSec[0] || len > STYLE.endCardSec[1]) add("WARN", "ENDCARD_LEN", `end card runs ${len.toFixed(2)} s; house value is about 2 s.`);
  }

  // keywords
  const kw = (cfg.keywords || []).length;
  if (kw < STYLE.keywords[0] || kw > STYLE.keywords[1]) add("WARN", "KEYWORDS", `${kw} orange keywords; house range ${STYLE.keywords.join("-")}.`);

  // labels
  const labels = [...(cfg.labels || [])].sort((a, b) => a[1] - b[1]);
  if (!labels.length) add("WARN", "LABELS_NONE", "no part labels; name every part the narration explains.");
  labels.forEach(([t, s, d], i) => {
    if (t.length > STYLE.labelTextMax) add("ERROR", "LABEL_LEN", `label "${t}" is ${t.length} chars; max ${STYLE.labelTextMax}.`);
    if (d < STYLE.labelDur[0] || d > STYLE.labelDur[1]) add("WARN", "LABEL_DUR", `label "${t}" shows ${d}s; house range ${STYLE.labelDur.join("-")}s.`);
    if (cfg.endCard && s + d > cfg.endCard.start + 0.05) add("ERROR", "LABEL_END", `label "${t}" runs into the end card.`);
    if (i && s < labels[i - 1][1] + labels[i - 1][2]) add("ERROR", "LABEL_OVERLAP", `labels "${labels[i - 1][0]}" and "${t}" overlap (same position).`);
  });

  // flashes belong on hard cuts
  for (const t of cfg.flashes || []) {
    const idx = shots.findIndex((s) => Math.abs(s.start - t) < 0.12);
    if (idx > 0 && tr[idx - 1]) add("WARN", "FLASH_ON_BLEND", `flash at ${t}s sits on a soft transition; flashes are for hard-cut reveals.`);
  }

  // sfx
  for (const [file, t, g] of cfg.sfx || []) {
    if (!/^sfx_.*\.wav$/.test(file)) add("WARN", "SFX_FILE", `${file}: expected a file from the synthesized kit (sfx_*.wav).`);
    if (g < STYLE.sfxGainRange[0] || g > STYLE.sfxGainRange[1]) add("WARN", "SFX_GAIN", `${file}@${t}s gain ${g} dB is outside ${STYLE.sfxGainRange.join("..")}.`);
    if (t < 0 || t > totalSec) add("ERROR", "SFX_TIME", `${file} starts at ${t}s, outside the video.`);
  }
  if (!(cfg.sfx || []).length) add("WARN", "SFX_NONE", "no SFX cues; the house style has sound design on every beat.");
  return issues;
}

export function report(issues) {
  let blocking = 0;
  for (const i of issues) {
    if (i.level === "ERROR") blocking++;
    console.log(`${i.level.padEnd(7)} ${i.code.padEnd(16)} ${i.msg}`);
  }
  if (!issues.length) console.log("style lint: clean (matches the Episode 2 house style)");
  return blocking;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const wd = cfg.workDir;
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(wd, cfg.audio || "final_audio.wav")], { encoding: "utf8" });
  const totalSec = parseFloat(probe.stdout) || cfg.totalSec || 45;
  process.exit(report(lintConfig(cfg, totalSec)) ? 1 : 0);
}

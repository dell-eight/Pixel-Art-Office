// Mix voice + SFX into final_audio.wav at -15 LUFS (two-pass loudnorm), peak -1.5 dBFS.
//   node mix.mjs <edit.json> [full|voiceonly|bedonly]
// - SFX sit on their own bus that DUCKS under the voice (sidechain), so the narration always leads.
// - No music by default. If cfg.music = {file, gainDb} is set, it is added and ducked too.
// - voiceonly / bedonly render the two stems so you can measure voice-vs-bed per second (see measure.mjs).
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const STEM = process.argv[3] || "full";
process.chdir(cfg.workDir);

const total = parseFloat(
  spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", cfg.voice || "voice.mp3"], { encoding: "utf8" }).stdout,
);
const TOTAL = cfg.totalSec || total;
const sfx = cfg.sfx || []; // [file, startSec, gainDb]

const inputs = ["-i", cfg.voice || "voice.mp3"];
const P = [];
P.push("[0:a]aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=80,acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=3,equalizer=f=3500:t=q:w=1:g=2,asplit=3[vo][sc1][sc2]");
let idx = 1;
let musLabel = null;
if (cfg.music && cfg.music.file) {
  inputs.push("-i", cfg.music.file);
  P.push(`[${idx}:a]volume=${cfg.music.gainDb ?? -15}dB[mus0]`);
  P.push("[mus0][sc1]sidechaincompress=threshold=0.04:ratio=3:attack=15:release=450[musd]");
  musLabel = "[musd]";
  idx++;
} else {
  P.push("[sc1]anullsink");
}
const sl = [];
sfx.forEach(([f, t, g], i) => {
  inputs.push("-i", f);
  const ms = Math.round(t * 1000);
  P.push(`[${idx + i}:a]volume=${g}dB,adelay=${ms}|${ms}[s${i}]`);
  sl.push(`[s${i}]`);
});
if (sl.length) {
  P.push(`${sl.join("")}amix=inputs=${sl.length}:normalize=0:duration=longest[sfxraw]`);
  P.push("[sfxraw][sc2]sidechaincompress=threshold=0.015:ratio=4:attack=10:release=350[sfxd]");
} else {
  P.push("[sc2]anullsink");
}
const parts = [...P];
parts.push(`${STEM === "bedonly" ? "[vo]volume=-90dB" : "[vo]anull"}[vox]`);
const mixList = ["[vox]"];
if (musLabel) mixList.push(STEM === "voiceonly" ? (parts.push(`${musLabel}volume=-90dB[musx]`), "[musx]") : musLabel);
if (sl.length) mixList.push(STEM === "voiceonly" ? (parts.push("[sfxd]volume=-90dB[sfxx]"), "[sfxx]") : "[sfxd]");
parts.push(`${mixList.join("")}amix=inputs=${mixList.length}:normalize=0:duration=longest,apad,atrim=0:${TOTAL.toFixed(3)},alimiter=limit=0.93[mix]`);
const graph = parts.join(";");

const out = STEM === "full" ? "premix.wav" : STEM + ".wav";
const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-y", ...inputs, "-filter_complex", graph, "-map", "[mix]", "-ar", "48000", "-ac", "2", out], { encoding: "utf8" });
if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
if (STEM !== "full") { console.log("stem written:", out); process.exit(0); }

const m = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", "premix.wav", "-af", "loudnorm=I=-15:TP=-1.5:LRA=9:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
const j = JSON.parse(m.stderr.slice(m.stderr.lastIndexOf("{"), m.stderr.lastIndexOf("}") + 1));
const ln = `loudnorm=I=-15:TP=-1.5:LRA=9:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", "premix.wav", "-af", ln, "-ar", "48000", "-ac", "2", "final_audio.wav"], { stdio: "inherit" });
const v = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", "final_audio.wav", "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
console.log("final_audio.wav", v.stderr.split("\n").filter((l) => /I:|Peak:/.test(l)).slice(-2).map((s) => s.trim()).join(" | "));

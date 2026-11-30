// Check an exported reel against the series spec and build a contact sheet for a visual review.
//   node verify.mjs <file.mp4> [sheet.png]
import { spawnSync } from "node:child_process";

const file = process.argv[2];
const sheet = process.argv[3] || "sheet.png";
const probe = JSON.parse(
  spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,bit_rate,sample_rate,channels:format=duration,bit_rate", "-of", "json", file], { encoding: "utf8" }).stdout,
);
const v = probe.streams.find((s) => s.codec_type === "video");
const a = probe.streams.find((s) => s.codec_type === "audio");
const loud = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 28 }).stderr;
const lines = loud.split("\n");
const num = (re) => { const l = lines.filter((x) => re.test(x)).slice(-1)[0]; const m = l && l.match(/(-?\d+\.?\d*)/); return m ? parseFloat(m[1]) : NaN; };
const lufs = num(/^\s*I:/), peak = num(/^\s*Peak:/);
const mbps = parseFloat(v.bit_rate) / 1e6;
const dur = parseFloat(probe.format.duration);

const checks = [
  ["size 1080x1920", v.width === 1080 && v.height === 1920, `${v.width}x${v.height}`],
  ["H.264", v.codec_name === "h264", v.codec_name],
  ["30 fps constant", v.r_frame_rate === "30/1", v.r_frame_rate],
  ["audio AAC 48 kHz stereo", a && a.codec_name === "aac" && a.sample_rate === "48000" && a.channels === 2, a ? `${a.codec_name} ${a.sample_rate} ${a.channels}ch` : "none"],
  ["audio >= 128 kbps", a && parseFloat(a.bit_rate) >= 128000, a ? `${Math.round(a.bit_rate / 1000)} kbps` : "none"],
  ["loudness -14..-16 LUFS", lufs >= -16 && lufs <= -14, `${lufs} LUFS`],
  ["true peak <= -1 dBFS", peak <= -1, `${peak} dBFS`],
  ["video bitrate >= 12 Mbps", mbps >= 12, `${mbps.toFixed(1)} Mbps`],
  ["runtime 40-60 s", dur >= 40 && dur <= 60, `${dur.toFixed(1)} s`],
];
let bad = 0;
for (const [name, ok, got] of checks) { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (${got})`); }
spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-vf", "fps=1/1.5,scale=216:-1,tile=11x3", "-frames:v", "1", sheet]);
console.log(`contact sheet: ${sheet} (view it: look for captions over the subject, clipped text, blank frames, harsh fades)`);
process.exit(bad ? 1 : 0);

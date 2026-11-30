// Voice-vs-bed balance, second by second. Run mix.mjs with `voiceonly` and `bedonly` first.
//   node mix.mjs <edit.json> voiceonly && node mix.mjs <edit.json> bedonly && node measure.mjs <edit.json>
// Rule of thumb: while the voice is speaking, SFX should sit >= 10 dB under it. Rows flagged "crowded"
// are where an effect fights the narration: lower that effect's gain in cfg.sfx and re-mix.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
process.chdir(cfg.workDir);

const momentary = (file) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 28 });
  const o = {};
  for (const l of r.stderr.split("\n")) {
    const m = l.match(/t:\s*([\d.]+)\s+TARGET:.*M:\s*(-?[\d.]+|-inf)/);
    if (m) o[Math.round(parseFloat(m[1]))] = m[2] === "-inf" ? -70 : parseFloat(m[2]);
  }
  return o;
};
const v = momentary("voiceonly.wav"), b = momentary("bedonly.wav");
const crowded = [];
for (let s = 0; s < 400; s++) {
  if (v[s] === undefined) break;
  const gap = v[s] - b[s];
  const flag = v[s] > -30 && gap < 8;
  if (flag) crowded.push(s);
  console.log(`${String(s).padStart(3)}s voice ${v[s].toFixed(0).padStart(4)} bed ${b[s].toFixed(0).padStart(4)} gap ${gap.toFixed(0).padStart(3)} dB${flag ? "  <-- crowded" : ""}`);
}
console.log("crowded seconds:", crowded.join(",") || "none");

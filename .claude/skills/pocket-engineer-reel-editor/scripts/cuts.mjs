// Print every spoken word with its absolute time, one narration phrase per line, so cut points, label
// times and SFX cues can be read straight off the voice.
//   node cuts.mjs <workDir>
// House rule: a shot cut = the first word of its narration line minus 0.15 s (the picture leads the voice).
import fs from "node:fs";
import path from "node:path";

const caps = JSON.parse(fs.readFileSync(path.join(process.argv[2], "caps.json"), "utf8"));
for (const s of caps) {
  const w = s.words;
  const row = [];
  for (let i = 0; i < w.text.length; i++) {
    const t = w.text[i].trim();
    if (t) row.push(`${t}@${(s.start + w.start_time[i] / 1000).toFixed(2)}`);
  }
  console.log(row.join(" "));
}

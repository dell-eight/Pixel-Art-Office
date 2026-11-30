// Read word-level timings from CapCut's AUTO CAPTIONS (Captions > Auto captions > Generate) in a draft
// and write caps.json for render.mjs.
//   node caps.mjs "<CapCut draft name>" <workDir>
// Generate the auto captions in a draft that has ONLY the voiceover/picture (no manual text layers),
// let CapCut autosave (~10 s), then run this. CapCut must not be mid-write; closing it first is safest.
import fs from "node:fs";
import path from "node:path";

const [name, workDir] = process.argv.slice(2);
const root = path.join(process.env.LOCALAPPDATA, "CapCut", "User Data", "Projects", "com.lveditor.draft", name);
// CapCut keeps its live copy in Timelines/<id>/draft_content.json; the root file can be stale.
let file = path.join(root, "draft_content.json");
const tl = path.join(root, "Timelines");
if (fs.existsSync(tl)) {
  for (const d of fs.readdirSync(tl)) {
    const p = path.join(tl, d, "draft_content.json");
    if (fs.existsSync(p) && fs.statSync(p).mtimeMs >= fs.statSync(file).mtimeMs) file = p;
  }
}
const c = JSON.parse(fs.readFileSync(file, "utf8"));
const texts = new Map(c.materials.texts.map((m) => [m.id, m]));
// Auto captions land on their own text track. If the draft also holds manual text, take the track with the
// most word-timed caption segments (the auto-caption track) and ignore the rest.
let out = [];
for (const tr of c.tracks) {
  if (tr.type !== "text") continue;
  const segs = [];
  for (const s of tr.segments) {
    const m = texts.get(s.material_id);
    if (!m || m.type !== "subtitle" || !m.words || !m.words.text || !m.words.text.length) continue;
    let text = "";
    try { text = JSON.parse(m.content).text; } catch { text = String(m.content); }
    segs.push({ start: s.target_timerange.start / 1e6, dur: s.target_timerange.duration / 1e6, text, words: m.words });
  }
  if (segs.length > out.length) out = segs;
}
out.sort((a, b) => a.start - b.start);
if (!out.length) throw new Error("no auto-caption segments found in " + file);
fs.writeFileSync(path.join(workDir, "caps.json"), JSON.stringify(out, null, 1));
console.log(out.length, "caption segments ->", path.join(workDir, "caps.json"), "(from", file + ")");
const first = out[0].words;
console.log("word timing sample:", first.text.slice(0, 4).join("|"), first.start_time.slice(0, 4).join(","));

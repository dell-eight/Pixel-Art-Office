// Repair the voiceover entry of a CapCut draft that was built with the capcut MCP.
// Symptom it fixes: the draft opens in CapCut with the pictures but NO audio waveform on the timeline.
// Cause: capcut_add_audio writes material type "audio" (CapCut wants "extract_music") with a thin set of helper
// materials, and CapCut then rewrites the entry as type "none". Also CapCut loads Timelines/<id>/draft_content.json,
// NOT the root file, so BOTH must be patched, with CapCut fully closed.
//   node fix-draft-audio.mjs "<draft name>" "<ASCII path to mp3>" "<known-good draft with working audio, e.g. 1128>"
// Used successfully on Episode 2. Quit CapCut first (Menu > Quit); a minimised window still holds the draft.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [name, mp3, templateName] = process.argv.slice(2);
const D = path.join(process.env.LOCALAPPDATA, "CapCut", "User Data", "Projects", "com.lveditor.draft");
const uid = () => crypto.randomUUID().toUpperCase();
const clone = (x) => JSON.parse(JSON.stringify(x));
const dur = Math.round(
  parseFloat(
    (await import("node:child_process")).spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], { encoding: "utf8" }).stdout,
  ) * 1e6,
);

const base = JSON.parse(fs.readFileSync(path.join(D, templateName, "draft_content.json"), "utf8"));
const bSeg = base.tracks.find((t) => t.type === "audio").segments[0];
const bMat = base.materials.audios.find((m) => m.id === bSeg.material_id);
const find = (c, id) => {
  for (const k of Object.keys(c.materials)) {
    if (Array.isArray(c.materials[k])) {
      const m = c.materials[k].find((x) => x && x.id === id);
      if (m) return [k, m];
    }
  }
  return [null, null];
};

function patch(file) {
  fs.copyFileSync(file, file + ".beforefix");
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  const tr = c.tracks.find((t) => t.type === "audio");
  const seg = tr.segments[0];
  const idx = c.materials.audios.findIndex((m) => m.id === seg.material_id);
  const mat = clone(bMat);
  mat.id = seg.material_id;
  mat.path = mp3.replace(/\\/g, "/");
  mat.name = path.basename(mp3);
  mat.duration = dur;
  mat.unique_id = crypto.randomBytes(16).toString("hex");
  mat.local_material_id = "";
  mat.music_id = "";
  c.materials.audios[idx] = mat;
  for (const id of seg.extra_material_refs || []) {
    const [k] = find(c, id);
    if (k) c.materials[k] = c.materials[k].filter((m) => m.id !== id);
  }
  const refs = [];
  for (const id of bSeg.extra_material_refs || []) {
    const [k, m] = find(base, id);
    if (!m) continue;
    const cm = clone(m);
    cm.id = uid();
    (c.materials[k] = c.materials[k] || []).push(cm);
    refs.push(cm.id);
  }
  seg.extra_material_refs = refs;
  seg.target_timerange = { start: 0, duration: dur };
  seg.source_timerange = { start: 0, duration: dur };
  seg.track_render_index = bSeg.track_render_index;
  c.duration = Math.max(c.duration, dur);
  fs.writeFileSync(file + ".tmp", JSON.stringify(c));
  fs.renameSync(file + ".tmp", file);
  console.log("patched", file);
}

const root = path.join(D, name);
if (fs.existsSync(path.join(root, ".locked"))) throw new Error("draft is locked: quit CapCut completely first");
patch(path.join(root, "draft_content.json"));
const tl = path.join(root, "Timelines");
if (fs.existsSync(tl)) for (const d of fs.readdirSync(tl)) {
  const p = path.join(tl, d, "draft_content.json");
  if (fs.existsSync(p)) patch(p);
}

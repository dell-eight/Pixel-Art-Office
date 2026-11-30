// Render the reel: speed-fitted clips, push-ins on stills, soft transitions at story beats, word-by-word
// captions (CapCut auto-caption timings), part labels, hook title, end card, progress bar. 1080x1920 30 fps.
//   node render.mjs <edit.json> [full|test]      (test = first 12 s, no audio-dependent checks, fast)
// Everything that varies per episode lives in the config (see references/episode-config.md).
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { lintConfig, report } from "./lint.mjs";

const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const mode = process.argv[3] || "full";
process.chdir(cfg.workDir);

// The look is FIXED to Episode 2 (the posted reference). These values are not config options:
// changing any of them changes the series look and needs the user's explicit request.
const LOOK = {
  fps: 30,
  captionY: 1600, // under the subject, still >= 10% clear of the bottom edge
  captionSize: 112,
  hookLine1Size: 52,
  hookLine2Size: 150,
  labelSize: 64,
  labelY: 250,
  progressBarY: 118,
};
const FPS = LOOK.fps;
const audio = cfg.audio || "final_audio.wav";
const totalSec = parseFloat(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audio], { encoding: "utf8" }).stdout);
const TOTAL_F = Math.round(totalSec * FPS);

// Style gate: refuse a config that breaks the house style (see scripts/lint.mjs).
if (report(lintConfig(cfg, totalSec)) > 0) {
  console.error("\nStyle lint failed: fix the config (do not override unless the user asked; see lint.mjs).");
  process.exit(2);
}
const f = (s) => Math.round(s * FPS);
const CLIP_SEC = cfg.clipSec || 5.125;

// ---------- shots ----------
const plan = cfg.shots.map((s) => ({ ...s }));
plan.forEach((p, i) => {
  p.fa = f(p.start);
  p.fb = i + 1 < plan.length ? f(plan[i + 1].start) : TOTAL_F;
  p.nf = p.fb - p.fa;
});
// transitions: key = boundary index (between shot i and i+1) -> [ffmpeg xfade name, frames]. Centred on the cut.
const TR = cfg.transitions || {};
plan.forEach((p, i) => {
  const out = TR[i], inn = TR[i - 1];
  p.tail = out ? Math.ceil(out[1] / 2) : 0;
  p.head = inn ? Math.floor(inn[1] / 2) : 0;
  p.len = p.head + p.nf + p.tail;
});

// punch-in crop (zoom, cx, cy as 0..1); clamped so the window never leaves the frame
const cropF = (p) => {
  if (!p.crop) return "";
  const [z, cxIn, cyIn] = p.crop;
  const lo = 0.5 / z, hi = 1 - 0.5 / z;
  const cx = Math.min(hi, Math.max(lo, cxIn)), cy = Math.min(hi, Math.max(lo, cyIn));
  return `crop=iw/${z}:ih/${z}:${cx}*iw-iw/(2*${z}):${cy}*ih-ih/(2*${z}),`;
};

const inputs = [];
const chains = [];
plan.forEach((p, i) => {
  if (p.kind === "still") {
    inputs.push("-loop", "1", "-framerate", String(FPS), "-t", (p.len / FPS + 0.2).toFixed(3), "-i", p.src);
    const NF = p.len;
    const centre = { x: "iw/2-(iw/zoom/2)", y: "ih/2-(ih/zoom/2)" };
    const z = {
      push: { z: `1+0.085*on/${NF}`, ...centre },
      pushbig: { z: `1+0.16*on/${NF}`, ...centre },
      pan: { z: `1.06+0.03*on/${NF}`, x: centre.x, y: `(ih-ih/zoom)*(0.2+0.55*on/${NF})` },
      punch: { z: `1.04+0.05*on/${NF}`, ...centre },
      pull: { z: `1.09-0.09*on/${NF}`, ...centre },
    }[p.zoom || "push"];
    chains.push(
      `[${i}:v]${p.flip ? "hflip," : ""}${cropF(p)}scale=2160:3840:flags=lanczos:force_original_aspect_ratio=increase,crop=2160:3840,` +
        `zoompan=z='${z.z}':x='${z.x}':y='${z.y}':d=1:s=1080x1920:fps=${FPS},setsar=1,format=yuv420p,` +
        `trim=end_frame=${NF},setpts=PTS-STARTPTS[v${i}]`,
    );
  } else {
    inputs.push("-i", p.src);
    const speed = CLIP_SEC / (p.nf / FPS); // fit the clip to its narration line
    p.speed = speed;
    chains.push(
      `[${i}:v]trim=start=0:end=${CLIP_SEC},setpts=(PTS-STARTPTS)/${speed.toFixed(5)},fps=${FPS},` +
        `${cropF(p)}scale=1080:1920:flags=lanczos:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,format=yuv420p,` +
        `trim=end_frame=${p.nf},setpts=PTS-STARTPTS,tpad=start=${p.head}:stop=${p.tail}:start_mode=clone:stop_mode=clone[v${i}]`,
    );
  }
});
const audioIdx = plan.length;
inputs.push("-i", audio);

// ---------- captions: one word at a time ----------
const caps = JSON.parse(fs.readFileSync("caps.json", "utf8"));
const words = [];
for (const s of caps) {
  const w = s.words;
  for (let i = 0; i < w.text.length; i++) {
    const t = w.text[i].trim();
    if (!t) continue;
    words.push({ text: t.replace(/[^A-Za-z0-9']/g, "").toUpperCase(), s: s.start + w.start_time[i] / 1000, e: s.start + w.end_time[i] / 1000 });
  }
}
words.sort((a, b) => a.s - b.s);
const KEY = new Set((cfg.keywords || []).map((k) => k.toUpperCase()));
const END = cfg.endCard ? cfg.endCard.start : totalSec + 1;
const CAP_Y = LOOK.captionY;
const draws = [];
words.forEach((w, i) => {
  const next = words[i + 1];
  const s = w.s;
  let e = next ? Math.min(next.s, w.s + 1.1) : w.e + 0.1;
  if (s >= END) return;
  e = Math.min(e, END);
  fs.writeFileSync(`w${i}.txt`, w.text);
  const col = KEY.has(w.text) ? "0xFF5A1F" : "white";
  draws.push(
    `drawtext=fontfile=font.ttf:textfile=w${i}.txt:fontsize='${LOOK.captionSize}*(1+0.22*max(0,1-(t-${s.toFixed(3)})/0.10))':fontcolor=${col}:` +
      `borderw=10:bordercolor=black:shadowcolor=black@0.55:shadowx=0:shadowy=7:x=(w-text_w)/2:y=${CAP_Y}-text_h/2:enable='between(t,${s.toFixed(3)},${e.toFixed(3)})'`,
  );
});

// part labels: orange pill in the top safe area, slides in
(cfg.labels || []).forEach(([t, s, d], i) => {
  fs.writeFileSync(`l${i}.txt`, t.toUpperCase());
  draws.push(
    `drawtext=fontfile=font.ttf:textfile=l${i}.txt:fontsize=${LOOK.labelSize}:fontcolor=white:box=1:boxcolor=0xFF5A1F:boxborderw=26:` +
      `x=(w-text_w)/2:y='${LOOK.labelY}-34*max(0,1-(t-${s})/0.16)':enable='between(t,${s},${(s + d).toFixed(2)})'`,
  );
});

// hook title over the opening shot
if (cfg.hook) {
  const until = cfg.hook.until ?? 3.4;
  fs.writeFileSync("h1.txt", cfg.hook.line1.toUpperCase());
  fs.writeFileSync("h2.txt", cfg.hook.line2.toUpperCase());
  draws.push(
    `drawtext=fontfile=font.ttf:textfile=h1.txt:fontsize='${LOOK.hookLine1Size}*(1+0.08*max(0,1-(t-0.10)/0.12))':fontcolor=white:borderw=8:bordercolor=black:shadowcolor=black@0.5:shadowy=6:x=(w-text_w)/2:y=215:enable='between(t,0.10,${until})'`,
    `drawtext=fontfile=font.ttf:textfile=h2.txt:fontsize='${LOOK.hookLine2Size}*(1+0.2*max(0,1-(t-0.30)/0.14))':fontcolor=0xFF5A1F:borderw=10:bordercolor=black:shadowcolor=black@0.5:shadowy=8:x=(w-text_w)/2:y=315:enable='between(t,0.30,${until})'`,
  );
}

// end card
if (cfg.endCard) {
  const e = cfg.endCard;
  fs.writeFileSync("e1.txt", e.line1 || "FOLLOW");
  fs.writeFileSync("e2.txt", (e.pill || "POCKET ENGINEER").toUpperCase());
  fs.writeFileSync("e3.txt", e.line3 || "for more machines, sliced open");
  const en = `enable='gte(t,${e.start})'`;
  draws.push(
    `drawbox=x=0:y=0:w=iw:h=ih:color=black@0.6:t=fill:${en}`,
    `drawtext=fontfile=font.ttf:textfile=e1.txt:fontsize=170:fontcolor=white:borderw=8:bordercolor=black:x=(w-text_w)/2:y=720:${en}`,
    `drawtext=fontfile=font.ttf:textfile=e2.txt:fontsize=76:fontcolor=white:box=1:boxcolor=0xFF5A1F:boxborderw=28:x=(w-text_w)/2:y=940:${en}`,
    `drawtext=fontfile=font.ttf:textfile=e3.txt:fontsize=50:fontcolor=white:borderw=6:bordercolor=black:x=(w-text_w)/2:y=1090:${en}`,
  );
}

// brightness flashes on hard-cut reveals (e.g. an air break)
const flash = (cfg.flashes || []).map((t) => `0.20*gte(t,${t})*max(0,1-(t-${t})/0.17)`).join("+") || "0";

// ---------- assemble: concat for hard cuts, xfade for soft transitions ----------
const links = [];
let acc = "[v0]";
let accLen = plan[0].len;
for (let i = 1; i < plan.length; i++) {
  const t = TR[i - 1];
  const out = `[x${i}]`;
  if (t) {
    links.push(`${acc}[v${i}]xfade=transition=${t[0]}:duration=${(t[1] / FPS).toFixed(4)}:offset=${((accLen - t[1]) / FPS).toFixed(4)}${out}`);
    accLen += plan[i].len - t[1];
  } else {
    links.push(`${acc}[v${i}]concat=n=2:v=1:a=0,settb=expr=1/${FPS},setpts=N/(${FPS}*TB)${out}`);
    accLen += plan[i].len;
  }
  acc = out;
}
if (accLen !== TOTAL_F) console.warn(`WARNING: chain length ${accLen} frames != audio ${TOTAL_F}; check transition frame counts`);

const grain = cfg.grain ? "noise=c0s=9:c0f=t+u:c1s=3:c1f=t+u:c2s=3:c2f=t+u," : "";
const post =
  `${links.join(";\n")};\n` +
  `${acc}setpts=PTS-STARTPTS,` +
  `eq=contrast=1.06:saturation=1.12:gamma=0.98:brightness='${flash}':eval=frame,` +
  `unsharp=5:5:0.9:5:5:0,vignette=a=0.5,${grain}` +
  `${draws.join(",")},format=yuv420p[pre];\n` +
  `color=c=0xFF5A1F:s=1080x10:r=${FPS},format=yuv420p[bar];\n` + // thin progress bar, slides in over the runtime
  `[pre][bar]overlay=x='-w+w*t/${totalSec.toFixed(3)}':y=${LOOK.progressBarY}:eval=frame:shortest=1${cfg.endCard ? `:enable='lt(t,${cfg.endCard.start})'` : ""}[vout]`;

fs.writeFileSync("graph.txt", [...chains, post].join(";\n"));

const common = ["-hide_banner", "-nostats", "-y", ...inputs, "-/filter_complex", "graph.txt", "-map", "[vout]", "-map", `${audioIdx}:a`];
const out = cfg.output || "final.mp4";
const args =
  mode === "test"
    ? [...common, "-t", "12", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "192k", "test.mp4"]
    : [
        ...common, "-r", String(FPS), "-fps_mode", "cfr", "-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-b:v", "17M", "-maxrate", "20M", "-bufsize", "34M", "-g", "60", "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", (TOTAL_F / FPS).toFixed(3), out,
      ];
console.log("shots:", plan.map((p) => `${p.id}:${p.fa}-${p.fb}${p.speed ? "@" + p.speed.toFixed(2) + "x" : ""}`).join(" "));
const r = spawnSync("ffmpeg", args, { encoding: "utf8", maxBuffer: 1 << 28 });
console.log(r.status === 0 ? `OK -> ${mode === "test" ? "test.mp4" : out}` : "FAIL\n" + r.stderr.split("\n").slice(-60).join("\n"));
process.exit(r.status === 0 ? 0 : 1);

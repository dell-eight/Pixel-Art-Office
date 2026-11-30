// Stage the episode's assets into an ASCII-only work folder (em-dash folder names and spaces break
// ffmpeg filter graphs and CapCut audio imports).
//   node prep.mjs <edit.json>
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
fs.mkdirSync(cfg.workDir, { recursive: true });

for (const [dest, src] of Object.entries(cfg.assets || {})) {
  if (!fs.existsSync(src)) throw new Error(`missing asset: ${src}`);
  fs.copyFileSync(src, path.join(cfg.workDir, dest));
  console.log("copied", dest);
}

// Caption font: Montserrat ExtraBold, the face CapCut's own caption template uses.
let font = cfg.font;
if (!font) {
  const root = path.join(process.env.LOCALAPPDATA || "", "CapCut", "User Data", "Cache", "effect");
  try {
    font = execSync(`dir /s /b "${root}\\Montserrat-ExtraBold.ttf"`, { encoding: "utf8", shell: "cmd.exe" }).split(/\r?\n/)[0];
  } catch {}
}
if (!font || !fs.existsSync(font)) throw new Error("Montserrat-ExtraBold.ttf not found; set `font` in the config");
fs.copyFileSync(font, path.join(cfg.workDir, "font.ttf"));
console.log("font ok; work folder ready:", cfg.workDir);

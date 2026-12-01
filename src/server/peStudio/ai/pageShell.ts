import vm from "node:vm";

/**
 * The shared shell of every film page the Animator desk makes. The model writes only the machine (what is drawn and how it
 * moves); the shell owns everything the series style fixes: loading the script and the voice timings, the slice-open
 * wipe, the progress bar, the hook, the label pills, the one-word captions and the end card. That keeps every film in the
 * house style, and it removes the most common way a model-written page breaks: a wrong guess at the timing API.
 *
 * The shell code below is the overlay and helper code of the finished films (the hydraulic jack and ratchet pages),
 * unchanged apart from being gathered in one place.
 */

/** Names the shell defines. The machine code must not declare them again. */
export const SHELL_NAMES = [
  "W", "H", "ORANGE", "NEUTRAL", "INK", "BODY", "WATER", "g", "SCRIPT", "WORDS", "TM", "KEY", "S", "TW", "CUT0", "CUT1",
  "clamp", "lerp", "seg", "ss", "hexa", "mix", "word", "round", "win", "outlined", "fit", "ground", "boot", "render",
] as const;

/** What the machine code may use, and must provide. Shown to the model verbatim. */
export const SHELL_API_DOC = `# The shell your machine code runs in (do not redefine any of these names)
Constants: W = 1080, H = 1920, ORANGE = '#FF5A1F' (the ONE accent), NEUTRAL = '#98A2AA', INK = '#1E252B', BODY = '#CFC8BB', WATER = '#96CDDA'.
g is the 2D canvas context. The shell sets the camera transform before it calls you; draw in the 1080x1920 "world" and never call g.setTransform, never draw text (the shell draws every word on screen) and never fill the whole canvas.
Timing, ready before setup() runs:
  SCRIPT (script.json), WORDS = [{text, s, e, line}] (every spoken word, upper case, with start/end seconds), S = start second of each narration line (S[0] = 0), TM.endStart = second the end card starts, TM.T = film length, TW[line] = second the label pill of that line appears, CUT0 / CUT1 = the slice-open wipe window (the cutaway is revealed left to right between them).
  word(line, 'TEXT') -> the start second of that spoken word on that line (it throws if the word is not spoken on that line).
Helpers: clamp(x,a,b), lerp(a,b,t), seg(t,a,b) (0..1 between a and b), ss(x) (smoothstep), mix('#hex','#hex',k) -> 'rgb(...)' colour blend, round(x,y,w,h,r) (starts a rounded-rect path; then g.fill()), win(t, a, b, fadeIn=.18, fadeOut=.3) -> 0..1 that rises at a, falls before b (use it as a highlight level: mix(NEUTRAL, ORANGE, level)).
You MUST define these top-level functions (function declarations):
  function closed(t)   draws the OUTSIDE of the machine at second t (what the viewer sees before it is sliced open).
  function cutaway(t)  draws the SLICED-OPEN inside at second t: the mechanism, one explained part orange at a time, moving to show cause and effect.
  function cam(t)      returns [centreX, centreY, scale] for the camera (for example [540, 900, 1.15]); change it only to push in on the part being explained.
You MAY define:
  function setup()     runs once after the timing is loaded: compute your own moments here, for example PUMP0 = word(2,'PUMP').
  function breakAt()   returns the second of the break moment (a hard cut with a small brightness pop), or null.
Everything you draw must be a pure function of t (no Math.random, no clocks, no state kept between frames). Derive every moment from S[...], word(...), TW[...] and TM.endStart, never from fixed seconds: the real voice timings replace the estimates the page is drawn with.`;

export const SHELL_HEAD = (title: string): string => `<!doctype html>
<html><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, "")} - Pocket Engineer reel</title>
<style>
@font-face{font-family:"Mont";src:url("fonts/Montserrat-ExtraBold.ttf");font-weight:800}
html,body{margin:0;background:#000;overflow:hidden}canvas{display:block}
</style></head><body>
<canvas id="c" width="1080" height="1920"></canvas>
<script src="timing.js"></script>
<script>
// ---- shell (shared by every film): helpers, timing, overlays ----
const W = 1080, H = 1920, ORANGE = '#FF5A1F', NEUTRAL = '#98A2AA', INK = '#1E252B', BODY = '#CFC8BB', WATER = '#96CDDA';
const g = document.getElementById('c').getContext('2d');
let SCRIPT, WORDS, TM, KEY, S, TW = {}, CUT0, CUT1;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const ss = x => x * x * (3 - 2 * x);
const hexa = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => { const A = hexa(a), B = hexa(b); return \`rgb(\${A.map((v, i) => Math.round(lerp(v, B[i], k))).join(',')})\`; };
const word = (line, txt) => { const w = WORDS.find(x => x.line === line && x.text === String(txt).toUpperCase()); if (!w) throw new Error('the word ' + txt + ' is not spoken on line ' + line); return w.s; };
function round(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
const win = (t, a, b, fi = .18, fo = .3) => ss(seg(t, a, a + fi)) * (1 - ss(seg(t, b - fo, b)));
function ground() {
  const gr = g.createRadialGradient(W / 2, 900, 120, W / 2, 900, 1250);
  gr.addColorStop(0, '#46525D'); gr.addColorStop(1, '#222A31'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
}
function outlined(txt, x, y, size, fill, ow, base = 'middle') {
  g.save(); g.font = \`800 \${size}px Mont\`; g.textAlign = 'center'; g.textBaseline = base; g.lineJoin = 'round'; g.lineWidth = ow * 2; g.strokeStyle = '#000';
  g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowOffsetY = 7; g.strokeText(txt, x, y); g.shadowColor = 'transparent'; g.fillStyle = fill; g.fillText(txt, x, y); g.restore();
}
const fit = (txt, size, maxW) => { g.font = \`800 \${size}px Mont\`; const w = g.measureText(txt).width; return w > maxW ? size * maxW / w : size; };
async function boot() {
  SCRIPT = await (await fetch('script.json')).json();
  WORDS = (await (await fetch('voice/words.json')).json()).words; KEY = new Set(SCRIPT.keywords);
  TM = TIMING.compute(SCRIPT, WORDS, 2.3); S = TM.S;
  for (const [i, w] of Object.entries(SCRIPT.labelAt)) TW[i] = word(+i, w);
  CUT0 = S[1] + 0.35; CUT1 = CUT0 + 0.5;
  window.DUR = +TM.T.toFixed(2); window.EV = [];
  if (typeof setup === 'function') setup();
  await document.fonts.load('800 40px Mont'); window.READY = true;
}
// ---- machine (written by the Animator desk) ----
`;

export const SHELL_TAIL = `
// ---- shell: the frame ----
window.render = (t) => {
  t = clamp(t, 0, TM.T - 1e-3);
  ground();
  const open = ss(seg(t, CUT0, CUT1));
  const [fx, fy, fs] = cam(t);
  const camT = () => { g.translate(540, 960); g.scale(fs, fs); g.translate(-fx, -fy); };
  g.save(); camT(); closed(t); g.restore();
  if (open > .001) {
    g.save(); g.beginPath(); g.rect(0, 0, open * W, H); g.clip(); ground(); camT(); cutaway(t); g.restore();
    if (open < .999) { g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(open * W - 3, 480, 6, 1000); }
  }
  const bk = typeof breakAt === 'function' ? breakAt() : null;
  const pop = bk == null ? 0 : Math.max(0, 1 - Math.abs(t - bk) / .08) * .10; if (pop > 0) { g.fillStyle = \`rgba(255,255,255,\${pop})\`; g.fillRect(0, 0, W, H); }
  g.fillStyle = ORANGE; g.fillRect(0, 118, W * clamp(t / TM.endStart, 0, 1), 6);
  if (t >= .1 && t < 3.4) {
    const h1 = SCRIPT.hook.line1.toUpperCase(), h2 = SCRIPT.hook.line2.toUpperCase();
    outlined(h1, W / 2, 215, fit(h1, 52, 960) * (1 + .08 * Math.max(0, 1 - (t - .1) / .12)), '#fff', 8, 'top');
    if (t >= .3) outlined(h2, W / 2, 315, fit(h2, 150, 960) * (1 + .2 * Math.max(0, 1 - (t - .3) / .14)), ORANGE, 10, 'top');
  }
  for (const [i, txt] of Object.entries(SCRIPT.labels)) {
    if (window.NO_LABELS) break; // the thumbnail tool turns the pills off: they are shapes, not text
    const s = TW[i] - .05, d = 2.3; if (t < s || t >= s + d) continue;
    g.save(); g.font = '800 64px Mont'; const w = g.measureText(txt).width, y = 250 - 34 * Math.max(0, 1 - (t - s) / .16);
    g.fillStyle = ORANGE; round(W / 2 - w / 2 - 26, y - 32, w + 52, 100, 4); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#fff'; g.fillText(txt, W / 2, y - 6); g.restore();
  }
  if (t < TM.endStart) for (let i = 0; i < WORDS.length; i++) {
    const w = WORDS[i], nx = WORDS[i + 1], e = Math.min(nx ? nx.s : w.e + .1, w.s + 1.1);
    if (t >= w.s && t < e) { outlined(w.text, W / 2, 1600, 112 * (1 + .22 * Math.max(0, 1 - (t - w.s) / .10)), KEY.has(w.text) ? ORANGE : '#fff', 10); break; }
  }
  const E = TM.endStart;
  if (t >= E) {
    const a = ss(seg(t, E, E + .35)); g.fillStyle = \`rgba(14,18,22,\${.78 * a})\`; g.fillRect(0, 0, W, H); g.globalAlpha = a;
    outlined('FOLLOW', W / 2, 720, 170, '#fff', 8, 'top');
    g.font = '800 76px Mont'; const tw = g.measureText('POCKET ENGINEER').width; g.fillStyle = ORANGE; round(W / 2 - tw / 2 - 28, 940 - 28, tw + 56, 132, 3); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#fff'; g.fillText('POCKET ENGINEER', W / 2, 940);
    g.font = '800 42px Mont'; g.fillText('for more machines, sliced open', W / 2, 1090); g.globalAlpha = 1;
  }
};
boot();
</script></body></html>
`;

export function composePage(machineJs: string, title: string): string {
  return SHELL_HEAD(title) + machineJs.trim() + "\n" + SHELL_TAIL;
}

export interface MachineLint {
  errors: string[];
}

/** Checks on the model's part: the three required functions, no redeclared shell names, nothing forbidden, valid syntax. */
export function lintMachine(js: string): MachineLint {
  const errors: string[] = [];
  const has = (name: string) => new RegExp(`(^|\\n)\\s*(?:async\\s+)?function\\s+${name}\\s*\\(`).test(js);
  for (const f of ["closed", "cutaway", "cam"]) if (!has(f)) errors.push(`Define function ${f}(t) (a top-level function declaration).`);
  if (js.length < 1000) errors.push("The machine code is too short to be a drawing of a mechanism: draw the outside, the inside and the moving parts.");
  if (js.length > 60_000) errors.push("The machine code is too long to review: simplify the drawing.");
  for (const n of SHELL_NAMES) {
    if (new RegExp(`(^|\\n)\\s*(?:async\\s+)?function\\s+${n}\\s*\\(`).test(js) || new RegExp(`(^|\\n)\\s*(?:const|let|var)\\s+${n}\\b`).test(js)) {
      errors.push(`Do not declare ${n}: the shell already defines it (use it, or pick another name).`);
    }
  }
  if (/\b(?:g\.setTransform|g\.resetTransform)\b/.test(js)) errors.push("Never reset the transform: the shell sets the camera.");
  if (/\bg\.(?:fillText|strokeText)\b/.test(js) || /\boutlined\s*\(/.test(js)) errors.push("Do not draw text in the machine code: the shell draws the hook, labels, captions and end card.");
  if (/\bTM\.(?:wordsByLine|wordsByIndex|words|lines|shots)\b/.test(js)) errors.push("TM only has S, voiceEnd, T and endStart: use WORDS, S, TW and word(line, 'TEXT').");
  try {
    new vm.Script(js, { filename: "machine.js" });
  } catch (e) {
    errors.push(`Syntax error in the machine code: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { errors };
}

/** A small, complete machine that follows the API: a worked example in the prompt, and a smoke test for the shell. */
export const EXAMPLE_MACHINE = `// Example: a spring-loaded plunger (not a real film: it only shows the API)
let T_PRESS, T_RELEASE;
function setup() { T_PRESS = S[2] + 0.5; T_RELEASE = S[3]; }                    // moments come from the narration, never from fixed seconds
const hl = (t) => ({ spring: win(t, S[2], S[3] - .1), head: win(t, S[3], S[4] - .1) }); // 0..1 highlight level per part
const plunger = (t) => clamp(1 - ss(seg(t, T_PRESS, T_PRESS + .5)) + ss(seg(t, T_RELEASE, T_RELEASE + .25)), 0, 1); // 1 = up, 0 = pressed
function closed(t) {                                                             // the outside, before the slice
  g.fillStyle = BODY; round(380, 620, 320, 700, 40); g.fill();
  g.fillStyle = INK; round(420, 660, 240, 24, 10); g.fill();
  g.fillStyle = NEUTRAL; round(470, 560, 140, 70, 14); g.fill();
}
function cutaway(t) {                                                            // the inside: one part orange at a time, moving
  const h = hl(t), y = 700 + 240 * (1 - plunger(t));
  g.fillStyle = '#3A444D'; round(380, 620, 320, 700, 40); g.fill();
  g.strokeStyle = mix(NEUTRAL, ORANGE, h.spring); g.lineWidth = 14; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(540, y + 60);
  for (let i = 1; i <= 12; i++) g.lineTo(540 + (i % 2 ? 60 : -60), lerp(y + 60, 1250, i / 12));
  g.stroke();
  g.fillStyle = mix('#B9C1C7', ORANGE, h.head); round(470, y, 140, 50, 12); g.fill();
}
function cam(t) { return [540, 960, 1.1]; }                                      // [centreX, centreY, scale]
function breakAt() { return T_RELEASE; }                                         // a hard cut with a small brightness pop`;

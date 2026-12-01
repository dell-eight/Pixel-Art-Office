// pe-studio generic sfx
// Plays the cue list in sfx.json (written by the Animator desk) on one effects bus and writes sfx/sfx_bus.wav (48 kHz mono)
// and timing.json, timed from script.json + voice/words.json. Same sounds and the same outputs as the hand-timed sfx.mjs of
// the older films; mix.mjs then ducks this bus under the voice. No music.
//
// sfx.json: { "cues": [ { "at": <anchor>, "kind": <kind>, "gain": <dB>, ...params, "until"?: <anchor>, "repeat"?: { "count": n, "every": seconds } } ] }
//   anchor: { "line": 4, "word": "VACUUM", "offset": -0.1 } the word as the voice speaks it (upper case, as in words.json)
//           { "shot": 3, "offset": 0.2 }  the start of narration line 3
//           { "start": true } | { "end": true } (the end card) | { "t": 12.5 } absolute seconds
//   kind + params (defaults in brackets):
//     thump {f0 55, d .5, dec .2}   burst {d .05, lo 1500, hi 5000, att .002, dec .02}   sweep {d .5, f0 400, f1 4000, g 1}
//     ding {f 1046, d .6}           blip {f0 1000, f1 700, d .08, g 1}                  hiss {d 1, lo 2500, hi 9000, g 1}
//     shimmer {d 1.2, f 1318, g 1}  pump {d 1, g 1}                                     drone {d 2, g 1}
//   "until": the effect lasts from its anchor to this anchor (replaces d)
import fs from 'fs'; import { createRequire } from 'module';
const require = createRequire(import.meta.url); const T = require('./timing.js');
const script = JSON.parse(fs.readFileSync('script.json', 'utf8'));
const words = JSON.parse(fs.readFileSync('voice/words.json', 'utf8')).words;
const cfg = JSON.parse(fs.readFileSync('sfx.json', 'utf8'));
const TM = T.compute(script, words, 2.3), S = TM.S;
const SR = 48000, N_ = Math.ceil((TM.T + 0.5) * SR), bus = new Float32Array(N_);
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const db = (d) => Math.pow(10, d / 20);
function lp(x, fc) { const a = 1 - Math.exp(-2 * Math.PI * fc / SR); let y = 0; return x.map((v) => (y += a * (v - y))); }
function hp(x, fc) { const l = lp(x, fc); return x.map((v, i) => v - l[i]); }
function bp(x, lo, hi) { return hp(lp(x, hi), lo); }
const noise = (d) => Float32Array.from({ length: Math.round(d * SR) }, rnd);
function add(buf, at, gainDb) { const g = db(gainDb), o = Math.round(at * SR); for (let i = 0; i < buf.length && o + i < N_; i++) if (o + i >= 0) bus[o + i] += buf[i] * g; }
const env = (n, a, r) => Float32Array.from({ length: n }, (_, i) => Math.min(1, i / (a * SR + 1)) * Math.exp(-i / SR / r));
function thump(f0, d, dec) { const n = Math.round(d * SR), e = env(n, .004, dec); let ph = 0; return Float32Array.from({ length: n }, (_, i) => { const f = f0 * (1 + 1.5 * Math.exp(-i / SR / .05)); ph += 2 * Math.PI * f / SR; return Math.sin(ph) * e[i]; }); }
function burst(d, lo, hi, att, dec) { const x = bp(noise(d), lo, hi), e = env(x.length, att, dec); return x.map((v, i) => v * e[i] * 3); }
function sweep(d, f0, f1, g) { const x = noise(d), n = x.length; const out = new Float32Array(n); let y1 = 0, y2 = 0; for (let i = 0; i < n; i++) { const k = i / n, f = f0 * Math.pow(f1 / f0, k), a = 1 - Math.exp(-2 * Math.PI * f / SR); y1 += a * (x[i] - y1); y2 += a * (y1 - y2); out[i] = (y1 - y2) * Math.sin(Math.PI * k) * g * 6; } return out; }
function ding(f, d) { const n = Math.round(d * SR); return Float32Array.from({ length: n }, (_, i) => (Math.sin(2 * Math.PI * f * i / SR) + .4 * Math.sin(2 * Math.PI * f * 2.76 * i / SR)) * Math.exp(-i / SR / .5) * Math.min(1, i / 60)); }
function drone(d, g) { const n = Math.round(d * SR); let p1 = 0, p2 = 0; const x = Float32Array.from({ length: n }, (_, i) => { p1 += 2 * Math.PI * (92 + 3 * Math.sin(i / SR * 1.3)) / SR; p2 += 2 * Math.PI * 184 / SR; return Math.sin(p1) * .6 + Math.sin(p2) * .25 + Math.sin(p1 * 3) * .12; }); const nz = lp(noise(d), 500); return x.map((v, i) => (v + nz[i] * 1.6) * g * Math.min(1, i / (.5 * SR)) * Math.min(1, (n - i) / (.08 * SR))); }
function blip(f0, f1, d, g) { const n = Math.round(d * SR); let ph = 0; return Float32Array.from({ length: n }, (_, i) => { const k = i / n; ph += 2 * Math.PI * (f0 + (f1 - f0) * k) / SR; return Math.sign(Math.sin(ph)) * .35 * g * Math.sin(Math.PI * Math.min(1, k * 1.2)); }); }
function hiss(d, lo, hi, g) { const x = bp(noise(d), lo, hi), n = x.length; return x.map((v, i) => v * 3 * g * Math.min(1, i / (.15 * SR)) * Math.min(1, (n - i) / (.2 * SR))); }
function shimmer(d, f, g) { const n = Math.round(d * SR); return Float32Array.from({ length: n }, (_, i) => { const k = i / SR; return (Math.sin(2 * Math.PI * f * k) * .5 + Math.sin(2 * Math.PI * f * 1.5 * k) * .3) * (.6 + .4 * Math.sin(2 * Math.PI * 7 * k)) * g * Math.min(1, i / (.05 * SR)) * Math.exp(-k / (d * .5)); }); }
function pumpMotor(d, g) { const n = Math.round(d * SR); let p = 0; return Float32Array.from({ length: n }, (_, i) => { const k = i / n; p += 2 * Math.PI * (70 + 160 * k) / SR; return (Math.sign(Math.sin(p)) * .2 + Math.sin(p * 2) * .25) * g * Math.min(1, i / (.05 * SR)) * Math.min(1, (n - i) / (.03 * SR)); }); }

const num = (v, d) => (Number.isFinite(+v) ? +v : d);
function when(a, where) {
  if (!a || typeof a !== 'object') throw new Error(`${where}: missing anchor`);
  const off = num(a.offset, 0);
  if (a.start) return off;
  if (a.end) return TM.endStart + off;
  if (a.t !== undefined) return num(a.t, 0) + off;
  if (a.shot !== undefined) { const s = S[a.shot]; if (s === undefined) throw new Error(`${where}: no narration line ${a.shot}`); return s + off; }
  const w = words.find((x) => x.line === a.line && x.text === String(a.word).toUpperCase());
  if (!w) throw new Error(`${where}: the word ${a.word} is not spoken on line ${a.line}`);
  return w.s + off;
}
const KINDS = {
  thump: (c) => thump(num(c.f0, 55), num(c.d, .5), num(c.dec, .2)),
  burst: (c) => burst(num(c.d, .05), num(c.lo, 1500), num(c.hi, 5000), num(c.att, .002), num(c.dec, .02)),
  sweep: (c) => sweep(num(c.d, .5), num(c.f0, 400), num(c.f1, 4000), num(c.g, 1)),
  ding: (c) => ding(num(c.f, 1046), num(c.d, .6)),
  blip: (c) => blip(num(c.f0, 1000), num(c.f1, 700), num(c.d, .08), num(c.g, 1)),
  hiss: (c) => hiss(num(c.d, 1), num(c.lo, 2500), num(c.hi, 9000), num(c.g, 1)),
  shimmer: (c) => shimmer(num(c.d, 1.2), num(c.f, 1318), num(c.g, 1)),
  pump: (c) => pumpMotor(num(c.d, 1), num(c.g, 1)),
  drone: (c) => drone(num(c.d, 2), num(c.g, 1)),
};
const cues = Array.isArray(cfg.cues) ? cfg.cues.slice(0, 120) : [];
cues.forEach((c, i) => {
  const make = KINDS[c.kind]; if (!make) throw new Error(`cue ${i}: unknown kind ${c.kind}`);
  const t0 = when(c.at, `cue ${i}`);
  if (c.until) c = { ...c, d: Math.max(.05, when(c.until, `cue ${i} until`) - t0) };
  const n = Math.min(40, Math.max(1, Math.round(num(c.repeat && c.repeat.count, 1)))), every = num(c.repeat && c.repeat.every, .3);
  for (let k = 0; k < n; k++) add(make(c), t0 + k * every, Math.min(0, Math.max(-60, num(c.gain, -20))));
});
let peak = 0; for (let i = 0; i < N_; i++) { bus[i] = Math.tanh(bus[i] * 1.2); peak = Math.max(peak, Math.abs(bus[i])); }
const pcm = Buffer.alloc(44 + N_ * 2); pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + N_ * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(N_ * 2, 40);
for (let i = 0; i < N_; i++) pcm.writeInt16LE(Math.round(bus[i] * 32000), 44 + i * 2);
fs.mkdirSync('sfx', { recursive: true });
fs.writeFileSync('sfx/sfx_bus.wav', pcm);
fs.writeFileSync('timing.json', JSON.stringify({ shotStarts: S, voiceEnd: TM.voiceEnd, endCardStart: TM.endStart, duration: TM.T }, null, 1));
console.log('sfx_bus.wav written, peak', peak.toFixed(2), 'duration', TM.T.toFixed(2), 'cues', cues.length);

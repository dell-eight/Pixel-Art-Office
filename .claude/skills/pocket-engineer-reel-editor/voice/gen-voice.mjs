// Makes voice/voice.mp3 and exact word timings (voice/words.json) with ElevenLabs.
// The key is read from the environment and is never written to a file:
//   PowerShell:  $env:ELEVENLABS_API_KEY = "<your key>"; node gen-voice.mjs
import fs from 'fs'; import { createRequire } from 'module';
const require = createRequire(import.meta.url); const T = require('./timing.js');
const key = process.env.ELEVENLABS_API_KEY;
if (!key) { console.error('Set ELEVENLABS_API_KEY in this shell first (not stored anywhere).'); process.exit(1); }
const script = JSON.parse(fs.readFileSync('script.json', 'utf8'));
const text = script.lines.join(' ');
const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${script.voiceId}/with-timestamps?output_format=mp3_44100_128`, {
  method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ text, model_id: process.env.EL_MODEL || 'eleven_v4', voice_settings: { stability: +(process.env.EL_STABILITY || 0.5), similarity_boost: 0.75, style: +(process.env.EL_STYLE || 0), speed: 1.0 } }),
});
if (!r.ok) { console.error('ElevenLabs error', r.status, await r.text()); process.exit(1); }
const j = await r.json();
fs.writeFileSync('voice/voice.mp3', Buffer.from(j.audio_base64, 'base64'));
// characters -> words
const a = j.alignment, chars = a.characters, st = a.character_start_times_seconds, en = a.character_end_times_seconds;
const toks = T.tokenize(script); let ci = 0; const words = [];
for (const tk of toks) {
  while (ci < chars.length && /\s/.test(chars[ci])) ci++;
  const a0 = ci; ci += tk.raw.length;
  words.push({ text: tk.raw.replace(/[^\w']/g, '').toUpperCase(), s: +st[a0].toFixed(3), e: +en[Math.min(ci - 1, en.length - 1)].toFixed(3), line: tk.line });
}
// tighten long gaps (house pacing: natural, ~0.3 s between sentences); cut the middle of each long gap and shift later words
const MAXGAP = 0.32, cuts = [];
for (let i = 1; i < words.length; i++) { const g = words[i].s - words[i - 1].e; if (g > MAXGAP) cuts.push([words[i - 1].e + 0.1, words[i].s - (MAXGAP - 0.1)]); }
if (cuts.length) {
  const keep = []; let p = 0; for (const [a, b] of cuts) { keep.push([p, a]); p = b; } keep.push([p, 1e6]);
  const fc = keep.map(([a, b], i) => `[0:a]atrim=${a.toFixed(3)}:${b.toFixed(3)},asetpts=PTS-STARTPTS[s${i}]`).join(';') + ';' + keep.map((_, i) => `[s${i}]`).join('') + `concat=n=${keep.length}:v=0:a=1[o]`;
  const { execFileSync } = await import('child_process');
  fs.copyFileSync('voice/voice.mp3', 'voice/voice_raw.mp3');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'voice/voice_raw.mp3', '-filter_complex', fc, '-map', '[o]', '-b:a', '192k', 'voice/voice.mp3']);
  for (const w of words) { let sh = 0; for (const [a, b] of cuts) if (w.s >= b - 1e-6) sh += b - a; w.s = +(w.s - sh).toFixed(3); w.e = +(w.e - sh).toFixed(3); }
}
fs.writeFileSync('voice/words.json', JSON.stringify({ estimated: false, words }, null, 1));
console.log('voice.mp3 + words.json written;', words.length, 'words, ends', words.at(-1).e, 's');

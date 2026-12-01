// subtitles_en.srt from the word timings (3 words per cue)
import fs from 'fs'; const w = JSON.parse(fs.readFileSync('voice/words.json', 'utf8')).words;
const f = (s) => { const ms = Math.round(s * 1000), p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(ms / 3600000 | 0)}:${p((ms / 60000 | 0) % 60)}:${p((ms / 1000 | 0) % 60)},${p(ms % 1000, 3)}`; };
let out = '', n = 1; for (let i = 0; i < w.length; i += 3) { const c = w.slice(i, i + 3); out += `${n++}\n${f(c[0].s)} --> ${f(c.at(-1).e + .1)}\n${c.map(x => x.text.toLowerCase()).join(' ')}\n\n`; }
fs.writeFileSync('subtitles_en.srt', out);

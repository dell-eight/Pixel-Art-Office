# Episode edit config (`<episode>.edit.json`)

One file drives every script. Copy `episode2.edit.json` and change it. Keys starting with `_` are ignored.
All relative file names resolve inside `workDir` (an ASCII-only folder, e.g. `C:/PocketEngineer_Outputs/_ep3_work/render`).

| Key | Meaning |
|---|---|
| `workDir` | ASCII work folder. `prep.mjs` copies every asset here. Never point scripts at the em-dash episode folder. |
| `voice` | The ElevenLabs mp3 (copied to `voice.mp3`). |
| `output` | Final file name written in `workDir` by `render.mjs full`. |
| `grain` | `false` (default). See the decision list: grain is off. |
| `keywords` | Spoken words to colour orange in the captions. 8-13 words: the part names and the one idea word. |
| `assets` | `{ "<name in workDir>": "<source path>" }`. |
| `shots[]` | `{id, kind:"still"\|"clip", src, start, zoom, flip?, crop?}` in time order. `start` is seconds. A shot ends where the next starts; the last runs to the end of the audio. |
| `shots[].zoom` | stills only: `pushbig` (hook, +16%), `push` (+8.5%), `pan` (down the cut face), `punch` (small, for a hard-cut second half), `pull` (pull back, for the payoff). |
| `shots[].crop` | `[zoom, cx, cy]` punch-in. Keep zoom at or below 1.1 (max 1.2). `cx, cy` are 0-1 centre points, auto-clamped. |
| `clipSec` | Length of every Vidu clip (5.125 for a 5 s Q2-pro-fast render). Clips are speed-fitted to their shot. |
| `transitions` | `{ "<boundary>": ["<xfade name>", frames] }`. Boundary `i` is between shot `i` and shot `i+1` (0-based). Blend is centred on the cut. Missing boundary = hard cut. |
| `labels[]` | `[text, startSec, durSec]` orange part-name pills in the top safe area. |
| `hook` | `{line1, line2, until}`: the title over the opening shot. `line1` white and small (max 28 chars), `line2` orange and big (max 10 chars). Sizes are fixed in `render.mjs`; the linter enforces the lengths. |
| `_allow` | Escape hatch for `lint.mjs` ERROR codes. **Only when the user explicitly asked for that deviation.** |
| `endCard` | `{start, line1, pill, line3}`: the last ~2 s. Word captions stop at `start`. |
| `flashes[]` | Times (s) of a short brightness pop on a hard-cut reveal. |
| `sfx[]` | `[file, startSec, gainDb]` cues from the synthesized kit. |
| `music` | Omit. Series decision: no background music. |

## Deriving the timings (do this, do not guess)

1. Get word times: `node scripts/cuts.mjs <workDir>`.
2. Per narration line (the plan's line-to-shot table), find its first word. **Shot `start` = that time - 0.15 s.**
3. Shot 1 starts at 0. The last shot runs to the end.
4. Clip speed = `clipSec / shot duration`. If it lands outside 0.9-1.6, move a neighbouring still's boundary to give the clip more or less time.
5. Label time = the moment the narration says the thing (or 0.1-0.2 s before), shown 1.8-2.6 s.
6. The hard cut inside an "air breaks in" or "snap" beat goes 0.05-0.1 s before the key word. The gurgle/impact SFX lands exactly on it.

## House SFX cue sheet (gain is relative to the voice; the SFX bus is ducked under the voice automatically)

| Beat | File | Offset from the beat | Gain dB |
|---|---|---|---|
| Opening line | `sfx_whump.wav` | 0.02 s | +4 |
| Riser into the reveal | `sfx_riser.wav` | reveal - 1.1 s | -2 |
| Slice / wipe | `sfx_whoosh.wav` | cut - 0.15 s | +14.7 |
| Lever / latch / button | `sfx_click.wav` | on the action | -4.4 |
| Big liquid dump | `sfx_whump.wav` | on the action | -9 |
| Rushing water bed | `sfx_rush1.wav` (7.4 s) | start of the beat | -8 |
| Jet / hiss | `sfx_jet.wav` | on the word | -9 |
| Filling bed | `sfx_fill.wav` (5 s) | start of the beat | -3 |
| Suction / the payoff | `sfx_gulp.wav` (5 s) | start of the beat | -9 |
| Gurgle + air | `sfx_gurgle.wav` +18, `sfx_air.wav` -4 | exactly on the hard cut | |
| Trickle + drips | `sfx_trickle.wav` -5, `sfx_drips.wav` -2 | start of the beat | |
| Seal / settle | `sfx_thunk.wav` | on the word | -7.6 |
| End card | `sfx_ding.wav` | endCard.start - 0.03 | -7.4 |

Different machine, different beats: keep the same families (impact, whoosh, mechanical, liquid, air) and adapt. If a bed is longer than its beat, edit its duration in `audio.mjs`.
After mixing, run `mix.mjs ... voiceonly`, `... bedonly`, then `measure.mjs`: no "crowded" second may sit on a spoken phrase except a deliberate peak.

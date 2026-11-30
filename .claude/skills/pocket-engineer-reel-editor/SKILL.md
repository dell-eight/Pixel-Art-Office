---
name: pocket-engineer-reel-editor
description: Use when a Pocket Engineer episode has its voiceover, Gemini stills and Vidu clips and needs the final edit and export. Applies the house edit (cuts timed to the narration, word-by-word auto captions with orange keywords, part labels, hook title, soft transitions only at story beats, synthesized SFX ducked under the voice, NO music, NO grain, end card, progress bar), renders 1080x1920 at -15 LUFS and verifies it. Make the decisions below yourself; do not ask the user to re-specify them.
---

# Pocket Engineer reel editor

You finish the episode. The user already decided how a Pocket Engineer reel looks and sounds (below). **Apply these
decisions without asking.** Ask only for things you cannot find: a missing file, or approval to publish
(see `pocket-engineer-reel-publisher`).

Inputs: the voiceover mp3, the stills, the Vidu clips, the plan's line-to-shot table and keyword captions
(from `pocket-engineer-episode-planner`). Output: `Episode N - <machine> FINAL vX.mp4` in
`C:\PocketEngineer_Outputs\Episode N <machine>\Final Output\`. Never overwrite an earlier export; bump the version.

## House decisions (the "why" is the user's own feedback from Episode 2)

**Captions: always auto captions, always word by word.**
- Word timings come from CapCut's Auto captions (see workflow). One word on screen at a time, Montserrat ExtraBold,
  white with a thick black outline, a small pop-in on each word.
- Keywords orange `#FF5A1F`: the part names and the one idea word (8-13 per episode).
- Captions sit at y=1600 of 1920: under the subject and still 10% clear of the bottom edge (platform UI covers it).
  They must never cover the part being explained. Episode 1's captions sat too low; Episode 2's first version covered the trapway.
- Orange pill **part labels** in the top safe area at the moment the narration names the part; 1.8-2.6 s each.

**Cut to the voice.** Shot cut = first word of its narration line minus 0.15 s. Vidu clips are speed-fitted to their
shot (aim 0.9-1.6x). Hard cuts for continuous action; the beat where something breaks (air breaking in, a snap) is a
hard cut with a brightness pop and its SFX landing exactly on the cut.

**Transitions: few, soft, motivated. Maximum five.**
- A wipe for the "slice it open" reveal (about 0.3 s, lands on the whoosh).
- Short dissolves (0.2-0.27 s) when moving to a new area of the machine.
- A soft dissolve into the payoff. **Never a white flash** (a fade-through-white was judged too harsh).
- Nothing between shots that are one continuous action (water flowing from one clip to the next).

**Hook (0-3.4 s).** Two-line title over the opening shot: small white line, big orange line, with a faster push-in
(`pushbig`) and a low hit on the first word. The hook must make a viewer stay.

**Framing.** The mechanism must be readable on a phone. Source art is only 720-768 px wide, so:
punch-ins are **at most 1.1x** (never above 1.2x), centred on the working part, with the base kept above the caption line.
Do not zoom in to compensate for small parts; ask for better source art instead (see Quality).

**Audio.**
- The voice leads. SFX are synthesized locally (`audio.mjs`), sit on their own bus, and are **ducked under the voice**.
  While someone is speaking, SFX stay at least 10 dB under; only a deliberate payoff peak may exceed that.
- **No background music.** The user said not to create it. Do not generate, download or suggest a music bed unless the user asks.
- Final loudness **-15 LUFS** (accept -14 to -16), true peak -1.5 dBFS, AAC-LC 192 kbps 48 kHz stereo.
- You cannot hear audio. Say so, measure instead (`measure.mjs`), and ask the user to give the water/suction effects a quick headphone listen.

**Finish.** Light grade (contrast 1.06, saturation 1.12, vignette), unsharp 0.9, a thin orange progress bar near the top
that fills over the runtime, and a ~2 s end card ("FOLLOW / POCKET ENGINEER / for more machines, sliced open").
**No film grain**: it made files ~5x bigger and Facebook's recompression turned it to mush. Grain only if the user asks for it by name.

**Export.** 1080x1920, H.264 High, 30 fps constant, about 17 Mbps (maxrate 20M), +faststart, AAC as above.
Set the project resolution as well as the export resolution: Episode 1 once shipped at 720p H.265 60 fps -21.7 LUFS.

## Workflow

Scripts are in `scripts/` next to this file. Run them with `node`. `<cfg>` is the episode config
(copy `references/episode2.edit.json`; schema and timing rules in `references/episode-config.md`).

1. **Stage assets** (ASCII work folder, font): `node scripts/prep.mjs <cfg>`
2. **Auto captions.** Produce word timings with CapCut: in a draft that holds only the voiceover, Captions > Auto captions >
   Generate (English). Quit CapCut. Then `node scripts/caps.mjs "<draft name>" <workDir>`.
   How to build that draft and what breaks: `references/capcut-and-tooling-gotchas.md`.
3. **Timings.** `node scripts/cuts.mjs <workDir>`, then fill `shots`, `labels`, `sfx`, `keywords`, `hook`, `endCard` in the config
   using the rules in `references/episode-config.md`. Decide them yourself from the plan and the word times.
4. **Sound.** `node scripts/audio.mjs <cfg>`, then `node scripts/mix.mjs <cfg> full`. Check balance:
   `node scripts/mix.mjs <cfg> voiceonly && node scripts/mix.mjs <cfg> bedonly && node scripts/measure.mjs <cfg>`.
   Lower any effect that is flagged crowded on a spoken phrase, re-mix.
5. **Preview.** `node scripts/render.mjs <cfg> test` (about 30 s, first 12 s). Look at frames: hook title fits the width,
   captions clear of the subject, labels present, crop windows not cutting off lids or bases.
6. **Render.** `node scripts/render.mjs <cfg> full` (run in the background, 3-5 min).
7. **Verify.** `node scripts/verify.mjs <workDir>/<output> <workDir>/sheet.png` must print all PASS. Then open the contact sheet and
   check the list below. Fix and re-render; do not hand over a file that fails.
8. **Deliver.** Copy to `Final Output` as `Episode N - <machine> FINAL vX.mp4`; keep older versions.
   Tell the user what was measured vs heard, and flag anything below.

## Visual QA checklist (look at the contact sheet)
- Hook title not clipped at the screen edges; first word caption appears on time.
- No caption covers the orange part of the shot; none within the bottom 10%.
- Every part named in the narration has a label while it is spoken; the orange part matches the narration.
- Transitions: no white flash, none during continuous action, never more than five.
- Shots are not repeating the same wide frame four times in a row: vary with a crop or a stronger push where the art allows.
- End card readable; captions stop when it appears; progress bar visible and filling.
- Nothing floating on a plain background; cut walls in frame (art issue: send back to the illustrator, do not paper over).

## Quality ceiling (say it, do not hide it)
Everything is upscaled from 720-768 px. If the user wants a visibly sharper reel the fix is upstream: regenerate the key
stills (shots 1, 2, last, and the longest-held shots) in Google AI Studio at 2K and use a higher Vidu resolution. Offer
this once per episode when quality comes up; do not try to fake it with heavier zooms, grain or oversharpening.

## Do not
- Do not ask the user to choose music, grain, caption style, transitions or crops: those are decided here.
- Do not add background music, film grain, a white-flash transition, or captions below y=1600.
- Do not publish. Publishing is the separate `pocket-engineer-reel-publisher` skill and needs the user's go-ahead.
- Do not claim you listened to or watched the whole video. Report measurements and the frames you checked.

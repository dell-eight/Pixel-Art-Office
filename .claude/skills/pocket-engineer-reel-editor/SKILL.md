---
name: pocket-engineer-reel-editor
description: Use when a Pocket Engineer episode has its voiceover, Gemini stills and Vidu clips and needs the final edit and export. Every episode must look and sound like Episode 2 (the series reference): cuts timed to the narration, word-by-word auto captions with orange keywords, part labels, hook title, soft transitions only at story beats, synthesized SFX ducked under the voice, NO music, NO grain, end card, progress bar. The look is locked in code and a style linter blocks deviations; renders 1080x1920 at -15 LUFS and verifies it. Make the decisions yourself; do not ask the user to re-specify them.
---

# Pocket Engineer reel editor

You finish the episode. The user already decided how a Pocket Engineer reel looks and sounds (below). **Apply these
decisions without asking.** Ask only for things you cannot find: a missing file, or approval to publish
(see `pocket-engineer-reel-publisher`).

## Consistency contract: every episode must look and sound like Episode 2
Episode 2 (Flush Toilet, posted 2026-11-30 as FINAL v5 "clean") is the **reference for the whole series**. The user wants
every reel to feel like the same show. So:
- **The look is locked in code, not in config.** Caption size and position, hook title sizes, label style and position, progress
  bar, grade, sharpening, end card, 1080x1920 30 fps export: all constants in `scripts/render.mjs` (`LOOK`) and `scripts/lint.mjs`
  (`STYLE`). Episodes only change *content* (shots, timings, words, labels, cues).
- **`render.mjs` runs `lint.mjs` first and refuses configs that break the house style** (grain, music, a flashy or sixth
  transition, crops above 1.2x, clip speed outside 0.8-1.75x, over-long hook lines, overlapping labels, no hook/end card).
  WARN lines are judgement calls: fix them unless there is a reason. Never add `_allow` overrides yourself; only if the user
  explicitly asks for that deviation, and then say so in your report.
- **Proof the skill reproduces the reference:** the full pipeline run from `references/episode2.edit.json` matched the posted
  video at SSIM 0.995 / PSNR 52 dB frame by frame, identical -15.0 LUFS / -1.5 dBFS, and an identical filter graph.
- **Compare every new episode with the reference images** in `references/`: `episode2-reference-sheet.jpg` (whole reel,
  one frame per 1.5 s), `episode2-ref-hook.jpg`, `episode2-ref-label-caption.jpg`, `episode2-ref-mechanism.jpg`,
  `episode2-ref-endcard.jpg`. View them, then view the new episode's contact sheet, and check: same caption font/size/position,
  same orange, same hook layout, same label pills, same end card, same pacing (about one cut every 4 s), same amount of
  transition and effects. If anything reads differently, fix the cause rather than accepting it.
- **What may differ per episode:** the machine, shot count and timings, hook words, label and keyword words, which SFX beats exist.
  **What may not:** anything listed in the house decisions below.

Inputs: the voiceover mp3, the stills, the Vidu clips, the plan's line-to-shot table and keyword captions
(from `pocket-engineer-episode-planner`). Output: `Episode N - <machine> FINAL vX.mp4` in
`C:\PocketEngineer_Outputs\Episode N <machine>\Final Output\`. Never overwrite an earlier export; bump the version.
**Outputs never live inside the repo.** Every finished video, and any film made with the Lemo "Pocket Engineer Reel" style, is saved under
`C:\PocketEngineer_Outputs` when it is done (the user's standing instruction). Do not leave final videos in `C:\Repo\Pixel-Art-Office`.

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
   Then `node scripts/lint.mjs <cfg>`: clean (or only judgement-call WARNs you have fixed or can justify) before moving on.
4. **Sound.** `node scripts/audio.mjs <cfg>`, then `node scripts/mix.mjs <cfg> full`. Check balance:
   `node scripts/mix.mjs <cfg> voiceonly && node scripts/mix.mjs <cfg> bedonly && node scripts/measure.mjs <cfg>`.
   Lower any effect that is flagged crowded on a spoken phrase, re-mix.
5. **Preview.** `node scripts/render.mjs <cfg> test` (about 30 s, first 12 s). Look at frames: hook title fits the width,
   captions clear of the subject, labels present, crop windows not cutting off lids or bases.
6. **Render.** `node scripts/render.mjs <cfg> full` (run in the background, 3-5 min).
7. **Verify.** `node scripts/verify.mjs <workDir>/<output> <workDir>/sheet.png` must print all PASS. Then view the contact sheet
   **next to `references/episode2-reference-sheet.jpg`** (consistency contract above) and check the list below. Fix and
   re-render; do not hand over a file that fails or looks like a different show.
8. **Deliver.** Copy to `Final Output` as `Episode N - <machine> FINAL vX.mp4`; keep older versions.
   Tell the user what was measured vs heard, and flag anything below.
9. **Log for posting.** Run the `pocket-engineer-sheet-logger` skill on the delivered file (writes `post.json`, copies the video
   to Drive, adds a "Ready to post" row with the next 9:00 / 14:00 / 19:00 slot). Gemini posts from the sheet.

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
- Do not edit `LOOK` in `render.mjs` or `STYLE` in `lint.mjs` to make an episode pass. Fix the episode. Changing the series look is
  a decision for the user; if they ask, update the constants, the reference images, and the contract text together.
- Do not publish. Publishing is the separate `pocket-engineer-reel-publisher` skill and needs the user's go-ahead.
- Do not claim you listened to or watched the whole video. Report measurements and the frames you checked.

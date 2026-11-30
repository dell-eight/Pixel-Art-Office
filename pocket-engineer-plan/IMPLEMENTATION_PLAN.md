# Pocket Engineer automation: phase-by-phase implementation plan

**Repo:** `C:\Repo\Pixel-Art-Office` · **Written:** 2026-11-30
**Sources:** the "Pocket Engineer workflow and Pixel-Art Office plan" doc, the project's `production-playbook.md`, and a read of this repo (README, ARCHITECTURE, `docs/employee_skills.md`, `prisma/schema.prisma`, `prisma/seed.ts`, `src/shared/*`, `src/server/pipeline/*`, `src/server/providers/*`).

---

## 0. Where we're starting from

The app already does most of the job: 8 employees, 3 human gates, versioned skills in the DB, content-addressed caches, a budget engine with a monthly cap, a Vidu start-end provider, an ElevenLabs provider with timestamps, an FFmpeg assembler, an automated QC engine, a contact-sheet vision check, a social packager and a job queue.

What's wrong is the *content and the shape*. The app makes an earlier version of the series. The playbook (Episode 1, Electric Kettle) changed it:

| Area | App today (where it lives) | Playbook target |
| --- | --- | --- |
| Length / structure | 20–35 s, 4 beats of 4–8 s (`REEL` in `src/shared/schemas.ts`) | 45–60 s (aim 55–60), about 130 words, **10 shots** |
| Shape | hook → domino beats → payoff | hook (3 s) → object intact (5 s) → slice open (15 s) → follow one thing through (20 s) → payoff + "Follow Pocket Engineer for more machines, sliced open." |
| Look | clay/flat-cutaway style lock (`src/shared/styleLock.ts`), #E2E6EC rims, #232B36 interiors | master style prompt: slate-gray background, metal + white plastic, **one** orange #FF5A1F part, no text, empty top/bottom for captions, then the avoid line |
| Keyframes | K0–K4 chain, each edit adds one object | about 16 stills: shot 1 is the reference, many shots are **start/end pairs** |
| Clips | every beat animated (Vidu → Veo → Ken Burns) | only **3–5 hero shots** in Vidu Start-End; the rest are stills with zoom/pan in CapCut; fallback is a hard cut |
| Voice | per-beat ElevenLabs, Gemini TTS fallback | **one pass** of the whole script, ElevenLabs only, fixed voice `uFIXVu9mmnDZ7dTKCBTX`, 50/75/0/1.0, respellings |
| Edit | FFmpeg burns captions and mixes (`videoAssembly.ts`) | **CapCut** (voice → shots → word captions → SFX → music → film grain → end card) |
| Loudness | -16 LUFS ±2.5 (`qcEngine.ts`) | -14 to -16 LUFS, peaks -1 to -4 dBFS |
| QC target | the app's own render | the **CapCut export file**: 1080×1920, H.264, 30 fps, AAC 48 kHz stereo ≥128 kbps, captions ~10% clear of the bottom |
| Budget | ₱6,000 cap, ~₱133 per reel | ₱5,000 a month, including CapCut and ElevenLabs subscriptions |
| Cadence | one reel at a time | weekly batch of 7 (Sunday plan → Mon stills → Tue clips → Wed–Thu voice + edit → Fri schedule) |
| Posting | 4-platform package, manual download | Meta Planner, AI label on, one a day at the same time, then reuse on TikTok/Shorts/IG |

**Missing entirely:** an anatomy / parts-sheet step, an image review against the real machine, a start/end pair check, a shot list with an "Images used" column, a clip review gate, a CapCut handoff, an export-file check and a weekly batch.

### Design decision this plan is built on

Add a **new brief mode, `pocket-engineer`**, and make it the default, instead of rewriting the existing `standard` / `build-up` paths in place. `stateMachine.ts` is 120 KB with five renderer branches and ~30 test files built on them. A separate mode lets the old tests keep passing while the new path grows, and the old modes can be deleted in the last phase once the new one is proven.

Everything below assumes this. If you'd rather replace the old paths outright, phases 2–8 still apply; phase 0 and phase 12 change.

---

## Phase 0 — Groundwork and switches

**Goal:** a safe place to build, with the series' numbers in one config instead of scattered across files.

**Do first**
- Branch: `feature/pocket-engineer-workflow`.
- Run `npm test`, `npm run typecheck`, `npm run build` and record the baseline (what passes today).
- Per `AGENTS.md`, read the relevant guides under `node_modules/next/dist/docs/` before touching any route or page (Next 16 has breaking changes).

**Changes**
- `src/shared/schemas.ts`
  - Add `"pocket-engineer"` to `BriefSchema.mode` and make it the default.
  - Add `PE_REEL` constants next to `REEL`: `minSeconds 45`, `targetSeconds [55, 60]`, `maxSeconds 60`, `shotCount 10`, `targetWords 130`, `heroClipRange [3, 5]`, `width 1080`, `height 1920`, `fps 30`.
  - Extend `BriefSchema` with optional `episodeNumber`, `machine`, `batchId`.
- `src/server/env.ts` and `.env.example` — new keys:
  - `PE_OUTPUT_ROOT=C:\PocketEngineer_Outputs`
  - `ELEVENLABS_VOICE_ID=uFIXVu9mmnDZ7dTKCBTX` (default when unset in PE mode)
  - `VIDU_MODEL` default for PE mode → the Q2-pro-fast API model id (verify the exact id against Vidu's API docs; the code default is still `viduq1`)
  - `GEMINI_IMAGE_SIZE=2K`
  - `PE_LOUDNESS_TARGET_LUFS=-14`, `PE_LOUDNESS_FLOOR_LUFS=-16`
  - `BUDGET_CAP_PHP=5000`
- New `src/shared/pocketEngineer.ts` — one home for the series constants: master style prompt, avoid line, accent hex `#FF5A1F`, hashtags, end-card text, the CTA line, voice settings, SFX names, file-naming helpers. Every later phase imports from here.

**Done when** the app boots with `mode: "pocket-engineer"` selectable in `NewReelModal.tsx` (it can fall through to `standard` for now), all baseline tests still pass, and `tests/pocketEngineer.config.test.ts` checks the constants.

---

## Phase 1 — Rewrite the content (prompts, seed, checklists, style)

**Goal:** every employee describes the playbook series, not the 30-second version. No new code paths yet. This is the "fix the content first" step from the plan doc.

**Changes**
- `docs/employee_skills.md` — rewrite all 8 roles against the playbook. Key edits per role:
  - **Pip (Producer):** one everyday machine, one idea; designs vary by brand, so keep the mechanism general; output also carries an `episodeNumber` and a "thing to follow" (water / heat / electricity / force). Keep the 60-day repeat rule and scoring.
  - **Sam (Scriptwriter):** 55–60 s, ~130 words, hook question in first 3 s, the 5-part shape, the closing CTA line verbatim, written as **10 shot lines** (not 4 beats); narration must match on-screen line by line; terms the picture can't show become on-screen captions; respellings map.
  - **Dan (Art Director):** becomes the anatomy owner (Phase 3) plus the shot designer: master style prompt + shot + avoid line; one orange part per shot; close-ups stay inside the machine; parts stay where they really are; start/end pairs with obvious differences and everything unrelated identical.
  - **Mia (Illustrator):** one session per episode, shot 1 is the reference, "same [machine], same style and same background as the first image", start/end edits with "same image, camera angle and framing, change only this", 2K output.
  - **Kai (Animator):** 3–5 hero shots only, Start-End to Video, short physical prompts ("name the one moving part; everything else stays still, nothing falls or floats, camera static, no zoom"), one stricter retry, then a hard-cut fallback.
  - **Vox (Voice Actor):** one pass, fixed voice id, stability 0.50 / similarity 0.75 / style 0 / speed 1.0, respellings, no fallback voice.
  - **Eve (Editor):** CapCut edit-kit builder and export checker (Phase 8), not an FFmpeg finisher.
  - **Sol (Social):** the post text formula, the five fixed hashtags, AI label on, Meta Planner slot.
- `prisma/seed.ts` — paste the new prompts. **Don't overwrite v1:** write them as `SkillVersion` **v2** with `note: "Playbook v1 (Episode 1 learnings)"` and set `activeVersion = 2`, so the old prompts stay one click away in the skill editor's rollback.
- `src/shared/checklists.ts` — replace every checklist with the playbook's (e.g. Editor: "1080×1920 H.264 30 fps", "-14 to -16 LUFS", "captions ≥10% above bottom", "film grain on", "2 s end card"; Illustrator: "exactly one orange part", "close-ups inside the machine", "pair framing identical").
- `src/shared/styleLock.ts` — add `PE_MASTER_STYLE` and `PE_AVOID_LINE` (verbatim from the playbook) and a `assemblePocketEngineerImagePrompt({ shot, mode: "t2i" | "edit", editInstruction? })` that always produces `master style + shot + avoid line`. Leave `FLAT_CUTAWAY_*` for the old modes.
- `src/server/pipeline/skills.ts` — update the offline fallback prompt (it still says "sliced open in 30 seconds").

**Done when** `npm run db:seed` writes v2 skills, the skill editor shows v1 and v2, a grep for `30 seconds` / `25–35` / `-16 LUFS` in prompts and checklists returns nothing in PE content, and `tests/styleLock.test.ts` gains cases for the PE prompt assembler (starts with the master prompt, ends with the avoid line, no banned words).

---

## Phase 2 — The episode plan (Pip + Sam → Gate 1)

**Goal:** the first two desks produce exactly what the playbook's "Starting a new episode" prompt asks for, and Gate 1 reviews it.

**New schemas** (`src/shared/schemas.ts`)
- `PeShotSchema`
  - `index` 1–10, `section` (`hook | intact | slice | follow | payoff`), `seconds`, `narration` (one line), `onScreenCaption?`, `keywordsOrange[]`
  - `kind`: `still` (CapCut zoom/pan) | `vidu` (start → end clip) | `hardcut` (a → b with 10% zoom bounce) | `reverse` (reverse of another shot's clip)
  - `images[]`: exact file stems, e.g. `shot-03-start`, `shot-03-end`, `shot-08a`, `shot-08b`
  - `imagesUsed`: the human-readable column text, e.g. `shot-03-start → shot-03-end`, `shot-08a, hard cut to shot-08b`, `shot-02 reversed`
  - `capcutEdits[]` (e.g. "flip horizontally", "slow push-in 5%"), `sfx[]`, `orangePart`
- `PeEpisodePlanSchema`: `episodeNumber`, `machine`, `oneIdea`, `thingToFollow`, `hook`, `script` (full text), `wordCount`, `estSeconds`, `shots[10]`, `prompts { gemini[], vidu[], elevenlabs }`, `accuracyChecklist[]`, `simplifications[]`, `postCaption`.
- `superRefine` rules: exactly 10 shots; total 45–60 s; word count 115–145; 3–5 shots of kind `vidu`; every `vidu` shot has a `-start` and `-end` image; every image stem referenced by a `vidu`/`hardcut` shot has a Gemini prompt; last line contains the CTA.

**Pipeline** (`stateMachine.ts`, new `if (brief.mode === "pocket-engineer")` branch, or better a new file `src/server/pipeline/pocketEngineer/runEpisode.ts` called from the state machine so the 120 KB file doesn't grow)
- `BRIEFED` (Pip) → episode idea, thing to follow, 60-day check against past jobs.
- `SCRIPTING` (Sam) → `PeEpisodePlan` without Gemini/Vidu prompts (those come after anatomy). Use `generateValidated` with the repair pass at temperature 0.4 when the timing or word count audit fails.
- **Line-by-line sync check** (new `src/server/pipeline/pocketEngineer/narrationSync.ts`): one LLM call asking, per shot, "does this sentence describe what this shot shows, or something a later shot shows?" Output a list of suggested sentence moves; show them at Gate 1. (Episode 1 needed three such moves.)
- Write `episode-plan.md` into the job folder (and later the output folder): script, shot table **with the "Images used" column**, per-tool prompt blocks, accuracy checklist, post caption. This is the human-readable copy of the plan and matches the format you already use in chat.

**UI**
- `components/gates/GateReviewPanel.tsx` — Gate 1 for PE mode shows the shot table (with Images used), word count / seconds meter, and the sync-check suggestions with "apply move" buttons.

**Done when** a mock-mode PE job reaches `SCRIPT_REVIEW` with a valid 10-shot plan and an `episode-plan.md`, and `tests/pePlan.test.ts` covers the schema rules (wrong shot count, too many Vidu shots, missing end image, missing CTA all fail).

---

## Phase 3 — Verify the anatomy (Dan's new first job)

**Goal:** research how the real machine is built *before* any image prompt exists, and keep that research in front of every later check.

**New schema** `PartsSheetSchema`
- `parts[]`: `{ id, name, whereItSits, connectsTo[], material ("metal" | "white plastic" | …), movesInShot[] }`
- `mustNotDraw[]` (e.g. "gears in a drill handle", "circuit board in the water", "disc in the base")
- `simplifications[]` written as plan text ("the strip shows the principle slowly; the real disc is pressed into a dome so it snaps")
- `sources[]` (URLs from search grounding)

**Changes**
- New stage `ANATOMY` (Dan) in `types.ts` `JOB_STATES`, placed after Gate 1 approval and before `ART_PLANNING`. Gemini text with search grounding on (the Producer skill already mentions grounding; check `providers/gemini.ts` supports the `google_search` tool and add it if not). Cache by `inputHash` like every other stage.
- `ART_PLANNING` (Dan) now writes, per image stem, the Gemini prompt: `PE_MASTER_STYLE + shot description + PE_AVOID_LINE`, naming the one orange part, and for `-end` images an edit instruction ("same image, camera angle and framing, change only this: …"). It also writes Vidu prompts for the `vidu` shots. Each prompt must reference parts by their parts-sheet `id` so later checks can tie images back to parts.
- A cheap lint (`pocketEngineer/promptLint.ts`): every prompt starts with the master style, ends with the avoid line, names exactly one orange part, never mentions a `mustNotDraw` item, and every close-up says "inside the cut-open [machine]".
- `episode-plan.md` gets the parts sheet and the simplifications section; the accuracy checklist is generated from `parts` + `mustNotDraw`.

**Done when** a mock PE job shows the parts sheet on Dan's desk inspector, every prompt passes the lint, and `tests/peAnatomy.test.ts` covers the lint rules.

---

## Phase 4 — Generate the stills (Mia)

**Goal:** about 16 stills named the way the playbook names them, made the way the playbook makes them.

**Changes**
- `providers/gemini.ts` — add `imageConfig.imageSize` (from `GEMINI_IMAGE_SIZE`, default `2K`) next to the existing `aspectRatio: "9:16"`; keep the result at native size (don't upscale to 1080×1920 in the provider, so the real ceiling stays visible).
- New `pocketEngineer/stills.ts`:
  1. Generate **shot 1 first** (text-to-image). It's the episode reference.
  2. Every later image is generated with shot 1 attached as a reference image and "same [machine], same style and same background as the first image".
  3. A `-end` image is an **edit of its approved `-start` image** with the edit instruction, never a fresh generation.
  4. Close-ups get the approved wide shot attached too (playbook: "upload earlier approved images back as references").
- File naming via the Phase 0 helpers: `shot-01.png`, `shot-05b-start.png`, `shot-07a-end.png`. Write to the job folder and mirror to `PE_OUTPUT_ROOT\Episode N <machine>\images\`.
- Reuse `imageCache.ts` so a reroll of one image re-renders only that image; a reroll of a `-start` invalidates its `-end` (same rule the app already applies to keyframes and adjacent shots).
- **Manual path (optional but recommended):** each image slot can also be filled by **uploading** a file. That keeps the Gemini app (already paid for in the subscription) usable: the app shows the copy-paste prompt, you generate in the Gemini app or AI Studio, then drop the file into the slot. Same file name, same review afterwards. See open question 1.

**Done when** a mock PE job produces the full image set with correct names in both folders, a reroll of `shot-03-start` regenerates `shot-03-start` and `shot-03-end` only, and an uploaded image replaces a slot and updates "Images used".

---

## Phase 5 — Review the images before spending credits (Gate 2)

**Goal:** catch the Episode 1 mistakes automatically, so Gate 2 is about judgment, not hunting.

**Automated checks** (new `pocketEngineer/imageReview.ts`; flags, not hard stops; all shown at Gate 2)
| Check | How |
| --- | --- |
| **Exactly one orange part** | Count connected pixel regions near `#FF5A1F` in HSV (hue/sat window, minimum area). 0 or ≥2 regions → flag. Pure code, free. |
| **Start/end pair differs enough** | Downscale both to the same size, compute per-pixel difference. Flag when the changed area is below a threshold (e.g. <3% of the frame) — "will animate as a wobble". |
| **Pair changes only the planned part** | Cluster the changed pixels. Flag when changes appear outside the region of the planned moving part (plus a vision call asking "what changed between these two images?" compared with the plan's `whatChanges`). Catches "plate silver in one, orange in the other". |
| **Framing drift** | Edge-map alignment (or a coarse phase correlation) between start and end. Flag a shift/scale above a few pixels — "identical framing matters more than anything else". |
| **Accuracy vs the real machine** | Vision call with the parts sheet: "Which listed parts are visible, are they where `whereItSits` says, and is anything from `mustNotDraw` or anything not on the list present?" |
| **Close-ups inside the machine** | Vision call: "is this part shown inside the cut-open machine, or floating on a plain background?" |
| **Parts stay put** | Vision call across shots that show the same part: same position? |
| **No text / caption space** | Existing contact-sheet vision call, extended: no text or labels; top and bottom ~15% empty. |
| **Resolution ceiling** | Report pixel size; warn when under 1080 wide. |

The repo already has the parts this needs (`sharp`-free image work via `@napi-rs/canvas`, the vision helpers in `pipeVision.ts` / `finalVideoCritic.ts`); reuse them rather than adding a dependency.

**Gate 2 UI** (`GateReviewPanel.tsx`)
- Group images by shot; show pairs side by side with a difference overlay toggle.
- Each flag links to its image, with **Reroll**, **Edit prompt**, **Upload replacement**.
- Approving is blocked only by a missing image; everything else is a warning you can override with a note.
- Any change updates the shot's `imagesUsed` and re-writes `episode-plan.md`.

**Done when** fixture images in `data/test-keyframes/` trip each check (two orange regions, near-identical pair, shifted pair), and `tests/peImageReview.test.ts` covers the code-only checks with no network.

---

## Phase 6 — Animate the hero shots and review the clips (Kai + new Gate)

**Goal:** 3–5 Vidu clips, a stricter retry, a free fallback, and a review before editing.

**Changes**
- `providers/vidu.ts` — PE mode uses Start-End to Video with the Q2-pro-fast model id, 720p, 5 s (unless the shot asks for longer). Keep `snapViduDuration`. Record credits used per call in the ledger (the playbook's unit is credits, ~18 per clip).
- New `pocketEngineer/clips.ts`:
  - Only shots of kind `vidu`. Prompt = the plan's short physical prompt.
  - On a review failure: **one** retry with a stricter prompt (append "only the [part] moves; everything else is completely still; nothing falls, floats or appears; camera locked, no zoom, no pan").
  - Still failing → mark the shot `fallback: hardcut`; the edit sheet will say "hold `shot-NN-start`, hard cut to `shot-NN-end` with 10% zoom bounce, click SFX on the cut". No spend.
  - Kind `reverse` → no generation; the edit sheet notes "reverse `shot-NN` clip in CapCut".
  - Turn off the Veo and Ken Burns fallbacks for PE mode (the fallback is the CapCut hard cut, which is free and honest).
  - Name clips to match their step: `shot-03.mp4` in `PE_OUTPUT_ROOT\Episode N <machine>\animated clips\`.
  - Before any 1080p request: show the credit cost and ask (playbook: check what 1080p costs first).
- New gate **`CLIP_REVIEW`** in `types.ts` `GATES` / `JOB_STATES`, between `ANIMATING` and the edit step. Gate shows each clip plus a frame strip (reuse `generateContactSheet`) and an automated vision pass on sampled frames:
  - did the **named part** move (and only it)?
  - stray objects appearing, parts falling or floating?
  - camera drift or zoom (compare first/last frame alignment, same code as Phase 5's framing check)?
  - does the ending undo the point (last frame back near the first)?
- Office floor: add the gate door for the new gate in `officeGrid.ts` / `PixelOfficeCanvas.tsx`.

**Done when** a mock PE job animates only the `vidu` shots, a forced review failure triggers exactly one stricter retry then a hardcut fallback, and the job waits at `CLIP_REVIEW`.

---

## Phase 7 — Record the voiceover (Vox)

**Goal:** one take, always the same voice, timed well enough to drive captions and the edit sheet.

**Changes**
- `providers/elevenlabs.ts` / `ttsCache.ts` — PE mode sends the **whole script in one request** (with-timestamps endpoint), voice `uFIXVu9mmnDZ7dTKCBTX`, `stability 0.50, similarity_boost 0.75, style 0, speed 1.0`, English model. Apply the respelling map before sending (e.g. "bimetallic" → "bye-metallic").
- Remove the Gemini TTS fallback in PE mode (`ttsResolver.ts`). If ElevenLabs fails after retries, pause the job with a clear error instead of switching voices.
- Split the single take into per-shot time ranges by matching shot narration lines to the word timestamps. Store `shotTimings[]` on the job; Phase 8 uses it for the edit sheet.
- Write `voiceover.mp3` and `captions.srt` (one word per cue, for CapCut) plus `words.json`.
- Respelling loop: a per-word "sounds wrong" button in `VoiceCaptionInspector.tsx` adds a respelling and regenerates the **whole** take (one pass is the rule; ElevenLabs Starter characters are cheap at 130 words).
- Where this runs: after `CLIP_REVIEW` (playbook order) — or in parallel after Gate 1 as the app does today. Parallel is faster and the app supports it; keep parallel unless the script changes at Gate 2.

**Done when** a mock PE job produces one voice file, `shotTimings` covering all 10 shots, a one-word-per-cue SRT, and `tests/peVoice.test.ts` checks the respelling map and the timing split.

---

## Phase 8 — CapCut handoff and export check (Eve)

**Goal:** the app does everything up to the edit and everything after it; you do the edit in CapCut.

### 8a. Build the CapCut edit kit
New `pocketEngineer/editKit.ts`, run at state `EDITING`, writes into `PE_OUTPUT_ROOT\Episode N <machine>\`:
- `images\`, `animated clips\` (from phases 4 and 6), `audio\voiceover.mp3`, `audio\captions.srt`
- `edit-sheet.md` (and `.csv`) — the timeline in CapCut order: voiceover first, then per shot: time in → out, **Images used**, kind (still with zoom/pan direction, Vidu clip, hard cut with 10% zoom bounce, reversed clip), any file edit ("flip horizontally"), narration line, on-screen caption term, orange keywords, SFX cue (whoosh on the slice, bubbling on the boil, sharp click on a snap, softer click when contacts part).
- `capcut-checklist.md` — the playbook's editing and export settings as tick boxes: captions one word at a time, bold white with black outline, keywords orange, ~10% clear of the bottom; music well under the voice from the commercial-use library; light film grain over the whole timeline; 2 s end card "Follow for more machines"; watch once with sound off; canvas 9:16 **and export resolution 1080p**; 30 fps; H.264 MP4; bitrate Higher or 15–20 Mbps; loudness normalisation on.
- Optional `animatic.mp4` — a quick FFmpeg rough cut from the existing `videoAssembly.ts` (stills + clips + voice, no captions) so you can sanity-check timing before opening CapCut. Free, and it reuses code that already works.

The job then waits in a new state **`AWAITING_EDIT`** with a desk bubble on Eve: "Edit kit ready — drop your CapCut export here." (Optional later: generate a CapCut draft project automatically. CapCut's project format isn't documented and changes between versions, so this plan doesn't depend on it; see open question 3.)

### 8b. Check the exported file (Gate 3)
- Upload the CapCut MP4 (drag-drop on Eve's inspector, or watch an `export\` folder in the episode directory).
- Extend `qcEngine.ts` with a PE profile:
  | Check | Pass |
  | --- | --- |
  | Resolution | exactly 1080×1920 (fail on 720×1280 — the Episode 1 mistake) |
  | Codec | H.264 (warn on H.265, it's allowed but not the safe path) |
  | Frame rate | 30 fps constant, progressive (fail on 60) |
  | Duration | 45–60 s |
  | Audio | AAC LC, 48 kHz, stereo, ≥128 kbps |
  | Loudness | integrated -14 to -16 LUFS; true peak between -1 and -4 dBFS (fail at -21.7) |
  | Bitrate | warn under ~10 Mbps |
  | Caption position | sample frames, vision call: captions present and their bottom edge ≥10% above the frame bottom |
  | Black / frozen frames | existing checks |
- On loudness fail, offer a one-click FFmpeg fix that writes `final-fixed.mp4` (`loudnorm` to -14, re-mux, video stream copied) — the same fix that rescued Episode 1. Re-run the checks on it.
- Gate 3 (`FINAL_REVIEW`) shows the results and the file; approve moves to Sol.

**Done when** the Episode 1 failure profile (720×1280, H.265, 60 fps, -21.7 LUFS) fails four checks in `tests/peExportQc.test.ts` using a generated fixture, a correct fixture passes, and the loudness fix lands within -14 ± 1.

---

## Phase 9 — Post (Sol)

**Goal:** a post that's ready to paste into Meta Planner, plus the reuse copies.

**Changes**
- Sol's PE output: `postText` = hook as a question, the one-line answer, then "What machine should we slice open next? 👇"; hashtags fixed to `#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM`; `aiLabel: true` with a reminder to switch on Meta's AI label; `scheduledFor` (next free daily slot, same time every day, Asia/Manila).
- Facebook first; TikTok, YouTube Shorts and Instagram reuse the same file and text (SocialSchema already supports all four — keep them, just stop generating four different captions unless asked).
- `ContentCalendarView.tsx` — show the scheduled slot per episode; mark "posted" by hand.
- Export bundle (`exportBundle.ts`) for PE: final MP4, cover (shot 1), post text, SRT, episode plan.
- Posting stays manual through Meta Planner (no app review, no API keys). The Graph API scheduling route can come later if you want it.

**Done when** a PE job reaches `READY_TO_POST` with post text in the exact format and a calendar slot, and `tests/peSocial.test.ts` checks the format and hashtags.

---

## Phase 10 — The weekly batch

**Goal:** Sunday: pick seven. The app then moves all seven forward together and stops at the gates in batches.

**Changes**
- Schema: new `Batch` model (`id`, `weekOf`, `status`, `createdAt`) and `Job.batchId` (nullable) + `Job.episodeNumber`. Migration via `npm run db:migrate`.
- `NewReelModal.tsx` → a **New week** option: Pip proposes 10 machines (60-day rule, no repeats inside the batch, one idea each), you pick 7, episode numbers are assigned in order.
- Pacing that follows the playbook week (each step is a batch action, not a timer, so you stay in control):
  1. **Sunday — plans:** run Pip → Sam → Dan (anatomy) for all 7; Gate 1 shows all 7 plans in one list.
  2. **Monday — stills:** generate all images; Gate 2 batch view.
  3. **Tuesday — clips:** generate all hero clips; `CLIP_REVIEW` batch view.
  4. **Wednesday–Thursday — voice + edit:** voices and edit kits for all 7; you edit in CapCut; drop exports as they're done.
  5. **Friday — schedule:** Gate 3 per file, then Sol fills the 7 daily slots.
- `queue.ts` — `MAX_REELS_IN_FLIGHT` already exists; batches run each step across jobs with that limit (default 2–3 for text and images; keep Vidu at 1 to control credits).
- `PipelineKanbanView.tsx` — a batch swimlane: 7 cards, one per episode, columns = the steps above.
- Optional: a scheduled task (Sunday morning) that opens a new batch and runs step 1 so the plans are waiting for you.

**Done when** a mock batch of 7 runs end to end in mock mode with gates reviewed as batches, and episode numbers and output folders are correct for all 7.

---

## Phase 11 — Budget and cost

**Goal:** Ivo's meter shows the real monthly cost of the series, including subscriptions.

**Changes**
- Cap ₱5,000 (seed setting `budget_cap_php`; keep the audit log).
- Fixed monthly lines in the ledger on the 1st (Manila time, existing reset logic): CapCut (₱720–1,200, editable), ElevenLabs Starter, Gemini subscription if you count it. Show them as a separate "subscriptions" band in `BudgetCostsView.tsx` so per-episode spend stays readable.
- `pricing.ts` — add rows for the Gemini image model at 2K and Vidu Q2-pro-fast per credit (~$0.005) and per 720p 5 s clip (~18 credits). Mark each `verified: false` until checked against the current price pages, as the schema already allows.
- Per-episode estimate in PE mode: ~20 images + ~5 clips × (1 + retry rate) × 18 credits. Per-batch estimate = 7 × that. Show it before step 1 of a batch and before step 3 (clips).
- Keep the 80% / 100% rules, but in PE mode the 80% "draft tier" means "no 1080p Vidu and no clip retries", since there's no lower voice tier any more.
- Track Vidu **credits** as a unit alongside PHP so the meter matches what Vidu's dashboard shows.

**Done when** `tests/peBudget.test.ts` checks the batch estimate and the subscription lines, and the meter matches a hand calculation for one mock episode.

---

## Phase 12 — Office UI, docs and cleanup

**Goal:** the office looks like it does this job, and the old paths are either kept on purpose or gone.

- Desks: Dan's inspector gets a **PARTS** tab; Eve's gets **EDIT KIT** and **EXPORT CHECK** tabs; Kai's shows credits per clip. New gate door for `CLIP_REVIEW`; new waiting bubble for `AWAITING_EDIT`.
- Header and job cards show **"Ep N · machine"**.
- `README.md`, `docs/ARCHITECTURE.md` (new state diagram: `BRIEFED → SCRIPTING → SCRIPT_REVIEW → ANATOMY → ART_PLANNING → ILLUSTRATING → KEYFRAME_REVIEW → ANIMATING → CLIP_REVIEW → VOICING (or parallel) → EDITING → AWAITING_EDIT → FINAL_REVIEW → SOCIAL → READY_TO_POST → DONE`), `CHANGELOG.md` (2.0.0 — Pocket Engineer workflow).
- Decide the old modes: keep `standard` / `build-up` and the Blender / fal / cartoony renderers behind a "Legacy" toggle, or delete them and their tests. Deleting removes a lot of the 120 KB state machine and ~15 test files; keeping costs nothing now. Recommendation: keep behind the toggle until three real PE batches have shipped, then delete.
- Full `npm test`, `npm run typecheck`, `npm run build`; one live run on a real machine with real keys (Episode 2) before calling it done.

---

## Order, size and dependencies

| Phase | Depends on | Rough size | Why this order |
| --- | --- | --- | --- |
| 0 Groundwork | — | ½ day | everything reads these constants |
| 1 Content | 0 | 1 day | biggest win for least code; the plan doc's "content first" |
| 2 Episode plan | 1 | 2 days | the shot list drives every later step |
| 3 Anatomy | 2 | 1 day | prompts must not exist before it |
| 4 Stills | 3 | 1–2 days | |
| 5 Image review | 4 | 2 days | saves Vidu credits; most new logic |
| 6 Clips + gate | 5 | 2 days | |
| 7 Voice | 2 | 1 day | can be built in parallel with 4–6 |
| 8 CapCut kit + export QC | 6, 7 | 2 days | export QC alone would have caught every Episode 1 file problem |
| 9 Post | 8 | ½ day | |
| 10 Weekly batch | 2–9 | 2 days | needs one working episode first |
| 11 Budget | 0 (any time) | 1 day | |
| 12 UI, docs, cleanup | all | 1–2 days | |

**Shortcut if you want value this week:** Phase 0 → 1 → the export check from 8b. The export check is small, self-contained, and stops a repeat of Episode 1's 720p / H.265 / 60 fps / -21.7 LUFS upload on its own.

---

## Open questions (answer before the phase that needs them)

1. **Images: API or Gemini app?** The playbook uses the Gemini app (covered by the subscription) and AI Studio at 2K for full-screen stills. Automating means paying per image through the API. Phase 4 supports both (API generation or upload into a slot). Which should be the default?
2. **Vidu: API or Playground?** Same question. The API is ~$0.005 a credit; the Playground uses your plan's credits. The app's Vidu provider already calls the API.
3. **CapCut automation depth.** The plan stops at an edit kit + checklist. Generating a CapCut draft project automatically is possible in principle but relies on an undocumented format that breaks between CapCut versions. Worth a spike later?
4. **Voice timing.** Run Vox in parallel after Gate 1 (faster, what the app does now) or after `CLIP_REVIEW` (playbook order, safer when the script changes at Gate 2)?
5. **Old modes.** Keep behind a Legacy toggle (recommended) or delete in Phase 12?
6. **Episode 1 backfill.** Import the kettle episode (plan, images, clips, final) as Episode 1 so the 60-day rule and numbering start right?

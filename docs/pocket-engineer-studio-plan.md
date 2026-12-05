# Pocket Engineer Studio: a second world inside Pixel-Art Office (plan)

Status: plan only, nothing built yet. Date: 2026-12-01. Decision: the AI desks use the OpenAI API (you already have credits).
Supersedes `docs/film-studio-plan.md` (same idea, renamed and updated for the Jarnathan voice, the content playbook,
the thumbnail step and the sheet logger).

## 1. Goal

Today the Lemo films (thermos, hydraulic jack, microwave plate, ratchet wrench, ...) are made in Claude Code sessions,
not in the app. The goal is a second pixel world, **Pocket Engineer Studio**, where that same workflow runs as a job
with desks, gates and live progress, next to the existing office (Gemini stills + Vidu clips + CapCut), which stays
as it is.

The Lemo workflow as it runs today (one film folder in `C:\PocketEngineer_Outputs\<film>\`):

| # | Step | Today done by | Kind |
|---|---|---|---|
| 1 | Pick topic: duplicate check against the "Content Schedule" sheet, slot, pillar, assumption-vs-reality gate, score ≥ 9/12 with WOW/Visual/Accuracy = 2 (`docs/pocket-engineer-content-playbook.md`) | Claude | creative |
| 2 | Research + `TREATMENT.md` + `script.json` (hook, lines, keywords, labels) | Claude | creative |
| 3 | Voice: `gen-voice.mjs` → `voice/voice.mp3` + `voice/words.json` (ElevenLabs Jarnathan, `eleven_v4`) | script | **paid (ElevenLabs)** |
| 4 | `index.html`: the film drawn in code on a canvas (lemo-opuscar, `pocket-engineer-reel` style) | Claude | creative (code) |
| 5 | `sfx.mjs` (sounds synthesized in Node), `mix.mjs` | script | free |
| 6 | Render: Lemo `core/render/video.mjs` (headless Chrome via Playwright) → ffmpeg encode → `poster.jpg` → `srt.mjs` | script | free |
| 7 | QC: 1080x1920, 30 fps, loudness, contact sheet looked at against the style reference | script + Claude (vision) | creative check |
| 8 | Thumbnail: `lemo-thumbnail/scripts/reel-thumb.mjs` with an opts file (frame `t`, zoom, title, orange word) | Claude picks opts, script renders | free |
| 9 | Log: `post.json` → Drive copy → sheet row with next slot (`pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs`) | script | free |
| 10 | Post to Facebook (reel + story) in Meta Business Suite | Claude in the browser, you sign in | stays outside the app |

Steps 3, 5, 6 and 9 are plain scripts the app can run directly. Steps 1, 2, 4, 7 and the choice in 8 need an AI model (OpenAI in this plan).
Step 10 stays a hand-off (see §8).

## 2. What the app already has (reuse, don't rebuild)

| Need | Already in the app |
|---|---|
| Jobs, stages, retries | `Job` / `StageRun` (Prisma), `stateMachine.ts`, `queue.ts`. `Job.mode` is a free string, so a `lemo-film` mode needs no migration |
| Live office animation | SSE `/api/events` + `PixelOfficeCanvas` + `officeGrid.ts` / `officeState.ts` |
| Human gates | `components/gates/*`, `GateDecision` table |
| ElevenLabs | `providers/elevenlabs.ts`, `voiceSettings.ts`, `ELEVENLABS_API_KEY` in `.env` |
| ffmpeg | `ffmpeg-static`, `server/ffmpeg.ts` |
| Budget in PHP | `budget.ts`, `LedgerEntry`, Budget & Costs tab |
| Sheet + Drive | `PE_SHEET_WEBHOOK_URL`, `PE_SHEET_SECRET`, `PE_DRIVE_DIR` already in `.env` |

What is missing: the office is hard-wired to one world. `ROLES` / `ROSTER` (`src/shared/roster.ts`), `DESK_BY_ROLE`
and `GATE_BY_NAME` (`officeGrid.ts`) and `ROLE_WORK_ACTION` (`officeState.ts`) all assume the 8 current employees.
And the worker (`src/worker/index.ts`) is still a placeholder, so nothing long can run in the background yet.

## 3. The new world

### 3.1 How you get there
- A world switcher in the header (or two entries at the top of `Sidebar.tsx`): **Reel Office** (today's floor) and
  **Pocket Engineer Studio**. The other tabs (Kanban, Calendar, Budget, Settings) filter by world.
- Walking through a door on the office floor into the studio is a nice touch for later; the switcher comes first.

### 3.2 The floor: 8 desks, 2 gate doors
A different room so it is clearly another place: a darker workshop / film studio look (charcoal `#171B22` floor, orange
and electric-blue accents from the series), a render-farm rack and a big screen that plays the latest film.

| Desk | Character (suggested) | Does | Runs as |
|---|---|---|---|
| SCOUT | **Tess**, Topic Scout | Playbook steps 0-4: reads the sheet, proposes 3-5 scored topics, picks one, says "not in the content sheet" | OpenAI |
| WRITE | **Ren**, Writer | Research, `TREATMENT.md`, `script.json` | OpenAI |
| **Gate 1** | you | Approve or edit the topic + script | human |
| VOICE | **Jarn**, Voice | `gen-voice.mjs` with the series settings → mp3 + word timings | script (ElevenLabs) |
| DRAW | **Lemo**, Animator | Writes `index.html` in the Pocket Engineer Reel style from the script + timings | OpenAI |
| SOUND | **Bo**, Sound | `sfx.mjs`, `mix.mjs` | script |
| RENDER | **Rex**, Render farm | `video.mjs` → encode → poster → SRT | script |
| QC | **Quinn**, Checker | Measured checks + contact sheet; the model looks at it against the style frame | script + OpenAI (vision) |
| THUMB | **Pia**, Thumbnail | Probe frames, pick opts, render `thumbnail.png` | OpenAI + script |
| **Gate 2** | you | Watch and listen to the MP4 and thumbnail; approve, or send back to WRITE / DRAW / SOUND with a note | human |
| LOG | (Pia walks it to the mail slot) | `post.json` → Drive → sheet row, Ready + next slot | script |

Each AI desk shows its live progress lines (from the agent's stream) in the inspector drawer, like the other
employees do today.

### 3.3 Side panel
A film list built from `C:\PocketEngineer_Outputs\*` with state: drafted / voiced / drawn / rendered / checked /
thumbnail / logged (row + slot) / posted (read back from the sheet). Existing folders show up too, so old films can be
re-rendered, re-thumbnailed or logged from the browser.

## 4. The AI desks on the OpenAI API

**Decision (2026-12-01): OpenAI, using the credits you already have.** The app already has the `openai` package,
`OPENAI_API_KEY` in `.env` and `createOpenAiClient()` in `src/server/providers/openai.ts`, so nothing new to install.
The Codex CLI is not installed here, so the app calls the API directly from the worker.

### 4.1 Steps, not a free-roaming agent
Claude Code sessions today read the skills themselves and decide what to run. An API model can't see those files, so
the app does the "agent" part itself: each desk is a fixed loop the worker runs, and the model only writes and judges.

| Desk | What the worker sends | What comes back | Loop |
|---|---|---|---|
| SCOUT | Playbook §1, the sheet's Topic / Hook / Video File columns (read by the app through the Apps Script webhook), the output-folder names, today's slot and pillar | JSON: 3-5 candidates with scores and a pick | The app re-checks the pick against the sheet in code, not the model |
| WRITE | Playbook writing rules, `VOICE.md` script style, 2 past `script.json` files as examples, the topic | `TREATMENT.md` text + `script.json` (validated with zod) | Retry once on invalid JSON |
| DRAW | `STYLE.md` + `style.json` from `pocket-engineer-reel`, the style frame image, 2 past `index.html` films as worked examples, `script.json`, `voice/words.json` timings | A full `index.html` | App renders 6 probe frames → sends them back with any console errors → model returns a fixed file. Max 3 rounds, then stop at the desk with Retry |
| QC (look) | Contact sheet + style frame | JSON: pass / list of problems | Fails go back to DRAW with the problems as the note |
| THUMB | Contact frames from `reel-thumb.mjs --probe`, the thumbnail guide rules, worked opts examples | Opts JSON (`t`, `zoom`, `dx`, `dy`, `words`, `orange`) | App renders `thumbnail.png`, model checks it once against the guide checklist |

New code: `src/server/peStudio/ai/` with one file per desk and a `contextPack.ts` that loads the style, playbook and
example files from disk, so the rules stay in one place (the skill files) and are not copied into prompts.

### 4.2 Model choice
- One setting per desk in `.env` / Settings (`PE_STUDIO_MODEL_DRAW`, `PE_STUDIO_MODEL_TEXT`), not hard-coded. The app's
  current default is `gpt-4.1`; DRAW should use the strongest coding model your OpenAI account has, the light desks
  (SCOUT, THUMB) a cheaper one.
- Keep a `PeStudioModel` interface (write text, write JSON, look at images) so another provider, Claude included, can
  be dropped in later without touching the desks.

### 4.3 Rules for every desk
- The model never runs commands, posts, deletes or touches Drive. The worker does all file writes into the one film
  folder and runs only the known scripts (`gen-voice.mjs`, `sfx.mjs`, `mix.mjs`, `video.mjs`, `reel-thumb.mjs`,
  `log-to-sheet` port, ffmpeg).
- Every call records its token usage from the response into `LedgerEntry`, so each film shows its OpenAI cost.
- On failure the job stops at that desk with Retry and an optional note, like provider errors today.

## 5. Build order (each phase is useful on its own)

1. **Phase 1: the world and the logger (no AI).** World switcher; make roster, grid and work actions data-driven per
   world (`src/shared/worlds/reelOffice.ts`, `src/shared/worlds/peStudio.ts`); the studio floor with idle characters;
   film list from the output folder; a "Log to sheet" button (port of `log-to-sheet.mjs` to
   `src/server/peStudio/logToSheet.ts`, route `POST /api/pe-studio/films/[name]/log`).
2. **Phase 2: the script desks (no AI). Built 2026-12-01.** Voice (ElevenLabs, asks first), Sound, Render and Checks run from
   the browser for any folder in the studio layout (`script.json`, `timing.js`, `sfx.mjs`, `mix.mjs`, `srt.mjs`,
   `index.html`; 14 of the 15 existing films, the older `kettle-works` layout cannot run). Differences from the plan:
   the stages run **inside the server process** (like the weekly batch steps), one film at a time, instead of a
   DB-polled worker; the state lives in each film folder (`.pe-studio.json`), not in the Job table, so the Reel Office
   kanban is untouched; progress goes over its own SSE route `/api/pe-studio/events`. Checks are size, fps, length,
   loudness, true peak and a 12-frame contact sheet. **LOG stays a separate, confirmed button**: `post.json` (caption)
   is written by the AI desks in Phase 3, and Gate 2 is you watching the film.
3. **Phase 3: the AI desks**, on the OpenAI API (§4), in slices:
   - **3a (built 2026-12-01): Writer, both gates, New film.** A topic goes to the Writer (`src/server/peStudio/ai/`), which
     makes the folder, `script.json`, `TREATMENT.md` and the `post.json` record (slot, pillar, hook type, one idea, aha,
     sequel, caption). The script is checked in code (the film page looks words up by line and text, so a label on a word
     that is not on its line would crash the render). Gate 1: edit, approve, request changes (the Writer rewrites from
     the note) or reject; nothing runs until it passes. Gate 2: video player, approve, send back or reject; a studio film
     cannot be logged until it passes. Every OpenAI call is counted per film and put on the budget ledger. The repeat check
     only reads the output folder, not the content sheet (the Apps Script has no read action).
   - **3b (built 2026-12-01): Animator.** Each film's `sfx.mjs` is 7 KB of hand-timed sound code, so new films get a shared
     `sfx.mjs` that plays an `sfx.json` cue list (same synth primitives; the model only writes cues, each anchored to a
     word the voice speaks). The model also does **not** write the whole film page: the first live run, asked for a full
     `index.html`, invented a timing API (`TM.wordsByLine`) and crashed three times. Now it writes only the machine
     (`closed(t)`, `cutaway(t)`, `cam(t)`, `draw/machine.js`) and `pageShell.ts` wraps it in the series shell (hook,
     labels, one-word captions, progress bar, end card, slice wipe, taken from the finished films). Lint before render, probe
     frames from a staging copy (a bad draft never replaces a good page), the model looks at its own contact sheet and fixes,
     at most 3 rounds. It draws on estimated word timings, so you can review the picture before spending ElevenLabs credits.
   - **3c (built): Checker look and Thumbnail.** Quinn looks at the 12-frame contact sheet and lists problems (advice only;
     it never fails a film). Pia picks the frame, framing and a 2-5 word title from probe frames, `reel-thumb.mjs` renders
     it, and she reviews the result once. `reel-thumb.mjs` now turns the label pills off on shell pages.
   - **3d (built): Scout.** Scores topics with the playbook's five criteria in code, drops repeats (folders, the playbook's
     list, and the sheet when it can be read). The content sheet still cannot be read: the Apps Script needs a `rows`
     action, written out in `docs/apps-script-rows-action.md` for you to deploy.
4. **Phase 4 (built): batch, queue, spend, notes, lint.** **New week**: the Scout proposes ten, you tick the ones you want,
   the Writer writes them one after another, each stops at Gate 1. **Run approved**: one confirm (ElevenLabs characters and a
   rough OpenAI figure), then every approved film goes through voice, draw, sound, render, checks and thumbnail, one at a time,
   and stops at Gate 2. **Spend line**: this month's OpenAI (budget ledger) and ElevenLabs characters (voice logs). **Gate 2
   notes**: "Send back + redraw" gives the Animator your note and the Checker's problems with its current machine code.
   **House-style lint** runs before every render of a studio film. **Not done:** the stages still run inside the server
   process, not a separate DB-polled worker (`src/worker/index.ts` is still a placeholder).

### What is verified and what is not
Verified live on 2026-12-01 with real OpenAI calls: Writer, Animator (3 rounds, about $0.13 for the successful run), Checker,
Thumbnail, Scout; a full sound, render, checks, thumbnail run on the Animator's page (52.7 s, 1080x1920, 30 fps) with a silent
stand-in voice. **Not verified:** the voice stage with ElevenLabs on a studio film (no credits were spent), the queue's
success path, and the weekly batch writing real films (its failure and planning paths are covered by tests).
**Quality:** with `gpt-4.1` the Animator follows the style and the labels land on the right parts, but the machine drawing is
crude (a beige box, thin lines). Set `PE_STUDIO_MODEL_DRAW` to the strongest coding model on your OpenAI account and judge at
Gate 2; send-back notes go to the Animator.

## 6. Config (`.env`, never committed)

- `LEMO_LIB_DIR` (hard-coded today as `/c/Users/User/lemo-opuscar` in every `build.sh`)
- `LEMO_STYLES_DIR` (`~/lemo-my-styles`)
- `PE_OUTPUT_ROOT` (`C:\PocketEngineer_Outputs`)
- `PE_DRIVE_DIR`, `PE_SHEET_WEBHOOK_URL`, `PE_SHEET_SECRET` (already set)
- `ELEVENLABS_API_KEY` (already set)
- `OPENAI_API_KEY` (already set)
- `PE_STUDIO_MODEL_DRAW`, `PE_STUDIO_MODEL_TEXT` (OpenAI model names per desk)
- `PE_STUDIO_FILM_CAP_PHP` (per-film soft cap for OpenAI spend)

## 7. Costs

| Service | Needed? | Cost |
|---|---|---|
| ElevenLabs | Yes (voice) | Your current plan; about 900-1,000 characters per film |
| OpenAI | Yes (topic, script, drawing the film, QC look, thumbnail choice) | Your existing credits, per token. DRAW is the big one (examples + style in, a 15-25 KB `index.html` out, up to 3 fix rounds with images). Measure the first 3 films from the ledger before setting the per-film cap |
| Claude | No | Not used by the app; your Claude Code sessions keep working as today |
| Gemini, Vidu, Veo, Kling, fal | No for this world | Only the existing Reel Office pipeline uses them |
| Rendering (Chrome, ffmpeg), SFX, thumbnail | No | Runs on your PC, free |
| Google Sheets / Drive / Apps Script | No | Free |
| Meta Business Suite posting | No | Free |

The studio gets its own budget line in Budget & Costs so OpenAI spend here doesn't eat the Reel Office's ₱5,000 cap
without you seeing it.

## 8. Risks and limits

- **Style match is the main risk.** All 11 existing films were drawn by Claude with the `lemo-opuscar` skill loaded.
  An OpenAI model only knows the style from what `contextPack.ts` sends, so the first films may drift (labels, camera,
  captions, colours). Mitigations: two real films as examples in every DRAW call, the probe-frame fix loop, the QC
  look, and Gate 2. If it still drifts, the model setting can be switched without rebuilding the desks.
- **The model can't hear.** Loudness and ducking are measured; the listen stays with you at Gate 2.
- **Output varies.** A canvas film is real code; some runs will need a retry or a note. The gates catch this.
- **Context size.** Style files + two example films + script + timings must fit the chosen model's context; pick
  examples close in shape to the new topic and keep them to two.
- **Posting stays outside.** Facebook posting goes through Meta Business Suite with your sign-in
  (`pocket-engineer-reel-publisher`). Automating it would need the Meta Graph API and an app review; leave it as a
  hand-off and show "Ready to post" in the film list.
- **Windows paths** (G: drive, Drive for Desktop). Fine for this single-user, local app; keep them in `.env`.

## 9. Open questions

1. ~~Which AI runs the desks?~~ Decided: OpenAI API (2026-12-01).
2. Which OpenAI model for DRAW? (Whatever your account's strongest coding model is; set in `.env`.)
3. Keep both gates, or let Gate 1 auto-approve when the topic scores ≥ 8?
4. Character names: keep the suggestions or pick your own?

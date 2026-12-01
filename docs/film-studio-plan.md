# Film Studio: a second office for the code-drawn reel workflow (plan)

> Superseded by `docs/pocket-engineer-studio-plan.md` (2026-12-01).

Status: plan only, nothing built yet. Date: 2026-11-30.

## 1. The question

Can the Pixel-Art Office web app run the workflow that made the combination lock, headphones, refrigerator, espresso,
kettle and toilet-flush films? Those films came from Claude Code sessions, not from the app. The workflow:
1. Treatment and script.
2. ElevenLabs voice.
3. Canvas `index.html` drawn in code (Lemo "Pocket Engineer Reel" style).
4. SFX and mix.
5. Render to MP4.
6. Verify.
7. Log for posting: `post.json`, copy to the Drive folder, then a row in the "Content Schedule" sheet.

**Short answer: yes, with one caveat.** Steps 2, 4, 5, 6 and 7 are scripts, and the app can run them as they are. Steps 1 and 3
are creative writing and coding that Claude does today. The app can automate those only by calling Claude as an agent
from its worker, which means a Claude Agent SDK or headless `claude -p` run with the repo's skills. That works, but it
costs tokens on every film, so it gets its own budget line. Approving the script and watching the final cut stay human
gates: Claude cannot hear the audio.

## 2. What the app already has (reuse, don't rebuild)

| Need | Already in the app |
|---|---|
| Jobs, stages, retries, idempotent re-runs | `Job` / `StageRun` (Prisma), `stateMachine.ts`, `queue.ts` |
| A new job kind | `Job.mode` is a free string. A `lemo-film` mode needs **no migration** (the PE weekly batch already stores itself in `Setting` the same way) |
| Live office animation | SSE `/api/events` (`stage:start`, `gate:waiting`, `job:done`, ...) and `PixelOfficeCanvas` + `officeGrid.ts` |
| Human gates UI | `components/gates/*`, `GateDecision` table |
| ElevenLabs voice with timings | `providers/elevenlabs.ts`, `voiceSettings.ts` (the series voice is in memory: "Banking Agent" c6SfcYrb2t09NHXiT80T) |
| ffmpeg | `ffmpeg-static`, `server/ffmpeg.ts` |
| Budget in PHP, monthly cap | `budget.ts`, `LedgerEntry`, Budget & Costs tab |
| Posting slots (9:00 / 14:00 / 19:00 Manila) | Done by the Apps Script; `peSocial.nextFreeSlot` exists for the old Meta Planner flow |
| Sheet + Drive hand-off | `.claude/skills/pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs` + Apps Script (`PE_SHEET_WEBHOOK_URL`, secret, `PE_DRIVE_DIR` in `.env`) |

The existing Pocket Engineer pipeline runs Gemini stills, Vidu clips and a CapCut edit. It stays as it is. Film Studio is a
second, separate line next to it.

## 3. The new tab: "Film Studio" (a second office)

- New `TabId` `"film-studio"` in `Sidebar.tsx`, rendered in `page.tsx` like the other views.
- Its own pixel floor (a second `officeGrid` layout) with six desks and two gate doors:

| Desk | Who | Does | Automated by |
|---|---|---|---|
| WRI | Writer | Treatment, `script.json` (hook, lines, keywords, labels) | Claude agent |
| **Gate 1** | you | Approve or edit the script | human |
| VOX | Voice | ElevenLabs mp3 + word timings (`gen-voice.mjs` / `align.mjs`) | script |
| ANI | Animator | Writes `index.html` (the canvas film) from the script + timings | Claude agent |
| SND | Sound | `sfx.mjs`, `mix.mjs` (no music, voice leads, -15 LUFS) | script |
| REN | Render | Lemo `core/render/video.mjs` → ffmpeg encode → poster | script |
| QC | Checker | `verify`-style checks: 1080x1920, 30 fps, loudness, contact sheet; Claude looks at the sheet against the Episode 2 reference | script + Claude (vision) |
| **Gate 2** | you | Watch and listen to the final MP4; approve or send back to WRI/ANI/SND with a note | human |
| LOG | Logger | `post.json` → Drive copy → sheet row (Ready, next slot) | script |

- A side panel lists films (the `C:\PocketEngineer_Outputs\*` folders) with their state: drafted / voiced / rendered /
  verified / logged (row and slot) / posted (read back from the sheet, which Gemini updates).

## 4. How the Claude steps run from the app

Two ways. Pick one (open question 1):

| | A. Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`) in the worker | B. Spawn `claude -p` (headless Claude Code CLI) |
|---|---|---|
| Auth | Anthropic API key in `.env`, pay per token | Your existing Claude login/plan |
| Control | Typed stream of messages → maps straight onto `stage:progress` events; tools and permissions set in code | Parse its JSON output stream; same skills and plugins as your sessions |
| Skills | Loads the project's `.claude/skills` when told to | Loads them automatically |
| Cost tracking | Exact usage per call → `LedgerEntry` | Only what the CLI reports |

Either way, the agent works in one film folder only (`cwd` = `C:\PocketEngineer_Outputs\<film>`), with file tools and a
narrow set of allowed commands (node, ffmpeg). It gets a prompt like "write `index.html` for this script in the Pocket
Engineer Reel style", and it never posts, deletes or touches Drive. If it fails, the job stops at that desk with Retry,
like the existing provider errors.

## 5. Build order (each phase works on its own)

1. **Phase 1 – Logger desk (small, no AI).** Move `log-to-sheet.mjs` logic into `src/server/filmStudio/logToSheet.ts`.
   Add an API route `POST /api/films/[name]/log` and the Film Studio tab with the film list and a "Log to sheet" button.
   That covers today's manual step: any finished folder can be logged from the browser. Also reads rows back
   so the tab shows slot and status.
2. **Phase 2 – Render pipeline (no AI).** For a film folder that already has `script.json` + `index.html`, run voice → sfx →
   mix → render → checks as stages, with SSE progress and the office animation. Long renders (3-5 min) run in the
   worker, not in a request handler. `src/worker/index.ts` is still a placeholder, so this phase also makes it a real
   DB-polled runner for `lemo-film` jobs.
3. **Phase 3 – Claude desks.** Writer and Animator via option A or B, plus Gate 1 and Gate 2 panels. New Film modal: topic →
   job starts at WRI.
4. **Phase 4 – Polish.** Budget line for Claude tokens and ElevenLabs characters. QC compares the contact sheet with the
   Episode 2 reference. "Send back" notes from Gate 2 go into the next agent prompt. Remove the duplicate-file cases
   (one Drive file per title).

## 6. Settings / config to add (`.env`, never committed)

- `LEMO_LIB_DIR` (today hard-coded as `/c/Users/User/lemo-opuscar` in every `build.sh`)
- `PE_DRIVE_DIR`, `PE_SHEET_WEBHOOK_URL`, `PE_SHEET_SECRET` (already used by the logger)
- `ANTHROPIC_API_KEY` only if option A
- `PE_OUTPUT_ROOT` (already exists)

## 7. Risks and limits

- **Claude can't hear.** Loudness and ducking are measured; the listen stays with you at Gate 2.
- **Agent output varies.** A canvas film is real code; some runs will need a retry or a note. Gates catch this; a lint step
  (house style: no music, no grain, caption position, ≤5 transitions) blocks the worst before render.
- **Windows-only paths** (G: drive, Drive for Desktop). Fine for this single-user, local app; keep them in env.
- **Drive sync timing.** The logger already waits up to 20 min and can be re-run to fill the link.
- **Cost.** Writing `index.html` is the heavy call. Measure the first few films before setting the per-film cap.

## 8. Open questions for you

1. Claude in the app: **A (API key, exact cost tracking)** or **B (your Claude Code login)**?
2. Keep both gates (script, final cut), or let the script auto-approve?
3. Name: "Film Studio" OK?

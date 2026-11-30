# Changelog — Pixel-Art Office

All notable changes and milestones across the 10 implementation phases of the Pixel-Art Office project.

---

## [2.0.0] - Pocket Engineer workflow

The app now makes the Pocket Engineer series: one everyday machine per episode, 55-60 s, 10 shots, CapCut for the edit. The old `standard` and `build-up` modes are kept behind a Legacy toggle.

### Added
- **`pocket-engineer` brief mode (default)** with `PE_REEL` constants, `episodeNumber` / `machine` / `batchId`, and `src/shared/pocketEngineer.ts` as the single home for the series constants (master style prompt, avoid line, accent `#FF5A1F`, hashtags, CTA, voice settings, file naming).
- **Playbook skills (v2)** for all 8 employees (v1 kept for rollback) and new checklists.
- **Episode plan:** 10-shot plan with an "Images used" column, narration sync check, `episode-plan.md`, Gate 1 shot table.
- **Anatomy:** `ANATOMY` stage and parts sheet; prompts are assembled in code and linted (one orange part, close-ups inside the machine, nothing from the must-not-draw list).
- **Stills:** shot 1 as reference, `-end` images as edits of `-start`, 2K native size, reroll / edit prompt / upload, mirrored to the output folder.
- **Image review** (free pixel checks plus optional vision) before any clip credits are spent.
- **Clips:** hero shots only (Vidu), one stricter retry, free hard-cut fallback, `CLIP_REVIEW` gate, credits in the ledger, no 1080p without approval.
- **Voice:** one ElevenLabs take, respellings, per-shot timings, one-word-per-cue SRT, no fallback voice.
- **CapCut hand-off:** edit sheet (md + csv), checklist, animatic, `AWAITING_EDIT`, and an export check (1080x1920, H.264, 30 fps, 45-60 s, AAC 48 kHz, -14 to -16 LUFS, true peak, captions, black / frozen frames) with a one-click loudness fix.
- **Post:** the exact post text, five fixed hashtags, AI label reminder, next free daily slot (Asia/Manila), export bundle, calendar with "mark posted".
- **Weekly batch:** propose 10, pick 7, five batch steps, batch swimlane, estimates before the Plans and Clips steps.
- **Budget:** cap PHP 5,000, subscription band, Vidu credits, per-episode and per-batch estimates, new unverified pricing rows.
- **UI:** Dan PARTS tab, Eve EDIT KIT and EXPORT CHECK tabs, Kai CLIPS (credits), "Ep N · machine" labels, waiting bubble for `AWAITING_EDIT`.

### Changed
- New Reel defaults to Pocket Engineer (58 s); Standard and Build-Up moved under "Legacy modes".
- Default monthly cap is PHP 5,000 (was 6,000). Set `BUDGET_CAP_PHP` in your own `.env` to match.

### Not done / to verify
- The Vidu Q2-pro-fast model id and the 2K Gemini image price are placeholders (marked unverified).
- A live run with real keys (Episode 2) has not been done; everything above was tested in mock mode.

---

## [1.0.0] - Phase 9: Polish, Reliability, Security Hardening & Release Readiness

### Added
- **Global Keyboard Shortcuts**:
  - `A`: Approve active human gate (Gate 1, Gate 2, or Gate 3).
  - `R`: Review active gate / open docked review drawer.
  - `Esc`: Close open modal dialogs or inspector drawers.
  - `1`–`8`: Jump directly to employee desks (`Pip`, `Sam`, `Dan`, `Mia`, `Kai`, `Vox`, `Eve`, `Sol`).
  - `9`: Jump to Ivo's Cost Controller desk.
  - `?`: Toggle Keyboard Shortcuts overlay modal.
- **Pixel-Art Confirm Dialogs**:
  - Modal confirmations for all destructive user actions: Reset Demo, Cancel Reel, Clear Cache, and Gate 3 Reject.
- **Toast Notification System**:
  - Auto-dismissing stacked notification system for stage completions, gate waiting states, budget threshold warnings, and provider retries.
- **Storage & Cache Management (Settings)**:
  - Added live disk usage calculations for `data/jobs`, file counts, completed reels, cached runs, and artifact tallies.
  - Added "CLEAR CACHE" action to reset idempotent stage runs without losing job records or ledger audit history.
- **Concurrency Control & Job Queue**:
  - Configurable `MAX_REELS_IN_FLIGHT` (default 1) with automatic queuing (`QUEUED` state) and FIFO dequeuing as active reels complete.
  - Top-bar queue indicator reflecting real-time queue count.
- **Robust SSE Resilience**:
  - Automatic reconnection with exponential backoff (up to 30s) and full state resynchronization (`refreshJobs`, `refreshBudget`, `refreshStaff`).
- **Comprehensive Documentation**:
  - `docs/ARCHITECTURE.md` with Mermaid state diagrams, fallback hierarchies, and SSE lifecycle specs.
  - Comprehensive `README.md` and `CHANGELOG.md`.

### Fixed & Hardened
- **Security Hardening**:
  - Comprehensive secret redaction in error messages and server logs (`redactSecret` covers bearer tokens, query param keys, Google, ElevenLabs, and Vidu key patterns).
  - Settings API verified to return only boolean flags (`CONFIGURED` / `NOT SET`) and never exposes secret values.
  - Turbopack dynamic filesystem tracing warnings resolved via inline spawn directives.
- **Visual Polish**:
  - Canonical employee naming alignment across all floor views, inspect drawers, logs, and cost breakdowns (`Pip`, `Sam`, `Dan`, `Mia`, `Kai`, `Vox`, `Eve`, `Sol`).
  - Strict integer sprite scaling (2×/3×/4×) with `image-rendering: pixelated`.
  - Tooltips repositioned horizontally adjacent to desks to avoid obscuring characters.
  - Smooth 400ms lerp lighting transitions between day/night and amber/red budget alert states.
  - Responsive collapse drawer for viewports under 1280px.

---

## [0.8.0] - Phase 8: Budget Engine & Cost Meter

- **Manila Timezone Accounting**: Calendar-month spend resets at 00:00:00 on the 1st of each month in `Asia/Manila` (UTC+8).
- **Multi-Level Thresholds**: 80% amber warning with draft tier auto-switch toggle; 100% hard stop setting `PAUSED_BUDGET`.
- **Pre-Flight Estimation**: Accurate per-stage estimation in USD and PHP before job inception and at Gate 2.
- **Budget Dashboards**: Top-bar interactive meter, burn-rate forecasts, daily spending bar charts, and CSV/JSON export.
- **Settings Audit Log**: Editable `BUDGET_CAP_PHP` and `FX_USD_PHP` with mandatory change-reason logging.

---

## [0.7.0] - Phase 7: Editor Review & Social Packages

- **Gate 3 (Final Cut Review)**: Automated QC checklist (1080×1920 30fps verification, -16 LUFS audio loudness, black/freeze frame detection).
- **Stage Routing on Changes**: "Request Changes" at Gate 3 routes directly to the requested stage (script, keyframe, voice, or shot) with full downstream cache reuse.
- **Platform Social Packages**: Formatted copy, hooks, hashtags, and AI disclosure flags for TikTok, Instagram Reels, YouTube Shorts, and Facebook Reels.
- **Export Bundle**: Automated generation of `export.zip` containing `final.mp4`, `cover.jpg`, `captions.srt`, and platform metadata.

---

## [0.6.0] - Phase 6: Video Assembly & Shot Planning

- **ShotPlan Generation**: Generates per-beat video clips matching narration timing.
- **Video Fallback Chain**: Vidu Q2 Start-End Video → Veo 2 Image-to-Video → Ken Burns (FFmpeg zoom/pan).
- **Clip Normalization**: Standardized 1080×1920 @ 30fps H.264 video assembly with burned-in ASS captions and audio ducking.

---

## [0.5.0] - Phase 5: Voice Synthesis & Word-Aligned Captions

- **TTS Resolution Chain**: ElevenLabs (with character timestamps) → Gemini Flash TTS → FFmpeg synthetic sine tone.
- **Safe-Area Subtitles**: Automated `.srt` and `.ass` generation adhering to 9:16 mobile UI safe margins.
- **Audio Mastering**: FFmpeg `loudnorm` filter targeting broadcast-standard -16 LUFS.

---

## [0.4.0] - Phase 4: Image Generation & Style Bible

- **Style Bible Engine**: Dan's aesthetic consistency rules (isometric pixel-art palette, warm lighting, framing).
- **Mia's Keyframe Rendering**: Real Gemini 2.5 Flash Image generation with offline SVG/Canvas fallback.
- **Individual Keyframe Reroll**: Single-frame reroll preserving cached neighboring frames.

---

## [0.3.0] - Phase 3: Interactive Pixel Office Floor

- **Office Floor Canvas**: 19×17 isometric tilemap with animated characters, walking paths, and sliding gate doors.
- **Interactive Inspector**: Tabbed desk inspector (PROMPT, OUTPUT, COST) with live output preview and skill editor.
- **Sound Effects & Day/Night Cycle**: Ambient typewriter, footsteps, and sliding door audio.

---

## [0.2.0] - Phase 2: Gate Reviews & Skill Versioning

- **Human Gates 1 & 2**: Interactive modals at Script Review and Keyframe Review.
- **Skill Versioning**: Database-backed skill prompts with version history and rollback support.

---

## [0.1.0] - Phase 1: Pipeline Orchestrator & SSE Events

- **State Machine**: Sequential async pipeline driver running through all stages.
- **Real-Time Streaming**: Server-Sent Events broadcasting stage progress and employee statuses to the UI.

---

## [0.0.1] - Phase 0: Project Scaffold & Database

- **Prisma & SQL Server**: Initialized database with Windows Authentication.
- **Offline Mock Mode**: Full offline pipeline fixtures with real FFmpeg integration.

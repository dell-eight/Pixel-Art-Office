# Changelog — Pixel-Art Office

All notable changes and milestones across the 10 implementation phases of the Pixel-Art Office project.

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

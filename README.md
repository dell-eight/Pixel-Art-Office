# Pixel-Art Office: AI Faceless Reel Studio

> A single-user web app and automated video production pipeline masquerading as a living, 16-bit pixel-art office. 8 AI employees turn a brief into a broadcast-ready 20–35s 9:16 vertical explainer reel with human-in-the-loop gates, strict cost tracking, and offline mock fallbacks.

![Pixel-Art Office](docs/screenshots/phase9/01-full-reel-done.png)

---

## 🏢 The 8 AI Employees

Every AI employee occupies their own dedicated desk on the office floor:

| Desk | Employee | Title | Role & Stack |
|---|---|---|---|
| `PRO` | **Pip** | Producer | Deconstructs topic brief into pacing and scene beats (Gemini Text). |
| `SCR` | **Sam** | Scriptwriter | Crafts 5-beat narration hook, body, and CTA (Gemini Text). |
| `DIR` | **Dan** | Art Director | Formulates the visual style bible, palette, and camera motion. |
| `ILL` | **Mia** | Illustrator | Generates 1080×1920 keyframes K0–K4 (Gemini 2.5 Flash Image / SVG). |
| `VOX` | **Vox** | Voice Actor | Synthesizes narration with character timestamps (ElevenLabs / Gemini TTS). |
| `ANI` | **Kai** | Animator | Assembles video shots with camera motion (Vidu / Veo / Ken Burns). |
| `EDI` | **Eve** | Editor | Masters audio (-16 LUFS), burns captions, and performs automated QC. |
| `SOC` | **Sol** | Social Manager | Generates platform packages for TikTok, IG Reels, Shorts, and FB. |
| `COST`| **Ivo** | Mascot / Finance | Audits ledger entries, forecasts burn rate, and enforces caps. |

---

## 🚪 Human-in-the-Loop Approval Gates

1. **Gate 1: Script Review (`SCRIPT_REVIEW`)**
   - Approve, Request Changes (with note), or Reject narration beats before generation begins.
2. **Gate 2: Keyframe Review (`KEYFRAME_REVIEW`)**
   - Inspect 1080×1920 visual keyframes, reroll individual frames, or edit prompts.
3. **Gate 3: Final Cut Review (`FINAL_REVIEW`)**
   - Automated QC checklist (1080×1920, 30fps, -16 LUFS audio, safe subtitle bounds, no frozen frames) before approving social packages and export.

---

## 💰 Cost Controls & Fallback Chain

- **Monthly Budget Cap**: Default ₱6,000 (~$103 USD) with automatic reset at 00:00:00 on the 1st of each month in **Asia/Manila (UTC+8)**.
- **80% Amber Alert**: Enforces draft tier generation (Ken Burns pan/zoom video at ₱0, Gemini TTS) to conserve remaining budget.
- **100% Hard Stop**: Halts pipeline with `PAUSED_BUDGET` before incurring billable provider calls.
- **Per-Reel Soft Cap**: ₱200 default warning threshold.

| Tier | Images | Voice | Video | Est. Reel Cost |
|---|---|---|---|---|
| **Standard (Live)** | Gemini Flash Image | ElevenLabs | Vidu Start-End Video | ~₱133 |
| **Draft / Fallback** | Gemini Flash Image | Gemini TTS | Ken Burns (FFmpeg) | ~₱12 |
| **Mock Mode** | SVG / Canvas Mock | Synthetic Sine Tone | FFmpeg Pan/Zoom | **₱0** |

---

## ⚡ Keyboard Shortcuts

Press <kbd>?</kbd> anywhere in the application to view keyboard shortcuts:

- <kbd>A</kbd>: **Approve** current gate (Gate 1, Gate 2, or Gate 3).
- <kbd>R</kbd>: **Review** / open active gate drawer.
- <kbd>Esc</kbd>: **Close** open modal dialog or docked inspector drawer.
- <kbd>1</kbd> – <kbd>8</kbd>: Jump directly to employee desks (Pip, Sam, Dan, Mia, Kai, Vox, Eve, Sol).
- <kbd>9</kbd>: Jump to Ivo's Cost Controller desk.

---

## 🛠️ Setup & Quickstart (Windows)

Prerequisites: Node 24, npm 11, Microsoft SQL Server 2025 (default instance with `PixelOffice` database and Windows Authentication).

```powershell
cd C:\Repo\Pixel-Art-Office

# 1. Install dependencies (downloads ffmpeg-static and generates Prisma client)
npm install

# 2. Configure environment
copy .env.example .env

# 3. Verify database connectivity and deploy schema
npm run db:check
npx prisma migrate deploy
npm run db:seed

# 4. Start development server
npm run dev
# Open http://localhost:3000 in your browser
```

> **PowerShell Note:** If PowerShell blocks `npm.ps1`, use `npm.cmd` and `npx.cmd`.

---

## 🧪 Testing & Verification

| Command | Description |
|---|---|
| `npm run dev` | Start Next.js Turbopack dev server |
| `npm test` | Run complete Vitest suite (all 9 phases) |
| `npm run test:fast` | Run fast unit test suite (~600ms) |
| `npm run typecheck` | Strict TypeScript verification (`tsc --noEmit`) |
| `npm run build` | Next.js production build |
| `npm run mock:demo` | Run full end-to-end reel generation in CLI |
| `npm run demo:reset` | Reset database and clear temporary job files |

---

## 🔒 Security

- All API keys reside strictly in gitignored `.env`.
- `redactSecret` automatically scrubs provider keys, Bearer tokens, and auth signatures from all error traces and logs.
- Settings API never exposes raw API credentials, only boolean configuration statuses.

---

## 📄 License & Architecture

Detailed architectural specifications, state machines, and event contracts are documented in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

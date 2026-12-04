# Pocket Engineer — API-Only Social Publishing & Cloud Scheduling Workflow

## 1. Core Policy (No Browser Automation on Social Media)
- Enforced in [`AGENTS.md`](../AGENTS.md) and `~/.gemini/config/skills/pocket-engineer-social-scheduler/SKILL.md`:
  - **Never** use browser automation on **Facebook**, **Instagram**, **Meta Business Suite**, **TikTok**, or **YouTube Studio**.
  - All social publishing uses **official authorized APIs** only.
  - Built-in browser automation is allowed **only** for editing the Google Sheet (using Name Box copy/paste; never `Ctrl+A` + `Backspace` on the grid).

## 2. Publishing Scripts (`scripts/`)
- **YouTube (`scripts/publish-youtube.mjs` + `scripts/setup-youtube-publish.ps1`):**
  - Uses **YouTube Data API v3** (`youtube.upload`, `youtube.force-ssl`, `yt-analytics.readonly`).
  - Uploads 1080p `.mp4`, uploads custom `thumbnail.png` (`thumbnails.set`), sets `selfDeclaredMadeForKids: false`, and supports immediate `public` or scheduled `private` + `publishAt` (`+08:00`).
- **Meta — Facebook & Instagram (`scripts/publish-meta.mjs`):**
  - Uses **Meta Graph API v23.0** (`instagram_content_publish`, `pages_manage_posts`, `publish_video`, plus analytics scopes).
  - **Instagram (`--platform ig`):** Publishes full 1080p Reels using `video_url` and `cover_url` (`https://drive.usercontent.google.com/download?id=<DRIVE_ID>&export=download&confirm=t`) from the shared `Pocket Engineer Reels` Google Drive folder (`Anyone with the link - Viewer`).
  - **Facebook (`--platform fb`):** Uploads `.mp4` via `/{page_id}/video_reels` (supports immediate or `SCHEDULED` + `scheduled_publish_time`).
- **TikTok (`scripts/publish-tiktok.mjs` + `scripts/setup-tiktok-publish.ps1`):**
  - Uses **Official TikTok Content Posting API v2** (`video.upload`, `video.publish`, plus analytics scopes) with `is_aigc: true`.
  - Production app (`awummk3lc1hgw8bt`) is submitted for Direct Post review (with `privacy.html`, `terms.html`, and verification file hosted on `dell-eight/pocket-engineer-callback`). Currently `.env` uses Sandbox keys; once approved, swap to Production keys and set `ENABLE_TIKTOK=true`.

## 3. Automated 3x/Day Cloud Scheduler (GitHub Actions)
- **Workflow:** [`.github/workflows/social-schedule.yml`](../.github/workflows/social-schedule.yml) (runs on `0 1 * * *`, `0 6 * * *`, `0 11 * * *` UTC = **9:00 AM**, **2:00 PM**, **7:00 PM PHT** daily, even when the local PC is turned off).
- **Orchestrator:** [`scripts/social-cron.mjs`](../scripts/social-cron.mjs):
  1. Exports live Google Sheet CSV + XLSX (`1pMNY-OSZk2ZQ6lV9xXIo8lOWDxRV1MnUs-W7IWOLaaI`) to read `Date` (`A`), `Slot` (`B`), `Topic` (`C`), `Title` (`D`), `Caption` (`E`), statuses (`F–I`), and Drive IDs (`J`, `K`).
  2. Matches strictly on today's `Asia/Manila` `Date` + nearest `Slot` (`±90 min`).
  3. **Safe status rules:**
     - **Instagram (`G`):** Publishes when `Ready` or `Scheduled` (skips if hook is already live on IG).
     - **Facebook (`F`), YouTube (`I`), TikTok (`H`):** Publishes **only** when `Ready` (skips `Scheduled`/`Posted`/`Skip` so pre-scheduled rows aren't double-posted; TikTok only runs when `ENABLE_TIKTOK=true`).
  4. Calls `PE_SHEET_WEBHOOK_URL` (`action: "updateStatus"`) to mark published cells **`Posted`** in Google Sheets (Apps Script `doPost` handles `updateStatus` for `facebook: 6, instagram: 7, tiktok: 8, youtube: 9`).

## 4. Current Content Planner State (as of 2026-12-05)
- **Rows 8–22:** Live/Posted across YouTube, Instagram, Facebook, and TikTok.
- **Rows 23–28 (`2026-12-05` & `2026-12-06`):**
  - YouTube: Scheduled via YouTube Data API (`I23:I28 = Scheduled`).
  - Facebook & TikTok: Marked `Scheduled` (GitHub cron skips them).
  - Instagram (`G23:G28 = Scheduled`): GitHub Actions auto-publishes each slot at 9 AM / 2 PM / 7 PM PHT and flips `G23:G28` to `Posted`.
- **Row 29+ (`2026-12-07` onward):** Marked `Ready` — GitHub Actions auto-publishes IG, FB, and YT 3x/day and marks them `Posted` (plus TikTok once Production review is approved and `ENABLE_TIKTOK=true` is set).

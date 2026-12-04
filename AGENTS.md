<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Pocket Engineer Social Media Publishing Policy (Authorized APIs Only)

- **Never use browser automation** (`chrome-devtools` MCP or `browser` subagent) to upload, schedule, or interact with **Facebook**, **Instagram**, **Meta Business Suite**, **TikTok**, or **YouTube Studio**.
- **Google Sheets exception:** The built-in `browser` subagent (`Model: "flash"`) may be used **only for editing the Content Planner Google Sheet** (never for any social media site). Use the Name Box copy/paste method (`Control+C` from an existing status cell -> Name Box target range -> `Control+V`); never press `Control+A` + `Backspace` on the grid.
- Always use the **official authorized APIs** and CLI scripts in `scripts/`:
  - **YouTube (`YouTube Data API v3`):** `node scripts/publish-youtube.mjs` (OAuth setup: `scripts/setup-youtube-publish.ps1`).
  - **TikTok (`Official Content Posting API v2`):** `node scripts/publish-tiktok.mjs` (OAuth setup: `scripts/setup-tiktok-publish.ps1`).
  - **Facebook & Instagram (`Meta Graph API`):** Use official Meta Graph API once `pages_manage_posts` / `instagram_content_publish` are enabled (or manual upload by the user in Meta Business Suite). Never automate Meta Business Suite in a browser.
- Credentials and refresh tokens live in `.env` (`PE_YOUTUBE_*`, `PE_TIKTOK_*`, `PE_META_*`).

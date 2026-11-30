# One-time setup (about 10 minutes, done by you in your Google account)

Use the Google account that **owns the content sheet** for all three parts.

## 1. Google Drive for Desktop
1. Install it from https://www.google.com/drive/download/ and sign in with the sheet owner's account.
2. It adds a drive (usually `G:`). Reels go to this Drive folder: https://drive.google.com/drive/u/3/folders/1tOg7tMTLVj_cR9s5TEvzQFFdcZclGxoT
   If it is not already in your My Drive, right-click it in Drive > **Organize > Add shortcut**, so it appears under `G:\My Drive`.
   Set `PE_DRIVE_DIR` (step 3) to that folder's path on `G:`.

## 2. The sheet webhook (Apps Script)
1. Open the content sheet > **Extensions > Apps Script**.
2. Replace everything in `Code.gs` with the contents of `apps-script/Code.gs` from this folder. Save.
3. In the function dropdown pick **setup** > **Run**. Approve the permissions (Google warns because it is your own
   unverified script: Advanced > Go to project). Open **Execution log** and copy the secret it printed.
4. **Deploy > New deployment** > type **Web app**: Execute as **Me**, Who has access **Anyone**. Deploy and copy the
   Web app URL (ends in `/exec`).
   "Anyone" only means the URL can be called without a Google login; every call without the secret is rejected.
5. Later edits to `Code.gs`: **Deploy > Manage deployments > edit > Version: New version**, so the URL stays the same.

## 3. The repo `.env` (git-ignored; never commit it)
Add three lines to `C:\Repo\Pixel-Art-Office\.env`:
```
PE_SHEET_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
PE_SHEET_SECRET=<the secret from step 2.3>
PE_DRIVE_DIR=G:\My Drive\Pocket Engineer Reels
```

## 4. Check
```
node .claude/skills/pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs --headers
```
It prints the sheet's columns. The script matches columns by name (Title, Caption, Hashtags, Status, Schedule or
Date + Time, Platforms, Video Link, File Name, Duration, Format, Post Settings, Local Path, Created, Notes, and common
variants). An empty sheet gets those headers on the first log.

## What Gemini should do with a row
Post rows whose Status is **Ready to post** at their Schedule time (Asia/Manila), using the Caption as written, the
Video Link file, and the Post Settings. Then set Status to **Posted** (or **Scheduled** if it scheduled it in Meta).

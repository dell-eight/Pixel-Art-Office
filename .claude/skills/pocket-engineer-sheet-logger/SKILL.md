---
name: pocket-engineer-sheet-logger
description: Use right after a Pocket Engineer reel or Lemo "Pocket Engineer Reel" film is finished and verified, to hand it to posting. Writes post.json next to the video, copies the video into the synced Google Drive folder, and adds a row to the content Google Sheet with caption, hashtags, Drive link and the next free post slot (9:00, 14:00 or 19:00 Asia/Manila). Gemini posts from that sheet; Claude does not post.
---

# Pocket Engineer sheet logger

The content sheet is the hand-off between Claude (makes the reel) and Gemini (posts it). Every finished reel gets
one row. **Claude does not post to social media in this workflow**; it only fills the sheet.

Sheet: https://docs.google.com/spreadsheets/d/1pMNY-OSZk2ZQ6lV9xXIo8lOWDxRV1MnUs-W7IWOLaaI/edit (tab gid 0).
Drive folder (every finished video is uploaded here): https://drive.google.com/drive/u/3/folders/1tOg7tMTLVj_cR9s5TEvzQFFdcZclGxoT
`PE_DRIVE_DIR` must be the Google Drive for Desktop path of exactly this folder.

## When
Automatically, as the last step of delivery, once the final MP4 is in `C:\PocketEngineer_Outputs\...` and has passed its
checks. Do not ask the user whether to log it; do it and report the row and slot.

## Steps
1. Write `post.json` in the film's output folder (next to the final video):
   ```json
   {
     "title": "How a combination lock knows your code",
     "topic": "Combination lock",
     "hook": "A combination lock has no memory. So how does it know your code?",
     "caption": "<the full caption, formula below>",
     "hashtags": "#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM",
     "video": "C:\\PocketEngineer_Outputs\\Lemo - Combination Lock\\combination-lock.mp4"
   }
   ```
   `video` is the final, verified file (newest version). `title` must be unique per film: it becomes the Drive file name and
   the key that stops a re-run from adding a second row.
   Caption formula (same as the publisher skill; never invent facts not in the film's script):
   ```
   <hook as a question>

   <one-line answer>

   What machine should we slice open next? 👇

   #PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM
   ```
2. Run: `node .claude/skills/pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs "<film folder>"`
   - It copies the video into `PE_DRIVE_DIR` (Google Drive for Desktop), adds the row with status **Ready to post**,
     post settings for Gemini (Reel + Story, Public, AI label on, no added music) and the next free slot, then waits
     for Drive to finish uploading and fills the video link.
   - Re-running for the same title updates that row and keeps its slot and status. Safe to repeat.
   - `--dry-run` shows the row without sending anything; `--headers` lists the sheet's columns.
3. Report to the user: row number, scheduled slot, Drive link (or that it is still syncing), and any `no sheet column for`
   note (that field was not written because the sheet has no matching column).

## Local Path column (for Antigravity)
Column **Local Path** (after Notes) holds the video's path on this machine, e.g. `C:\PocketEngineer_Outputs\refrigerator\refrigerator.mp4`.
The poster (Antigravity) must read the file from that path and must not download it from Drive. It is written
automatically from `post.json`'s `video`. Tell Antigravity: "use the file at the Local Path column, do not download".

## Slots
The Apps Script picks the earliest of 09:00 / 14:00 / 19:00 (Asia/Manila), at least 60 minutes from now, that no other
row already holds. Change times in `CONFIG.SLOTS` in the Apps Script, not here.

## If it fails
- `PE_SHEET_WEBHOOK_URL ... must be set` / `unauthorized`: one-time setup is not done or the secret is wrong. See SETUP.md;
  the user does those steps in their own Google account. Never ask for or type their Google password.
- `Drive folder not found`: Google Drive for Desktop is not running or `PE_DRIVE_DIR` is wrong.
- Still `syncing` after 20 minutes: tell the user; re-run the same command later to fill the link.
- Never write the secret into any tracked file. It lives only in the repo `.env` (git-ignored).

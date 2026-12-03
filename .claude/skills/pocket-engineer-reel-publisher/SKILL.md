---
name: pocket-engineer-reel-publisher
description: Use when the user asks to post a finished Pocket Engineer reel to Facebook (or to fix or replace an already-posted one). Covers the caption formula, the Meta Business Suite reel flow in the built-in browser, what the user must do by hand (sign-in, picking the file), the settings that were decided, post-publish checks, and the confirmation rules for publishing and deleting.
---

# Pocket Engineer reel publisher

Publishing is public and hard to undo, so the user's go-ahead is required. Once they say to post (or "delete and
repost"), you may do the whole flow without asking again, **except** where this skill says to stop and ask.

## Before you start
- Which file: the newest `Episode N - <machine> FINAL vX.mp4` in `Final Output` unless the user names another. Run
  `pocket-engineer-reel-editor/scripts/verify.mjs` on it; if anything FAILs, say so and offer to fix first.
- Caption: use the plan's `post_caption`. Formula (do not improvise):
  ```
  <hook as a question>

  <one-line answer>

  What machine should we slice open next? 👇

  #PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM
  ```
  Episode 2's example: "Why does a toilet flush when there's no pump anywhere in it?" / "Because the hidden pipe in the base
  fills completely with water and turns into a siphon — and falling water drags everything behind it."
  Never invent stats, brands or claims that are not in the plan's facts.
- **Thumbnail (never skip, for posting AND scheduling):** every reel must go out with its dedicated thumbnail, not an auto-picked frame. Find it in
  the film folder (`<film folder>\thumbnail.png`) or the sheet (column **Thumb Local Path** `N`, Drive link in **Thumbnail** `K`). If it does not exist yet,
  make it first with the `lemo-thumbnail` skill (and fill both sheet columns). Do not post or schedule until the cover step below is done.
- **Instagram cover is phone-only (the user's rule).** The Instagram reel cover can only be set in the Instagram phone app, so never try it on
  desktop. For every Instagram post or schedule, tell the user to set the cover on their phone and hand them what they need: the thumbnail's
  Drive link (sheet column **Thumbnail**, the Drive `Thumbnails` folder) so they can open or save it on the phone. Facebook is the only
  cover you set yourself (cover step below). Say plainly in the report that the Instagram cover is theirs to set.
- Target: the **Pocket Engineer** Page (Meta Business Suite asset id `1421239844413926`). Format: **Reel** (Facebook treats every video as a reel).

## What you cannot do, and what the user must do
- **Sign-in.** Never type a password. If the built-in browser shows the Meta login page, ask the user to sign in themselves
  ("Continue with Facebook") and show the pane first (Ctrl+Shift+B in the Claude app). Reload after they say they are done.
  Claude in Chrome may be offered if its extension is connected; check with `tabs_context_mcp`, do not assume.
- **Picking the video.** The browser tools cannot drive the native file dialog and the Chrome upload tool is capped at 10 MB
  (the reel is about 90 MB). Click **Add Video** to open the picker, then ask the user to choose the file: tell them to paste the
  full path into the File name box and press Enter, or drag the file from File Explorer onto the Media box. Verify afterwards
  from the page text that the **exact file name** and `1080 x 1920` appear at 100%. A wrong or missing upload must be caught here.
- **Native dialogs are invisible to you.** Ask the user whether the picker is open instead of guessing.

## The flow (Meta Business Suite, built-in browser)
1. Go to `https://business.facebook.com/latest/reels_composer/?ref=biz_web_home_create_reel&asset_id=1421239844413926&context_ref=HOME`
   (if a login page appears, see above). Confirm "Post to" shows **Pocket Engineer**.
2. Click the Description field and type the caption exactly (newlines included). Read it back with `javascript_tool`
   (`textarea.value`) and confirm it matches, including the emoji and all five hashtags.
3. Click **Add Video**, user picks the file, wait for 100% and check the name (above).
4. **Cover/thumbnail:** in the Edit step open the cover option ("Select cover" / "Thumbnail" > upload from device) and have the user pick the
   thumbnail file (same native-dialog rule as the video: paste the full path from the sheet's Thumbnail Local Path into File name, Enter).
   Verify the preview shows the new cover (title text and orange part visible) before continuing. Do the same when using **Schedule**.
   **Next** to Edit. Add **no audio** from Facebook's library (no music, ever, unless the user asks). Leave original audio volume at maximum. **Next**.
5. Share step. Required settings: **Share now**, visibility **Public**, remixing allowed (default). Leave "Closed captions"
   unchecked (the captions are burned in; a second set would double up). Leave groups, playlist and poll off.
   - **Share to story toggle:** it was off by default but got switched on during Episode 2 and the user then chose "Reel and story".
     Do not change it yourself. If it is on and you did not hear the user ask for a story, **stop and ask** ("reel only, or reel and story?").
   - The copyright check ("safe to publish") is optional; wait a few seconds for it, but a still-running check does not block posting.
   - **AI label: always choose it, checked, on every post** (the user's standing instruction). The Business Suite composer's Advanced
     settings has not shown the option (it only had Allow embedding and Tracking). If the AI label does not show there, switch to the
     Facebook reel composer `https://www.facebook.com/reels/create` (user-supplied fallback), redo the steps there (description,
     file pick, no audio, Share now, Public) and look for the AI label option on the final share step or in its advanced settings.
     Only say the label was applied once you have seen it checked on screen. If neither composer offers it, stop before Share and
     tell the user, instead of posting without it.
6. Click **Share**. A "Reel processing" dialog appears ("it will be published and you will be notified"): click **Done**.
   That means *submitted*, not *live*.

## After posting
- Report: what was posted, to which Page, settings, and that it is processing. Do not say it is live until you have seen it.
- Confirm it exists: the Page's Reels tab `https://www.facebook.com/profile.php?id=<page profile id>&sk=reels_tab`
  or Business Suite > Content > Published. A reel's own URL looks like `facebook.com/reel/<id>`.
- **Quality expectations.** A new reel is first served at low resolution (the player showed 360x640 in a small pane);
  HD renditions arrive later. Tell the user to judge sharpness on their phone an hour or two after posting, not in the first minutes.
  If it is still soft then, the cause is the 720-768 px source art (see the editor skill), not the upload.
- Optional cross-posts: the same file goes to TikTok, YouTube Shorts and Instagram. Offer, do not do unasked. Post time is a hypothesis
  (one post a day, same time, Asia/Manila); scheduling goes through the **Schedule** option in the Share step if the user wants it.

## Replacing a posted reel (delete and repost)
Facebook cannot swap the video of an existing reel. Only when the user has said "delete and repost" (or equivalent) for that reel:
1. Open the specific reel URL (confirm the caption and the "Pocket Engineer" Page on screen: **never delete by position in a list;**
   Episode 1's kettle reel sits next to it with real views).
2. `...` menu on the reel > **Delete** > confirm **Delete**.
3. Reload the reel URL: "This content isn't available" confirms it is gone.
4. Run the flow above with the new file. Note what was deleted in your report.

## Never
- Never enter credentials, tokens or payment details; never boost, run ads, or change Page settings.
- Never publish a version the user did not name or approve; never delete anything the user did not name.
- Never add music, hashtags beyond the five, or caption text that is not the plan's.
- Never say "posted" when Facebook only said "processing"; never claim to have watched it playing on Facebook.

---
name: lemo-thumbnail
description: Use after any Pocket Engineer / Lemo-Opuscar reel is finished (the lemo-opuscar skill, "Pocket Engineer Reel" style), or when asked for a thumbnail, cover or poster for a reel. Follows pocket_engineer_thumbnail_design_guide: a dedicated cutaway composition built from the film's own drawing code (same object and mechanism as the video), charcoal #171B22 ground, orange key component, electric-blue #168BFF air/sound/water, a 2-5 word title in white with one orange word. No Gemini or other image generator. Saves thumbnail.png (1080x1920) in the film folder, copies it to the Drive Thumbnails folder and fills the sheet's Thumbnail column.
---

# Lemo thumbnail (Pocket Engineer guide style)

Make this for every delivered reel, without asking. Source of truth: `C:\Users\User\Downloads\pocket_engineer_thumbnail_design_guide (1).md`
(BIG OBJECT + HIDDEN MECHANISM + VISUAL SURPRISE; one dominant object; the hidden mechanism is the star; make people curious, not confused).
**Do not use Gemini or any other image generator.** The thumbnail is rendered from the film itself, so it can never show a part
the video does not show.

## How it works
`scripts/reel-thumb.mjs` loads the film's own `index.html`, overrides its functions, and renders one dedicated frame:
- strips captions, hook, part-label text, scope panel, progress bar and end card (text calls are muted; the camera and background are replaced)
- charcoal radial ground `#171B22`, camera re-framed by `zoom`, `dx`, `dy` so the cutaway is big, centred and clear of the title
- the film's `AIR` colour is replaced by electric blue `#168BFF` when the film defines one
- optional orange glow on the key component (`glow:[x,y]`, screen px)
- the title: Montserrat ExtraBold, off-white `#F4F4F0`, **one orange `#FF5A1F` word**, black outline, 2 lines, at the top

## Workflow for a new reel (do it yourself, no questions)
1. **Pick the idea.** Object = the film's machine, mechanism = the cutaway part that explains the video's one idea, key component =
   the part the film highlights in orange. Title = 2-5 words that raise a question (e.g. `NOISE ERASES NOISE?`, `IT DOESN'T MAKE COLD`,
   `WHERE DOES IT GO?`); never repeat the long hook. One orange word.
2. **Find the frame.** Contact frames without any title:
   `node reel-thumb.mjs "<film folder>" --probe "<out dir>" 2 5 8 11 14 17 20 23 26 29 32 36`
   then tile them with ffmpeg and look. Choose a time `t` where the cutaway and the key part show clearly, there is **no orange part-label
   pill** (pills are shapes, they can't be muted) and no dissolve or wipe.
3. **Write the opts** `scripts/opts/<name>.json`: `{ "t", "zoom", "dx", "dy", "glow"?, "words":[...], "orange":<index> }`.
   `zoom` <1 fits tall or wide machines; `dy` > 0 pushes the subject down below the title; `dx` < 0 moves it left, > 0 right.
   Keep the whole object inside the frame; nothing important in the bottom 20% or under the title.
4. **Render** `node reel-thumb.mjs "<film folder>" scripts/opts/<name>.json` -> `<film folder>\thumbnail.png`. View it, then at 360 px wide.
5. **Check** the guide's quality checklist: object recognizable, cutaway clear, key part easy to find, orange and blue have a purpose,
   one focal point, short readable text, calm background, honest to the video. Fix `t`/`zoom`/`dx`/`dy`/title until it passes.
6. **Hand off.** Put `"thumbnail": "thumbnail.png"` in `post.json`; `pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs` copies it to
   `<PE_DRIVE_DIR>\Thumbnails\<title>-thumbnail.png`. When Drive has synced, get the file's id from the Drive folder
   `1RvqdIhfz7MmXmRfPS9QUaToFcn7cq7l5` (Chrome: `[data-id]` rows) and write `https://drive.google.com/file/d/<id>/view` into the row's
   **Thumbnail** column (P) and the local file path (`<film folder>\thumbnail.png`) into the **Thumbnail Local Path** column (Q) of sheet `1pMNY-OSZk2ZQ6lV9xXIo8lOWDxRV1MnUs-W7IWOLaaI`, tab "Content Schedule", with the Sheets tool.
   If `G:` isn't mounted, start `C:\Program Files\Google\Drive File Stream\<version>\GoogleDriveFS.exe`. Never post or publish.

## Posting and scheduling
A reel is never posted or scheduled without its thumbnail. `pocket-engineer-reel-publisher` has a mandatory cover step; if
`<film folder>\thumbnail.png` or the sheet's Thumbnail / Thumbnail Local Path cells are missing, make them here first.
Instagram covers can only be set on the user's phone: for Instagram posts, point them to the Drive link in the Thumbnail column.

## Notes
- Works for the film page families seen so far (`render(t)` + `camAt`/`cam`/`renderScene`, `ground`/`bg`, `overlays`/`scope`). If a new film page
  names things differently, adapt the override block in `reel-thumb.mjs` rather than editing the film.
- Existing opts for the 9 first reels are in `scripts/opts/` as worked examples.
- Rule from the guide: the thumbnail may be 3D-polished later, but accuracy to the video always wins over looks.

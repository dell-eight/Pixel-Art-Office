# CapCut, MCP and ffmpeg gotchas (all hit for real on Episode 2)

## Why the final render is ffmpeg, and CapCut is only used for auto captions
CapCut's effects, transitions and SFX libraries need its UI and cloud, and the capcut MCP cannot touch them or export.
So: CapCut produces the **auto-caption word timings** (`caps.mjs` reads them), ffmpeg does the edit. The CapCut draft is a
by-product, not the deliverable. Do not promise a CapCut-editable timeline of the finished edit.

## Getting auto captions
Best route (no MCP): in CapCut, new project, Import the voiceover from an ASCII path, drag it to the timeline
(mouse down on the tile, several small mouse moves, mouse up; a plain drag action does nothing), then Captions >
Auto captions > Spoken language English > Generate. Wait ~10 s for autosave, quit CapCut (Menu > Quit; closing
the window only minimises it), then run `caps.mjs`.
Alternative: build the draft with the capcut MCP, then run `fix-draft-audio.mjs` (below).

## capcut MCP traps
- **Quit CapCut fully** (Menu > Quit) before editing any draft file. The MCP only checks the process list; CapCut also
  holds a `.locked` file and overwrites on exit.
- **CapCut loads `Timelines/<id>/draft_content.json`, not the root `draft_content.json`.** Patch both, or edits vanish.
- **Track indexes come from the template draft** (cloned from `1128`): 0 video, 1 text, 2 sticker, 3 video, 4 audio.
  Pass `trackIndex` explicitly or media lands on the wrong track type (audio on a video track, images on a text track).
- **`capcut_add_audio` writes an unusable audio material** (type `audio`; CapCut rewrites it to `none` and shows no waveform).
  Fix with `scripts/fix-draft-audio.mjs`.
- **`capcut_add_text` says "no text template found"** because the template's captions have material type `subtitle`, not `text`.
  Do not hand-add captions through the MCP; ffmpeg draws them.
- `capcut_add_video` copies the template clip's duration (4.1 s) onto the new material. Speed/duration values from the MCP
  are not trustworthy; another reason the edit is rendered in ffmpeg.
- Project list thumbnails/durations on CapCut's home screen are stale copies of the template. Ignore them.
- CapCut export dialog **remembers the last folder** (it pointed at Episode 1). If you ever export from CapCut, set the
  folder, resolution (1080P, not the 2K default) and bit rate (Higher) yourself. File dialogs there reject typed paths
  except in the "File name" box: navigate with the Up button and double-clicks.
- Computer-use needs `capcut.exe` granted as well as "CapCut", otherwise its window is masked in screenshots.

## ffmpeg 9 traps
- `-filter_complex_script` is gone: use `-/filter_complex graph.txt`.
- `xfade` needs matching timebases; `concat` outputs 1/1000000, so `settb=expr=1/30,setpts=N/(30*TB)` after every concat.
- `crop` windows must stay inside the frame: `cx, cy` must lie in `[0.5/z, 1-0.5/z]` (the script clamps).
- Use `textfile=` for every drawtext string (apostrophes and colons otherwise break the graph).
- Keep every path ASCII: copy assets into `workDir` first (`prep.mjs`).
- The `whisper` filter exists but needs a model file we do not have, so word timings come from CapCut's auto captions.
- Re-muxing new audio under an existing picture needs no re-encode: `ffmpeg -i v.mp4 -i a.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k out.mp4`.

## Quality facts (measured)
- Stills are 768x1376, Vidu 720p clips are 718x1286: everything is upscaled to 1080x1920 (about 1.4x) so softness is
  baked in. Each 1.1x punch-in adds more. The real fix is upstream: regenerate key stills at 2K and use a higher Vidu resolution.
- Film grain at the same encoder quality made the file ~5x larger (181 MB vs 34 MB per 12 s). Facebook recompresses to a few
  Mbps, so grain competes with real detail. Grain stays off.
- A new Facebook reel is first served at low resolution (the player picked 360x640 in a small pane); HD renditions arrive later.
  Judge quality on a phone an hour or two after posting.

# Pixel-Art Office: employee skills (Pocket Engineer playbook)

The 8 employees now work to the Pocket Engineer playbook (Episode 1, Electric Kettle): one everyday machine per episode, a 55-60 second vertical 3D cutaway reel, 10 shots, about 130 words.

- **Source of truth for the prompts:** `src/shared/pocketEngineerSkills.ts`. `prisma/seed.ts` writes them as **SkillVersion v2** and sets `activeVersion = 2`. The original prompts stay as **v1** and are one click away in the skill editor's rollback.
- **Series constants** (master style prompt, avoid line, accent `#FF5A1F`, hashtags, CTA, voice settings, file naming): `src/shared/pocketEngineer.ts`. Format numbers: `PE_REEL` in `src/shared/schemas.ts`.
- **Checklists:** `PE_CHECKLISTS` in `pocketEngineerSkills.ts`, re-exported as `EMPLOYEE_CHECKLISTS`.
- **The shape of every reel:** hook (3 s) -> object intact (5 s) -> slice open (15 s) -> follow one thing through (20 s) -> payoff + "Follow Pocket Engineer for more machines, sliced open."

---

## 1. Pip, Producer (id: producer)

- Provider: text LLM with search grounding (Gemini). Params: temperature 0.8, top_p 0.95, JSON on, grounding on.
- Job: pick ONE everyday machine and ONE idea. Designs vary by brand, so keep the mechanism general. Output `episodeNumber`, `machine`, `oneIdea`, `thingToFollow` (water / heat / electricity / force) and a 3-second hook question.
- Keeps the 60-day repeat rule and the weighted candidate scoring (reject safety < 3 or feasibility < 3).
- Output schema: `PeEpisodeIdea`.

## 2. Sam, Scriptwriter (id: scriptwriter)

- Params: temperature 0.85 for the draft, 0.4 for the repair pass, JSON on.
- 55-60 s, about 130 words (115-145), hook question in the first 3 s, the 5-part shape, written as **10 shot lines**, closing line = the CTA verbatim.
- Narration matches the picture line by line; terms the picture cannot show become on-screen captions; respellings for hard words.
- 3-5 shots are `vidu` (start -> end), the rest are `still`, `hardcut` or `reverse`. No Gemini/Vidu prompts yet (they follow the anatomy check).
- Output schema: `PeEpisodePlan`.

## 3. Dan, Art Director (id: artDirector)

- Params: temperature 0.4, JSON on, vision on, grounding on.
- Owns the **anatomy** (parts sheet, must-not-draw list, simplifications) and the **shot design**: master style + shot + avoid line; exactly one orange part per shot; close-ups stay inside the machine; parts stay where they really are; start/end pairs differ obviously and everything unrelated is identical.
- Vidu prompts are short and physical: name the one moving part, everything else stays still, camera static, no zoom.
- Output schema: `PePartsSheet` (anatomy arrives in a later phase).

## 4. Mia, Illustrator (id: illustrator)

- Provider: Gemini image, 9:16, 2K.
- One session per episode. Shot 1 is the reference; later images attach it with "same [machine], same style and same background as the first image". A `-end` image is an edit of its `-start` ("same image, camera angle and framing, change only this"). Close-ups also attach the approved wide shot.
- Output schema: `KeyframeSpec`.

## 5. Kai, Animator (id: animator)

- Provider: Vidu Start-End to Video. Only the 3-5 hero shots are animated.
- Short physical prompts; one stricter retry; then a hard-cut fallback (flagged).
- Output schema: `ClipSpec`.

## 6. Vox, Voice Actor (id: voiceActor)

- Provider: ElevenLabs only, no fallback voice. Voice `uFIXVu9mmnDZ7dTKCBTX`; stability 0.50, similarity 0.75, style 0, speed 1.0.
- One pass of the whole script, respellings applied, word-level timestamps.
- Output schema: `VoiceSpec`.

## 7. Eve, Editor (id: editor)

- Builds the **CapCut edit kit** and checks the **export file**; she does not finish the video in FFmpeg.
- Edit order: voice, shots, word captions, SFX, music, film grain, 2 s end card ("Follow for more machines.").
- Export check: 1080x1920, H.264, 30 fps, AAC 48 kHz stereo >= 128 kbps, -14 to -16 LUFS, peaks -1 to -4 dBFS, captions >= 10% clear of the bottom.
- Output schema: `EditorSpec`.

## 8. Sol, Social Manager (id: socialManager)

- Post text formula: hook question, one-line payoff, the CTA line, then `#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM`.
- AI label on; one post a day at the same time via Meta Planner (Asia/Manila, a hypothesis), then reuse on TikTok / Shorts / Instagram. Never posts without human approval.
- Output schema: `Social`.

---

## Quality checklists

See `PE_CHECKLISTS` in `src/shared/pocketEngineerSkills.ts`; they are shown per employee in the UI.

## Failure handling (unchanged)

- Invalid JSON: auto-retry up to 2 times with the validation error appended.
- A failed plan audit (timing, word count, shot rules) gets one repair pass at temperature 0.4.
- 3 failures: the job goes to error and the employee's bubble shows a red exclamation.

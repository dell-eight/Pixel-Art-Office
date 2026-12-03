# Pocket Engineer series voice (reuse for every reel)

- Voice: ElevenLabs "Jarnathan - Confident and Versatile", voice ID `uFIXVu9mmnDZ7dTKCBTX` (ID taken from the planner skill; name match not verified)
- Model: `eleven_v4` ("Eleven v4")
- Settings used for the espresso reel: stability 0.25, similarity 0.75, style 0.35, speed 1.0
  (Episodes 1-2 used stability 0.50, style 0). Lower stability = more expressive.
- Pacing: gaps between sentences are cut to 0.32 s by `gen-voice.mjs` (long pauses were "boring").
- Script style: hook as a statement or question, short sentences, a few emphasis cues (CAPS word, "!", "..."), "Water. Heat. Pressure." style payoff.
- Outro line (fixed, last spoken line of every reel, exactly): "Follow Pocket Engineer for more machines, sliced open." (user-decided 2026-12-03; replaces "Follow Pocket Engineer to see how everyday things work."). End-card text matches: FOLLOW / POCKET ENGINEER / for more machines, sliced open.
- API key: `ELEVENLABS_API_KEY` in `C:\Repo\Pixel-Art-Office\.env`. Never print it or copy it into files.

## Use
1. Put `script.json` (`voiceId`, `hook`, `keywords`, `labels`, `lines`) and the copied `timing.js` + `gen-voice.mjs` in the film folder, with an empty `voice/` folder.
2. `EL_STABILITY=0.25 EL_STYLE=0.35 node --env-file=C:/Repo/Pixel-Art-Office/.env gen-voice.mjs`
3. It writes `voice/voice.mp3` and exact word timings `voice/words.json` (character timestamps from ElevenLabs).

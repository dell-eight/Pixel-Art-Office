# Sound Effects (SFX) Library

This directory holds the short sound effects used by Eve (Editor) in **Build-Up Explainer Mode**.

## Available Effects:
- `whoosh.wav`: Fast transitional swoop played during rapid beat changes or item appearances.
- `clunk.wav`: Solid mechanical, wooden, or clay placement impact sound.
- `splash.wav`: Liquid, water, or ambient burst sound.
- `pop.wav`: Crisp snap or item popping into existence.

## Conventions:
- Sample rate: 44.1 kHz, 16-bit PCM WAV.
- Timing: Triggered at beat transitions or aligned with visual action cues defined in Sam's script `sfxTags`.
- Mixing: Ducked against voiceover narration so speech remains crisp and clear (-16 LUFS overall).

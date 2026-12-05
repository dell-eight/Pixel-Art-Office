# Pocket Engineer — How We Make a Video (End to End)

A plain-language walkthrough of the whole pipeline: **choosing the topic → writing the script and planning the visuals → producing the video → making the thumbnail → logging and publishing.**

This guide *explains and ties together* the working rules. The rules themselves live in these files, which stay the source of truth if anything here ever disagrees:

| What | Where |
|---|---|
| Topic and script rules (the playbook) | `docs/pocket-engineer-content-playbook.md` |
| Visual style of the reel (Lemo style) | `~/lemo-my-styles/pocket-engineer-reel/STYLE.md` |
| Photoreal episode planning | `.claude/skills/pocket-engineer-episode-planner/SKILL.md` |
| Edit, captions, sound, export | `.claude/skills/pocket-engineer-reel-editor/SKILL.md` |
| Thumbnail | `.claude/skills/lemo-thumbnail/SKILL.md` |
| Voice | `.claude/skills/pocket-engineer-reel-editor/voice/VOICE.md` |
| Publishing | `scripts/publish-*.mjs`, `scripts/social-cron.mjs`, `.github/workflows/social-schedule.yml` |

---

## 1. The big picture

**Pocket Engineer = everyday machines, sliced open and explained.** Each video is a 30–40 second vertical (9:16) reel, hard limit 45 s, that cuts an ordinary object in half and shows the viewer something they never knew was happening inside.

The growth loop behind every decision:

> Publish useful, entertaining videos → platforms recommend them → strong hooks and clear visuals hold attention → viewers follow → recurring series bring them back → study results → make the next batch better.

**Quality beats volume.** Two excellent videos beat three rushed ones; drop from three posts a day to two before quality slips.

### Pipeline at a glance

```
1. PICK TOPIC        sheet duplicate check → slot → pillar → assumption vs reality → score ≥ 9/12 (WOW, Visual, Accuracy = 2)
2. WRITE SCRIPT      one idea → hook / curiosity / mechanism / aha / follow → engagement gate
3. PLAN VISUALS      parts sheet, shot list, one orange part per shot, accuracy check
4. VOICE             ElevenLabs "Jarnathan", fixed outro line
5. BUILD THE VIDEO   Lemo film (drawn in code)  OR  photoreal episode (Gemini stills + Vidu clips)
6. EDIT + EXPORT     cuts timed to voice, word-by-word captions, SFX, no music, -15 LUFS
7. THUMBNAIL         rendered from the film's own drawing code, no AI image generator
8. LOG               copy to Google Drive, fill the content sheet row
9. PUBLISH           GitHub Actions cron, official APIs only, 3 posts a day
10. REVIEW           weekly metrics → next batch
```

Claude does steps 1–8 without asking the user to pick anything. The user's job is mainly to react to the result and to approve publishing rules.

---

## 2. How we choose a topic

Claude picks the topic itself and presents it with a one-line reason. The user is not asked to choose.

### 2.1 The WOW rule (overrides everything else)

Every video must make the viewer think: **"Wait… that's what's happening inside?!"**

- The slice-open must reveal something **surprising**: a hidden part, a counter-intuitive trick, an invisible process, or a reason the viewer never suspected.
- Do not just show *how* it works. Reveal *something people never knew was happening*.
- **Never pick an obvious subject.** If a typical viewer could guess the inside before the cut, drop or reframe the topic.
- Real example: the **can opener** was fully produced and then skipped on 2026-12-05 because the cutting is visible from outside. It was replaced by the **light switch** ("Your light switch can't stop halfway.").

### 2.2 Step 0 — Duplicate check (mandatory, before proposing anything)

1. Read the Content Planner Google Sheet (tab **Content Schedule**, from row 8 down, columns **C = Topic**, **D = Hook**, **J = Video**).
2. List the folders in `C:\PocketEngineer_Outputs\` for anything made but not yet logged.
3. A topic is a **duplicate** if the same object is already there under any status (Posted, Ready, Scheduled), even if worded differently ("Refrigerator" = "How a fridge keeps food cold").
4. A **sequel** is only allowed if it explains a clearly *different* mechanism of the same object (e.g. the washing machine's water-level sensor) **and** the user agrees or the first video was a proven winner.
5. If the sheet can't be read, stop and say so. Never pick blind.
6. Re-run the check on the winning topic right before production starts, and say "not in the content sheet" when presenting it.

### 2.3 Step 1 — Find the slot

Every video fills one of three daily posting slots (Philippine time). The slot decides the *role* of the topic:

| Slot | Role | Goal | Topic shape |
|---|---|---|---|
| **9:00 AM** | Everyday curiosity | Reach new viewers | Something everyone touched today. "How does X know / work?" |
| **2:00 PM** | Unexpected engineering | Shares | A design choice nobody noticed. "Why is X built like this?" |
| **7:00 PM** | Fascinating mechanism | Followers, returning viewers | A satisfying multi-step mechanism with a big aha |

The day's *category* comes from the weekly rotation:

| Day | 9 AM | 2 PM | 7 PM |
|---|---|---|---|
| Mon | Household | Mechanism | Surprising science |
| Tue | Technology | Everyday objects | Engineering mystery |
| Wed | Household | Physics | Amazing machines |
| Thu | Transportation | Mechanism | Hidden technology |
| Fri | Everyday objects | Science | Mind-blowing facts |
| Sat | Household | Experiments | Complex machines |
| Sun | Simple inventions | Mechanism | **Best storytelling topic of the week** |

### 2.4 Step 2 — Pick the pillar

Five content pillars; keep all five in the mix, none more than twice in a row in a day, each at least 3× a week during days 1–30.

1. **Everyday Engineering** — familiar appliances (fridge, elevator, AC).
2. **Hidden Mechanisms** — small parts inside ordinary objects (pen click, zipper, lock).
3. **Engineering Secrets** — surprising design choices (round manhole covers, domed soda can bottom).
4. **How Does It Know?** — sensors and control (smoke detector, motion light, seatbelt).
5. **Engineering That Feels Like Magic** — impressive systems (hydraulic lift, jet engine, water tower).

### 2.5 Step 3 — Assumption vs reality (mandatory gate)

Before any scoring, write five fields for each candidate. If any is weak, the topic fails, whatever its score:

| Field | Question |
|---|---|
| **Common assumption** | What does an ordinary person believe happens inside? |
| **Actual mechanism** | What really happens? |
| **The surprising gap** | Why is reality different from the assumption? |
| **Visual proof** | What will the viewer *see* that demonstrates the difference? |
| **Accuracy confidence** | Can we explain it correctly without guessing a part? |

Why this exists: the numeric score is self-graded and easy to inflate (the can opener probably "passed" it). A
believable *wrong* belief that most people hold is much harder to fake. A surprising object is not a surprising video;
the gap is the video. The fields go into `post.json` (`assumption`, `reality`, `gap`, `visual_proof`, `accuracy_note`).

### 2.6 Step 4 — Score 3–5 candidates (0–2 each, maximum 12)

| Criterion | 2 means | 0 means |
|---|---|---|
| **Familiar** | Viewer used it today | Never seen it |
| **WOW factor** | The inside is something they never knew was happening | They could guess it or already know |
| **Curiosity gap** | Answer is surprising or counter-intuitive | Answer is obvious |
| **Visual reveal** | A cutaway shows something moving that you can't normally see | Nothing to show but text |
| **Mechanism depth** | 3+ clear cause-and-effect steps | Fewer than 3 |
| **Accuracy confidence** | Mechanism is well documented and standard | Design varies a lot or is uncertain |

**To be produced:** total **≥ 9 / 12**, *and* **WOW = 2**, **Visual reveal = 2**, **Accuracy confidence = 2**. A 0 or 1 on any of those three drops the topic whatever the total. Ties go to the topic with the clearer visual.

### 2.7 Step 5 — Use evidence once it exists

- **Days 1–30:** explore. Spread across pillars and hook types.
- **Days 31–60:** weight toward pillars with the most follows, shares and saves. Make sequels to winners.
- **Days 61–90:** spend most time on proven pillars; answer audience questions; keep the look consistent.
- Comment questions and the user's own notes go to the top of the backlog.

The backlog (what is done, what is waiting) is the table in §6 of the playbook; weekly plans live in `docs/pocket-engineer-week-*.md`.

---

## 3. How we write the script

### 3.1 First, one idea

Before writing a word, state the video's **one idea in one sentence**. Everything in the script must serve it.

### 3.2 The five beats (30–40 s, hard limit 45 s)

| Time | Beat | What it does |
|---|---|---|
| **0–3 s** | **Hook** | A surprising fact, question or visual. On screen from frame 1, readable with sound off. No logo, no greeting. |
| **3–8 s** | **Curiosity** | Opens the gap: say what the viewer is about to discover ("…but a tiny valve decides everything"). |
| **8–25 s** | **Mechanism** | Slice it open. Follow **one thing** (water, air, heat, force, signal) through the parts, one orange part at a time. |
| **25–32 s** | **Aha** | Show the parts working together: the moment the hook's question is answered. |
| **32–40 s** | **Follow prompt** | Fixed outro line, tied to the series. |

Narration is about **75–100 words** for 30–40 s in the series voice.

**The outro line is always exactly:** *"Follow Pocket Engineer for more machines, sliced open."*

### 3.3 Hook formulas (rotate them; record which one was used)

1. **Myth flip** — "Your fridge doesn't make cold."
2. **Hidden question** — "How does a toilet know when to stop filling?"
3. **Design mystery** — "Why are manhole covers round?"
4. **Invisible action** — "Every time you click this pen, a tiny rotating cam…"
5. **Scale / number** — only with a verified number, never invented.
6. **"You've used this 1,000 times"** — "You press this every day and never see what it does."

Hook rules: the interesting part comes first; there is a clear curiosity gap; the video must pay it off; no clickbait, no exaggeration, no unchecked claim.

### 3.4 Writing rules that keep people watching

- Every line answers the question the previous line raised. A line that raises no new question or answer is cut.
- Short, spoken sentences. **Concrete verbs** ("pushes", "snaps shut", "pulls water up").
- No jargon the picture can't show. Technical names go in captions, not narration.
- **A visual change at least every 3–4 seconds** (new orange part, push-in, cut). Nothing static longer.
- **Tension, then release:** show the problem ("but then the tank would overflow…") before the solution.
- Say **"you"** and **"your"**: tie it to the viewer's own home.
- **Show the aha, don't only tell it:** the parts move together on screen at the moment the narration lands it.
- End on the payoff, then the follow prompt. No recap list, no "thanks for watching".

### 3.5 Engagement gate (all boxes ticked before production)

- [ ] WOW: the reveal is something most viewers never knew was happening
- [ ] The hook works as a still frame with the sound off
- [ ] The curiosity gap is stated by 8 s
- [ ] The video answers exactly what the hook promised
- [ ] 3+ visible cause-and-effect steps
- [ ] A clear aha moment between 25 and 32 s
- [ ] A visual change every ≤ 4 s
- [ ] Every claim is checked; simplifications are stated in the README
- [ ] 30–40 s (never over 45 s)
- [ ] Ends with the follow prompt, and a natural sequel idea is noted

If one fails, **rewrite first**. Don't start production on a script that fails the gate.

### 3.6 Accuracy always beats drama

Research how the mechanism really works *before* animating. Use the most common household design and say which one. Leave a part out rather than guess. State every deliberate simplification openly.

### 3.7 Per-video record

Each film's `post.json` (and README) records: `slot`, `pillar`, `hook_type`, `hook`, `one_idea`, `aha`, `sequel_idea`, plus the topic gate fields `assumption`, `reality`, `gap`, `visual_proof`, `accuracy_note`, so results can be compared later.

---

## 4. How the visual illustration is planned

The script and the pictures are planned **together**, shot by shot. The rule: *the picture shows what the voice says at the same moment.*

### 4.1 One orange part at a time

The core visual language of the series:

- The machine is sliced open on a dark slate ground.
- **Only the part being explained is orange** (`#FF5A1F`). Everything already explained falls back to neutral grey.
- Exactly **one** orange part per shot, and it's the part the narration is describing right then.
- **One accent colour only.** Never two.

### 4.2 Anatomy before art

Before any image is made, the plan must contain:

1. **Design choice:** the most common household version, named in one line (e.g. "standard two-piece gravity toilet with flapper valve, not pressure-assist").
2. **Parts sheet:** every visible part, its position, shape/material, what it connects to, whether it moves, how many there are, and whether it varies by brand.
3. **Do-not-draw list:** parts that don't exist in this design but AI models tend to invent (motors, gears, circuit boards, extra pipes, floating parts).
4. **Flagged uncertainties:** anything not sure is left out.

### 4.3 Shot list (7–8 shots) follows the five beats

| Beat | Shot idea |
|---|---|
| Hook (0–3 s) | **Inside first:** a close view of the mechanism already running (the mystery, not the answer), with the two-line hook over it |
| Curiosity (3–8 s) | A short beat on the intact object for the question, then the **slice-open wipe** restarts the mechanism from rest |
| Mechanism (8–25 s) | Follow one thing through the machine; cuts timed to each narration line |
| Aha (25–32 s) | The parts working together; a soft dissolve into the payoff |
| Follow (32–40 s) | End card: FOLLOW / POCKET ENGINEER / "for more machines, sliced open" |

For each shot the plan lists: time range, what's on screen, the ONE orange part, the source (still with a camera move, clip, or two stills with a hard cut), and the exact image filenames used.

### 4.4 Rules for the illustration itself

- Flat, straight-on side view of the cut face. Never a tilted, floating three-quarter view.
- Close-ups keep the cut walls in frame. Never a part floating on a plain background.
- Anything running behind the cut plane is drawn as a cut-open channel in its real place, or shown by cutting between shots. Never let the model invent an external pipe or free-falling stream.
- **State carries over:** if a tank is drained in shot 4, it stays drained until the shot that refills it.
- Start/end image pairs must differ **obviously** (empty → full, closed → open). Everything not animated stays identical.
- Keep the subject **above y = 1540** (px of 1920) so captions never cover the part being explained.
- **Camera:** pushes only, centred on the working part.
  - **Code-drawn (Lemo) films:** macro push-ins, about 2–2.5× on a part being introduced and up to ~3.5× on a tiny detail, then pull back for the aha. Vector art stays sharp at any zoom.
  - **Photoreal source art:** no zoom above 1.1× (never above 1.2×), because it is upscaled from ~720 px. If parts are too small, fix the art rather than zooming.

### 4.5 Visual style (locked; look v2 adopted 2026-12-05)

Reference implementation and before/after: `C:\PocketEngineer_Outputs\Pilot - visual upgrade (dishwasher)\`. Films made before
2026-12-05 use look v1 (flat, no outlines, pale water, closed-object opening) and stay as they are.

| Element | Rule |
|---|---|
| Frame | 1080 × 1920, 30 fps, dark slate ground (radial `#46525D` → `#222A31`), no grain |
| Machine | Matte, warm grey body `#CFC8BB`, neutral parts `#98A2AA`, translucent glass. Each part ringed in a darker shade of its own colour, with light/shaded bands and soft contact shadows; no black outlines or reflections. Subject fills ~75 % of the frame width |
| Accent | Orange `#FF5A1F` only: the active part (which also glows), keywords, labels, progress bar, end-card pill |
| Force | Electric blue `#2E9BFF`, glowing (additive): only what flows through the machine (water, air, heat, charge), never a part or text |
| Type | **Montserrat ExtraBold** only, all caps (except end-card tagline) |
| Captions | One word at a time, 112 px, white with 10 px black outline, keywords orange, at y = 1600 |
| Hook | 2 lines: small white (52 px), big orange (150 px) |
| Labels | Orange pill with white 64 px text, in the top safe area, 1.8–2.6 s, shown when the narration names the part |
| Progress bar | Thin orange line at y = 118 filling over the runtime |
| Safe zones | Top 250 px for labels/hook; bottom 10 % clear (platform UI covers it) |

---

## 5. How the video is produced

There are **two production routes**. Both end in the same look (the "Episode 2 reference" look) and the same delivery steps.

### Route A — Lemo film (code-drawn; used for most recent reels)

1. Use the **`lemo-opuscar`** skill with the saved **"Pocket Engineer Reel"** style (`~/lemo-my-styles/pocket-engineer-reel/STYLE.md`).
2. The machine is **drawn in code** on an HTML canvas (`index.html` with `window.render(t)`: ground, outside, cutaway, captions, labels, hook, progress bar, end card), rendered frame by frame to MP4.
3. Because it's drawn in code, the film is deterministic, and the thumbnail can be rendered from the same code (see §7).
4. Output: `C:\PocketEngineer_Outputs\Lemo - <film name>\`.

### Route B — Photoreal episode (Gemini stills + Vidu clips)

Planned with **`pocket-engineer-episode-planner`**, edited with **`pocket-engineer-reel-editor`**.

1. **Plan** (strict JSON): anatomy, shot list, image prompts, clip prompts, voiceover, accuracy checklist, captions, SFX, post caption, cost.
2. **Gemini images:** shot 1 starts with the fixed master style prompt (3D cutaway, matte slate-gray background, key part vivid orange, no text/labels, 9:16, empty space top and bottom). Later shots start "Same [machine], same style and same background as the first image." Each prompt lists the parts and positions, says "Show only these parts", and ends with the avoid line plus the machine's do-not-draw list.
3. **Accuracy review of the images** before any clip credits are spent.
4. **Vidu clips** (Start-End to Video, 720p, 5 s): short and physical: name the ONE thing that moves, then "Only X moves… Nothing falls, nothing floats, nothing new appears. Camera static."
5. **Voiceover**, then the edit (§5.2–5.4).
6. Output: `C:\PocketEngineer_Outputs\Episode N <machine>\Final Output\Episode N - <machine> FINAL vX.mp4`. Never overwrite an earlier export; bump the version.

### 5.1 The voice

- **ElevenLabs "Jarnathan"**, voice ID `uFIXVu9mmnDZ7dTKCBTX`, model `eleven_v4`, expressive. (It replaced "Banking Agent", which wasn't creative enough.)
- Settings: stability 0.25, similarity 0.75, style 0.35, speed 1.0; sentence gaps trimmed to 0.32 s.
- Generated by `.claude/skills/pocket-engineer-reel-editor/voice/gen-voice.mjs`. The API key stays in `.env` and is never printed or copied.
- Last line of every script, exactly: **"Follow Pocket Engineer for more machines, sliced open."**

### 5.2 Editing rules ("every episode must feel like the same show")

- **Cut to the voice:** a shot cut happens at the first word of its narration line minus 0.15 s. About one cut every 4 s.
- **Captions:** auto word-by-word, with timings from CapCut's Auto captions. Words pop in (1.22× → 1× in 0.10 s). Keywords (8–13 per video: part names and the one-idea word) in orange.
- **Transitions: few, soft, motivated. At most five.**
  - a hard-edge **wipe** (~0.3–0.5 s, with a whoosh) for the slice-open reveal
  - short **dissolves** (0.2–0.27 s) when moving to a new area
  - one soft dissolve into the payoff
  - **never a white flash**, and nothing between shots that are one continuous action
  - the "breaking" moment (a snap, air rushing in) is a **hard cut** with a ≤ 10 % brightness pop and its sound landing exactly on the cut
- **Clip speed** 0.8–1.75× (aim 0.9–1.6×).
- **Hook (0–3.4 s):** two-line title over the opening shot with a push-in.
- **End card (~2 s):** FOLLOW / POCKET ENGINEER pill / "for more machines, sliced open", on a darkened last frame.

### 5.3 Sound

- Sound effects are **synthesised locally** and sit on their own bus, **ducked at least 10 dB under the voice**.
- **No music. No grain.** Both were rejected by the user (grain also made files ~5× bigger and Facebook turned it to mush).
- Loudness **−15 LUFS** (accepted −14 to −16), true peak −1.5 dBFS, AAC 192 kbps, 48 kHz stereo.

> The older episode planner skill still mentions "music well under the voice" and "light film grain". The editor skill and style file override that: **none of either**.

### 5.4 Export and verification

- 1080 × 1920, H.264 High, 30 fps constant, ~17 Mbps, `+faststart`.
- The edit tool runs a **style linter first** and refuses configs that break the house style (grain, music, a sixth transition, crops above 1.2×, clip speed out of range, over-long hook lines, overlapping labels, no hook or end card).
- A verify script must print all PASS; then the contact sheet is compared against the Episode 2 reference images (same font, size, orange, hook layout, label pills, end card, pacing).
- Claude can't hear audio; it reports **measurements** and the frames it actually checked.

### 5.5 Visual QA checklist

- Hook title not clipped; first caption appears on time
- No caption covers the orange part or sits in the bottom 10 %
- Every part named in the narration has a label while it's spoken, and the orange part matches the narration
- No white flash; no transition during continuous action; never more than five
- No repeated identical wide frame four times in a row
- End card readable; captions stop when it appears; progress bar visible and filling
- Nothing floating on a plain background; cut walls in frame

---

## 6. How the thumbnail is made

Done for **every** delivered reel, automatically, with the **`lemo-thumbnail`** skill.

### 6.1 Principle

> **BIG OBJECT + HIDDEN MECHANISM + VISUAL SURPRISE.** One dominant object, the hidden mechanism is the star, and the viewer should be *curious, not confused*.

**No Gemini or any other image generator.** The thumbnail is rendered from the film's own drawing code (`scripts/reel-thumb.mjs` loads the film's `index.html`), so it can never show a part the video doesn't show. **Accuracy to the video always beats looks.**

### 6.2 Look

| Element | Rule |
|---|---|
| Ground | Charcoal `#171B22` radial |
| Key component | Orange `#FF5A1F` (optional glow) |
| Air / sound / water | Electric blue `#168BFF` |
| Title | 2–5 words, Montserrat ExtraBold, off-white `#F4F4F0`, **one orange word**, black outline, two lines, starting at y = 330 |
| Title content | A question or tease (e.g. `NOISE ERASES NOISE?`, `IT DOESN'T MAKE COLD`, `WHERE DOES IT GO?`). Never repeats the long hook |
| Removed | Captions, hook text, part labels, scope panel, progress bar, end card |

### 6.3 Grid-safe zone

Profile grids crop the 9:16 cover: Instagram and TikTok to 3:4 (y 240–1680), Facebook feed to 4:5 (y 285–1635). So the **title and whole object stay inside y 300–1620**, and the strips above and below are calm charcoal only.

### 6.4 Workflow

1. **Pick the idea:** object = the film's machine; mechanism = the cutaway part explaining the video's one idea; key component = the film's orange part; title = 2–5 curiosity words with one orange word.
2. **Find the frame:** render title-free contact frames with `reel-thumb.mjs --probe`, tile them, and choose a moment where the cutaway and key part are clear, with no orange label pill and no dissolve or wipe in progress.
3. **Write the options file** (`t`, `zoom`, `dx`, `dy`, optional `glow`, `words`, `orange` index) to `C:\PocketEngineer_Outputs\thumbnail-opts\<name>.json` (**never in the repo**). Typical `zoom` 0.6–0.8, `dy` +250–300.
4. **Render** `thumbnail.png` (1080 × 1920) into the film folder.
5. **Check** the three grid crops side by side (full, 3:4, 4:5): whole title and object must show in all.
6. **Quality checklist:** object recognisable · cutaway clear · key part easy to find · orange and blue have a purpose · one focal point · short readable text · calm background · honest to the video.
7. **Hand off:** `"thumbnail": "thumbnail.png"` in `post.json`; the logger copies it to Drive and fills the sheet's Thumbnail column.

A reel is **never posted or scheduled without its thumbnail.** Instagram covers can only be set on the phone, so for IG the user is pointed to the Drive link.

---

## 7. After the video: delivery, logging, publishing

### 7.1 Delivery rules

- All outputs (videos, project folders, thumbnails, thumbnail option files) live in **`C:\PocketEngineer_Outputs\`**, never committed to the repo. Only code, skills, docs and scripts go in git.
- Standalone Lemo films: `C:\PocketEngineer_Outputs\Lemo - <film name>\`. Photoreal: `...\Episode N <machine>\Final Output\`.
- The last message of every video request includes **the finished video and the thumbnail** (not only paths).

### 7.2 Logging to the content sheet

1. Write `post.json` next to the final video (title, topic, hook, caption, hashtags, video path, thumbnail, plus the §3.7 record).
2. Run `node .claude/skills/pocket-engineer-sheet-logger/scripts/log-to-sheet.mjs "<film folder>"`. It copies the video and thumbnail to Google Drive, adds a "Ready" row in the next free 9:00 / 14:00 / 19:00 slot, and fills **Video (J)**, **Thumbnail (K)**, **Video Local Path (M)**, **Thumb Local Path (N)** through the sheet webhook.
3. Drive files must be shared **"Anyone with the link"** (Viewer), not Restricted. Columns J and K must hold clickable Drive hyperlinks (`▶ Video`, `🖼 Cover`), not plain filenames.

4. **Title (column D) must be 100 characters or fewer.** YouTube rejects longer titles, and the scheduler cuts anything over 100 mid-word. Keep titles short and check the length before logging a row; if an existing row is over 100, shorten it in the sheet.

Sheet layout: `A Date · B Slot · C Topic · D Hook/Title · E Caption & Tags · F Facebook · G Instagram · H TikTok · I YouTube · J Video · K Thumbnail · L Notes · M Video Local Path · N Thumb Local Path`.

### 7.3 Post caption formula

The hook as a question → a one-line answer → "What should we slice open next? 👇" → 3–5 relevant hashtags (`#PocketEngineer #HowItWorks #Engineering` + one topic tag). No unrelated trending tags. AI-content label on wherever the platform asks. Reels always go out **as Reel and Story**.

### 7.4 Publishing (official APIs only)

- **Never** automate Facebook, Instagram, Meta Business Suite, TikTok or YouTube Studio in a browser.
- `scripts/publish-youtube.mjs` (YouTube Data API v3), `scripts/publish-meta.mjs` (Meta Graph API for Facebook and Instagram), `scripts/publish-tiktok.mjs` (Content Posting API; waiting on production approval).
- A GitHub Actions cron (`.github/workflows/social-schedule.yml`) runs `scripts/social-cron.mjs` at **9 AM / 2 PM / 7 PM PHT** even with the PC off, reading the sheet. **A row marked `Ready` auto-publishes**, so set statuses deliberately.
- Clean 9:16 master, no platform watermark, native upload on each platform. Original scripts/narration/animation only.

---

## 8. Weekly review

Look at: views/reach, average watch time, completion rate, shares, saves, comments, **new followers**. Compare videos at the same age (48 h, 7 days) on the same platform.

| Pattern | Read | Next move |
|---|---|---|
| High views, low watch time | Hook works, middle loses people | Tighten the middle, faster cuts |
| Good watch time, few shares | Interesting, not share-worthy | More surprise; "Engineering Secrets" angles |
| Many shares, few follows | Fun, but series promise unclear | Stronger series framing in the follow prompt |
| Strong follows | A winner | Study hook + visual; make a genuine sequel |

Then update the backlog and next week's hook choices. Don't judge a video in its first few hours; don't delete slow starters.

### Rules that protect growth

1. Protect quality; drop to two videos a day before it slips
2. Don't panic over slow starts
3. Keep experimenting with topics, hooks, pacing, visuals
4. Comments become topics
5. Learn *why* a video worked; recreate the appeal with a fresh explanation, never a lazy copy
6. Accuracy first
7. Keep a buffer of finished videos
8. Follower conversion matters more than raw reach

**Publish → Measure → Learn → Improve → Repeat.**

---

## 9. Quick checklist for one video

- [ ] Sheet checked, topic is **not a duplicate**, assumption-vs-reality fields written, total ≥ 9/12 with **WOW, Visual and Accuracy = 2**
- [ ] Slot, pillar and hook formula chosen
- [ ] One-idea sentence written; script passes the **engagement gate** (30–40 s, ends with the fixed outro line)
- [ ] Anatomy, parts sheet and do-not-draw list done; exactly one orange part per shot
- [ ] Voice generated (Jarnathan); cuts timed to the voice; ≤ 5 soft transitions; no music, no grain
- [ ] Exported 1080 × 1920, −15 LUFS, verified, compared with the reference
- [ ] Thumbnail rendered from the film, checked in the three grid crops
- [ ] Saved in `C:\PocketEngineer_Outputs\`, `post.json` written, logged to the sheet, Drive links public with hyperlinks in J and K
- [ ] Video and thumbnail attached in the final message

# Pocket Engineer Content Playbook

The standing rules for **what** Pocket Engineer makes and **how each video is written**.
Claude picks the topics; Lemo (the `lemo-opuscar` skill with the saved `pocket-engineer-reel` style) and the
episode planner write and produce them. Follow this every time, without being asked.

Source: `pocket_engineer_90_day_growth_strategy.md` (adopted 2026-12-01). Visual rules stay in
`~/lemo-my-styles/pocket-engineer-reel/STYLE.md`; thumbnails in the `lemo-thumbnail` skill; posting in
`pocket-engineer-reel-publisher`. This file does not override those, it sits in front of them.

**Growth loop:** publish useful, entertaining videos → platforms recommend them → strong hooks and clear visuals hold
attention → viewers follow → recurring series bring them back → study results → make the next batch better.
**Quality beats volume:** two excellent videos beat three rushed ones.

---

## 1. Topic selection (Claude's job)

When asked for a video without a topic, or "pick the next topics", Claude chooses. Do not ask the user to pick;
present the choice with a one-line reason and go.

### The WOW rule (overrides everything below)
Every video must make the viewer think **"Wait... that's what's happening inside?!"** The point of Pocket Engineer is
to reveal what is going on inside everyday objects that people rarely think about, not to explain what they already know.
- **Never pick an obvious subject** — one whose working is visible from outside or that most people could already
  explain (e.g. a can opener: you can watch it cut). Skipped for this reason on 2026-12-05.
- The slice-open must show something **surprising, unexpected or fascinating**: a hidden part, a counter-intuitive
  trick, an invisible process, or a reason the viewer never suspected.
- Don't just show *how* it works; reveal *something people never knew was happening*.
- Test before picking: if a typical viewer could guess the inside before the cut, drop or reframe the topic.

### Step 0 — Duplicate check against the content sheet (mandatory, before picking anything)
Before choosing or even proposing a topic, read the content sheet
(the Google Sheet whose id is `PE_SHEET_ID` in `.env`)
(tab "Content Schedule", every row from row 8 down: column C **Topic**, column D **Hook / Shorts Title**, column J **Video**)
with the Google Sheets tool (`get_values` on `Content Schedule!C8:D`). Also list the folders in
`C:\PocketEngineer_Outputs\` for anything made but not logged yet.
- A topic is a **duplicate** if the same object/machine is already in the sheet, whatever its status (Posted, Ready,
  Scheduled), even under different wording ("Refrigerator" = "How a fridge keeps food cold").
- Never make a duplicate. Drop it and take the next-best candidate.
- A **sequel** is only allowed when it explains a clearly *different* mechanism of the same object (e.g. the washing
  machine's water-level sensor after "how it washes") **and** the user agrees or the first video was a proven winner.
- If the sheet can't be read, stop and say so; don't pick blind.
- Mark any topic found in the sheet as done in the backlog (§6).

### Step 1 — Find the slot
Every video fills one posting slot. The slot gives two things:

| Slot | Role (strategy) | Goal | Good topic shape |
|---|---|---|---|
| 9:00 AM | Everyday curiosity | Reach new viewers | Something everyone touched today. "How does X know / work?" |
| 2:00 PM | Unexpected engineering | Shares | A design choice nobody noticed. "Why is X shaped / built like this?" |
| 7:00 PM | Fascinating mechanism | Followers, returning viewers | A satisfying, multi-step mechanism with a big aha |

The day's category comes from the weekly rotation (memory `pocket-engineer-weekly-rotation`). Sunday 7 PM is the
strongest storytelling topic of the week. The next free slot is the one `log-to-sheet.mjs` would assign.

### Step 2 — Pick the pillar
Keep all five pillars in the mix; no pillar more than twice in a row in a day, and each pillar at least 3× per week
during days 1–30.

1. **Everyday Engineering** — familiar appliances (toilet, fridge, elevator, automatic door, AC).
2. **Hidden Mechanisms** — small parts inside ordinary objects (ballpoint pen, spray bottle, tape measure lock, zipper, mechanical pencil).
3. **Engineering Secrets** — surprising design choices (round manhole covers, airplane window holes, bridge expansion joints, tethered bottle caps, tire grooves).
4. **How Does It Know?** — sensors and control (touchless dispenser, automatic faucet, thermostat, motion light, washing-machine water level).
5. **Engineering That Feels Like Magic** — impressive systems (hydraulic lift, maglev, water tower, escalator, vending machine).

### Step 3 — Assumption vs reality (mandatory gate, before scoring)
For every candidate, write these five fields first. A topic that can't fill them clearly **fails, whatever its score**.

| Field | Question | Fails if |
|---|---|---|
| **Common assumption** | What does an ordinary person believe happens inside? | You can't name a specific belief most people hold (or they hold none and don't care) |
| **Actual mechanism** | What really happens? | It's vague, varies a lot by brand, or isn't well documented |
| **The surprising gap** | Why is reality different from the assumption? | The gap is small ("it's roughly what you'd think, with more parts") |
| **Visual proof** | What will the viewer *see* that demonstrates the difference? | The difference can only be told, not shown in the cutaway |
| **Accuracy confidence** | Can we explain it correctly, without guessing a part? | Any key step is uncertain |

The common assumption is the hardest field to fake: if it reads like something nobody actually believes, the topic
fails. A surprising object is not a surprising video; the gap is the video. Record the five fields in `post.json` as
`assumption`, `reality`, `gap`, `visual_proof`, `accuracy_note`, and show them when presenting the pick.

### Step 4 — Score candidates (pick the highest, ties → the one with a clearer visual)
Score 3–5 candidates that passed Step 3, 0–2 on each of the six criteria (**maximum 12**). To produce, all of:
- total **≥ 9/12**
- **WOW factor = 2**
- **Visual reveal = 2**
- **Accuracy confidence = 2**

A 0 or 1 on any of those three drops the topic whatever the total.

| Criterion | 2 = | 0 = |
|---|---|---|
| **Familiar** | Viewer used it today | Viewer has never seen it |
| **WOW factor** | The inside is something the viewer never knew was happening | The viewer could guess the inside, or already knows it |
| **Curiosity gap** | The answer is surprising or counter-intuitive | Answer is obvious |
| **Visual reveal** | A cutaway shows something moving that you can't normally see | Nothing to show but text |
| **Mechanism depth** | 3+ clear cause-and-effect steps | Fewer than 3 (reframe or drop) |
| **Accuracy confidence** | Mechanism is well documented and standard | Design varies a lot or is uncertain |

### Step 5 — Re-check the winner
Right before production starts, run the Step 0 check again on the chosen topic (another session may have logged it
meanwhile). When presenting the pick, say "not in the content sheet" so the check is visible.

### Step 6 — Use evidence once it exists
- Days 1–30: explore. Spread across pillars and hook types; follow the rotation.
- Days 31–60: weight toward pillars and topics with the best follows, shares and saves; make sequels to winners.
- Days 61–90: most production time to proven pillars; answer audience questions; keep the look consistent.
- Comment questions and the user's notes go to the top of the backlog (§6).

---

## 2. The engaging script (Lemo and the planner)

### Length and shape — 30–40 seconds
| Time | Beat | Do |
|---|---|---|
| 0–3 s | **Hook** | Surprising fact, question or visual. On screen from frame 1, readable without sound. No logo, no greeting. |
| 3–8 s | **Curiosity** | Say what the viewer is about to discover — open the gap ("…but a tiny valve decides everything"). |
| 8–25 s | **Mechanism** | Slice it open. Follow ONE thing (water, air, force, signal) through the parts, one orange part at a time. |
| 25–32 s | **Aha** | Show the parts working together; the moment the hook's question is answered. |
| 32–40 s | **Follow prompt** | A natural reason to follow, tied to the series (fixed outro voice line, always exactly: "Follow Pocket Engineer for more machines, sliced open."). |

Hard limit 45 s, for every Pocket Engineer video (Lemo films and photoreal episodes alike). Longer only when the user asks.

### Hook formulas (rotate them; log which one was used)
1. **Myth flip** — "Your fridge doesn't make cold."
2. **Hidden question** — "How does a toilet know when to stop filling?"
3. **Design mystery** — "Why are manhole covers round?"
4. **Invisible action** — "Every time you click this pen, a tiny rotating cam…"
5. **Scale / number** — only with a verified number; never invented.
6. **"You've used this 1,000 times"** — "You press this every day and never see what it does."

Hook rules: the interesting part first; a clear curiosity gap; the video must pay it off; no clickbait,
no exaggeration, no claim that isn't checked.

### Writing rules that keep people watching
- **One idea per video.** Say it in one sentence before writing anything else.
- Every line answers the question the previous line raised. If a line raises no new question or answer, cut it.
- Short, spoken sentences. Concrete verbs ("pushes", "snaps shut", "pulls water up"). No jargon the picture can't show;
  technical names go in captions, not narration.
- A visual change at least every 3–4 s (new orange part, push, cut). Nothing static for longer.
- Tension then release: show the problem ("but then the tank would overflow…") before the solution.
- Say "you" and "your" — tie it to the viewer's own home.
- The aha is shown, not just told: the parts move together on screen at the moment the narration lands it.
- End on the payoff, then the follow prompt. No recap list, no "thanks for watching".
- Narration ~75–100 words for 30–40 s with the series voice (memory `pocket-engineer-voice`).

### Engagement gate (before any production starts)
Lemo's treatment / the planner's plan must pass all of these. If one fails, rewrite first.
- [ ] WOW: the reveal is something most viewers never knew was happening inside (not an obvious mechanism).
- [ ] Hook works as a still frame with sound off.
- [ ] The curiosity gap is stated by 8 s.
- [ ] The video answers exactly what the hook promised.
- [ ] 3+ visible cause-and-effect steps.
- [ ] A clear aha moment between 25 and 32 s.
- [ ] Visual change every ≤ 4 s.
- [ ] Every claim is checked; simplifications are stated in the README.
- [ ] 30–40 s (≤ 45 s).
- [ ] Ends with the follow prompt and a natural sequel idea noted.

### Accuracy
Check how the mechanism really works before animating it (research step). Use the most common household design and
say which. Leave out a part rather than guess. Accuracy always wins over drama.

---

## 3. Per-video record
Put these in the film's `post.json` (and README) so results can be compared later:
`slot`, `pillar`, `hook_type`, `hook`, `one_idea`, `aha`, `sequel_idea`, and the topic gate fields `assumption`,
`reality`, `gap`, `visual_proof`, `accuracy_note` (§1 Step 3).

Post caption: the hook as a question, a one-line answer, a question back to viewers
("What should we slice open next? 👇"), then 3–5 relevant hashtags (#PocketEngineer #HowItWorks #Engineering plus
one topic tag). No unrelated trending tags. AI-content label on where the platform asks for it.

---

## 4. Distribution
- Clean 9:16 master, no platform watermark. Upload natively to each platform; never repost a downloaded copy.
- Check crop, cover (thumbnail), captions and audio per platform.
- Scripts, narration and animation stay original. Never repost other creators' work.
- Track each platform separately; the same video won't perform the same everywhere.

---

## 5. Weekly review (when the user shares analytics, or asks "how did we do")
Metrics that matter: views/reach, average watch time, completion rate, shares, saves, comments, **new followers**.
Compare at the same age (e.g. 48 h and 7 days), same platform.

| Pattern | Read | Next move |
|---|---|---|
| High views, low watch time | Hook works, explanation/pacing loses people | Tighten the middle, faster cuts |
| Good watch time, few shares | Interesting, not share-worthy | More surprise; "Engineering Secrets" angles |
| Many shares, few follows | Fun, but the page promise isn't clear | Stronger series framing in the follow prompt |
| Strong follows | A winner | Study hook + visual; make a genuine sequel |

Answer: top 3 per platform · best topics for shares/saves · most followers · where viewers dropped · best hooks ·
repeated comment questions · what to repeat / improve / stop. Then update §6 and the hook choices for next week.
Don't judge a video on its first few hours; don't delete slow starters.

---

## 6. Topic backlog
Claude keeps this list current: mark done topics with the date, add comment requests and sequels.

| Pillar | Topic | Best slot | Hook idea | Status |
|---|---|---|---|---|
| Everyday | How a toilet refills to the right level | 9 AM | "How does your toilet know when to stop filling?" | done (toilet flush in sheet) |
| Everyday | Refrigerator moves heat out | 7 PM | "Your fridge doesn't make cold." | done (in sheet) |
| Everyday | Elevator counterweight | 7 PM | "An elevator barely lifts you at all." | done (in sheet) |
| Everyday | Automatic sliding door | 9 AM | "How does this door know you're coming?" | |
| Everyday | Air conditioner | 7 PM | "Your AC is a heat pump pointed outside." | |
| Hidden | Ballpoint pen click | 9 AM | "Every click turns a tiny cam." | done (retractable pen, in sheet) |
| Hidden | Trigger spray bottle | 2 PM | "Two tiny valves make that mist." | done (watercolor film) |
| Hidden | Tape measure lock and return | 9 AM | "Why does a tape measure snap back?" | done 2026-12-02 (v2, sheet row 23, Sat 9 AM) |
| Hidden | Garbage disposal grind ring | 9 AM | "Your garbage disposal has no blades." | done 2026-12-02 (Lemo film, Sat 12-05 2 PM, sheet row 28) |
| Hidden | Door lock (pin tumbler) | 2 PM | "Your door lock can't read your key." | done 2026-12-03 (Lemo film, Sun 12-06 2 PM) |
| Hidden | Zipper | 2 PM | "A zipper is a wedge that locks teeth." | done 2026-12-03 (Lemo, Mon 12-07 2 PM) |
| Hidden | Mechanical pencil lead advance | 9 AM | "How does one click push out exactly this much lead?" | done 2026-12-03 (Lemo, Thu 12-10 2 PM) |
| Secrets | Round manhole covers | 2 PM | "Why are manhole covers round?" | done 2026-12-03 (Lemo, Wed 12-09 2 PM) |
| Secrets | Tiny hole in airplane windows | 2 PM | "That tiny hole in the plane window has a job." | |
| Secrets | Bridge expansion joints | 2 PM | "Bridges are built with gaps on purpose." | |
| Secrets | Tethered bottle caps | 2 PM | "Why won't this cap come off anymore?" | |
| Secrets | Tire grooves | 2 PM | "Tire grooves are water channels." | |
| Knows | Touchless soap dispenser | 9 AM | "How does it know your hand is there?" | |
| Knows | Automatic faucet | 9 AM | "Why doesn't this faucet need a handle?" | |
| Knows | Thermostat | 7 PM | "Your thermostat is just a switch with a target." | |
| Knows | Motion-sensor light | 9 AM | "It doesn't see you. It feels your heat." | done 2026-12-03 (Lemo, Tue 12-08 9 AM) |
| Knows | Washing machine water level | 7 PM | "Your washer measures water with air." | sequel only (washing machine in sheet) |
| Magic | Hydraulic lift | 7 PM | "How does a small push lift a car?" | done (hydraulic jack, in sheet) |
| Magic | Maglev train | 7 PM | "A train with no wheels touching the track." | |
| Magic | Water tower | 2 PM | "Why do towns keep water up in the sky?" | done 2026-12-04 (Lemo, Fri 12-11 2 PM) |
| Magic | Escalator steps | 7 PM | "Where do escalator steps go?" | done 2026-12-03 (Lemo, Tue 12-08 7 PM) |
| Magic | Vending machine coil | 7 PM | "How does a vending machine know what you paid?" | done 2026-12-03 (Lemo, Wed 12-09 7 PM) |
| Magic | Lava lamp convection | 2 PM | "There's no lava in a lava lamp." | done 2026-12-02 (Lemo, sheet row 27) |
| Everyday | Pressure cooker (weighted valve, boiling point) | 7 PM | "Water can't boil hotter. Unless it's trapped." | done 2026-12-03 (Lemo, Sun 12-06 7 PM, Best storytelling) |
| Magic | Clock escapement (pendulum + anchor) | 7 PM | "Clock gears want to run away." | done 2026-12-02 (sheet row 25, Sat 12-05 7 PM) |
| Knows | Smoke detector (photoelectric) | 9 AM | "Your smoke alarm can't smell smoke." | done 2026-12-03 (Lemo, Mon 12-07 9 AM) |
| Everyday | Induction cooktop | 7 PM | "This stove heats the pan, not itself." | done 2026-12-03 (Lemo, Mon 12-07 7 PM) |
| Secrets | Domed soda can bottom | 2 PM | "Why isn't a soda can flat on the bottom?" | done 2026-12-03 (Lemo, Tue 12-08 2 PM) |
| Everyday | Electric fan oscillation | 9 AM | "Your fan turns its head with the same motor." | done 2026-12-03 (Lemo, Wed 12-09 9 AM) |
| Knows | Seatbelt locking retractor | 9 AM | "Pull it slowly, it gives. Yank it, it locks." | done 2026-12-03 (Lemo, Thu 12-10 9 AM) |
| Knows | Tap-to-pay card | 7 PM | "Your bank card has no battery. So how does it talk?" | done 2026-12-03 (Lemo, Thu 12-10 7 PM) |
| Secrets | Stapler anvil | 9 AM | "Your stapler has a hidden second setting." | done 2026-12-04 (Lemo, Fri 12-11 9 AM) |
| Hidden | Quartz watch | 7 PM | "Your watch counts to 32,768 every second." | done 2026-12-04 (Lemo, Fri 12-11 7 PM) |
| Everyday | Rice cooker auto shut-off | 9 AM | "Your rice cooker knows the water is gone. With a magnet." | done 2026-12-04 (Lemo, Sat 12-12 9 AM) |
| Magic | Drinking bird toy | 2 PM | "This bird drinks forever. No battery." | done 2026-12-04 (Lemo, Sat 12-12 2 PM) |
| Hidden | Sewing machine lockstitch | 7 PM | "How does a needle tie a knot with a thread it can't reach?" | done 2026-12-04 (Lemo, Sat 12-12 7 PM) |
| Hidden | Can opener | 9 AM | "A can opener doesn't cut down. It pinches." | made 2026-12-04, skipped (too obvious); replaced by Light switch |
| Secrets | Hydraulic door closer | 2 PM | "Why does this door never slam?" | done 2026-12-05 (Lemo, Sun 12-13 2 PM) |
| Magic | Jet engine | 7 PM | "A jet engine doesn't push on the air. It throws it." | done 2026-12-05 (Lemo, Sun 12-13 7 PM) |
| Hidden | Light switch | 9 AM | "Your light switch can't stop halfway." | done 2026-12-05 (Lemo, Sun 12-13 9 AM, replaces can opener) |
| Everyday | Dishwasher spray arm | 9 AM | "Your dishwasher's spray arm has no motor." | done 2026-12-05 (Lemo, Mon 12-14 9 AM, sheet row 51) |
| Secrets | Child-proof cap (push and turn) | 2 PM | "The cap you're twisting isn't the one holding this bottle shut." | done 2026-12-05 (Lemo, Mon 12-14 2 PM, sheet row 52) |
| Hidden | Piezo igniter (push-button lighter) | 7 PM | "This spark has no battery." | done 2026-12-05 (Lemo, Mon 12-14 7 PM, sheet row 53) |
| Knows | Phone touchscreen (projected capacitive) | 9 AM | "It feels your electricity." | done 2026-12-05 (Lemo, Tue 12-15 9 AM, sheet row 54) |
| Secrets | Airplane window breather hole | 2 PM | "This hole is on purpose." | done 2026-12-05 (Lemo look v2, Tue 12-15 2 PM, sheet row 55) |
| Magic | Canal lock | 7 PM | "Engine off. Going up." | done 2026-12-05 (Lemo look v2, Tue 12-15 7 PM, sheet row 56) |

Already in the sheet on 2026-12-01 (never repeat): espresso machine, toilet flush, electric kettle, combination lock,
noise-cancelling headphones, refrigerator, washing machine, hydraulic jack, elevator, bicycle freewheel, ratchet wrench,
ABS brakes, microwave turntable, thermos, retractable pen. The sheet is the source of truth; this list is only a reminder.

Week of 2026-12-07 plan: `docs/pocket-engineer-week-2026-12-07.md`.
Week of 2026-12-14 plan: `docs/pocket-engineer-week-2026-12-14.md`.

Hook ideas are drafts: verify every claim during research before using it.

---

## 7. Rules that protect growth
1. Protect quality — drop to two videos a day before quality slips.
2. Don't panic over slow starts; review at consistent intervals.
3. Keep experimenting with topics, hooks, pacing and visuals.
4. Comments become topics.
5. Learn *why* a video worked; recreate the appeal with a fresh explanation, never a lazy copy.
6. Accuracy first.
7. Keep a buffer of finished videos; avoid burnout.
8. Follower conversion matters more than raw reach.

**Publish → Measure → Learn → Improve → Repeat.**

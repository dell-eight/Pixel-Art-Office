# Pocket Engineer — Performance Baseline (pulled 2026-12-05)

The first look at real numbers, before any strategy changes. Pulled read-only from the Facebook and Instagram Graph APIs and
the YouTube Data and Analytics APIs. Raw data: `C:\PocketEngineer_Outputs\analytics\raw-2026-12-05.json` (pull script next to it).

**Every finding has a confidence label:**
- **Confident:** big, consistent, and not explained by age or chance.
- **Directional:** a pattern worth acting on cautiously and re-checking.
- **Not enough data:** don't act on it.

## 0. Read this first: what the data can and can't say

- **16 videos**, posted 11-30 to 12-05, and they range from **5 to 115 hours old**. Ages are not comparable, so
  the older videos have simply had more time. No 48-hour or 7-day snapshots exist, and past ones can't be recovered.
- **Hook types barely vary.** Nearly every hook is a text question or myth flip over the intact object, so the data can't compare opening
  styles yet.
- **Production route is mixed up with length and date.** The first 15 are long photoreal episodes (41–60 s). Only the lava lamp
  (39 s) and garbage disposal (31 s) are newer, shorter films, and both are under 6 hours old.

### What each platform exposes

| Metric | Facebook | Instagram | YouTube | TikTok |
|---|---|---|---|---|
| Views / plays | yes (missing on 3 early posts) | yes | yes (public count) | no data yet (publishing pending) |
| Average watch time | yes | yes | Analytics API, **lags 2–3 days** (empty for now) | — |
| Retention curve | yes (40 points) | **no** | Analytics API (empty for now) | — |
| 3-second hold | **no**: the FB curve is 100 % for its first 3 points on every video, so it only counts people who already stayed | no | Studio only ("stayed to watch") | — |
| Shares / saves | no (per reel) | yes | shares via Analytics (empty for now) | — |
| Follows per video | `post_video_followers` | **no** for reels (API refuses) | `subscribersGained` (empty for now) | — |
| Account followers | yes | yes | yes | — |

**So "3-second hold rate" and "follows per video" can't be measured across platforms right now.** The closest stand-ins are
the Facebook retention curve and account-level follower totals.

## 1. The table

FB = Facebook, IG = Instagram, YT = YouTube. Age is in hours at pull time. FB "at 5 s / midpoint / 35/40" is the share of
retained viewers at that point.

| Video | Length | FB plays | FB avg watched | FB at 5 s | FB midpoint | FB at 35/40 | IG views | IG avg watch | IG likes | IG shares/saves | YT views |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Toilet flush | 41 s | **622** | 15.0 s (**37 %**) | 82 % | **60 %** | 18 % | 1,235 | 20.2 s | 19 | 0 / 1 | 1,276 |
| Washing machine | 49 s | 219 | 15.0 s (30 %) | 83 % | 48 % | **36 %** | 1,229 | 19.6 s | 20 | 1 / 0 | 12 |
| Retractable pen | 58 s | 275 | 15.3 s (27 %) | 86 % | 45 % | 27 % | 1,294 | 19.5 s | 29 | 3 / 3 | 1,168 |
| Electric kettle | 47 s | 139 | 12.6 s (27 %) | 80 % | 45 % | 17 % | 178 | 12.2 s | 0 | 0 / 0 | 1,014 |
| Lava lamp *(5 h old)* | 39 s | 217 | 10.6 s (27 %) | 67 % | 37 % | 25 % | 1,426 | 15.1 s | 28 | 0 / 2 | 733 |
| Combination lock | 45 s | — | 10.2 s (23 %) | 79 % | 50 % | 34 % | 334 | **28.0 s** | 3 | 0 / 0 | 14 |
| Microwave turntable | 48 s | 251 | 10.3 s (22 %) | 84 % | 34 % | 22 % | 619 | 16.3 s | 8 | 0 / 0 | 4 |
| Hydraulic jack | 48 s | 249 | 10.2 s (21 %) | 77 % | 34 % | 17 % | 1,253 | 18.3 s | 17 | 1 / 0 | 13 |
| Thermos | 57 s | 280 | 9.6 s (17 %) | 82 % | 47 % | 26 % | 1,268 | 21.0 s | **52** | **4 / 3** | 4 |
| Refrigerator | 46 s | — | 7.4 s (16 %) | 74 % | 40 % | 25 % | 210 | 11.5 s | 3 | 0 / 1 | 12 |
| ABS brakes | 55 s | 246 | 8.4 s (15 %) | 64 % | 22 % | 11 % | 1,271 | 16.7 s | 30 | 0 / **5** | 1,142 |
| Elevator | 50 s | 257 | 5.7 s (11 %) | 69 % | 27 % | 12 % | 766 | 16.4 s | 7 | 0 / 0 | 17 |
| Headphones | 60 s | — | 6.7 s (11 %) | 82 % | 16 % | 9 % | 272 | 9.0 s | 1 | 0 / 1 | 32 |
| Ratchet wrench | 46 s | 163 | 4.8 s (10 %) | 63 % | 25 % | 8 % | 247 | 14.6 s | 9 | 1 / 0 | 1,131 |
| Bicycle freewheel | 48 s | 210 | 4.8 s (10 %) | 71 % | 20 % | 7 % | 1,538 | 20.6 s | 35 | 3 / 2 | 5 |
| Espresso | 49 s | 206 | 2.4 s (**5 %**) | 70 % | **7 %** | **0 %** | (API error) | — | 33 | — | 633 |
| Garbage disposal | 31 s | *(minutes old, no data)* | | | | | | | | | |

**Totals:** about **22,700 views** (IG ≈ 13,100, YT ≈ 6,300, FB ≈ 3,300+). **Followers today: Instagram 5, YouTube 1**, plus Facebook
reels credited with 3 follows.

## 2. Findings

### F1. Almost nobody follows. **Confident.**
About 22,700 views brought roughly **9 follows, around 0.4 per 1,000 views**. This is the largest problem in the data, and it's
bigger than any hook or style question. Viewers watch a bit and leave without connecting the video to a channel they want more of.
*Why* is **not enough data**. Plausible causes: no recurring series identity, a voice and style with no person behind it, the
outro coming after most viewers have already gone (see F2), and an account too new for profile visits to convert. Don't
redesign on a guess. The opening and length fixes below raise the number of people who even reach the outro.

### F2. Most viewers leave in seconds 3–8. **Confident (Facebook).**
On every video with a curve, between a third and two-thirds of the viewers who got past 3 seconds are gone by second 8. Average
watch is **5–37 % of the video on Facebook (typically 10–27 %)**, and only **0–36 % reach the outro**. On Instagram, average
watch is 9–28 s, roughly 35–45 % of the video, which is better but the same shape.
The steepest drop sits exactly where the script moves from the hook to the "curiosity" line, *before the cutaway shows
anything new*. That's the strongest argument in the data for the **visual-reveal opening experiment**: show the inside
sooner.

### F3. The early videos are too long, and shorter looks better. **Directional.**
All 15 early videos are **41–60 s**, and 13 of them are over the playbook's 45 s limit. The shortest early one, the **toilet (41 s), has
the best Facebook retention by a clear margin** (60 % at the midpoint, 37 % average watched, and 2–3× the plays). The weakest
include the long ones (headphones 60 s, ABS 55 s). It's not a clean trend, though: the pen (58 s) does well and the espresso (49 s) does
worst.
The newer films are already 31–40 s, so they meet the rule. That is a **natural experiment already running**. Re-check
in 7 days: do the 30–40 s films keep a higher share of viewers? It isn't a clean test, because the production route and the topics
changed at the same time.

### F4. YouTube pushed only the first ~3 uploads of each bulk batch. **Directional, but a striking pattern.**
YouTube views split in two: seven videos have **630–1,280**, and the rest have **4–32**. It isn't the topic. It lines up with
**upload order**: the early episodes were uploaded in two bursts (12-03 16:06–16:43 and 12-04 13:29–13:35).

| Burst | Got distribution | Didn't |
|---|---|---|
| 12-03 (10 uploads in ~37 min) | espresso, toilet, kettle (first 3) | combination lock, headphones, fridge, washing machine, jack, elevator, freewheel (next 7) |
| 12-04 (5 uploads in 6 min) | ratchet, ABS, pen (first 3) | thermos, microwave (last 2) |

The lava lamp, posted alone by the cron, got 733 views in 5 hours. **Rule: never bulk-upload Shorts.** The cron's one-per-slot
schedule already avoids this. Don't re-upload the starved ones: duplicate uploads are their own risk. Leave them.

### F5. Instagram is the strongest platform, and it warmed up after day 2. **Directional.**
From 12-02 on, most reels get **1,200–1,500 views** with ~20 s average watch. The five from 11-30 and 12-01 got 178–334, most likely
because the account was brand new rather than because of the topics. Instagram also carries nearly all the engagement (likes about 2 % of views; the
thermos had 52 likes, 4 shares, 3 saves). Facebook gets far fewer plays (~200–280) and the weakest retention.

### F6. Which topics earn shares and saves? **Not enough data.**
Shares and saves are 0–5 per video. The thermos, ABS brakes, pen and freewheel lead, but the difference between 0 and 5 events is noise.
Don't rank topics on this yet.

### F7. Which openings keep viewers? **Not enough data.**
The hooks are all the same type, so there is nothing to compare. The espresso ("Espresso isn't squeezed…") lost almost everyone. The washing
machine and toilet, both myth flips, kept the most, but so did the pen (a question). The experiment has to create the variation.

### F8. Is the visual style limiting performance? **Not enough data, with one hint.**
Facebook keeps 63–86 % of 3-second viewers at second 5, which looks normal. The losses come later (F2), when the explanation starts.
That points at pacing in seconds 3–8 more than at the first frame. The true first-frame number (3-second hold) isn't exposed
by these APIs; it lives in YouTube Studio's "stayed to watch" and Instagram's in-app insights. Read those by hand for 3–5 videos if you want it.

## 3. What to change, based on this

1. **Run the opening experiment first.** F2 is the clearest evidence: reach the cutaway by about 3 s and cut the "curiosity" line, or make it play
   over the cutaway instead of before it. Version A: the inside is moving by 2 s. Version B: the current question hook. Use re-cut
   buffered films where possible (Lemo films are code, so a new opening is cheap) and compare matched pairs, not different topics.
2. **Enforce the 45 s limit**, and aim for 30–40 s. It's already the rule; the early videos broke it. Re-check F3 in 7 days.
3. **Never bulk-upload to YouTube** (F4). One Short per slot through the cron.
4. **Snapshots are running (set up 2026-12-05).** `scripts/snapshot-analytics.mjs` runs every 6 h through the Windows task
   "PocketEngineer Analytics Snapshot" (`scripts/register-analytics-task.ps1`). It appends every post up to 10 days old to
   `C:\PocketEngineer_Outputs\analytics\snapshots\YYYY-MM.jsonl` with its age in hours, and catches up after the PC was off.
   `node scripts/snapshot-analytics.mjs --report` prints each video at ~48 h and ~7 d. If the PC is off for a whole day, that day's
   points are missing, so the 48 h value may come from up to ±6 h away.
5. **Hold off on follow-conversion fixes** (series framing, outro changes) until steps 1–2 have raised how many people reach the end.
   F1 is real, but its cause isn't known.
6. **Re-run this baseline on 2026-12-12** with the same script. Compare at matched ages using the snapshots from step 4, and add the
   YouTube Analytics retention and subscriber numbers that will exist by then.

## 4. Method notes

- Videos matched to topics by post time (01:00 / 06:00 / 11:00 UTC = 9 AM / 2 PM / 7 PM PHT) and caption text, checked against
  the content sheet.
- Facebook's retention curve has 40 points across the video's length. "At 5 s" uses the nearest point.
- Instagram `reach` errored on the ratchet, and every metric errored on the espresso (it may have been re-posted). Facebook `plays` is missing for the three
  posts made on 11-30 in the evening.
- YouTube Analytics returned zeros because its data stops at 12-02 (normal 2–3 day lag). It's not a permissions failure: the call succeeded.

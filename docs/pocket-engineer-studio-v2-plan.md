# Pocket Engineer Studio v2: the studio management app (plan)

Status: **all 10 phases built 2026-12-02** (see "What was built" at the end). Date: 2026-12-01. Source: the "Master build prompt: Pocket Engineer Studio" pasted on 2026-12-01.
The app opens at `/studio`; the film runner (gates, runs, AI desks) stays at `/` as the "Production console".
Builds on `docs/pocket-engineer-studio-plan.md` (phases 1-4, built and committed): the studio floor, the film runner,
the AI desks (Writer, Animator, Checker, Thumbnail, Scout), the two gates, the weekly batch and the queue.

## 1. What is there today (inspected)

| Piece | State |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind 3. One page (`src/app/page.tsx`, ~1,400 lines) switches views by tab state |
| Database | Prisma 6 on SQL Server (local), one migration. Models: Employee, SkillVersion, Job, StageRun, Artifact, LogEntry, GateDecision, Price, LedgerEntry, Setting |
| Studio data | Film folders under `C:\PocketEngineer_Outputs`, each with `.pe-studio.json` (gates, runs, checks, usage). Not in the database |
| Production | Working: Writer → Gate 1 → voice → Animator → sound → render → checks + Checker → thumbnail → Gate 2 → log to the sheet |
| Publishing | Manual. `log-to-sheet` adds a "Ready to post" row and a Drive copy; Gemini posts from the sheet; `pocket-engineer-reel-publisher` posts in Meta Business Suite by hand |
| Analytics | None. No platform API access |
| Finance | Budget ledger for AI spend only (OpenAI, ElevenLabs characters) |
| Charts | No chart library |
| Auth | None (single-user, local app) |
| Reel Office | Hidden behind `SHOW_REEL_OFFICE`; its calendar, kanban and budget views exist but belong to the old line |

## 2. Decisions (recommended; the ones marked ★ need your answer)

1. ★ **Production style stays as it is: films drawn in code (Lemo), not Blender 3D.** The prompt describes Pixar-style
   3D cutaways, Blender projects and image/video generation. The series has moved to code-drawn films, and that pipeline
   works end to end. The 12-stage tracker keeps all 12 stages, but stages that a film does not use (image generation, 3D
   animation, video generation) are marked "not used" for code-drawn films, and the automated runner moves the rest.
   Blender and AI video stay possible as manual stages for a future photoreal line.
2. ★ **Electric blue is `#168BFF` (the series and thumbnail guide), not `#38BDF8`** from the prompt. App chrome can use the
   prompt's navy `#101827`, slate `#64748B` and warm white `#F8FAFC`; orange stays `#FF5A1F`.
3. **Keep Prisma + SQL Server; no Supabase, no login.** It already runs, holds the budget ledger, and the app is single-user
   and local. Auth can be added later if the studio gets a second person.
4. **The database becomes the index; the film folder stays the store.** A `Video` row per film, linked to its folder by
   name. Scripts, pages, audio and renders stay as files (the render tools need them there); the database holds what the
   folder cannot: ideas, publishing records, analytics, money, prompts, settings, activity. Existing folders are imported
   once and kept in sync by the runner.
5. **Real pages instead of one tab page.** `/studio` (home), `/studio/office`, `/studio/ideas`, `/studio/calendar`,
   `/studio/videos/[id]`, `/studio/prompts`, `/studio/assets`, `/studio/publishing`, `/studio/analytics`,
   `/studio/finance`, `/studio/settings`. Links can be shared and the back button works. The current studio view becomes
   `/studio/videos` and the production workspace.
6. **No fake data and no fake integrations.** Analytics: manual entry plus CSV import from Meta Business Suite and TikTok
   exports, each row marked `manual` or `imported`. Publishing: records, checklist and the sheet hand-off; "posted" is set
   by you with the URL. YouTube is a platform marked "planned" until you switch it on. Empty states say what to do.
7. **One chart dependency: `recharts`.** Small, React-native, enough for trends, platform comparison and topic bars.

## 3. Data model (new Prisma models, one migration)

| Model | Key fields | Links |
|---|---|---|
| `Video` | title, topic, category, slot, pillar, stage (12-stage enum), stageMode per stage (auto / manual / not used), folderName?, targetDate, notes | idea?, publishingRecords, analytics, assets |
| `ContentIdea` | title, category, description, fact, hook, difficulty 1-5, interest 1-5, priority, status, favorite, references (JSON) | video? (when moved to production) |
| `Prompt` + `PromptVersion` | name, category, description, tags; versions with content, note, createdAt | |
| `Asset` | kind (raw, final, thumbnail, image, blender, audio, voice, sfx, project), fileName, path, sizeBytes?, stored (true only when the file is really in the studio's storage) | video? |
| `Platform` | key (facebook, instagram, tiktok, youtube), name, status (active / planned / off), handle, url | |
| `PublishingRecord` | caption, hashtags, coverAssetId?, scheduledAt, status (draft, ready, scheduled, published, failed), publishedUrl?, publishedAt?, checklist (JSON) | video, platform; unique (video, platform) |
| `PublishingSlot` | time "HH:mm", weekday mask, platform?, active | |
| `AnalyticsSnapshot` | reportDate, views, likes, comments, shares, reach, followersGained, avgWatchSec, retentionPct, source (manual / imported), importBatch? | video?, platform; unique (video, platform, reportDate) |
| `FollowerCount` | date, followers, source | platform |
| `RevenueEntry` | date, category (platform monetization, affiliate, sponsorship, partnership, other), amount, currency, note | platform?, sponsorship? |
| `Expense` | date, category, amount, currency, note | (AI spend keeps coming from the ledger) |
| `Sponsorship` | brand, status, value, dates, deliverables | videos |
| `AffiliateLink` | name, url, clicks, conversions (manual) | |
| `ActivityEvent` | at, kind, message, refs | video?, idea? |
| Settings | in the existing `Setting` table: studio name, colours, timezone (Asia/Manila), categories, notification preferences | |

## 4. Phases (each ends with: run the app, test, fix, verify the existing studio still works, commit)

1. **Data layer.** The models above, migration, a service per module (`src/server/studio/*`), zod validation, API
   routes, and a one-time import of the 16 film folders as `Video` rows (with ideas for the playbook backlog). Tests.
2. **Design system and the office.** Tokens (the colours above, pixel font for headings only, readable sans for data),
   shared components (panel, table, form field, status chip, empty/loading/error states, toast, dialog). The pixel office
   grows into nine departments in rooms (Director, Research, Script, Animation (was 3D), Editing, Thumbnail, Publishing,
   Analytics, Finance), each clickable to its module, with hover, live status lights and the existing characters.
   Keyboard and screen-reader access to every desk.
3. **Studio home.** Counts from real data (produced, published this week, scheduled, in production), followers and views
   only when entered or imported (otherwise "no data yet"), best video, recent activity, upcoming slots, weekly goal.
4. **Idea library and calendar.** Search, filters, favourites, CRUD, "move to production" (creates the `Video` and starts
   the Writer). Calendar day / week / month with the slots from settings, per platform, status colours.
5. **Production workspace.** One page per video: the 12-stage tracker (auto stages driven by the runner, manual ones by
   you), script, hook, voice, scenes, prompts used, captions, hashtags, files, notes, both gates, the run panel and costs.
   Replaces the side panel of today's studio view.
6. **Prompt library and assets.** Prompt CRUD with versions, copy, duplicate, search; the AI desks' own prompts shown
   read-only for reference. Assets: scan film folders into metadata, uploads stored under the film folder (real files,
   size limits), clear "metadata only" marking for anything not stored.
7. **Publishing manager.** Per-platform records for every video, the checklist from the prompt, captions from `post.json`,
   cover from `thumbnail.png`, scheduling into slots, the existing sheet and Drive hand-off as the "send to posting" step,
   manual "mark published" with URL. Integration points (Graph API, TikTok Content Posting API, YouTube Data API) left as
   documented interfaces only.
8. **Analytics and finance.** Manual entry forms, CSV import with preview and duplicate protection, charts (best / worst,
   weekly, monthly, platform comparison, topic and pillar performance, growth). Finance: income and expense records, AI
   spend from the ledger, monthly profit, revenue by platform, sponsorships, affiliates, monetization eligibility as a
   checklist you fill in (no assumed eligibility).
9. **Settings.** Studio name, colours, slots, platforms (YouTube "planned"), categories, notifications.
10. **Hardening.** Tablet and phone layouts (the office collapses to a department list on small screens), performance,
    accessibility, tests for every service, a full walk-through of the 13-step workflow from the prompt.

## 5. What will still need you

- Platform APIs: Meta Graph API (Facebook and Instagram) and TikTok need app review and your login; YouTube needs a Google
  Cloud project. The app records and prepares; it does not post.
- Analytics numbers: typed in or imported from exports until an API is connected.
- The Apps Script `rows` action (`docs/apps-script-rows-action.md`) for the Scout to read the content sheet.

## 6. Size and order

This is a large build: roughly 10 phases of the size of the studio phases so far. Phases 1-5 make the connected workflow
(idea → production → publishing) work; 6-9 add the libraries, numbers and money; 10 polishes. I would build 1-5 first and
check with you before 6.

## 7. What was built (2026-12-02)

| Phase | Result |
|---|---|
| 1 Data | 15 new Prisma models (migration `20261201160000_studio_v2`), zod schemas in `src/shared/studio/model.ts`, a generic CRUD API (`/api/studio/<resource>`), services in `src/server/studio/`, first-visit bootstrap (platforms, the 3 slots, 25 playbook ideas, the 16 film folders as videos) |
| 2 Design + office | `src/app/studio/studio.css` tokens, `src/components/studio/ui.tsx` (buttons, fields, panels, dialogs, toasts, states), the pixel office with 9 department rooms, each a real link with a live count badge |
| 3 Home | Counts, weekly goal, upcoming posts, production progress, best video, activity, and a "Needs you" panel (scripts and final cuts waiting, failed runs, posts due) |
| 4 Ideas + calendar | Idea CRUD, search, filters, favorites, move into production (optionally with the Writer); day / week / month calendar with the slots, per platform |
| 5 Production | Video list and a workspace per video: the 12-stage tracker (auto / manual / not used), all workspace fields, the film runner panel (gates, runs, checks, player, content sheet) |
| 6 Libraries | Prompt library with versions, copy, duplicate; asset library with folder scan, real uploads (stored on disk) and path-only records, clearly labelled |
| 7 Publishing | One post per video and platform, checklist enforced by the server, scheduling into the next free slot, "mark as published" with the link; nothing is posted automatically |
| 8 Numbers | Analytics (manual entry, CSV import with preview and update-not-duplicate, charts, manual / imported labels) and finance (income, expenses, sponsorships, affiliates, AI spend from the ledger, monetization requirements you enter) |
| 9 Settings | Name, colors, timezone, goal, slots, platforms (YouTube planned), categories, alert preferences, reduce motion |
| 10 Check | 54 new tests; the workflow walked through the API and browser; phone layout checked |

Differences from the master prompt: Blender and AI video generation are manual stages (the series is drawn in code); electric blue is `#168BFF`;
Prisma and SQL Server instead of Supabase; no login (single user).

Still needs you: platform APIs for automatic posting, real analytics numbers, the Apps Script `rows` action, and an OpenAI key for the Writer buttons.

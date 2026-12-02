import { z } from "zod";

/**
 * Pocket Engineer Studio v2: the shared vocabulary of the app (client and server).
 * Plan: docs/pocket-engineer-studio-v2-plan.md.
 */

export const TIMEZONE_DEFAULT = "Asia/Manila";

// ---------------------------------------------------------------- pipeline

export const STAGES = [
  "idea",
  "research",
  "script",
  "images",
  "animation",
  "video_gen",
  "voice",
  "editing",
  "thumbnail",
  "qa",
  "ready",
  "published",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_INFO: Record<Stage, { label: string; dept: DeptId; hint: string }> = {
  idea: { label: "Idea", dept: "research", hint: "A topic picked from the idea library" },
  research: { label: "Research", dept: "research", hint: "How the mechanism really works, sources noted" },
  script: { label: "Script", dept: "script", hint: "Treatment, script and caption; Gate 1 approves it" },
  images: { label: "Image generation", dept: "animation", hint: "Stills for a photoreal film (not used by code-drawn films)" },
  animation: { label: "Animation", dept: "animation", hint: "The Animator draws the machine (or a Blender scene)" },
  video_gen: { label: "Video generation", dept: "animation", hint: "AI video clips (not used by code-drawn films)" },
  voice: { label: "Voiceover", dept: "script", hint: "ElevenLabs voice with word timings" },
  editing: { label: "Editing", dept: "editing", hint: "Sound effects, mix, render, captions" },
  thumbnail: { label: "Thumbnail", dept: "thumbnail", hint: "Cover rendered from the film itself" },
  qa: { label: "Quality check", dept: "editing", hint: "Measured checks, the Checker, and you at Gate 2" },
  ready: { label: "Ready to publish", dept: "publishing", hint: "Approved and handed to publishing" },
  published: { label: "Published", dept: "publishing", hint: "Live on at least one platform" },
};

export type StageMode = "auto" | "manual" | "not_used";

/** Code-drawn films (the Lemo pipeline) do not use image or video generation. */
export const CODE_FILM_MODES: Record<Stage, StageMode> = {
  idea: "manual",
  research: "manual",
  script: "auto",
  images: "not_used",
  animation: "auto",
  video_gen: "not_used",
  voice: "auto",
  editing: "auto",
  thumbnail: "auto",
  qa: "auto",
  ready: "auto",
  published: "manual",
};

export const MANUAL_MODES: Record<Stage, StageMode> = Object.fromEntries(STAGES.map((s) => [s, "manual"])) as Record<Stage, StageMode>;

export const stageIndex = (s: string): number => Math.max(0, STAGES.indexOf(s as Stage));

/** Progress 0..1 over the stages a video uses (stages marked not used do not count). */
export function stageProgress(stage: string, modes: Partial<Record<Stage, StageMode>> = CODE_FILM_MODES): number {
  const used = STAGES.filter((s) => (modes[s] ?? "manual") !== "not_used");
  const i = used.indexOf(stage as Stage);
  if (i < 0) return stageIndex(stage) / (STAGES.length - 1);
  return used.length > 1 ? i / (used.length - 1) : 1;
}

// ---------------------------------------------------------------- departments (the office)

export const DEPTS = [
  "director",
  "research",
  "script",
  "animation",
  "editing",
  "thumbnail",
  "publishing",
  "analytics",
  "finance",
] as const;
export type DeptId = (typeof DEPTS)[number];

export const DEPT_INFO: Record<DeptId, { label: string; href: string; what: string }> = {
  director: { label: "Director's Desk", href: "/studio", what: "Studio overview, goals and activity" },
  research: { label: "Research", href: "/studio/ideas", what: "Topic ideas, references and the Scout" },
  script: { label: "Scriptwriting", href: "/studio/videos?dept=script", what: "Scripts, hooks, voice and captions" },
  animation: { label: "Animation", href: "/studio/videos?dept=animation", what: "The Animator, scenes and assets" },
  editing: { label: "Editing", href: "/studio/videos?dept=editing", what: "Sound, render, captions and checks" },
  thumbnail: { label: "Thumbnails", href: "/studio/videos?dept=thumbnail", what: "Covers and thumbnail approval" },
  publishing: { label: "Publishing", href: "/studio/publishing", what: "Schedules, captions, platform posts" },
  analytics: { label: "Analytics", href: "/studio/analytics", what: "Performance across platforms" },
  finance: { label: "Finance", href: "/studio/finance", what: "Revenue, expenses and monetization" },
};

// ---------------------------------------------------------------- categories, statuses

export const IDEA_CATEGORIES = [
  "Household machines",
  "Engineering",
  "Automotive",
  "Science",
  "Technology",
  "Everyday objects",
  "Industrial machines",
  "Interesting inventions",
] as const;

export const IDEA_STATUSES = ["new", "researching", "approved", "in_production", "produced", "dropped"] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;

export const PLATFORM_KEYS = ["facebook", "instagram", "tiktok", "youtube"] as const;
export const PLATFORM_STATUSES = ["active", "planned", "off"] as const;
export const PUBLISH_STATUSES = ["draft", "ready", "scheduled", "published", "failed"] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];

export const PUBLISH_CHECKLIST = [
  { id: "video", label: "Video checked" },
  { id: "audio", label: "Audio checked" },
  { id: "captions", label: "Captions checked" },
  { id: "thumbnail", label: "Thumbnail checked" },
  { id: "description", label: "Description checked" },
  { id: "hashtags", label: "Hashtags checked" },
  { id: "ai", label: "AI disclosure reviewed" },
  { id: "platform", label: "Correct platform selected" },
] as const;

export const PROMPT_CATEGORIES = [
  "Topic generation",
  "Research",
  "Scriptwriting",
  "Image generation",
  "Blender scene generation",
  "AI video generation",
  "Thumbnail generation",
  "Caption generation",
  "Hashtag generation",
  "Quality checking",
] as const;

export const ASSET_KINDS = ["raw", "final", "thumbnail", "image", "blender", "audio", "voice", "sfx", "project", "other"] as const;

export const REVENUE_CATEGORIES = [
  "facebook",
  "tiktok",
  "instagram",
  "youtube",
  "affiliate",
  "sponsorship",
  "partnership",
  "other",
] as const;
export const EXPENSE_CATEGORIES = ["ai_tools", "voice", "software", "hardware", "ads", "freelance", "other"] as const;
export const SPONSOR_STATUSES = ["lead", "negotiating", "signed", "delivered", "paid", "lost"] as const;

// ---------------------------------------------------------------- input schemas (forms and API)

const optStr = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const date = z.coerce.date();
const optDate = z.union([z.coerce.date(), z.literal(""), z.null()]).optional().transform((v) => (v ? v : null));
const money = z.coerce.number().finite().min(0).max(1e12);

export const ideaInput = z.object({
  title: z.string().trim().min(3).max(200),
  category: z.string().trim().min(2).max(64),
  description: optStr(2000),
  fact: optStr(1000),
  hook: optStr(400),
  difficulty: z.coerce.number().int().min(1).max(5).default(3),
  interest: z.coerce.number().int().min(1).max(5).default(3),
  priority: z.enum(PRIORITIES).default("medium"),
  status: z.enum(IDEA_STATUSES).default("new"),
  favorite: z.boolean().default(false),
  references: z.array(z.object({ label: z.string().trim().max(200), url: z.string().trim().max(600) })).max(30).default([]),
});

export const workspaceInput = z.object({
  hook: z.string().max(400).optional(),
  script: z.string().max(20000).optional(),
  voiceover: z.string().max(20000).optional(),
  scenes: z.string().max(20000).optional(),
  imagePrompts: z.string().max(20000).optional(),
  videoPrompts: z.string().max(20000).optional(),
  thumbnailPrompt: z.string().max(4000).optional(),
  captions: z.string().max(8000).optional(),
  hashtags: z.string().max(1000).optional(),
  notes: z.string().max(20000).optional(),
});
export type Workspace = z.infer<typeof workspaceInput>;

export const videoInput = z.object({
  title: z.string().trim().min(3).max(200),
  topic: z.string().trim().min(2).max(200),
  category: z.string().trim().min(2).max(64).default("Household machines"),
  pillar: optStr(64),
  slot: optStr(16),
  stage: z.enum(STAGES).default("idea"),
  stageAuto: z.boolean().default(true),
  stageModes: z.record(z.enum(STAGES), z.enum(["auto", "manual", "not_used"])).optional(),
  workspace: workspaceInput.default({}),
  folderName: optStr(200),
  videoPath: optStr(400),
  thumbnailPath: optStr(400),
  targetDate: optDate,
  ideaId: z.string().uuid().optional().nullable(),
});

export const promptInput = z.object({
  name: z.string().trim().min(2).max(200),
  category: z.enum(PROMPT_CATEGORIES),
  description: optStr(1000),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  content: z.string().min(1).max(200000),
  note: optStr(400),
});

export const assetInput = z.object({
  kind: z.enum(ASSET_KINDS),
  fileName: z.string().trim().min(1).max(260),
  path: z.string().trim().min(1).max(600),
  note: optStr(1000),
  videoId: z.string().uuid().optional().nullable(),
});

export const platformInput = z.object({
  key: z.string().trim().min(2).max(32).regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(64),
  status: z.enum(PLATFORM_STATUSES).default("active"),
  handle: optStr(200),
  url: optStr(400),
  sortOrder: z.coerce.number().int().default(0),
});

export const publishingInput = z.object({
  videoId: z.string().uuid(),
  platformId: z.string().uuid(),
  caption: optStr(5000),
  hashtags: optStr(1000),
  coverPath: optStr(600),
  scheduledAt: optDate,
  status: z.enum(PUBLISH_STATUSES).default("draft"),
  publishedUrl: optStr(600),
  publishedAt: optDate,
  checklist: z.record(z.string(), z.boolean()).default({}),
  note: optStr(1000),
});

export const slotInput = z.object({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:mm"),
  weekdays: z.string().regex(/^[01]{7}$/).default("1111111"),
  label: optStr(64),
  active: z.boolean().default(true),
});

/** A number field that may be left empty: "" and undefined become null (a blank is "not entered", never 0). */
const blankToNull = (v: unknown) => (v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v);
const count = z.preprocess(blankToNull, z.coerce.number().int().min(0).nullable());
const real = z.preprocess(blankToNull, z.coerce.number().min(0).nullable());

export const analyticsInput = z.object({
  videoId: z.string().uuid().optional().nullable(),
  platformId: z.string().uuid(),
  reportDate: date,
  views: count,
  likes: count,
  comments: count,
  shares: count,
  reach: count,
  followersGained: count,
  avgWatchSec: real,
  retentionPct: z.preprocess(blankToNull, z.coerce.number().min(0).max(100).nullable()),
  source: z.enum(["manual", "imported"]).default("manual"),
  importBatch: optStr(64),
});

export const followerInput = z.object({
  platformId: z.string().uuid(),
  date,
  followers: z.coerce.number().int().min(0),
  source: z.enum(["manual", "imported"]).default("manual"),
});

export const revenueInput = z.object({
  date,
  category: z.enum(REVENUE_CATEGORIES),
  amount: money,
  currency: z.string().trim().length(3).default("PHP"),
  note: optStr(1000),
  platformId: z.string().uuid().optional().nullable(),
  sponsorshipId: z.string().uuid().optional().nullable(),
});

export const expenseInput = z.object({
  date,
  category: z.enum(EXPENSE_CATEGORIES),
  amount: money,
  currency: z.string().trim().length(3).default("PHP"),
  note: optStr(1000),
});

export const sponsorshipInput = z.object({
  brand: z.string().trim().min(1).max(200),
  status: z.enum(SPONSOR_STATUSES).default("lead"),
  value: z.preprocess(blankToNull, money.nullable()),
  currency: z.string().trim().length(3).default("PHP"),
  startDate: optDate,
  endDate: optDate,
  deliverables: optStr(2000),
  contact: optStr(400),
});

export const affiliateInput = z.object({
  name: z.string().trim().min(1).max(200),
  url: z.string().trim().min(4).max(600),
  program: optStr(200),
  clicks: z.coerce.number().int().min(0).default(0),
  conversions: z.coerce.number().int().min(0).default(0),
  note: optStr(1000),
});

export const settingsInput = z.object({
  studioName: z.string().trim().min(1).max(80).default("Pocket Engineer Studio"),
  timezone: z.string().trim().min(3).max(64).default(TIMEZONE_DEFAULT),
  colors: z
    .object({
      orange: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#FF5A1F"),
      blue: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#168BFF"),
      navy: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#101827"),
      slate: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#64748B"),
      white: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#F8FAFC"),
    })
    .default({ orange: "#FF5A1F", blue: "#168BFF", navy: "#101827", slate: "#64748B", white: "#F8FAFC" }),
  weeklyGoal: z.coerce.number().int().min(0).max(100).default(21),
  categories: z.array(z.string().trim().min(1).max(64)).min(1).max(30).default([...IDEA_CATEGORIES]),
  notifications: z
    .object({ gateWaiting: z.boolean().default(true), runFinished: z.boolean().default(true), publishDue: z.boolean().default(true) })
    .default({ gateWaiting: true, runFinished: true, publishDue: true }),
  reduceMotion: z.boolean().default(false),
  /** sync film folders, assets and the content sheet by itself every this many minutes while the studio is open (0 = only when you click) */
  autoSyncMinutes: z.coerce.number().int().min(0).max(1440).default(10),
  /** requirements copied from each platform's own monetization page, with where you stand (nothing is assumed) */
  monetization: z
    .record(z.string(), z.array(z.object({ label: z.string().trim().min(1).max(120), current: z.coerce.number().min(0).default(0), target: z.coerce.number().min(0).default(0) })).max(20))
    .default({}),
});
export type StudioSettings = z.infer<typeof settingsInput>;

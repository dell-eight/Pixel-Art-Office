/**
 * Pocket Engineer post text and daily scheduling. Pure: no node or server imports.
 * Post text = the hook as a question, the one-line answer, then the next-machine prompt, then the five fixed hashtags.
 */
import {
  PE_AI_DISCLOSURE,
  PE_AI_LABEL_REMINDER,
  PE_DEFAULT_POST_TIME,
  PE_HASHTAGS,
  PE_POST_PROMPT_LINE,
  PE_TIMEZONE,
} from "./pocketEngineer";
import type { PeEpisodePlan, Social } from "./schemas";

export type PePlatform = "tiktok" | "instagram" | "youtube" | "facebook";

export interface PePost {
  episodeNumber: number;
  machine: string;
  /** the exact text to paste into Meta Planner */
  postText: string;
  hook: string;
  answer: string;
  hashtags: string[];
  /** always true: remind to switch the AI label on */
  aiLabel: true;
  aiLabelReminder: string;
  aiDisclosure: string;
  pinnedComment?: string;
  /** ISO with the +08:00 offset */
  scheduledFor: string;
  timezone: string;
  /** set by hand once the post is live */
  postedAt?: string;
}

/** A question: the plan's hook, ending in "?". */
export function asQuestion(hook: string): string {
  const h = hook.trim().replace(/[.!\s]+$/, "");
  return h.endsWith("?") ? h : `${h}?`;
}

/** Single line, no hashtags, no trailing space. */
export function cleanAnswer(answer: string): string {
  return answer.replace(/#\w+/g, "").replace(/\s+/g, " ").trim();
}

/** hook question / one-line answer / "What machine should we slice open next? 👇" / blank / hashtags */
export function buildPePostText(hook: string, answer: string): string {
  return [asQuestion(hook), cleanAnswer(answer), PE_POST_PROMPT_LINE, "", PE_HASHTAGS.join(" ")].join("\n");
}

/** Facebook first (Meta Planner), then the others from the brief; every platform gets the same text and file. */
export function orderPlatforms(requested: readonly PePlatform[] = []): PePlatform[] {
  return ["facebook", ...requested.filter((p) => p !== "facebook")].filter((p, i, a) => a.indexOf(p) === i) as PePlatform[];
}

export function buildPePost(plan: PeEpisodePlan, answer: string, scheduledFor: string, pinnedComment?: string): PePost {
  return {
    episodeNumber: plan.episodeNumber,
    machine: plan.machine,
    postText: buildPePostText(plan.hook, answer),
    hook: asQuestion(plan.hook),
    answer: cleanAnswer(answer),
    hashtags: [...PE_HASHTAGS],
    aiLabel: true,
    aiLabelReminder: PE_AI_LABEL_REMINDER,
    aiDisclosure: PE_AI_DISCLOSURE,
    pinnedComment: pinnedComment?.trim() || PE_POST_PROMPT_LINE.replace(/ 👇$/, ""),
    scheduledFor,
    timezone: PE_TIMEZONE,
  };
}

/** The same post in the app's SocialSchema shape (one caption reused on every platform). */
export function toSocialPackage(post: PePost, platforms: readonly PePlatform[]): Social {
  const caption = post.postText.split("\n\n")[0];
  return {
    title: post.hook,
    updatedAt: new Date().toISOString(),
    posts: orderPlatforms(platforms).map((platform) => ({
      platform,
      ...(platform === "youtube" ? { title: post.hook.slice(0, 70) } : {}),
      caption,
      hashtags: post.hashtags,
      pinnedComment: post.pinnedComment,
      aiDisclosure: post.aiDisclosure,
      aiLabelFlag: true as const,
      plannedPostTime: post.scheduledFor,
    })),
  };
}

/* ---------------- scheduling: one post a day, same time, Asia/Manila (UTC+8, no DST) ---------------- */

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/** "YYYY-MM-DD" of an instant in Manila. */
export function manilaDateKey(d: Date): string {
  return new Date(d.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

const addDays = (key: string, n: number): string => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const slotIso = (dateKey: string, hhmm: string) => `${dateKey}T${hhmm}:00+08:00`;

/**
 * The next free daily slot: today if the time has not passed and nobody holds it, otherwise the first later day that
 * is free. `taken` holds already scheduled ISO times (any offset).
 */
export function nextFreeSlot(opts: { now?: Date; taken?: readonly string[]; time?: string }): string {
  const now = opts.now ?? new Date();
  const time = opts.time ?? PE_DEFAULT_POST_TIME;
  const takenKeys = new Set((opts.taken ?? []).map((iso) => manilaDateKey(new Date(iso))));
  let key = manilaDateKey(now);
  if (now.getTime() >= new Date(slotIso(key, time)).getTime()) key = addDays(key, 1);
  while (takenKeys.has(key)) key = addDays(key, 1);
  return slotIso(key, time);
}

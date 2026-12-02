/** Where a video has been posted. A video counts as fully posted once it is published on this many platforms. */
export const FULLY_POSTED_AT = 3;

/** The platforms the producer posts to, in the order the studio shows them. */
export const POSTING_ORDER = ["youtube", "tiktok", "instagram", "facebook"] as const;

interface RecordLike {
  status: string;
  publishedUrl?: string | null;
  publishedAt?: string | null;
  scheduledAt?: string | null;
  platform: { key: string; name: string };
}

/** Platform keys the video is published on. */
export function postedKeys(records: RecordLike[] | undefined | null): string[] {
  return [...new Set((records ?? []).filter((r) => r.status === "published").map((r) => r.platform.key))];
}

export function isFullyPosted(records: RecordLike[] | undefined | null): boolean {
  return postedKeys(records).length >= FULLY_POSTED_AT;
}

/** Sort platforms in the studio's order (YouTube, TikTok, Instagram, Facebook, then the rest by name). */
export function byPostingOrder<T extends { key: string; name: string }>(items: T[]): T[] {
  const rank = (k: string) => {
    const i = (POSTING_ORDER as readonly string[]).indexOf(k);
    return i === -1 ? 99 : i;
  };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name));
}

/** "posted on TikTok, Instagram" for a dropdown label; empty when it is posted nowhere. */
export function postedLabel(records: RecordLike[] | undefined | null): string {
  const names = (records ?? []).filter((r) => r.status === "published").map((r) => r.platform.name.replace(/ (Reels|Shorts)$/, ""));
  return names.length ? ` - posted: ${[...new Set(names)].join(", ")}` : "";
}

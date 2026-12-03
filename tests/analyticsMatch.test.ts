import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { save } from "@/server/studio/analyticsSync";

/** Just enough of Prisma for save(): one platform, some videos, their saved captions and saved links. */
function fakeDb(videos: { id: string; title: string; topic: string }[], records: { videoId: string; caption?: string | null; publishedUrl?: string | null; platformId?: string }[]) {
  const snapshots: { videoId: string; views: number | null }[] = [];
  const db = {
    platform: { findFirst: async () => ({ id: "p-youtube", key: "youtube" }) },
    video: { findMany: async () => videos },
    publishingRecord: {
      findMany: async (q: { where: { caption?: unknown; publishedUrl?: unknown } }) =>
        q.where.caption ? records.filter((r) => r.caption).map((r) => ({ videoId: r.videoId, caption: r.caption })) : records.filter((r) => r.publishedUrl).map((r) => ({ videoId: r.videoId, publishedUrl: r.publishedUrl })),
    },
    analyticsSnapshot: {
      findFirst: async () => null,
      create: async (a: { data: { videoId: string; views: number | null } }) => void snapshots.push({ videoId: a.data.videoId, views: a.data.views }),
      update: async () => undefined,
    },
  };
  return { db: db as unknown as PrismaClient, snapshots };
}
const metrics = (views: number) => ({ views, likes: null, comments: null, shares: null, reach: null, avgWatchSec: null });

describe("matching posts to studio videos", () => {
  const caption = "Your kettle has no brain, yet it knows when to stop. How?\n\nSteam races up a tube and bends a bimetal strip.\n\n#PocketEngineer";
  const videos = [
    { id: "v-kettle", title: "kettle-works", topic: "Electric kettle" },
    { id: "v-washer", title: "How a washing machine works", topic: "Washing machine" },
  ];

  it("matches a Short by the hook at the start of the caption saved for the video", async () => {
    const { db, snapshots } = fakeDb(videos, [{ videoId: "v-kettle", caption }]);
    const res = await save("youtube", [{ id: "a1", text: `Your kettle has no brain, yet it knows when to stop. How? ${caption}\n#Shorts`, url: "https://www.youtube.com/shorts/aaaaaaaaaaa", metrics: metrics(51) }], db);
    expect(res).toMatchObject({ matched: 1, unmatched: 0 });
    expect(snapshots).toEqual([{ videoId: "v-kettle", views: 51 }]);
  });

  it("still matches by title or topic when no caption is saved, and skips posts that match nothing", async () => {
    const { db, snapshots } = fakeDb(videos, []);
    const res = await save(
      "youtube",
      [
        { id: "a2", text: "A washing machine doesn't scrub your clothes", url: "", metrics: metrics(7) },
        { id: "a3", text: "Something unrelated entirely", url: "", metrics: metrics(1) },
      ],
      db,
    );
    expect(res).toMatchObject({ matched: 1, unmatched: 1 });
    expect(snapshots).toEqual([{ videoId: "v-washer", views: 7 }]);
  });

  it("a saved link wins over a caption match, in any YouTube link form", async () => {
    const { db, snapshots } = fakeDb(videos, [
      { videoId: "v-washer", publishedUrl: "https://youtu.be/bbbbbbbbbbb?si=xyz" },
      { videoId: "v-kettle", caption },
    ]);
    await save("youtube", [{ id: "b", text: `Your kettle has no brain, yet it knows when to stop. How?`, url: "https://www.youtube.com/shorts/bbbbbbbbbbb", metrics: metrics(3) }], db);
    expect(snapshots).toEqual([{ videoId: "v-washer", views: 3 }]);
  });
});

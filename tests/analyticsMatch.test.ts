import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { save } from "@/server/studio/analyticsSync";

/** Just enough of Prisma for save(): one platform, some videos, their saved captions and saved links. */
function fakeDb(videos: { id: string; title: string; topic: string }[], records: { videoId: string; caption?: string | null; publishedUrl?: string | null; scheduledAt?: Date | null }[]) {
  const snapshots: { videoId: string; views: number | null }[] = [];
  const db = {
    platform: { findFirst: async () => ({ id: "p-youtube", key: "youtube" }) },
    video: { findMany: async () => videos },
    publishingRecord: {
      findMany: async (q: { where: { caption?: unknown; publishedUrl?: unknown; scheduledAt?: unknown } }) =>
        q.where.caption
          ? records.filter((r) => r.caption).map((r) => ({ videoId: r.videoId, caption: r.caption }))
          : q.where.scheduledAt
            ? records.filter((r) => r.scheduledAt).map((r) => ({ videoId: r.videoId, scheduledAt: r.scheduledAt }))
            : records.filter((r) => r.publishedUrl).map((r) => ({ videoId: r.videoId, publishedUrl: r.publishedUrl })),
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

describe("matching a post with no caption text by its time slot", () => {
  const at = (iso: string) => new Date(iso);
  const videos = [
    { id: "v-freewheel", title: "How a bicycle freewheel works", topic: "Bicycle freewheel" },
    { id: "v-ratchet", title: "How a ratchet wrench works", topic: "Ratchet wrench" },
    { id: "v-abs", title: "How ABS brakes work", topic: "Car ABS brakes" },
  ];
  const slots = [
    { videoId: "v-freewheel", scheduledAt: at("2026-12-03T01:00:00Z") },
    { videoId: "v-ratchet", scheduledAt: at("2026-12-03T06:00:00Z") },
    { videoId: "v-abs", scheduledAt: at("2026-12-03T11:00:00Z") },
  ];
  const post = (id: string, iso: string, views: number) => ({ id, text: "", url: "", metrics: metrics(views), at: at(iso) });

  it("gives each empty-caption post to the video scheduled for its slot", async () => {
    const { db, snapshots } = fakeDb(videos, slots);
    const res = await save("youtube", [post("p1", "2026-12-03T01:01:00Z", 10), post("p2", "2026-12-03T06:01:00Z", 20), post("p3", "2026-12-03T11:01:00Z", 30)], db);
    expect(res).toMatchObject({ matched: 3, unmatched: 0 });
    expect(snapshots).toEqual([
      { videoId: "v-freewheel", views: 10 },
      { videoId: "v-ratchet", views: 20 },
      { videoId: "v-abs", views: 30 },
    ]);
  });

  it("leaves a post unmatched when no slot is close, or when no time is known", async () => {
    const { db, snapshots } = fakeDb(videos, slots);
    const res = await save("youtube", [post("far", "2026-11-30T16:58:00Z", 5), { id: "notime", text: "", url: "", metrics: metrics(9) }], db);
    expect(res).toMatchObject({ matched: 0, unmatched: 2 });
    expect(snapshots).toEqual([]);
  });

  it("does not guess when two videos share the slot, and does not steal a video another post already matched by text", async () => {
    const twins = [...videos, { id: "v-twin", title: "twin", topic: "twin copy" }];
    const same = [...slots, { videoId: "v-twin", scheduledAt: at("2026-12-03T01:00:00Z") }];
    const tie = fakeDb(twins, same);
    expect(await save("youtube", [post("p1", "2026-12-03T01:01:00Z", 10)], tie.db)).toMatchObject({ matched: 0, unmatched: 1 });

    const { db, snapshots } = fakeDb(videos, slots);
    const res = await save("youtube", [{ id: "t", text: "A ratchet wrench clicks", url: "", metrics: metrics(1), at: at("2026-12-03T06:00:00Z") }, post("e", "2026-12-03T06:02:00Z", 2)], db);
    expect(res).toMatchObject({ matched: 1, unmatched: 1 });
    expect(snapshots).toEqual([{ videoId: "v-ratchet", views: 1 }]);
  });
});

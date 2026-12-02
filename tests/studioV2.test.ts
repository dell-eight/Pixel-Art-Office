import { describe, expect, it } from "vitest";
import { checklistComplete, guessKind, nextSlotTimes, parseCsv, previewImport, safeFileName } from "../src/server/studio/modules";
import { groupMoney, latestPerVideoPlatform, monthKey, partsIn, sumSnaps, weekKey, weekStart, zonedTime, type Snap } from "../src/server/studio/summaries";
import { stageFromFilm } from "../src/server/studio/core";
import { whereFrom, RESOURCES, toPlain } from "../src/server/studio/resources";
import type { FilmSummary } from "../src/shared/peStudio";
import {
  analyticsInput, CODE_FILM_MODES, ideaInput, publishingInput, revenueInput, settingsInput, slotInput, stageProgress, STAGES, videoInput, PUBLISH_CHECKLIST,
} from "../src/shared/studio/model";

const TZ = "Asia/Manila";

describe("studio time", () => {
  it("reads wall-clock parts in the studio timezone", () => {
    // 2026-12-01 20:30 UTC is 2026-12-02 04:30 in Manila (UTC+8), a Wednesday
    expect(partsIn(new Date("2026-12-01T20:30:00Z"), TZ)).toEqual({ y: 2026, m: 12, d: 2, wd: 2, h: 4, min: 30 });
  });
  it("turns a Manila wall time into the right instant", () => {
    expect(zonedTime(2026, 12, 2, 9, 0, TZ).toISOString()).toBe("2026-12-02T01:00:00.000Z");
    expect(zonedTime(2026, 12, 2, 19, 0, TZ).toISOString()).toBe("2026-12-02T11:00:00.000Z");
  });
  it("finds Monday 00:00 of the week and names weeks and months", () => {
    const d = new Date("2026-12-03T10:00:00Z"); // Thursday in Manila
    expect(weekStart(d, TZ).toISOString()).toBe("2026-11-29T16:00:00.000Z"); // Monday 30 Nov 00:00 Manila
    expect(weekKey(d, TZ)).toBe("2026-11-30");
    expect(monthKey(d, TZ)).toBe("2026-12");
    // a Sunday night in Manila still belongs to the week that ends that day
    expect(weekKey(new Date("2026-12-06T15:00:00Z"), TZ)).toBe("2026-11-30");
    expect(weekKey(new Date("2026-12-06T16:30:00Z"), TZ)).toBe("2026-12-07");
  });
});

describe("publishing slots", () => {
  const slots = [{ time: "09:00", weekdays: "1111111" }, { time: "14:00", weekdays: "1111111" }, { time: "19:00", weekdays: "1111111" }];
  it("gives the next free slots in order, skipping the past and taken ones", () => {
    const from = new Date("2026-12-02T03:00:00Z"); // 11:00 Manila
    const taken = [zonedTime(2026, 12, 2, 14, 0, TZ)];
    const out = nextSlotTimes({ slots, taken, tz: TZ, count: 3, from });
    expect(out.map((d) => d.toISOString())).toEqual(["2026-12-02T11:00:00.000Z", "2026-12-03T01:00:00.000Z", "2026-12-03T06:00:00.000Z"]);
  });
  it("respects the weekday mask (Monday first) and inactive-day gaps", () => {
    const monOnly = [{ time: "09:00", weekdays: "1000000" }];
    const [d] = nextSlotTimes({ slots: monOnly, taken: [], tz: TZ, from: new Date("2026-12-02T03:00:00Z") });
    expect(partsIn(d, TZ)).toMatchObject({ d: 7, wd: 0, h: 9 });
  });
});

describe("analytics aggregation", () => {
  const snap = (over: Partial<Snap>): Snap => ({ videoId: "v1", platformId: "p1", reportDate: new Date("2026-12-01"), views: 100, likes: 10, comments: 2, shares: 3, reach: null, followersGained: null, avgWatchSec: null, retentionPct: null, source: "manual", ...over });
  it("sums only what was entered and computes engagement from views", () => {
    const t = sumSnaps([snap({}), snap({ videoId: "v2", views: 300, likes: 30, comments: 0, shares: 0 })]);
    expect(t).toMatchObject({ views: 400, likes: 40, comments: 2, shares: 3, records: 2 });
    expect(t.engagementRate).toBeCloseTo(45 / 400);
    expect(sumSnaps([snap({ views: null, likes: null })]).engagementRate).toBeNull();
    expect(sumSnaps([]).avgWatchSec).toBeNull();
  });
  it("uses only the newest snapshot per video and platform (numbers are running totals)", () => {
    const rows = [snap({ reportDate: new Date("2026-12-01"), views: 100 }), snap({ reportDate: new Date("2026-12-05"), views: 250 }), snap({ platformId: "p2", views: 40 }), snap({ videoId: null, views: 999 })];
    const latest = latestPerVideoPlatform(rows);
    expect(latest).toHaveLength(2);
    expect(sumSnaps(latest).views).toBe(290);
  });
  it("weights average watch time and retention by views", () => {
    const t = sumSnaps([snap({ views: 100, avgWatchSec: 10, retentionPct: 50 }), snap({ videoId: "v2", views: 300, avgWatchSec: 20, retentionPct: 30 })]);
    expect(t.avgWatchSec).toBeCloseTo(17.5);
    expect(t.retentionPct).toBeCloseTo(35);
  });
});

describe("finance aggregation", () => {
  it("groups the studio currency and counts other currencies instead of converting them", () => {
    const rows = [
      { date: new Date("2026-12-01"), category: "affiliate", amount: 100, currency: "PHP" },
      { date: new Date("2026-12-02"), category: "affiliate", amount: 50.5, currency: "PHP" },
      { date: new Date("2026-12-03"), category: "youtube", amount: 20, currency: "USD" },
    ];
    expect(groupMoney(rows, (r) => r.category, "PHP")).toEqual({ totals: { affiliate: 150.5 }, skipped: 1 });
  });
});

describe("csv import", () => {
  it("reads quotes, commas, newlines in quotes and a BOM", () => {
    expect(parseCsv('﻿Title,Views\n"How a kettle, really",1200\n"two\nlines",5\n')).toEqual([["Title", "Views"], ["How a kettle, really", "1200"], ["two\nlines", "5"]]);
    expect(parseCsv('a,"say ""hi"""\r\n')).toEqual([["a", 'say "hi"']]);
  });
  it("matches rows to videos by title and reports what did not match", async () => {
    const db = { video: { findMany: async () => [{ id: "00000000-0000-4000-8000-000000000001", title: "How a thermos works", topic: "Thermos" }, { id: "00000000-0000-4000-8000-000000000002", title: "Why the microwave plate spins", topic: "Microwave turntable" }] } };
    const csv = "Title,Date,Views,Likes\nHow a Thermos Works,2026-12-01,\"1,200\",90\nWhy the microwave plate spins,2026-12-01,300,10\nSomething else,2026-12-01,5,1\n";
    const r = await previewImport(csv, null, db as never);
    expect(r.unmatched).toBe(1);
    expect(r.rows[0]).toMatchObject({ videoId: "00000000-0000-4000-8000-000000000001", values: { views: 1200, likes: 90 }, reportDate: "2026-12-01" });
    expect(r.rows[2]).toMatchObject({ videoId: null, problem: "No video with this title" });
    expect(r.columns).toMatchObject({ title: "Title", views: "Views" });
  });
  it("needs a title column and some numbers", async () => {
    const db = { video: { findMany: async () => [] } };
    await expect(previewImport("Name,Foo\na,1\n", null, db as never)).rejects.toThrow(/numbers/);
    await expect(previewImport("Foo,Views\na,1\n", null, db as never)).rejects.toThrow(/title column/);
    await expect(previewImport("Title,Views\n", null, db as never)).rejects.toThrow(/no data rows/);
  });
});

describe("input validation", () => {
  it("accepts a good idea and rejects a bad one with the field names", () => {
    expect(ideaInput.parse({ title: "How a zipper works", category: "Household machines" })).toMatchObject({ difficulty: 3, status: "new", favorite: false });
    const bad = ideaInput.safeParse({ title: "x", category: "", difficulty: 9 });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues.map((i) => i.path[0])).toEqual(expect.arrayContaining(["title", "category", "difficulty"]));
  });
  it("keeps one publishing record per video and platform keyed by ids, with a status from the list", () => {
    const ok = publishingInput.safeParse({ videoId: "00000000-0000-4000-8000-000000000001", platformId: "00000000-0000-4000-8000-000000000002" });
    expect(ok.success && ok.data.status).toBe("draft");
    expect(publishingInput.safeParse({ videoId: "x", platformId: "y", status: "posted" }).success).toBe(false);
  });
  it("turns empty form fields into nulls and keeps real numbers", () => {
    const a = analyticsInput.parse({ platformId: "00000000-0000-4000-8000-000000000002", reportDate: "2026-12-01", views: "1200", likes: "", retentionPct: "55.5" });
    expect(a).toMatchObject({ views: 1200, likes: null, retentionPct: 55.5, source: "manual" });
    expect(analyticsInput.safeParse({ platformId: "00000000-0000-4000-8000-000000000002", reportDate: "2026-12-01", retentionPct: 140 }).success).toBe(false);
    expect(analyticsInput.safeParse({ platformId: "00000000-0000-4000-8000-000000000002", reportDate: "not a date" }).success).toBe(false);
  });
  it("validates money, slots, settings and stages", () => {
    expect(revenueInput.safeParse({ date: "2026-12-01", category: "affiliate", amount: -5 }).success).toBe(false);
    expect(revenueInput.parse({ date: "2026-12-01", category: "affiliate", amount: "250.50" })).toMatchObject({ amount: 250.5, currency: "PHP" });
    expect(slotInput.safeParse({ time: "25:00" }).success).toBe(false);
    expect(slotInput.parse({ time: "09:00" }).weekdays).toBe("1111111");
    expect(settingsInput.parse({}).timezone).toBe("Asia/Manila");
    expect(settingsInput.parse({}).colors.blue).toBe("#168BFF");
    expect(settingsInput.safeParse({ colors: { orange: "orange" } }).success).toBe(false);
    expect(videoInput.safeParse({ title: "A video", topic: "Topic", stage: "nope" }).success).toBe(false);
    expect(STAGES).toHaveLength(12);
  });
});

describe("pipeline stages", () => {
  it("does not count stages a code-drawn film does not use", () => {
    expect(stageProgress("idea", CODE_FILM_MODES)).toBe(0);
    expect(stageProgress("published", CODE_FILM_MODES)).toBe(1);
    // images and video generation are skipped: 10 used stages, so script (the third) is 2/9
    expect(stageProgress("script", CODE_FILM_MODES)).toBeCloseTo(2 / 9);
    expect(stageProgress("images", CODE_FILM_MODES)).toBeGreaterThan(0);
  });
  const film = (over: Record<string, unknown> & { files?: Partial<FilmSummary["files"]> }): FilmSummary =>
    ({
      name: "f", title: "f", stage: "drafted", updatedAt: 0, logged: null, runnable: { ok: true, missing: [] }, nextStage: null, voiceChars: 0, run: null, running: false, qc: null, gate1: null, gate2: null, usage: null, writing: false, drawSheet: false,
      ...over,
      files: { script: true, voice: false, page: false, video: false, thumbnail: false, post: true, ...over.files },
    }) as FilmSummary;
  it("follows how far the film folder has got", () => {
    expect(stageFromFilm(film({}))).toBe("script");
    expect(stageFromFilm(film({ files: { voice: true } }))).toBe("voice");
    expect(stageFromFilm(film({ files: { voice: true, page: true } }))).toBe("animation");
    expect(stageFromFilm(film({ files: { voice: true, page: true, video: true } }))).toBe("editing");
    expect(stageFromFilm(film({ files: { video: true }, qc: { verdict: "pass" } as never }))).toBe("qa");
    expect(stageFromFilm(film({ files: { video: true, thumbnail: true }, qc: { verdict: "pass" } as never }))).toBe("thumbnail");
    expect(stageFromFilm(film({ files: { video: true }, gate1: { status: "approved", at: "" }, gate2: { status: "approved", at: "" } }))).toBe("ready");
    expect(stageFromFilm(film({ stage: "logged" }))).toBe("ready");
    expect(stageFromFilm(film({ stage: "ready", files: { video: true, thumbnail: true } }))).toBe("ready");
  });
});

describe("publishing checklist and files", () => {
  it("is complete only when every item is ticked", () => {
    const all = Object.fromEntries(PUBLISH_CHECKLIST.map((c) => [c.id, true]));
    expect(checklistComplete(all)).toBe(true);
    expect(checklistComplete({ ...all, ai: false })).toBe(false);
    expect(checklistComplete({})).toBe(false);
  });
  it("makes safe file names and guesses kinds", () => {
    expect(safeFileName("../../evil/..\\x:y?.png")).toBe("x_y_.png");
    expect(safeFileName("...")).toBe("file");
    expect(guessKind("scene.blend")).toBe("blender");
    expect(guessKind("take.wav")).toBe("audio");
    expect(guessKind("cover.JPG")).toBe("image");
  });
});

describe("resource registry", () => {
  it("builds filters and text search from the query string", () => {
    const where = whereFrom(RESOURCES.ideas, new URLSearchParams("q=zipper&category=Science&favorite=true&bogus=1"));
    expect(where).toMatchObject({ category: "Science", favorite: true });
    expect((where.OR as unknown[]).length).toBe(RESOURCES.ideas.search!.length);
    expect(where.bogus).toBeUndefined();
  });
  it("parses JSON columns for the API and turns bigint and decimals into numbers", () => {
    const row = RESOURCES.ideas.view!({ id: "1", referencesJson: '[{"label":"a","url":"b"}]' });
    expect(row.references).toEqual([{ label: "a", url: "b" }]);
    expect(RESOURCES.ideas.view!({ id: "1", referencesJson: "{bad" }).references).toEqual([]);
    expect(toPlain({ n: BigInt(5), d: { toNumber: () => 12.5 } })).toEqual({ n: 5, d: 12.5 });
  });
  it("every resource has an input schema and an order", () => {
    for (const [name, r] of Object.entries(RESOURCES)) {
      expect(r.input, name).toBeTruthy();
      expect(r.orderBy.length, name).toBeGreaterThan(0);
    }
  });
});

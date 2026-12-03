import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { getManilaMonthBounds } from "@/server/pipeline/budget";
import { CODE_FILM_MODES, DEPTS, STAGES, stageProgress, type DeptId, type Stage, type StageMode } from "@/shared/studio/model";
import { listFilms } from "@/server/peStudio/films";
import { getSettings } from "./core";
import { toPlain } from "./resources";

/** Read models for the dashboards: studio home, analytics and finance. Everything comes from stored rows; nothing is invented. */

export { monthKey, partsIn, weekKey, weekStart, zonedTime } from "@/shared/studio/time";
import { monthKey, weekKey, weekStart } from "@/shared/studio/time";

// ---------------------------------------------------------------- pure aggregations

export interface Snap {
  videoId: string | null;
  platformId: string;
  reportDate: Date;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  followersGained: number | null;
  avgWatchSec: number | null;
  retentionPct: number | null;
  source: string;
}

export interface Totals {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  reach: number;
  records: number;
  /** engagement = (likes + comments + shares) / views, only when views were entered */
  engagementRate: number | null;
  avgWatchSec: number | null;
  retentionPct: number | null;
}

const num = (v: number | null | undefined) => (typeof v === "number" ? v : 0);

export function sumSnaps(rows: Snap[]): Totals {
  const t = { views: 0, likes: 0, comments: 0, shares: 0, reach: 0 };
  let watch = 0;
  let watchN = 0;
  let ret = 0;
  let retN = 0;
  for (const r of rows) {
    t.views += num(r.views);
    t.likes += num(r.likes);
    t.comments += num(r.comments);
    t.shares += num(r.shares);
    t.reach += num(r.reach);
    if (r.avgWatchSec !== null) (watch += r.avgWatchSec * Math.max(1, num(r.views))), (watchN += Math.max(1, num(r.views)));
    if (r.retentionPct !== null) (ret += r.retentionPct * Math.max(1, num(r.views))), (retN += Math.max(1, num(r.views)));
  }
  return {
    ...t,
    records: rows.length,
    engagementRate: t.views > 0 ? (t.likes + t.comments + t.shares) / t.views : null,
    avgWatchSec: watchN ? watch / watchN : null,
    retentionPct: retN ? ret / retN : null,
  };
}

/** The newest snapshot per (video, platform): numbers are cumulative totals as of the report date, so only the latest counts. */
export function latestPerVideoPlatform(rows: Snap[]): Snap[] {
  const best = new Map<string, Snap>();
  for (const r of rows) {
    if (!r.videoId) continue;
    const k = `${r.videoId}|${r.platformId}`;
    const cur = best.get(k);
    if (!cur || r.reportDate > cur.reportDate) best.set(k, r);
  }
  return [...best.values()];
}

// ---------------------------------------------------------------- studio home

export async function homeSummary(db: PrismaClient = prisma, now = new Date()) {
  const settings = await getSettings(db);
  const tz = settings.timezone;
  const wk = weekStart(now, tz);
  const weekEnd = new Date(wk.getTime() + 7 * 86400_000);

  const [videos, records, activity, slots, snaps, followers, platforms] = await Promise.all([
    db.video.findMany({ select: { id: true, title: true, stage: true, stageModesJson: true, folderName: true, category: true, updatedAt: true, targetDate: true } }),
    db.publishingRecord.findMany({ include: { platform: true, video: { select: { id: true, title: true } } }, orderBy: { scheduledAt: "asc" } }),
    db.activityEvent.findMany({ orderBy: { at: "desc" }, take: 12 }),
    db.publishingSlot.findMany({ where: { active: true }, orderBy: { time: "asc" } }),
    db.analyticsSnapshot.findMany({ where: { videoId: { not: null } } }),
    db.followerCount.findMany({ orderBy: { date: "desc" } }),
    db.platform.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);

  const inWeek = (d: Date | null) => !!d && d >= wk && d < weekEnd;
  const publishedThisWeek = records.filter((r) => r.status === "published" && inWeek(r.publishedAt)).length;
  const scheduled = records.filter((r) => r.status === "scheduled").length;
  const scheduledThisWeek = records.filter((r) => r.status === "scheduled" && inWeek(r.scheduledAt)).length;
  const inProduction = videos.filter((v) => !["idea", "ready", "published"].includes(v.stage)).length;
  const produced = videos.filter((v) => ["ready", "published"].includes(v.stage)).length;

  // numbers only from stored analytics (manual or imported): empty means "no data yet", never zero
  const latest = latestPerVideoPlatform(snaps as unknown as Snap[]);
  const totals = latest.length ? sumSnaps(latest) : null;
  const perVideo = new Map<string, number>();
  for (const s of latest) perVideo.set(s.videoId!, (perVideo.get(s.videoId!) ?? 0) + num(s.views));
  const bestId = [...perVideo.entries()].sort((a, b) => b[1] - a[1])[0];
  const best = bestId ? { id: bestId[0], title: videos.find((v) => v.id === bestId[0])?.title ?? "", views: bestId[1] } : null;

  const latestFollowers = new Map<string, number>();
  for (const f of followers) if (!latestFollowers.has(f.platformId)) latestFollowers.set(f.platformId, f.followers);
  const followerTotal = latestFollowers.size ? [...latestFollowers.values()].reduce((a, b) => a + b, 0) : null;

  const deptCounts = Object.fromEntries(DEPTS.map((d) => [d, 0])) as Record<DeptId, number>;
  const stageDept: Record<Stage, DeptId> = { idea: "research", research: "research", script: "script", images: "animation", animation: "animation", video_gen: "animation", voice: "script", editing: "editing", thumbnail: "thumbnail", qa: "editing", ready: "publishing", published: "publishing" };
  for (const v of videos) if (!["ready", "published"].includes(v.stage)) deptCounts[stageDept[v.stage as Stage] ?? "director"]++;
  deptCounts.publishing = records.filter((r) => ["draft", "ready", "scheduled"].includes(r.status)).length + videos.filter((v) => v.stage === "ready").length;
  deptCounts.research = await db.contentIdea.count({ where: { status: { in: ["new", "researching", "approved"] } } });

  const production = videos
    .filter((v) => !["ready", "published"].includes(v.stage))
    .map((v) => {
      let modes: Partial<Record<Stage, StageMode>> = CODE_FILM_MODES;
      try {
        if (v.stageModesJson) modes = JSON.parse(v.stageModesJson);
      } catch {
        /* default modes */
      }
      return { id: v.id, title: v.title, stage: v.stage, progress: stageProgress(v.stage, modes), updatedAt: v.updatedAt };
    })
    .sort((a, b) => +b.updatedAt - +a.updatedAt)
    .slice(0, 8);

  // things waiting for the producer, from the film folders and the schedule (each kind can be switched off in Settings)
  const attention: { kind: string; text: string; href: string }[] = [];
  const byFolder = new Map(videos.filter((v) => v.folderName).map((v) => [v.folderName!, v.id]));
  const hrefOf = (name: string) => (byFolder.has(name) ? `/studio/videos/${byFolder.get(name)}` : "/");
  try {
    for (const f of listFilms()) {
      if (settings.notifications.gateWaiting && f.gate1?.status === "waiting") attention.push({ kind: "gate1", text: `Script waiting for approval: ${f.title}`, href: hrefOf(f.name) });
      if (settings.notifications.gateWaiting && f.gate1 && f.files.video && f.gate2?.status !== "approved" && f.gate2?.status !== "rejected" && f.qc) attention.push({ kind: "gate2", text: `Final cut waiting for you: ${f.title}`, href: hrefOf(f.name) });
      if (settings.notifications.runFinished && f.run?.status === "failed") attention.push({ kind: "run", text: `Run failed for ${f.title}: ${(f.run.error ?? "").slice(0, 90)}`, href: hrefOf(f.name) });
      if (settings.notifications.runFinished && f.qc?.verdict === "fail") attention.push({ kind: "qc", text: `Checks failed for ${f.title}`, href: hrefOf(f.name) });
    }
  } catch {
    /* no film folders readable: nothing to flag */
  }
  if (settings.notifications.publishDue) {
    for (const r of records) {
      if (r.status === "scheduled" && r.scheduledAt && r.scheduledAt.getTime() - now.getTime() < 86400_000 && r.scheduledAt.getTime() > now.getTime() - 3600_000) {
        attention.push({ kind: "due", text: `Post due: ${r.video.title} on ${r.platform.name}`, href: "/studio/publishing" });
      }
    }
  }

  return toPlain({
    timezone: tz,
    attention,
    reduceMotion: settings.reduceMotion,
    counts: { videos: videos.length, produced, inProduction, publishedThisWeek, scheduled, scheduledThisWeek },
    goal: { weekly: settings.weeklyGoal, done: publishedThisWeek + scheduledThisWeek },
    totals: totals ? { views: totals.views, likes: totals.likes, engagementRate: totals.engagementRate } : null,
    followers: followerTotal,
    best,
    activity: activity.map((a) => ({ id: a.id, at: a.at, kind: a.kind, message: a.message, videoId: a.videoId })),
    upcoming: records
      .filter((r) => r.status === "scheduled" && r.scheduledAt && r.scheduledAt >= new Date(now.getTime() - 3600_000))
      .slice(0, 8)
      .map((r) => ({ id: r.id, videoId: r.videoId, title: r.video.title, platform: r.platform.name, scheduledAt: r.scheduledAt })),
    slots: slots.map((s) => ({ time: s.time, label: s.label })),
    production,
    deptCounts,
    platforms: platforms.map((p) => ({ key: p.key, name: p.name, status: p.status })),
    stages: STAGES,
  });
}

// ---------------------------------------------------------------- analytics

/** `platformKey` limits every number to one platform (the Facebook, Instagram, TikTok and YouTube tabs); empty means overall. */
export async function analyticsSummary(db: PrismaClient = prisma, platformKey?: string | null) {
  const settings = await getSettings(db);
  const tz = settings.timezone;
  const [allRows, videos, platforms, allFollowers] = await Promise.all([
    db.analyticsSnapshot.findMany({ orderBy: { reportDate: "asc" } }),
    db.video.findMany({ select: { id: true, title: true, category: true, pillar: true } }),
    db.platform.findMany({ orderBy: { sortOrder: "asc" } }),
    db.followerCount.findMany({ orderBy: { date: "asc" }, include: { platform: true } }),
  ]);
  const only = platformKey ? platforms.find((p) => p.key === platformKey) : undefined;
  const rows = platformKey ? allRows.filter((r) => r.platformId === only?.id) : allRows;
  const followers = platformKey ? allFollowers.filter((f) => f.platformId === only?.id) : allFollowers;
  const snaps = rows as unknown as Snap[];
  const latest = latestPerVideoPlatform(snaps);
  const vById = new Map(videos.map((v) => [v.id, v]));
  const pById = new Map(platforms.map((p) => [p.id, p]));

  const byVideo = new Map<string, Snap[]>();
  for (const s of latest) byVideo.set(s.videoId!, [...(byVideo.get(s.videoId!) ?? []), s]);
  const videoRows = [...byVideo.entries()].map(([id, list]) => ({ id, title: vById.get(id)?.title ?? "(deleted video)", category: vById.get(id)?.category ?? "", ...sumSnaps(list) }));
  const ranked = [...videoRows].sort((a, b) => b.views - a.views);

  const byPlatform = platforms
    .map((p) => {
      const list = latest.filter((s) => s.platformId === p.id);
      return { id: p.id, key: p.key, name: p.name, status: p.status, ...sumSnaps(list) };
    })
    .filter((p) => p.records > 0 || p.status !== "off");

  const topic = new Map<string, Snap[]>();
  for (const s of latest) {
    const cat = vById.get(s.videoId!)?.category || "Uncategorized";
    topic.set(cat, [...(topic.get(cat) ?? []), s]);
  }
  const byTopic = [...topic.entries()].map(([category, list]) => ({ category, videos: new Set(list.map((s) => s.videoId)).size, ...sumSnaps(list) })).sort((a, b) => b.views - a.views);

  // trends use the reporting dates of the entered rows (each row is the total as of that date: show its movement as given)
  const bucket = (key: (d: Date) => string) => {
    const m = new Map<string, Snap[]>();
    for (const s of snaps) m.set(key(s.reportDate), [...(m.get(key(s.reportDate)) ?? []), s]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, list]) => ({ key: k, ...sumSnaps(list) }));
  };

  const sources = { manual: snaps.filter((s) => s.source === "manual").length, imported: snaps.filter((s) => s.source === "imported").length, api: snaps.filter((s) => s.source === "api").length };
  const growth = platforms
    .map((p) => ({ key: p.key, name: p.name, points: followers.filter((f) => f.platformId === p.id).map((f) => ({ date: f.date, followers: f.followers, source: f.source })) }))
    .filter((p) => p.points.length > 0);

  // newest follower count per platform, and the one before it (the change is "since the previous check")
  const followersNow = platforms
    .map((p) => {
      const pts = followers.filter((f) => f.platformId === p.id);
      const last = pts[pts.length - 1];
      const prev = pts.length > 1 ? pts[pts.length - 2] : null;
      return last ? { key: p.key, name: p.name, followers: last.followers, change: prev ? last.followers - prev.followers : null, asOf: last.date, source: last.source } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const followerSummary = {
    total: followersNow.length ? followersNow.reduce((a, x) => a + x.followers, 0) : null,
    change: followersNow.length && followersNow.every((x) => x.change !== null) ? followersNow.reduce((a, x) => a + (x.change ?? 0), 0) : null,
    byPlatform: followersNow,
  };

  return toPlain({
    timezone: tz,
    followersNow: followerSummary,
    hasData: snaps.length > 0,
    sources,
    totals: sumSnaps(latest),
    best: ranked.slice(0, 5),
    worst: ranked.length > 5 ? ranked.slice(-5).reverse() : [],
    byPlatform,
    byTopic,
    weekly: bucket((d) => weekKey(d, tz)),
    monthly: bucket((d) => monthKey(d, tz)),
    growth,
    videoCount: videoRows.length,
    unknownPlatforms: [...new Set(snaps.map((s) => s.platformId))].filter((id) => !pById.has(id)).length,
  });
}

// ---------------------------------------------------------------- finance

export interface MoneyRow {
  date: Date;
  category: string;
  amount: number;
  currency: string;
  platformId?: string | null;
}

/** Sum per key for the studio currency only; other currencies are counted, not converted (no exchange rates are assumed). */
export function groupMoney(rows: MoneyRow[], key: (r: MoneyRow) => string, currency: string) {
  const out = new Map<string, number>();
  let skipped = 0;
  for (const r of rows) {
    if (r.currency !== currency) {
      skipped++;
      continue;
    }
    out.set(key(r), (out.get(key(r)) ?? 0) + r.amount);
  }
  return { totals: Object.fromEntries(out), skipped };
}

export async function financeSummary(db: PrismaClient = prisma, now = new Date()) {
  const settings = await getSettings(db);
  const tz = settings.timezone;
  const currency = "PHP";
  const [revenue, expenses, sponsorships, affiliates, platforms] = await Promise.all([
    db.revenueEntry.findMany({ orderBy: { date: "asc" } }),
    db.expense.findMany({ orderBy: { date: "asc" } }),
    db.sponsorship.findMany({ orderBy: { updatedAt: "desc" } }),
    db.affiliateLink.findMany(),
    db.platform.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  const rev: MoneyRow[] = revenue.map((r) => ({ date: r.date, category: r.category, amount: Number(r.amount), currency: r.currency, platformId: r.platformId }));
  const exp: MoneyRow[] = expenses.map((r) => ({ date: r.date, category: r.category, amount: Number(r.amount), currency: r.currency }));

  const revByMonth = groupMoney(rev, (r) => monthKey(r.date, "UTC"), currency);
  const expByMonth = groupMoney(exp, (r) => monthKey(r.date, "UTC"), currency);
  const months = [...new Set([...Object.keys(revByMonth.totals), ...Object.keys(expByMonth.totals)])].sort();

  // AI spend comes from the budget ledger (not stored twice); shown beside the entered expenses, not mixed into them
  const b = getManilaMonthBounds(now);
  let aiUsd = 0;
  try {
    const rows = await db.ledgerEntry.findMany({ where: { provider: { in: ["openai", "gemini", "vidu", "elevenlabs", "fal"] }, status: { in: ["reserved", "committed"] }, createdAt: { gte: b.startUtc, lt: b.endUtc } }, select: { estUsd: true } });
    aiUsd = rows.reduce((n, r) => n + Number(r.estUsd), 0);
  } catch {
    aiUsd = 0;
  }
  const aiPhp = aiUsd * env().FX_USD_PHP;

  const thisMonth = monthKey(now, "UTC");
  const profitThisMonth = (revByMonth.totals[thisMonth] ?? 0) - (expByMonth.totals[thisMonth] ?? 0) - aiPhp;

  const byPlatform = platforms.map((p) => ({ key: p.key, name: p.name, status: p.status, revenue: groupMoney(rev.filter((r) => r.platformId === p.id), () => "t", currency).totals.t ?? 0 }));
  const byCategory = groupMoney(rev, (r) => r.category, currency).totals;
  const expenseByCategory = groupMoney(exp, (r) => r.category, currency).totals;

  const totalRevenue = Object.values(byCategory).reduce((a, b2) => a + b2, 0);
  const totalExpenses = Object.values(expenseByCategory).reduce((a, b2) => a + b2, 0);

  return toPlain({
    currency,
    timezone: tz,
    hasData: revenue.length + expenses.length > 0,
    totals: { revenue: totalRevenue, expenses: totalExpenses, profit: totalRevenue - totalExpenses },
    thisMonth: { key: thisMonth, revenue: revByMonth.totals[thisMonth] ?? 0, expenses: expByMonth.totals[thisMonth] ?? 0, aiSpend: aiPhp, aiSpendUsd: aiUsd, profit: profitThisMonth },
    monthly: months.map((m) => ({ month: m, revenue: revByMonth.totals[m] ?? 0, expenses: expByMonth.totals[m] ?? 0, profit: (revByMonth.totals[m] ?? 0) - (expByMonth.totals[m] ?? 0) })),
    byCategory,
    expenseByCategory,
    byPlatform,
    otherCurrency: revByMonth.skipped + expByMonth.skipped,
    affiliate: { links: affiliates.length, clicks: affiliates.reduce((n, a) => n + a.clicks, 0), conversions: affiliates.reduce((n, a) => n + a.conversions, 0) },
    sponsorships: {
      open: sponsorships.filter((s) => ["lead", "negotiating", "signed", "delivered"].includes(s.status)).length,
      pipelineValue: sponsorships.filter((s) => ["negotiating", "signed", "delivered"].includes(s.status) && s.currency === currency).reduce((n, s) => n + Number(s.value ?? 0), 0),
      paid: sponsorships.filter((s) => s.status === "paid").length,
    },
  });
}

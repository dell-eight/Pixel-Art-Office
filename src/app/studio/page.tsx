"use client";

import Link from "next/link";
import React from "react";
import { OfficeMap } from "@/components/studio/OfficeMap";
import { Button, Empty, ErrorBox, fmtDate, fmtNum, Loading, PageHeader, Panel, Progress, Stat, StatusChip, useLoad } from "@/components/studio/ui";
import { DEPT_INFO, STAGE_INFO, type DeptId, type Stage } from "@/shared/studio/model";

interface Home {
  timezone: string;
  attention: { kind: string; text: string; href: string }[];
  reduceMotion: boolean;
  counts: { videos: number; produced: number; inProduction: number; publishedThisWeek: number; scheduled: number; scheduledThisWeek: number };
  goal: { weekly: number; done: number };
  totals: { views: number; likes: number; engagementRate: number | null } | null;
  followers: number | null;
  best: { id: string; title: string; views: number } | null;
  activity: { id: number; at: string; kind: string; message: string; videoId: string | null }[];
  upcoming: { id: string; videoId: string; title: string; platform: string; scheduledAt: string }[];
  slots: { time: string; label: string | null }[];
  production: { id: string; title: string; stage: Stage; progress: number }[];
  deptCounts: Record<DeptId, number>;
  platforms: { key: string; name: string; status: string }[];
}

export default function StudioHome() {
  const { data, error, loading, reload } = useLoad<Home>("/api/studio/summary/home");
  if (loading && !data) return <Loading text="Opening the studio" />;
  if (error || !data) return <ErrorBox text={error ?? "No data"} onRetry={reload} />;
  const goalPct = data.goal.weekly > 0 ? Math.min(1, data.goal.done / data.goal.weekly) : 0;

  return (
    <>
      <PageHeader
        title="Studio floor"
        logo="/assets/pe-logo.webp"
        sub="Click a desk to open its module. Orange badges are things waiting for you."
        actions={
          <Link href="/studio/ideas">
            <Button icon="add">New idea</Button>
          </Link>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4 min-w-0">
          <OfficeMap counts={data.deptCounts} reduceMotion={data.reduceMotion} />
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <Stat label="Videos made" value={data.counts.produced} hint={`${data.counts.videos} in the studio`} tone="orange" />
            <Stat label="In production" value={data.counts.inProduction} />
            <Stat label="Published this week" value={data.counts.publishedThisWeek} tone="green" />
            <Stat label="Scheduled" value={data.counts.scheduled} tone="blue" />
            <Stat label="Views" value={data.totals ? fmtNum(data.totals.views) : "–"} hint={data.totals ? "from entered analytics" : "no analytics entered yet"} />
            <Stat label="Followers" value={data.followers === null ? "–" : fmtNum(data.followers)} hint={data.followers === null ? "none entered yet" : "latest entered counts"} />
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          {(data.attention ?? []).length > 0 && (
            <Panel title={`Needs you (${(data.attention ?? []).length})`} className="border-[var(--pe-orange)]">
              <ul className="space-y-1" data-testid="attention">
                {(data.attention ?? []).map((a, i) => (
                  <li key={i} className="text-sm">
                    <Link href={a.href} className="hover:text-[var(--pe-orange)] break-words">
                      <span className="text-[var(--pe-orange)]">▸</span> {a.text}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="Weekly goal">
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="text-2xl font-bold tabular-nums">
                {data.goal.done} <span className="text-sm text-[var(--pe-muted)]">of {data.goal.weekly} posts</span>
              </span>
              <span className="text-xs text-[var(--pe-muted)]">published or scheduled this week</span>
            </div>
            <Progress value={goalPct} />
          </Panel>

          <Panel title="Upcoming posts" actions={<Link href="/studio/calendar" className="text-xs text-[var(--pe-blue)] hover:underline">Calendar</Link>}>
            {data.upcoming.length === 0 ? (
              <Empty icon="schedule" title="Nothing scheduled" text={`Slots: ${data.slots.map((s) => s.time).join(", ") || "none set"} (${data.timezone}). Schedule posts from Publishing.`} />
            ) : (
              <ul className="divide-y divide-[var(--pe-line)]">
                {data.upcoming.map((u) => (
                  <li key={u.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                    <Link href={`/studio/videos/${u.videoId}`} className="truncate hover:text-[var(--pe-orange)]">
                      {u.title}
                    </Link>
                    <span className="text-xs text-[var(--pe-muted)] whitespace-nowrap">
                      {u.platform} · {fmtDate(u.scheduledAt, data.timezone, true)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="In production" actions={<Link href="/studio/videos" className="text-xs text-[var(--pe-blue)] hover:underline">All videos</Link>}>
            {data.production.length === 0 ? (
              <Empty icon="movie" title="No video in production" text="Move an idea into production to start one." action={<Link href="/studio/ideas"><Button variant="secondary">Open the idea library</Button></Link>} />
            ) : (
              <ul className="space-y-3">
                {data.production.map((p) => (
                  <li key={p.id}>
                    <div className="flex items-center justify-between gap-2 text-sm mb-1">
                      <Link href={`/studio/videos/${p.id}`} className="truncate hover:text-[var(--pe-orange)]">
                        {p.title}
                      </Link>
                      <span className="text-xs text-[var(--pe-muted)] whitespace-nowrap">{STAGE_INFO[p.stage]?.label}</span>
                    </div>
                    <Progress value={p.progress} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <div className="grid gap-4 mt-4 lg:grid-cols-2">
        <Panel title="Best-performing video">
          {data.best ? (
            <div>
              <Link href={`/studio/videos/${data.best.id}`} className="font-semibold hover:text-[var(--pe-orange)]">
                {data.best.title}
              </Link>
              <div className="text-sm text-[var(--pe-muted)]">{fmtNum(data.best.views)} views (entered or imported analytics)</div>
            </div>
          ) : (
            <Empty icon="monitoring" title="No analytics yet" text="Enter or import numbers in Analytics and the best video shows here." action={<Link href="/studio/analytics"><Button variant="secondary">Open analytics</Button></Link>} />
          )}
        </Panel>

        <Panel title="Recent studio activity">
          {data.activity.length === 0 ? (
            <Empty icon="history" title="No activity yet" />
          ) : (
            <ul className="divide-y divide-[var(--pe-line)] max-h-64 overflow-y-auto">
              {data.activity.map((a) => (
                <li key={a.id} className="py-1.5 text-sm flex justify-between gap-3">
                  <span className="min-w-0 break-words">{a.message}</span>
                  <span className="text-xs text-[var(--pe-slate)] whitespace-nowrap">{fmtDate(a.at, data.timezone, true)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Platforms" className="lg:col-span-2">
          <div className="flex flex-wrap gap-3">
            {data.platforms.map((p) => (
              <div key={p.key} className="flex items-center gap-2 text-sm">
                {p.name} <StatusChip status={p.status} />
              </div>
            ))}
          </div>
          <p className="text-xs text-[var(--pe-slate)] mt-2">Posting is manual: the studio prepares captions, covers and schedules, and you post and record the link. {Object.keys(DEPT_INFO).length} departments, one workflow.</p>
        </Panel>
      </div>
    </>
  );
}

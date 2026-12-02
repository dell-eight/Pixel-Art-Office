"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import { api, Button, Chip, errorText, ErrorBox, Loading, PageHeader, Panel, Select, useLoad, useToast } from "@/components/studio/ui";
import { addDays, dayStart, monthSpan, partsIn, weekStart, zonedTime } from "@/shared/studio/time";

interface Rec {
  id: string;
  status: string;
  scheduledAt: string | null;
  publishedAt: string | null;
  platform: { id: string; key: string; name: string };
  video: { id: string; title: string; stage: string };
}
interface VideoRow {
  id: string;
  title: string;
  stage: string;
  targetDate: string | null;
}
interface Slot {
  time: string;
  weekdays: string;
  active: boolean;
}

const PLATFORM_COLOR: Record<string, string> = { facebook: "#168bff", instagram: "#e1306c", tiktok: "#25f4ee", youtube: "#ff0033" };
const STATUS_DOT: Record<string, string> = { draft: "#fbbf24", ready: "#168bff", scheduled: "#168bff", published: "#22c55e", failed: "#f87171" };
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type View = "day" | "week" | "month";

export default function CalendarPage() {
  const settings = useLoad<{ settings: { timezone: string } }>("/api/studio/settings");
  const tz = settings.data?.settings.timezone ?? "Asia/Manila";
  const recs = useLoad<{ items: Rec[] }>("/api/studio/publishing?take=1000");
  const vids = useLoad<{ items: VideoRow[] }>("/api/studio/videos?take=1000");
  const slots = useLoad<{ items: Slot[] }>("/api/studio/slots");
  const toast = useToast();
  const [syncing, setSyncing] = useState(false);
  const [view, setView] = useState<View>("week");
  // the content sheet is where the posting plan is kept: pull it in, then refresh what this page shows
  const syncSheet = async () => {
    setSyncing(true);
    const r = await api<{ matched: number; rows: number; created: number; updated: number; unmatched: string[] }>("/api/studio/sync/sheet", { body: {} });
    setSyncing(false);
    if (!r.ok) return toast("error", errorText(r));
    toast("ok", `Sheet synced: ${r.data.matched} of ${r.data.rows} rows, ${r.data.created} posts added, ${r.data.updated} updated${r.data.unmatched.length ? `; no video for: ${r.data.unmatched.slice(0, 3).join(", ")}` : ""}`);
    void recs.reload();
    void vids.reload();
  };
  const [platform, setPlatform] = useState("");
  const [cursor, setCursor] = useState(() => new Date());

  const items = useMemo(() => {
    const list: { key: string; when: Date; title: string; href: string; status: string; platform?: Rec["platform"]; kind: "post" | "target" }[] = [];
    for (const r of recs.data?.items ?? []) {
      const at = r.status === "published" ? (r.publishedAt ?? r.scheduledAt) : r.scheduledAt;
      if (!at) continue;
      if (platform && r.platform.key !== platform) continue;
      list.push({ key: r.id, when: new Date(at), title: r.video.title, href: `/studio/videos/${r.video.id}`, status: r.status, platform: r.platform, kind: "post" });
    }
    if (!platform) {
      const scheduledVideos = new Set((recs.data?.items ?? []).map((r) => r.video.id));
      for (const v of vids.data?.items ?? []) {
        if (v.targetDate && !scheduledVideos.has(v.id) && v.stage !== "published") list.push({ key: `t-${v.id}`, when: new Date(v.targetDate), title: v.title, href: `/studio/videos/${v.id}`, status: v.stage, kind: "target" });
      }
    }
    return list;
  }, [recs.data, vids.data, platform]);

  const loading = (recs.loading && !recs.data) || (vids.loading && !vids.data);
  const err = recs.error ?? vids.error;
  const activeSlots = (slots.data?.items ?? []).filter((s) => s.active).sort((a, b) => a.time.localeCompare(b.time));
  const platforms = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of recs.data?.items ?? []) m.set(r.platform.key, r.platform.name);
    return [...m.entries()];
  }, [recs.data]);

  const move = (dir: -1 | 1 | 0) => {
    if (dir === 0) return setCursor(new Date());
    const step = view === "day" ? 1 : view === "week" ? 7 : 0;
    if (view === "month") {
      const p = partsIn(cursor, tz);
      return setCursor(zonedTime(p.y, p.m + dir, 1, 12, 0, tz));
    }
    setCursor(addDays(cursor, dir * step, tz));
  };

  const dayKey = (d: Date) => {
    const p = partsIn(d, tz);
    return `${p.y}-${p.m}-${p.d}`;
  };
  const byDay = useMemo(() => {
    const m = new Map<string, typeof items>();
    for (const i of items) m.set(dayKey(i.when), [...(m.get(dayKey(i.when)) ?? []), i]);
    for (const list of m.values()) list.sort((a, b) => +a.when - +b.when);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, tz]);

  const todayKey = dayKey(new Date());
  const fmtDay = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-PH", { timeZone: tz, ...o }).format(d);
  const timeOf = (d: Date) => fmtDay(d, { hour: "numeric", minute: "2-digit" });

  const Item = ({ i }: { i: (typeof items)[number] }) => (
    <Link
      href={i.href}
      title={`${i.title}${i.platform ? ` · ${i.platform.name}` : ""} · ${i.status}`}
      className="block rounded border-l-4 bg-[var(--pe-navy)] px-1.5 py-1 text-[11px] leading-tight hover:bg-[var(--pe-navy-3)] truncate"
      style={{ borderLeftColor: i.platform ? PLATFORM_COLOR[i.platform.key] ?? "#64748b" : "#64748b" }}
    >
      <span className="inline-block w-1.5 h-1.5 rounded-full mr-1" style={{ background: STATUS_DOT[i.status] ?? "#64748b" }} aria-hidden />
      <span className="text-[var(--pe-muted)]">{timeOf(i.when)}</span> {i.title}
      {i.kind === "target" && <span className="text-[var(--pe-slate)]"> (target)</span>}
    </Link>
  );

  let body: React.ReactNode = null;
  let heading = "";
  if (view === "month") {
    const { start, days } = monthSpan(cursor, tz);
    heading = fmtDay(start, { month: "long", year: "numeric" });
    const lead = partsIn(start, tz).wd;
    const cells: (Date | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, n) => addDays(start, n, tz))];
    while (cells.length % 7) cells.push(null);
    body = (
      <div className="grid grid-cols-7 gap-px bg-[var(--pe-line)] border-2 border-[var(--pe-line)] rounded overflow-hidden">
        {DAY.map((d) => (
          <div key={d} className="bg-[var(--pe-navy-2)] px-1 py-1 text-center font-mono text-[10px] uppercase text-[var(--pe-muted)]">
            {d}
          </div>
        ))}
        {cells.map((c, n) => {
          const list = c ? (byDay.get(dayKey(c)) ?? []) : [];
          return (
            <div key={n} className={`min-h-24 p-1 space-y-0.5 ${c ? "bg-[var(--pe-navy-2)]" : "bg-[var(--pe-navy)]"} ${c && dayKey(c) === todayKey ? "outline outline-2 outline-[var(--pe-orange)] -outline-offset-2" : ""}`}>
              {c && <div className="text-[11px] text-[var(--pe-muted)]">{partsIn(c, tz).d}</div>}
              {list.slice(0, 3).map((i) => (
                <Item key={i.key} i={i} />
              ))}
              {list.length > 3 && <div className="text-[10px] text-[var(--pe-slate)]">+{list.length - 3} more</div>}
            </div>
          );
        })}
      </div>
    );
  } else {
    const first = view === "week" ? weekStart(cursor, tz) : dayStart(cursor, tz);
    const count = view === "week" ? 7 : 1;
    const dayList = Array.from({ length: count }, (_, n) => addDays(first, n, tz));
    heading = view === "week" ? `${fmtDay(dayList[0], { month: "short", day: "numeric" })} – ${fmtDay(dayList[6], { month: "short", day: "numeric", year: "numeric" })}` : fmtDay(first, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    body = (
      <div className={view === "week" ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-7" : "grid gap-2"}>
        {dayList.map((d) => {
          const list = byDay.get(dayKey(d)) ?? [];
          const p = partsIn(d, tz);
          return (
            <section key={d.toISOString()} className={`pe-panel p-2 min-w-0 ${dayKey(d) === todayKey ? "border-[var(--pe-orange)]" : ""}`} aria-label={fmtDay(d, { weekday: "long", month: "long", day: "numeric" })}>
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--pe-muted)] mb-1.5">
                {DAY[p.wd]} {p.d}
              </h3>
              <div className="space-y-1">
                {activeSlots
                  .filter((s) => s.weekdays[p.wd] === "1")
                  .map((s) => {
                    const at = zonedTime(p.y, p.m, p.d, Number(s.time.slice(0, 2)), Number(s.time.slice(3)), tz).getTime();
                    const here = list.filter((i) => i.kind === "post" && Math.abs(+i.when - at) < 60_000);
                    return (
                      <div key={s.time} className="rounded border border-dashed border-[var(--pe-line)] p-1 min-h-9">
                        <div className="font-mono text-[10px] text-[var(--pe-slate)]">{s.time}</div>
                        {here.length === 0 ? <div className="text-[10px] text-[var(--pe-slate)]">open slot</div> : here.map((i) => <Item key={i.key} i={i} />)}
                      </div>
                    );
                  })}
                {list
                  .filter((i) => !activeSlots.some((s) => i.kind === "post" && s.weekdays[p.wd] === "1" && Math.abs(+i.when - zonedTime(p.y, p.m, p.d, Number(s.time.slice(0, 2)), Number(s.time.slice(3)), tz).getTime()) < 60_000))
                  .map((i) => (
                    <Item key={i.key} i={i} />
                  ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Content calendar"
        icon="calendar_month"
        sub={`Times in ${tz}. Slots come from Settings; scheduling a post puts it in the next free slot.`}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" icon="sync" onClick={syncSheet} disabled={syncing}>
              {syncing ? "Syncing..." : "Sync from sheet"}
            </Button>
            <Link href="/studio/publishing">
              <Button variant="secondary" icon="send">
                Publishing
              </Button>
            </Link>
          </div>
        }
      />
      <Panel className="mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded border-2 border-[var(--pe-line)] overflow-hidden" role="group" aria-label="View">
            {(["day", "week", "month"] as View[]).map((v) => (
              <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`px-3 py-1 text-sm font-semibold capitalize ${view === v ? "bg-[var(--pe-orange)] text-white" : "text-[var(--pe-muted)] hover:text-white"}`}>
                {v}
              </button>
            ))}
          </div>
          <Button size="sm" variant="secondary" onClick={() => move(-1)} aria-label="Previous">
            ‹
          </Button>
          <Button size="sm" variant="secondary" onClick={() => move(0)}>
            Today
          </Button>
          <Button size="sm" variant="secondary" onClick={() => move(1)} aria-label="Next">
            ›
          </Button>
          <strong className="mx-2" aria-live="polite">
            {heading}
          </strong>
          <div className="ml-auto w-44">
            <Select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform" options={[{ value: "", label: "All platforms" }, ...platforms.map(([k, n]) => ({ value: k, label: n }))]} />
          </div>
        </div>
        <div className="flex flex-wrap gap-3 mt-2 text-[11px] text-[var(--pe-muted)]">
          {Object.entries(STATUS_DOT).map(([s, c]) => (
            <span key={s} className="flex items-center gap-1">
              <span className="inline-block w-2 h-2 rounded-full" style={{ background: c }} />
              {s}
            </span>
          ))}
          {Object.entries(PLATFORM_COLOR).map(([k, c]) => (
            <Chip key={k}>
              <span style={{ color: c }}>▌</span>&nbsp;{k}
            </Chip>
          ))}
        </div>
      </Panel>
      {loading ? <Loading /> : err ? <ErrorBox text={err} onRetry={() => { void recs.reload(); void vids.reload(); }} /> : body}
      {!loading && !err && items.length === 0 && <p className="text-sm text-[var(--pe-muted)] mt-3">Nothing is scheduled yet. Prepare a video&apos;s posts in Publishing and schedule them into the open slots.</p>}
    </>
  );
}

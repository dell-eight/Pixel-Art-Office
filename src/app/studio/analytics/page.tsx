"use client";

import React, { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, fmtDate, fmtNum, Input, Loading, PageHeader, Panel, Select, Stat, Textarea, useConfirm, useLoad, useToast } from "@/components/studio/ui";

interface Totals {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  reach: number;
  records: number;
  engagementRate: number | null;
  avgWatchSec: number | null;
  retentionPct: number | null;
}
interface Summary {
  hasData: boolean;
  followersNow?: { total: number | null; change: number | null; byPlatform: { key: string; name: string; followers: number; change: number | null }[] };
  sources: { manual: number; imported: number; api?: number };
  totals: Totals;
  best: (Totals & { id: string; title: string; category: string })[];
  worst: (Totals & { id: string; title: string; category: string })[];
  byPlatform: (Totals & { id: string; key: string; name: string; status: string })[];
  byTopic: (Totals & { category: string; videos: number })[];
  weekly: (Totals & { key: string })[];
  monthly: (Totals & { key: string })[];
  growth: { key: string; name: string; points: { date: string; followers: number; source: string }[] }[];
}
interface Row {
  id: string;
  reportDate: string;
  views: number | null;
  likes: number | null;
  source: string;
  platform: { name: string };
  video: { title: string } | null;
}
interface ImportRow {
  line: number;
  title: string;
  videoId: string | null;
  matchedTitle: string | null;
  reportDate: string | null;
  values: Record<string, number | null>;
  problem?: string;
}

/** One tab per platform. */
const TABS = [
  { key: "", label: "Overall", icon: "dashboard" },
  { key: "facebook", label: "Facebook", icon: "thumb_up" },
  { key: "instagram", label: "Instagram", icon: "photo_camera" },
  { key: "tiktok", label: "TikTok", icon: "music_note" },
  { key: "youtube", label: "YouTube", icon: "smart_display" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
/** How each platform's numbers get here right now. */
const HOW: Record<string, string> = {
  facebook: "Synced from the Facebook Graph API every time you press Sync platforms (or Sync everything).",
  instagram: "Synced from the Instagram Graph API every time you press Sync platforms (or Sync everything).",
  tiktok: "Synced from the TikTok Display API once it is connected (docs/tiktok-analytics-setup.md). Until then use Import CSV with the export from TikTok Studio, or Add numbers.",
  youtube: "Synced from the YouTube Data and Analytics APIs (docs/youtube-analytics-setup.md). Only public Shorts are counted. Views, likes and comments need the API key; shares, watch time and retention need the Google sign-in (scripts/setup-youtube-analytics.ps1) and run about a day behind. YouTube does not report reach.",
};

const C = { orange: "#FF5A1F", blue: "#168BFF", green: "#22c55e", slate: "#64748b" };
const COLORS = [C.blue, C.orange, C.green, "#e1306c"];
const pct = (n: number | null) => (n === null ? "–" : `${(n * 100).toFixed(1)}%`);
const secs = (n: number | null) => (n === null ? "–" : `${n.toFixed(1)} s`);

function Chart({ title, data, keys, empty }: { title: string; data: Record<string, unknown>[]; keys: { key: string; color: string; name: string }[]; empty: string }) {
  return (
    <Panel title={title}>
      {data.length === 0 ? (
        <p className="text-sm text-[var(--pe-muted)] py-6 text-center">{empty}</p>
      ) : (
        <div className="h-56" role="img" aria-label={title}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#2a3850" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} interval="preserveStartEnd" />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
              <Tooltip contentStyle={{ background: "#162033", border: "2px solid #2a3850", color: "#f8fafc" }} />
              {keys.length > 1 && <Legend />}
              {keys.map((k) => (
                <Bar key={k.key} dataKey={k.key} name={k.name} fill={k.color} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

export default function AnalyticsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<TabKey>("");
  const sum = useLoad<Summary>(`/api/studio/summary/analytics${tab ? `?platform=${tab}` : ""}`);
  const rows = useLoad<{ items: Row[] }>("/api/studio/analytics?take=300");
  const plats = useLoad<{ items: { id: string; name: string; status: string }[] }>("/api/studio/platforms");
  const vids = useLoad<{ items: { id: string; title: string }[] }>("/api/studio/videos?take=1000");
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");
  const [entry, setEntry] = useState<null | "numbers" | "followers" | "import">(null);
  const [f, setF] = useState<Record<string, string>>({ platformId: "", videoId: "", reportDate: new Date().toISOString().slice(0, 10), views: "", likes: "", comments: "", shares: "", reach: "", followersGained: "", avgWatchSec: "", retentionPct: "", followers: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<{ columns: Record<string, string>; rows: ImportRow[]; unmatched: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => {
    void sum.reload();
    void rows.reload();
  };
  const platforms = plats.data?.items ?? [];
  const d = sum.data;
  const tabInfo = TABS.find((t) => t.key === tab)!;
  const tabPlatform = platforms.find((p) => p.name.toLowerCase().startsWith(tab) && tab !== "");
  const shownRows = (rows.data?.items ?? []).filter((r) => !tab || r.platform.name.toLowerCase().startsWith(tab)).slice(0, 40);
  const [syncing, setSyncing] = useState(false);
  const syncPlatforms = async () => {
    setSyncing(true);
    const r = await api<{ platforms: { platform: string; status: string; matched?: number; unmatched?: number; followers?: number | null; error?: string; analyticsError?: string }[] }>("/api/studio/analytics/sync", { body: {} });
    setSyncing(false);
    if (!r.ok) return toast("error", errorText(r));
    const done = r.data.platforms.filter((p) => p.status === "synced");
    const failed = r.data.platforms.filter((p) => p.status === "failed");
    if (failed.length) toast("error", failed.map((p) => `${p.platform}: ${p.error}`).join("; "));
    else if (done.some((p) => p.analyticsError)) toast("error", done.filter((p) => p.analyticsError).map((p) => `${p.platform}: public numbers saved, but watch time and shares failed: ${p.analyticsError}`).join("; "));
    else if (done.length) toast("ok", `Synced ${done.map((p) => `${p.platform} (${p.matched} posts${p.followers != null ? `, ${fmtNum(p.followers)} followers` : ""})`).join(", ")}`);
    else toast("info", "No platform is connected yet");
    reload();
  };

  const chartPeriod = useMemo(() => (d ? (period === "weekly" ? d.weekly : d.monthly).slice(-12).map((p) => ({ label: p.key, Views: p.views, Likes: p.likes, Comments: p.comments, Shares: p.shares })) : []), [d, period]);
  const growth = useMemo(() => {
    const dates = [...new Set((d?.growth ?? []).flatMap((g) => g.points.map((p) => p.date.slice(0, 10))))].sort();
    return dates.map((date) => ({ date, ...Object.fromEntries((d?.growth ?? []).map((g) => [g.name, g.points.find((p) => p.date.slice(0, 10) === date)?.followers])) }));
  }, [d]);

  const saveNumbers = async () => {
    setBusy(true);
    setErrs({});
    const body = { platformId: f.platformId, videoId: f.videoId || null, reportDate: f.reportDate, views: f.views, likes: f.likes, comments: f.comments, shares: f.shares, reach: f.reach, followersGained: f.followersGained, avgWatchSec: f.avgWatchSec, retentionPct: f.retentionPct, source: "manual" };
    const r = await api("/api/studio/analytics", { body });
    setBusy(false);
    if (!r.ok) {
      setErrs(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      return toast("error", errorText(r));
    }
    toast("ok", "Numbers saved (marked manual)");
    setEntry(null);
    reload();
  };
  const saveFollowers = async () => {
    setBusy(true);
    const r = await api("/api/studio/followers", { body: { platformId: f.platformId, date: f.reportDate, followers: f.followers, source: "manual" } });
    setBusy(false);
    if (!r.ok) {
      setErrs(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      return toast("error", errorText(r));
    }
    toast("ok", "Follower count saved");
    setEntry(null);
    reload();
  };
  const runPreview = async () => {
    setBusy(true);
    const r = await api<{ columns: Record<string, string>; rows: ImportRow[]; unmatched: number }>("/api/studio/analytics/import", { body: { csv, date: f.reportDate } });
    setBusy(false);
    if (!r.ok) return toast("error", errorText(r));
    setPreview({ columns: r.data.columns, rows: r.data.rows, unmatched: r.data.unmatched });
  };
  const commit = async () => {
    if (!preview || !f.platformId) return toast("error", "Choose the platform these numbers are from");
    setBusy(true);
    const r = await api<{ added: number; updated: number; skipped: number }>("/api/studio/analytics/import", { body: { platformId: f.platformId, rows: preview.rows } });
    setBusy(false);
    if (!r.ok) return toast("error", errorText(r));
    toast("ok", `Imported: ${r.data.added} new, ${r.data.updated} updated, ${r.data.skipped} skipped`);
    setEntry(null);
    setPreview(null);
    setCsv("");
    reload();
  };
  const del = async (id: string) => {
    if (!(await confirm.ask("Delete this analytics record?"))) return;
    const r = await api(`/api/studio/analytics/${id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Deleted" : errorText(r));
    reload();
  };

  const open = (k: "numbers" | "followers" | "import") => {
    setErrs({});
    setPreview(null);
    setF((x) => ({ ...x, platformId: tabPlatform?.id || x.platformId || platforms.find((p) => p.status === "active")?.id || "" }));
    setEntry(k);
  };

  const num = (k: string, label: string) => (
    <Field label={label} error={errs[k]}>
      <Input inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder="leave empty if unknown" />
    </Field>
  );

  return (
    <>
      <PageHeader
        title="Analytics center"
        icon="monitoring"
        sub="Only numbers you entered or imported. Each record says which."
        actions={
          <>
            <Button variant="secondary" icon="sync" onClick={syncPlatforms} disabled={syncing}>
              {syncing ? "Syncing…" : "Sync platforms"}
            </Button>
            <Button icon="add" onClick={() => open("numbers")}>
              Add numbers
            </Button>
            <Button variant="secondary" icon="group" onClick={() => open("followers")}>
              Followers
            </Button>
            <Button variant="secondary" icon="upload_file" onClick={() => open("import")}>
              Import CSV
            </Button>
          </>
        }
      />
      <div role="tablist" aria-label="Platform" className="flex flex-wrap gap-2 mb-4">
        {TABS.map((t) => (
          <button
            key={t.key || "overall"}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold border-2 rounded ${tab === t.key ? "bg-[var(--pe-orange)] border-[var(--pe-orange)] text-[#101827]" : "border-[var(--pe-line)] text-[var(--pe-muted)] hover:text-[var(--pe-white)]"}`}
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              {t.icon}
            </span>
            {t.label}
          </button>
        ))}
      </div>
      {tab && HOW[tab] && <p className="text-xs text-[var(--pe-muted)] mb-3">{HOW[tab]}{tab !== "tiktok" ? " Follower totals are saved once a day, so growth builds up from the first sync." : ""}</p>}
      {sum.loading && !d ? (
        <Loading />
      ) : sum.error || !d ? (
        <ErrorBox text={sum.error ?? "No data"} onRetry={sum.reload} />
      ) : !d.hasData && d.growth.length === 0 ? (
        <Panel>
          <Empty
            icon="monitoring"
            title={tab ? `No ${tabInfo.label} numbers yet` : "No analytics yet"}
            text={tab ? (HOW[tab] ?? "") : "Nothing appears here until a platform is synced or you add numbers by hand or import a CSV export from Meta Business Suite or TikTok. No figure is made up."}
            action={
              <div className="flex gap-2 justify-center">
                <Button onClick={() => open("numbers")}>Add numbers</Button>
                <Button variant="secondary" onClick={() => open("import")}>
                  Import CSV
                </Button>
              </div>
            }
          />
        </Panel>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs text-[var(--pe-muted)]">
            <Chip tone="amber">{d.sources.manual} manual records</Chip>
            <Chip tone="blue">{d.sources.imported} imported records</Chip>
            <Chip tone="green">{d.sources.api ?? 0} synced from the platform</Chip>
            <span>Each video and platform counts once, with its newest report (numbers are running totals).</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 xl:grid-cols-9 gap-2">
            <Stat
              label="Followers"
              value={d.followersNow?.total == null ? "–" : fmtNum(d.followersNow.total)}
              tone="blue"
              hint={
                d.followersNow?.total == null
                  ? "Press Sync platforms, or add a count with Followers"
                  : [d.followersNow.change == null ? null : `${d.followersNow.change >= 0 ? "+" : ""}${d.followersNow.change} since the last check`, !tab && d.followersNow.byPlatform.length > 1 ? d.followersNow.byPlatform.map((p) => `${p.name.split(" ")[0]} ${fmtNum(p.followers)}`).join(" · ") : null].filter(Boolean).join(" · ") || undefined
              }
            />
            <Stat label="Views" value={fmtNum(d.totals.views)} tone="orange" />
            <Stat label="Likes" value={fmtNum(d.totals.likes)} />
            <Stat label="Comments" value={fmtNum(d.totals.comments)} />
            <Stat label="Shares" value={fmtNum(d.totals.shares)} />
            <Stat label="Reach" value={fmtNum(d.totals.reach)} />
            <Stat label="Engagement" value={pct(d.totals.engagementRate)} hint="likes + comments + shares per view" />
            <Stat label="Avg watch" value={secs(d.totals.avgWatchSec)} />
            <Stat label="Retention" value={d.totals.retentionPct === null ? "–" : `${d.totals.retentionPct.toFixed(0)}%`} />
          </div>

          <div className="flex gap-2 items-center">
            <span className="text-sm text-[var(--pe-muted)]">Performance by report date:</span>
            <div className="w-32">
              <Select value={period} onChange={(e) => setPeriod(e.target.value as "weekly" | "monthly")} options={[{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]} aria-label="Period" />
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Chart title={`${period === "weekly" ? "Weekly" : "Monthly"} performance`} data={chartPeriod} keys={[{ key: "Views", color: C.orange, name: "Views" }, { key: "Likes", color: C.blue, name: "Likes" }]} empty="No records yet." />
            {!tab && <Chart title="Platform comparison (views)" data={d.byPlatform.filter((p) => p.records > 0).map((p) => ({ label: p.name, Views: p.views, Likes: p.likes }))} keys={[{ key: "Views", color: C.orange, name: "Views" }, { key: "Likes", color: C.blue, name: "Likes" }]} empty="Add numbers for more than one platform to compare them." />}
            <Chart title="Topic performance (views by category)" data={d.byTopic.map((t) => ({ label: t.category, Views: t.views }))} keys={[{ key: "Views", color: C.green, name: "Views" }]} empty="No video with numbers yet." />
            <Panel title="Follower growth">
              {growth.length === 0 ? (
                <p className="text-sm text-[var(--pe-muted)] py-6 text-center">Enter follower counts (Followers button) to see growth.</p>
              ) : (
                <div className="h-56" role="img" aria-label="Follower growth">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={growth} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="#2a3850" strokeDasharray="3 3" />
                      <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                      <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                      <Tooltip contentStyle={{ background: "#162033", border: "2px solid #2a3850", color: "#f8fafc" }} />
                      <Legend />
                      {d.growth.map((g, i) => (
                        <Line key={g.key} type="monotone" dataKey={g.name} stroke={COLORS[i % COLORS.length]} connectNulls strokeWidth={2} dot />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Best-performing videos">
              {d.best.length === 0 ? (
                <p className="text-sm text-[var(--pe-muted)]">No video has numbers yet.</p>
              ) : (
                <ol className="text-sm space-y-1">
                  {d.best.map((v) => (
                    <li key={v.id} className="flex justify-between gap-2">
                      <span className="truncate">{v.title}</span>
                      <span className="text-[var(--pe-muted)] whitespace-nowrap">{fmtNum(v.views)} views · {pct(v.engagementRate)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <Panel title="Lowest-performing videos">
              {d.worst.length === 0 ? (
                <p className="text-sm text-[var(--pe-muted)]">Shown once more than five videos have numbers.</p>
              ) : (
                <ol className="text-sm space-y-1">
                  {d.worst.map((v) => (
                    <li key={v.id} className="flex justify-between gap-2">
                      <span className="truncate">{v.title}</span>
                      <span className="text-[var(--pe-muted)] whitespace-nowrap">{fmtNum(v.views)} views · {pct(v.engagementRate)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          </div>
        </div>
      )}

      <Panel title={tab ? `Recent ${tabInfo.label} records` : "Recent records"} className="mt-4">
        {!shownRows.length ? (
          <p className="text-sm text-[var(--pe-muted)]">Nothing entered yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <tbody>
                {shownRows.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--pe-line)]">
                    <td className="p-1.5 whitespace-nowrap text-xs text-[var(--pe-muted)]">{fmtDate(r.reportDate, "UTC")}</td>
                    <td className="p-1.5">{r.platform.name}</td>
                    <td className="p-1.5 truncate max-w-64">{r.video?.title ?? "Whole account"}</td>
                    <td className="p-1.5 whitespace-nowrap">{fmtNum(r.views)} views</td>
                    <td className="p-1.5">
                      <Chip tone={r.source === "api" ? "green" : r.source === "imported" ? "blue" : "amber"}>{r.source}</Chip>
                    </td>
                    <td className="p-1.5 text-right">
                      <Button size="sm" variant="danger" onClick={() => del(r.id)} aria-label="Delete record">
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog
        open={entry === "numbers"}
        onClose={() => setEntry(null)}
        title="Add numbers"
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setEntry(null)}>
              Cancel
            </Button>
            <Button onClick={saveNumbers} disabled={busy}>
              Save numbers
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--pe-muted)] mb-3">Copy the totals shown by the platform for this video on the report date. Leave a box empty if you do not have that number: an empty box is not counted as zero.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Platform" error={errs.platformId}>
            <Select value={f.platformId} onChange={(e) => setF({ ...f, platformId: e.target.value })} options={platforms.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <Field label="Video" hint="Empty = whole account">
            <Select value={f.videoId} onChange={(e) => setF({ ...f, videoId: e.target.value })} options={[{ value: "", label: "Whole account" }, ...(vids.data?.items ?? []).map((v) => ({ value: v.id, label: v.title }))]} />
          </Field>
          <Field label="Report date" error={errs.reportDate}>
            <Input type="date" value={f.reportDate} onChange={(e) => setF({ ...f, reportDate: e.target.value })} />
          </Field>
          {num("views", "Views")}
          {num("likes", "Likes")}
          {num("comments", "Comments")}
          {num("shares", "Shares")}
          {num("reach", "Reach")}
          {num("followersGained", "Followers gained")}
          {num("avgWatchSec", "Average watch time (seconds)")}
          {num("retentionPct", "Retention (%)")}
        </div>
      </Dialog>

      <Dialog
        open={entry === "followers"}
        onClose={() => setEntry(null)}
        title="Follower count"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEntry(null)}>
              Cancel
            </Button>
            <Button onClick={saveFollowers} disabled={busy}>
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Platform" error={errs.platformId}>
            <Select value={f.platformId} onChange={(e) => setF({ ...f, platformId: e.target.value })} options={platforms.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <Field label="Date">
            <Input type="date" value={f.reportDate} onChange={(e) => setF({ ...f, reportDate: e.target.value })} />
          </Field>
          <Field label="Followers" error={errs.followers}>
            <Input inputMode="numeric" value={f.followers} onChange={(e) => setF({ ...f, followers: e.target.value })} />
          </Field>
        </div>
      </Dialog>

      <Dialog
        open={entry === "import"}
        onClose={() => setEntry(null)}
        title="Import a CSV export"
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setEntry(null)}>
              Cancel
            </Button>
            {!preview ? (
              <Button onClick={runPreview} disabled={busy || csv.trim().length < 10}>
                Preview
              </Button>
            ) : (
              <Button onClick={commit} disabled={busy || preview.rows.every((r) => !r.videoId || !r.reportDate)}>
                Import {preview.rows.filter((r) => r.videoId && r.reportDate).length} row(s)
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Platform these numbers are from" error={errs.platformId}>
              <Select value={f.platformId} onChange={(e) => setF({ ...f, platformId: e.target.value })} options={platforms.map((p) => ({ value: p.id, label: p.name }))} />
            </Field>
            <Field label="Report date, if the file has none" hint="Rows with their own date use that.">
              <Input type="date" value={f.reportDate} onChange={(e) => setF({ ...f, reportDate: e.target.value })} />
            </Field>
          </div>
          <Field label="CSV text or file" hint='Needs a "Title" (or "Video") column and "Views" and/or "Likes". Rows are matched to your videos by title. Rows for the same video, platform and date update instead of adding.'>
            <input
              type="file"
              accept=".csv,text/csv"
              className="text-sm mb-2"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setCsv(await file.text());
                setPreview(null);
              }}
            />
            <Textarea rows={5} value={csv} onChange={(e) => (setCsv(e.target.value), setPreview(null))} className="font-mono text-xs" placeholder={"Title,Date,Views,Likes\nHow a thermos works,2026-12-01,1200,90"} />
          </Field>
          {preview && (
            <div className="text-sm">
              <p className="mb-1">
                Columns read: {Object.entries(preview.columns).map(([k, v]) => `${k} ← "${v}"`).join(", ")}. {preview.unmatched ? `${preview.unmatched} row(s) match no video and will be skipped.` : "Every row matched a video."}
              </p>
              <div className="max-h-56 overflow-y-auto border-2 border-[var(--pe-line)] rounded">
                <table className="w-full text-xs">
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.line} className={`border-b border-[var(--pe-line)] ${r.problem ? "text-[var(--pe-amber)]" : ""}`}>
                        <td className="p-1">{r.line}</td>
                        <td className="p-1 truncate max-w-48">{r.title}</td>
                        <td className="p-1">{r.matchedTitle ?? "–"}</td>
                        <td className="p-1">{r.reportDate ?? "–"}</td>
                        <td className="p-1">{fmtNum(r.values.views)} views</td>
                        <td className="p-1">{r.problem ?? "ok"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Dialog>
      {confirm.node}
    </>
  );
}

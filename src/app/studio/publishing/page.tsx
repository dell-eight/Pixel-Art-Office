"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, fmtDate, Input, Loading, PageHeader, Panel, Select, StatusChip, Textarea, useLoad, useToast } from "@/components/studio/ui";
import { PUBLISH_CHECKLIST, PUBLISH_STATUSES } from "@/shared/studio/model";
import { byPostingOrder, FULLY_POSTED_AT, isFullyPosted, postedKeys, postedLabel } from "@/shared/studio/posting";
import { partsIn, zonedTime } from "@/shared/studio/time";

interface Rec {
  id: string;
  videoId: string;
  platformId: string;
  caption: string | null;
  hashtags: string | null;
  scheduledAt: string | null;
  status: string;
  publishedUrl: string | null;
  publishedAt: string | null;
  checklist: Record<string, boolean>;
  note: string | null;
  platform: { id: string; key: string; name: string; status: string };
  video: { id: string; title: string; stage: string; folderName: string | null };
}
interface VideoRow {
  id: string;
  title: string;
  stage: string;
  publishing?: { id: string; status: string; publishedUrl: string | null; publishedAt: string | null; scheduledAt: string | null; platform: { id: string; key: string; name: string } }[];
}
interface PlatformRow {
  id: string;
  key: string;
  name: string;
  status: string;
}

/** For the chosen video: where it is posted (YouTube, TikTok, Instagram, Facebook), or that it is posted nowhere. */
function PostedWhere({ video, platforms, tz, onChanged }: { video: VideoRow; platforms: PlatformRow[]; tz: string; onChanged: () => void }) {
  const toast = useToast();
  const [target, setTarget] = useState<PlatformRow | null>(null);
  const [url, setUrl] = useState("");
  const [date, setDate] = useState(() => toFields(new Date().toISOString(), tz).date);
  const [busy, setBusy] = useState(false);
  const recs = video.publishing ?? [];
  const posted = postedKeys(recs);
  const rows = byPostingOrder(platforms.filter((p) => p.status !== "off"));

  const record = async () => {
    if (!target) return;
    setBusy(true);
    // make sure there is a post to record on (YouTube is only "planned" in Settings, so it may not have one yet)
    let rec = recs.find((r) => r.platform.id === target.id);
    if (!rec) {
      const made = await api("/api/studio/publishing/prepare", { body: { videoId: video.id, platformId: target.id } });
      if (!made.ok) {
        setBusy(false);
        return toast("error", errorText(made));
      }
      const list = await api<{ items: { id: string }[] }>(`/api/studio/publishing?videoId=${video.id}&platformId=${target.id}`);
      rec = list.ok ? (list.data.items[0] as unknown as typeof rec) : undefined;
    }
    if (!rec) {
      setBusy(false);
      return toast("error", "Could not find the post to record");
    }
    const res = await api(`/api/studio/publishing/${rec.id}/publish`, { body: { url: url || null, publishedAt: fromFields(date, "12:00", tz) } });
    setBusy(false);
    toast(res.ok ? "ok" : "error", res.ok ? `Recorded as posted on ${target.name}` : errorText(res));
    if (res.ok) {
      setTarget(null);
      setUrl("");
      onChanged();
    }
  };

  return (
    <div className="mt-3 border-t border-[var(--pe-line)] pt-3" data-testid="posted-where">
      <div className="text-sm font-semibold mb-2">
        {posted.length === 0 ? "Not posted anywhere yet" : posted.length >= FULLY_POSTED_AT ? `Posted on ${posted.length} platforms: this video is done` : `Posted on ${posted.length} of ${FULLY_POSTED_AT} platforms`}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((p) => {
          const r = recs.find((x) => x.platform.id === p.id);
          const isPosted = r?.status === "published";
          return (
            <li key={p.id} className="pe-panel p-2 text-sm" data-testid={`posted-${p.key}`}>
              <div className="font-semibold">{p.name.replace(/ (Reels|Shorts)$/, "")}</div>
              {isPosted ? (
                <div className="text-[var(--pe-green)]">
                  Posted {fmtDate(r!.publishedAt, tz)}
                  {r!.publishedUrl && (
                    <a href={r!.publishedUrl} target="_blank" rel="noreferrer" className="block text-[var(--pe-blue)] hover:underline truncate">
                      Open the post
                    </a>
                  )}
                </div>
              ) : r?.status === "scheduled" && r.scheduledAt ? (
                <div className="text-[var(--pe-blue)]">Scheduled {fmtDate(r.scheduledAt, tz, true)}</div>
              ) : (
                <div className="text-[var(--pe-muted)]">{r ? `Not posted (${r.status})` : "Not posted"}</div>
              )}
              {!isPosted && (
                <Button size="sm" variant="ghost" className="mt-1" onClick={() => setTarget(p)}>
                  I posted it
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <Dialog
        open={!!target}
        onClose={() => setTarget(null)}
        title={`Posted on ${target?.name ?? ""}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button onClick={record} disabled={busy}>
              Record it
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--pe-muted)] mb-3">You posted it yourself. The studio only records it: nothing is posted from here.</p>
        <div className="space-y-3">
          <Field label="Link to the post" hint="Starts with https://">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" autoFocus />
          </Field>
          <Field label="Posted date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}

/** A record's local date and time fields in the studio timezone. */
function toFields(iso: string | null, tz: string): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const p = partsIn(new Date(iso), tz);
  return { date: `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`, time: `${String(p.h).padStart(2, "0")}:${String(p.min).padStart(2, "0")}` };
}
function fromFields(date: string, time: string, tz: string): string | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = (time || "09:00").split(":").map(Number);
  return zonedTime(y, m, d, h, mi, tz).toISOString();
}

function RecordCard({ r, tz, onChanged }: { r: Rec; tz: string; onChanged: () => void }) {
  const toast = useToast();
  const [caption, setCaption] = useState(r.caption ?? "");
  const [hashtags, setHashtags] = useState(r.hashtags ?? "");
  const f = toFields(r.scheduledAt, tz);
  const [date, setDate] = useState(f.date);
  const [time, setTime] = useState(f.time);
  const [check, setCheck] = useState<Record<string, boolean>>(r.checklist ?? {});
  const [busy, setBusy] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [url, setUrl] = useState(r.publishedUrl ?? "");
  const [pubDate, setPubDate] = useState(toFields(r.publishedAt ?? new Date().toISOString(), tz).date);
  const all = PUBLISH_CHECKLIST.every((c) => check[c.id]);
  const locked = r.status === "published";

  const patch = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const res = await api(`/api/studio/publishing/${r.id}`, { method: "PATCH", body });
    setBusy(false);
    toast(res.ok ? "ok" : "error", res.ok ? ok : errorText(res));
    if (res.ok) onChanged();
    return res.ok;
  };
  const saveDraft = () => patch({ caption, hashtags, checklist: check, scheduledAt: fromFields(date, time, tz) }, "Saved");
  const schedule = async () => {
    setBusy(true);
    const res = await api(`/api/studio/publishing/${r.id}/schedule`, { body: {} });
    setBusy(false);
    toast(res.ok ? "ok" : "error", res.ok ? "Scheduled in the next free slot" : errorText(res));
    if (res.ok) onChanged();
  };
  const publish = async () => {
    setBusy(true);
    const res = await api(`/api/studio/publishing/${r.id}/publish`, { body: { url: url || null, publishedAt: fromFields(pubDate, "12:00", tz) } });
    setBusy(false);
    toast(res.ok ? "ok" : "error", res.ok ? "Recorded as published" : errorText(res));
    if (res.ok) {
      setPublishOpen(false);
      onChanged();
    }
  };

  return (
    <li className="pe-panel p-3 space-y-3 min-w-0" data-testid="publishing-record">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{r.platform.name}</div>
          <Link href={`/studio/videos/${r.video.id}`} className="text-sm text-[var(--pe-muted)] hover:text-[var(--pe-orange)] break-words">
            {r.video.title}
          </Link>
        </div>
        <div className="flex items-center gap-2">
          {r.status === "scheduled" && r.scheduledAt && <span className="text-xs text-[var(--pe-muted)]">{fmtDate(r.scheduledAt, tz, true)}</span>}
          <StatusChip status={r.status} />
        </div>
      </div>

      {r.status === "published" ? (
        <div className="text-sm space-y-1">
          <div>Published {fmtDate(r.publishedAt, tz)}</div>
          {r.publishedUrl ? (
            <a href={r.publishedUrl} target="_blank" rel="noreferrer" className="text-[var(--pe-blue)] hover:underline break-all">
              {r.publishedUrl}
            </a>
          ) : (
            <span className="text-[var(--pe-muted)]">No link recorded</span>
          )}
        </div>
      ) : (
        <>
          <Field label="Caption">
            <Textarea rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} disabled={locked} />
          </Field>
          <Field label="Hashtags">
            <Input value={hashtags} onChange={(e) => setHashtags(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={`Date (${tz})`}>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Time">
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <fieldset>
            <legend className="text-xs font-semibold text-[var(--pe-muted)] mb-1">Checklist</legend>
            <div className="grid sm:grid-cols-2 gap-x-3 gap-y-1">
              {PUBLISH_CHECKLIST.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!!check[c.id]} onChange={(e) => setCheck({ ...check, [c.id]: e.target.checked })} />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={saveDraft}>
              Save
            </Button>
            <Button size="sm" variant="secondary" disabled={busy || !all} title={all ? "" : "Tick the whole checklist first"} onClick={async () => (await patch({ checklist: check, status: "ready" }, "Marked ready"))}>
              Mark ready
            </Button>
            <Button size="sm" disabled={busy || !all} onClick={async () => ((await patch({ checklist: check }, "Saved")) && (await schedule()))}>
              Schedule next slot
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setPublishOpen(true)}>
              Mark as published
            </Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => patch({ status: "failed" }, "Marked failed")}>
              Failed
            </Button>
            {r.status !== "draft" && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => patch({ status: "draft" }, "Back to draft")}>
                Back to draft
              </Button>
            )}
          </div>
        </>
      )}

      <Dialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title={`Published on ${r.platform.name}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button onClick={publish} disabled={busy}>
              Record it
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--pe-muted)] mb-3">You posted it yourself. The studio only records it: nothing is posted from here.</p>
        <div className="space-y-3">
          <Field label="Link to the post" hint="Starts with https://">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" autoFocus />
          </Field>
          <Field label="Published date">
            <Input type="date" value={pubDate} onChange={(e) => setPubDate(e.target.value)} />
          </Field>
        </div>
      </Dialog>
    </li>
  );
}

export default function PublishingPage() {
  const toast = useToast();
  const settings = useLoad<{ settings: { timezone: string } }>("/api/studio/settings");
  const tz = settings.data?.settings.timezone ?? "Asia/Manila";
  const [platform, setPlatform] = useState("");
  const [status, setStatus] = useState("");
  const qs = new URLSearchParams();
  if (platform) qs.set("platformId", platform);
  if (status) qs.set("status", status);
  const recs = useLoad<{ items: Rec[] }>(`/api/studio/publishing?${qs}`);
  const plats = useLoad<{ items: PlatformRow[] }>("/api/studio/platforms");
  const vids = useLoad<{ items: VideoRow[] }>("/api/studio/videos?take=1000");
  const [video, setVideo] = useState("");
  // a video that is already posted on three platforms is done: it leaves the list (its posts stay below)
  const choices = (vids.data?.items ?? []).filter((v) => v.id === video || !isFullyPosted(v.publishing));
  const chosen = (vids.data?.items ?? []).find((v) => v.id === video);
  const reloadAll = () => {
    void recs.reload();
    void vids.reload();
  };

  const grouped = useMemo(() => {
    const m = new Map<string, { title: string; items: Rec[] }>();
    for (const r of recs.data?.items ?? []) m.set(r.videoId, { title: r.video.title, items: [...(m.get(r.videoId)?.items ?? []), r] });
    return [...m.entries()];
  }, [recs.data]);

  const prepare = async () => {
    if (!video) return toast("error", "Choose a video");
    const r = await api<{ created: number }>("/api/studio/publishing/prepare", { body: { videoId: video } });
    toast(r.ok ? "ok" : "error", r.ok ? (r.data.created ? `${r.data.created} platform post(s) prepared` : "That video already has a post for every active platform") : errorText(r));
    reloadAll();
  };

  return (
    <>
      <PageHeader title="Publishing manager" icon="send" sub="One post per video and platform. Preparing and scheduling are plans: you post, then record the link." />
      <Panel className="mb-4" title="Prepare posts">
        <div className="grid gap-2 sm:grid-cols-[2fr_auto] items-end">
          <Field label="Video" hint="Creates a draft for every active platform from its caption, hashtags and cover.">
            <Select value={video} onChange={(e) => setVideo(e.target.value)} options={[{ value: "", label: "Choose a video" }, ...choices.map((v) => ({ value: v.id, label: `${v.title} (${v.stage.replace(/_/g, " ")})${postedLabel(v.publishing)}` }))]} />
          </Field>
          <Button onClick={prepare} icon="add">
            Prepare platform posts
          </Button>
        </div>
        {chosen && <PostedWhere video={chosen} platforms={plats.data?.items ?? []} tz={tz} onChanged={reloadAll} />}
        <p className="text-xs text-[var(--pe-slate)] mt-2">
          Automatic posting to Facebook, Instagram, TikTok or YouTube needs each platform&apos;s API and your authorization, which are not connected. Until then, the sheet hand-off (video page) and your own posting do the work.
        </p>
      </Panel>

      <Panel className="mb-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Platform">
            <Select value={platform} onChange={(e) => setPlatform(e.target.value)} options={[{ value: "", label: "All platforms" }, ...(plats.data?.items ?? []).map((p) => ({ value: p.id, label: `${p.name}${p.status === "planned" ? " (planned)" : ""}` }))]} />
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "Any status" }, ...PUBLISH_STATUSES]} />
          </Field>
        </div>
      </Panel>

      {recs.loading && !recs.data ? (
        <Loading />
      ) : recs.error ? (
        <ErrorBox text={recs.error} onRetry={recs.reload} />
      ) : grouped.length === 0 ? (
        <Panel>
          <Empty icon="send" title="No platform posts yet" text="Choose a video above and prepare its posts." />
        </Panel>
      ) : (
        <div className="space-y-5">
          {grouped.map(([id, g]) => (
            <section key={id} aria-label={g.title}>
              <h2 className="font-bold mb-2 flex items-center gap-2">
                {g.title} <Chip>{g.items.length} platform{g.items.length > 1 ? "s" : ""}</Chip>
              </h2>
              <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                {g.items.map((r) => (
                  <RecordCard key={`${r.id}-${r.status}-${r.scheduledAt}`} r={r} tz={tz} onChanged={reloadAll} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

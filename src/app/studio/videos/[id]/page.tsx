"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { FilmPanel } from "@/components/studio/FilmPanel";
import { api, Button, Chip, Empty, errorText, ErrorBox, Field, fmtDate, Input, Loading, PageHeader, Panel, Progress, StatusChip, Textarea, useConfirm, useLoad, useToast } from "@/components/studio/ui";
import { CODE_FILM_MODES, STAGE_INFO, STAGES, stageProgress, type Stage, type StageMode, type Workspace } from "@/shared/studio/model";

interface Video {
  id: string;
  title: string;
  topic: string;
  category: string;
  pillar: string | null;
  slot: string | null;
  stage: Stage;
  stageAuto: boolean;
  stageModes: Partial<Record<Stage, StageMode>> | null;
  workspace: Workspace;
  folderName: string | null;
  videoPath: string | null;
  thumbnailPath: string | null;
  targetDate: string | null;
  publishing: { id: string; status: string; scheduledAt: string | null; publishedUrl: string | null; platform: { name: string } }[];
}
interface Asset {
  id: string;
  kind: string;
  fileName: string;
  path: string;
  stored: boolean;
}

const WS_FIELDS: { key: keyof Workspace; label: string; rows: number; hint?: string }[] = [
  { key: "hook", label: "Hook", rows: 2 },
  { key: "script", label: "Script", rows: 6, hint: "For films the studio writes, script.json is the source; this is your working copy." },
  { key: "voiceover", label: "Voiceover notes", rows: 3 },
  { key: "scenes", label: "Scene breakdown", rows: 4 },
  { key: "imagePrompts", label: "Image prompts", rows: 3 },
  { key: "videoPrompts", label: "Video prompts", rows: 3 },
  { key: "thumbnailPrompt", label: "Thumbnail prompt", rows: 2 },
  { key: "captions", label: "Captions (the post text)", rows: 4 },
  { key: "hashtags", label: "Hashtags", rows: 2 },
  { key: "notes", label: "Production notes", rows: 4 },
];

const MODE_LABEL: Record<StageMode, string> = { auto: "runs by itself", manual: "by hand", not_used: "not used" };

export default function VideoWorkspace() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useLoad<{ item: Video }>(`/api/studio/videos/${id}`);
  const assets = useLoad<{ items: Asset[] }>(`/api/studio/assets?videoId=${id}`);
  const [ws, setWs] = useState<Workspace>({});
  const [meta, setMeta] = useState({ title: "", topic: "", targetDate: "", videoPath: "", thumbnailPath: "" });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const v = data?.item;
  useEffect(() => {
    if (!v) return;
    setWs(v.workspace ?? {});
    setMeta({ title: v.title, topic: v.topic, targetDate: v.targetDate ? v.targetDate.slice(0, 10) : "", videoPath: v.videoPath ?? "", thumbnailPath: v.thumbnailPath ?? "" });
    setDirty(false);
  }, [v?.id, v?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <Loading />;
  if (error || !v) return <ErrorBox text={error ?? "Video not found"} onRetry={reload} />;

  const modes = v.stageModes ?? CODE_FILM_MODES;
  const progress = stageProgress(v.stage, modes);

  const save = async () => {
    setSaving(true);
    const r = await api(`/api/studio/videos/${id}`, { method: "PATCH", body: { title: meta.title, topic: meta.topic, targetDate: meta.targetDate || null, videoPath: meta.videoPath || null, thumbnailPath: meta.thumbnailPath || null, workspace: ws } });
    setSaving(false);
    if (!r.ok) return toast("error", errorText(r));
    toast("ok", "Saved");
    setDirty(false);
    void reload();
  };

  const move = async (stage: Stage) => {
    const r = await api(`/api/studio/videos/${id}/move`, { body: { stage } });
    toast(r.ok ? "ok" : "error", r.ok ? `Moved to ${STAGE_INFO[stage].label}` : errorText(r));
    void reload();
  };
  const auto = async () => {
    const r = await api(`/api/studio/videos/${id}/move`, { body: { auto: true } });
    toast(r.ok ? "ok" : "error", r.ok ? "Following the film folder again" : errorText(r));
    void reload();
  };
  const setMode = async (stage: Stage, mode: StageMode) => {
    const r = await api(`/api/studio/videos/${id}`, { method: "PATCH", body: { stageModes: { ...modes, [stage]: mode } } });
    if (!r.ok) toast("error", errorText(r));
    void reload();
  };
  const remove = async () => {
    if (!(await confirm.ask(`Delete "${v.title}" from the studio? Its publishing, analytics and file records go too. The film folder on disk is not touched.`))) return;
    const r = await api(`/api/studio/videos/${id}`, { method: "DELETE" });
    if (!r.ok) return toast("error", errorText(r));
    toast("ok", "Video deleted");
    router.push("/studio/videos");
  };
  const prepare = async () => {
    const r = await api<{ created: number }>("/api/studio/publishing/prepare", { body: { videoId: id } });
    toast(r.ok ? "ok" : "error", r.ok ? `${r.data.created} platform post(s) prepared` : errorText(r));
    void reload();
  };

  return (
    <>
      <PageHeader
        title={v.title}
        icon="movie"
        sub={`${v.category}${v.folderName ? ` · folder: ${v.folderName}` : " · no film folder yet"}`}
        actions={
          <>
            <Link href="/studio/videos">
              <Button variant="secondary">All videos</Button>
            </Link>
            <Button variant="danger" onClick={remove}>
              Delete
            </Button>
          </>
        }
      />

      <Panel title="Pipeline" className="mb-4">
        <div className="flex items-center justify-between gap-2 mb-2 text-sm">
          <span>
            Now: <strong>{STAGE_INFO[v.stage].label}</strong> <span className="text-[var(--pe-muted)]">· {STAGE_INFO[v.stage].hint}</span>
          </span>
          <span className="text-xs text-[var(--pe-muted)]">{Math.round(progress * 100)}%</span>
        </div>
        <Progress value={progress} tone={v.stage === "published" ? "green" : "orange"} />
        <ol className="grid gap-1.5 mt-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Pipeline stages">
          {STAGES.map((s, i) => {
            const mode = modes[s] ?? "manual";
            const done = STAGES.indexOf(v.stage) > i;
            const current = v.stage === s;
            return (
              <li key={s} className={`rounded border-2 px-2 py-1.5 text-sm flex items-center justify-between gap-2 ${current ? "border-[var(--pe-orange)] bg-[var(--pe-navy-3)]" : "border-[var(--pe-line)]"} ${mode === "not_used" ? "opacity-50" : ""}`}>
                <span className="min-w-0">
                  <span className="font-mono text-[10px] text-[var(--pe-slate)]">{String(i + 1).padStart(2, "0")} </span>
                  {STAGE_INFO[s].label}
                  <span className="block text-[10px] text-[var(--pe-muted)]">{done && mode !== "not_used" ? "done · " : ""}{MODE_LABEL[mode]}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <select aria-label={`How ${STAGE_INFO[s].label} is handled`} value={mode} onChange={(e) => setMode(s, e.target.value as StageMode)} className="bg-transparent text-[10px] text-[var(--pe-muted)] border border-[var(--pe-line)] rounded">
                    <option value="auto">auto</option>
                    <option value="manual">manual</option>
                    <option value="not_used">not used</option>
                  </select>
                  {!current && (
                    <Button size="sm" variant="ghost" onClick={() => move(s)} aria-label={`Move to ${STAGE_INFO[s].label}`}>
                      Move here
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <div className="flex items-center gap-3 mt-3 text-xs text-[var(--pe-muted)]">
          {v.folderName ? (
            v.stageAuto ? (
              <span>The stage follows the film folder.</span>
            ) : (
              <>
                <span>You moved this stage by hand.</span>
                <Button size="sm" variant="secondary" onClick={auto}>
                  Follow the film folder again
                </Button>
              </>
            )
          ) : (
            <span>No film folder: move the stage by hand.</span>
          )}
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4 min-w-0">
          <Panel
            title="Workspace"
            actions={
              <Button size="sm" disabled={!dirty || saving} onClick={save}>
                {saving ? "Saving..." : dirty ? "Save changes" : "Saved"}
              </Button>
            }
          >
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Title">
                  <Input value={meta.title} onChange={(e) => (setMeta({ ...meta, title: e.target.value }), setDirty(true))} />
                </Field>
                <Field label="Target publishing date">
                  <Input type="date" value={meta.targetDate} onChange={(e) => (setMeta({ ...meta, targetDate: e.target.value }), setDirty(true))} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Topic">
                    <Input value={meta.topic} onChange={(e) => (setMeta({ ...meta, topic: e.target.value }), setDirty(true))} />
                  </Field>
                </div>
                <Field label="Video file location" hint="A path you record; the studio does not move it.">
                  <Input value={meta.videoPath} onChange={(e) => (setMeta({ ...meta, videoPath: e.target.value }), setDirty(true))} />
                </Field>
                <Field label="Thumbnail file location">
                  <Input value={meta.thumbnailPath} onChange={(e) => (setMeta({ ...meta, thumbnailPath: e.target.value }), setDirty(true))} />
                </Field>
              </div>
              {WS_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <Textarea rows={f.rows} value={ws[f.key] ?? ""} onChange={(e) => (setWs({ ...ws, [f.key]: e.target.value }), setDirty(true))} />
                </Field>
              ))}
            </div>
          </Panel>

          <Panel title="Files" actions={<Link href="/studio/assets" className="text-xs text-[var(--pe-blue)] hover:underline">Asset library</Link>}>
            {assets.data?.items.length ? (
              <ul className="text-sm divide-y divide-[var(--pe-line)]">
                {assets.data.items.map((a) => (
                  <li key={a.id} className="py-1 flex items-center justify-between gap-2">
                    <span className="truncate" title={a.path}>
                      {a.fileName}
                    </span>
                    <span className="flex gap-1">
                      <Chip>{a.kind}</Chip>
                      <Chip tone={a.stored ? "green" : "amber"}>{a.stored ? "on disk" : "path only"}</Chip>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon="folder" title="No files recorded" text="Scan the film folders in the Asset library to record its files." />
            )}
          </Panel>

          <Panel title="Publishing" actions={<Button size="sm" variant="secondary" onClick={prepare}>Prepare platform posts</Button>}>
            {v.publishing.length === 0 ? (
              <p className="text-sm text-[var(--pe-muted)]">No platform posts yet. Prepare them from the caption and cover, then schedule in Publishing.</p>
            ) : (
              <ul className="text-sm divide-y divide-[var(--pe-line)]">
                {v.publishing.map((p) => (
                  <li key={p.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span>{p.platform.name}</span>
                    <span className="flex items-center gap-2 text-xs text-[var(--pe-muted)]">
                      {p.scheduledAt && fmtDate(p.scheduledAt, "Asia/Manila", true)}
                      <StatusChip status={p.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/studio/publishing" className="text-xs text-[var(--pe-blue)] hover:underline block mt-2">
              Open the publishing manager
            </Link>
          </Panel>
        </div>

        <div className="min-w-0">
          <FilmPanel videoId={id} onChange={reload} />
        </div>
      </div>
      {confirm.node}
    </>
  );
}

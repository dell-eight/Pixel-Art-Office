"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { Suspense, useMemo, useState } from "react";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, fmtDate, Input, Loading, PageHeader, Panel, Progress, Select, useLoad, useToast } from "@/components/studio/ui";
import { CODE_FILM_MODES, DEPT_INFO, IDEA_CATEGORIES, STAGE_INFO, STAGES, stageProgress, type DeptId, type Stage, type StageMode } from "@/shared/studio/model";

interface Video {
  id: string;
  title: string;
  topic: string;
  category: string;
  stage: Stage;
  stageAuto: boolean;
  stageModes: Partial<Record<Stage, StageMode>> | null;
  folderName: string | null;
  targetDate: string | null;
  updatedAt: string;
  publishing: { id: string; status: string; platform: { name: string; key: string } }[];
}

function VideosInner() {
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const dept = (params.get("dept") as DeptId | null) ?? null;
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const qs = new URLSearchParams();
  if (q.trim()) qs.set("q", q.trim());
  if (stage) qs.set("stage", stage);
  const { data, error, loading, reload } = useLoad<{ items: Video[] }>(`/api/studio/videos?${qs}`);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: "", topic: "", category: "Household machines" });
  const [errs, setErrs] = useState<Record<string, string>>({});

  const items = useMemo(() => {
    let list = data?.items ?? [];
    if (dept) list = list.filter((v) => STAGE_INFO[v.stage]?.dept === dept && !["ready", "published"].includes(v.stage));
    return list;
  }, [data, dept]);

  const create = async () => {
    setErrs({});
    const r = await api<{ item: { id: string } }>("/api/studio/videos", { body: { ...form, stage: "idea", stageModes: CODE_FILM_MODES } });
    if (!r.ok) {
      setErrs(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      return toast("error", errorText(r));
    }
    toast("ok", "Video created");
    router.push(`/studio/videos/${r.data.item.id}`);
  };

  return (
    <>
      <PageHeader
        title={dept ? `${DEPT_INFO[dept].label}: videos` : "Videos"}
        icon="movie"
        sub={dept ? `Videos currently in this department's stages. ${DEPT_INFO[dept].what}.` : "Every video, from idea to published."}
        actions={
          <>
            {dept && (
              <Link href="/studio/videos">
                <Button variant="secondary">All videos</Button>
              </Link>
            )}
            <Button icon="add" onClick={() => setAdding(true)}>
              New video
            </Button>
          </>
        }
      />
      <Panel className="mb-4">
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
          <Field label="Search">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, topic or folder" aria-label="Search videos" />
          </Field>
          <Field label="Stage">
            <Select value={stage} onChange={(e) => setStage(e.target.value)} options={[{ value: "", label: "All stages" }, ...STAGES.map((s) => ({ value: s, label: STAGE_INFO[s].label }))]} />
          </Field>
        </div>
      </Panel>

      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorBox text={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <Panel>
          <Empty icon="movie" title="No video here" text={dept ? "Nothing is waiting in this department." : "Create a video, or move an idea into production."} />
        </Panel>
      ) : (
        <div className="pe-panel overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="text-left font-mono text-[11px] uppercase tracking-wider text-[var(--pe-muted)] border-b-2 border-[var(--pe-line)]">
                <th className="p-2">Video</th>
                <th className="p-2">Stage</th>
                <th className="p-2 w-40">Progress</th>
                <th className="p-2">Posts</th>
                <th className="p-2">Target</th>
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.id} className="border-b border-[var(--pe-line)] hover:bg-[var(--pe-navy-3)]">
                  <td className="p-2 min-w-0">
                    <Link href={`/studio/videos/${v.id}`} className="font-semibold hover:text-[var(--pe-orange)] break-words">
                      {v.title}
                    </Link>
                    <div className="text-xs text-[var(--pe-muted)]">{v.category}{v.folderName ? "" : " · no film folder yet"}</div>
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    <Chip tone={v.stage === "published" ? "green" : v.stage === "ready" ? "blue" : "orange"}>{STAGE_INFO[v.stage]?.label ?? v.stage}</Chip>
                    {!v.stageAuto && <span className="text-[10px] text-[var(--pe-slate)] ml-1">manual</span>}
                  </td>
                  <td className="p-2">
                    <Progress value={stageProgress(v.stage, v.stageModes ?? CODE_FILM_MODES)} tone={v.stage === "published" ? "green" : "orange"} />
                  </td>
                  <td className="p-2 text-xs text-[var(--pe-muted)]">{v.publishing.length ? v.publishing.map((p) => `${p.platform.name.split(" ")[0]}:${p.status}`).join(" ") : "–"}</td>
                  <td className="p-2 text-xs text-[var(--pe-muted)] whitespace-nowrap">{fmtDate(v.targetDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="New video"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button onClick={create}>Create</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Title" error={errs.title}>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} autoFocus />
          </Field>
          <Field label="Topic" error={errs.topic}>
            <Input value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} />
          </Field>
          <Field label="Category">
            <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} options={[...IDEA_CATEGORIES]} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

export default function VideosPage() {
  return (
    <Suspense fallback={<Loading />}>
      <VideosInner />
    </Suspense>
  );
}

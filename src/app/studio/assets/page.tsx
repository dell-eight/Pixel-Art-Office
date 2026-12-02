"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { isFullyPosted } from "@/shared/studio/posting";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, fmtDate, Input, Loading, PageHeader, Panel, Select, useConfirm, useLoad, useToast } from "@/components/studio/ui";
import { ASSET_KINDS } from "@/shared/studio/model";

interface Asset {
  id: string;
  kind: string;
  fileName: string;
  path: string;
  sizeBytes: number | null;
  stored: boolean;
  note: string | null;
  createdAt: string;
  video: { id: string; title: string } | null;
}
interface VideoRow {
  id: string;
  title: string;
  folderName: string | null;
  publishing?: { status: string; platform: { key: string; name: string } }[];
}

const size = (n: number | null) => (n === null ? "–" : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export default function AssetsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [videoId, setVideoId] = useState("");
  const qs = new URLSearchParams();
  if (q.trim()) qs.set("q", q.trim());
  if (kind) qs.set("kind", kind);
  if (videoId) qs.set("videoId", videoId);
  const { data, error, loading, reload } = useLoad<{ items: Asset[] }>(`/api/studio/assets?${qs}`);
  const vids = useLoad<{ items: VideoRow[] }>("/api/studio/videos?take=1000");
  const [scanning, setScanning] = useState(false);
  const [add, setAdd] = useState<null | "upload" | "path">(null);
  const [form, setForm] = useState({ kind: "other", videoId: "", note: "", fileName: "", path: "" });
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  // the film folders' files are recorded as soon as the page opens, so the library matches the videos and the calendar
  useEffect(() => {
    void api("/api/studio/assets/scan", { body: {} }).then((r) => r.ok && void reload());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scan = async () => {
    setScanning(true);
    const r = await api<{ added: number; updated: number }>("/api/studio/assets/scan", { body: {} });
    setScanning(false);
    toast(r.ok ? "ok" : "error", r.ok ? `Scan done: ${r.data.added} new, ${r.data.updated} updated` : errorText(r));
    void reload();
  };

  const submit = async () => {
    setBusy(true);
    let ok = false;
    if (add === "upload") {
      const f = file.current?.files?.[0];
      if (!f) {
        setBusy(false);
        return toast("error", "Choose a file");
      }
      const fd = new FormData();
      fd.set("file", f);
      fd.set("kind", form.kind);
      if (form.videoId) fd.set("videoId", form.videoId);
      if (form.note) fd.set("note", form.note);
      const res = await fetch("/api/studio/assets/upload", { method: "POST", body: fd });
      const d = await res.json().catch(() => ({}));
      ok = res.ok && d.ok !== false;
      toast(ok ? "ok" : "error", ok ? "Stored on disk" : (d.error ?? "Upload failed"));
    } else {
      const r = await api("/api/studio/assets", { body: { kind: form.kind, fileName: form.fileName, path: form.path, note: form.note || null, videoId: form.videoId || null } });
      ok = r.ok;
      toast(r.ok ? "ok" : "error", r.ok ? "Path recorded (the file is not copied)" : errorText(r));
    }
    setBusy(false);
    if (ok) {
      setAdd(null);
      setForm({ kind: "other", videoId: "", note: "", fileName: "", path: "" });
      void reload();
    }
  };

  const remove = async (a: Asset) => {
    if (!(await confirm.ask(`Remove the record for "${a.fileName}"? The file on disk is not deleted.`))) return;
    const r = await api(`/api/studio/assets/${a.id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Record removed" : errorText(r));
    void reload();
  };

  // a video posted on three platforms is done: it leaves the lists (the one being looked at stays)
  const videoOptions = [
    { value: "", label: "No video" },
    ...(vids.data?.items ?? []).filter((v) => v.id === videoId || v.id === form.videoId || !isFullyPosted(v.publishing)).map((v) => ({ value: v.id, label: v.title })),
  ];

  return (
    <>
      <PageHeader
        title="Asset library"
        icon="folder"
        sub="Files by kind and video. “On disk” means the file is really in a film folder or the studio library; “path only” is just a note of where it lives."
        actions={
          <>
            <Button variant="secondary" icon="refresh" onClick={scan} disabled={scanning}>
              {scanning ? "Scanning..." : "Scan film folders"}
            </Button>
            <Button variant="secondary" icon="link" onClick={() => setAdd("path")}>
              Record a path
            </Button>
            <Button icon="upload" onClick={() => setAdd("upload")}>
              Upload a file
            </Button>
          </>
        }
      />
      <Panel className="mb-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Search">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="File name, path or note" aria-label="Search assets" />
          </Field>
          <Field label="Kind">
            <Select value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: "", label: "All kinds" }, ...ASSET_KINDS]} />
          </Field>
          <Field label="Video">
            <Select value={videoId} onChange={(e) => setVideoId(e.target.value)} options={[{ value: "", label: "All videos" }, ...videoOptions.slice(1)]} />
          </Field>
        </div>
      </Panel>

      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorBox text={error} onRetry={reload} />
      ) : !data?.items.length ? (
        <Panel>
          <Empty icon="folder" title="No assets" text="Scan the film folders to record the files they hold, upload a file, or record a path." action={<Button onClick={scan}>Scan film folders</Button>} />
        </Panel>
      ) : (
        <div className="pe-panel overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]" data-testid="asset-table">
            <thead>
              <tr className="text-left font-mono text-[11px] uppercase tracking-wider text-[var(--pe-muted)] border-b-2 border-[var(--pe-line)]">
                <th className="p-2">File</th>
                <th className="p-2">Kind</th>
                <th className="p-2">Video</th>
                <th className="p-2">Size</th>
                <th className="p-2">Storage</th>
                <th className="p-2">Added</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id} className="border-b border-[var(--pe-line)] align-top">
                  <td className="p-2 min-w-0">
                    <div className="font-semibold break-all">{a.fileName}</div>
                    <div className="text-[11px] text-[var(--pe-slate)] break-all">{a.path}</div>
                    {a.note && <div className="text-xs text-[var(--pe-muted)]">{a.note}</div>}
                  </td>
                  <td className="p-2">
                    <Chip>{a.kind}</Chip>
                  </td>
                  <td className="p-2">
                    {a.video ? (
                      <Link href={`/studio/videos/${a.video.id}`} className="hover:text-[var(--pe-orange)]">
                        {a.video.title}
                      </Link>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="p-2 whitespace-nowrap">{size(a.sizeBytes)}</td>
                  <td className="p-2">
                    <Chip tone={a.stored ? "green" : "amber"}>{a.stored ? "on disk" : "path only"}</Chip>
                  </td>
                  <td className="p-2 whitespace-nowrap text-xs text-[var(--pe-muted)]">{fmtDate(a.createdAt)}</td>
                  <td className="p-2 whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(a.path).then(() => toast("ok", "Path copied"))} aria-label={`Copy path of ${a.fileName}`}>
                      Copy path
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => remove(a)} aria-label={`Remove ${a.fileName}`}>
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={!!add}
        onClose={() => setAdd(null)}
        title={add === "upload" ? "Upload a file" : "Record a path"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdd(null)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={busy}>
              {busy ? "Working..." : add === "upload" ? "Store the file" : "Record the path"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {add === "upload" ? (
            <>
              <Field label="File" hint="Stored in the video's film folder (uploads/) or in the studio library. 200 MB limit.">
                <input ref={file} type="file" className="text-sm" />
              </Field>
            </>
          ) : (
            <>
              <Field label="File name">
                <Input value={form.fileName} onChange={(e) => setForm({ ...form, fileName: e.target.value })} />
              </Field>
              <Field label="Where it lives" hint="Only the location is recorded: nothing is copied or uploaded.">
                <Input value={form.path} onChange={(e) => setForm({ ...form, path: e.target.value })} placeholder="C:\\Projects\\scene.blend" />
              </Field>
            </>
          )}
          <Field label="Kind">
            <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} options={ASSET_KINDS} />
          </Field>
          <Field label="Video" hint={add === "upload" ? "A video needs a film folder to hold the file; leave empty for the studio library." : undefined}>
            <Select value={form.videoId} onChange={(e) => setForm({ ...form, videoId: e.target.value })} options={videoOptions} />
          </Field>
          <Field label="Note">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
        </div>
      </Dialog>
      {confirm.node}
    </>
  );
}

"use client";

import React, { useState } from "react";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, fmtDate, Input, Loading, PageHeader, Panel, Select, Textarea, useConfirm, useLoad, useToast } from "@/components/studio/ui";
import { PROMPT_CATEGORIES } from "@/shared/studio/model";

interface Prompt {
  id: string;
  name: string;
  category: string;
  description: string | null;
  tags: string[];
  version: number;
  versionCount: number;
  content: string;
  note: string | null;
  updatedAt: string;
}
interface Detail extends Prompt {
  versions: { version: number; content: string; note: string | null; createdAt: string }[];
}

const BLANK = { name: "", category: "Scriptwriting", description: "", tagsText: "", content: "", note: "" };

export default function PromptsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const qs = new URLSearchParams();
  if (q.trim()) qs.set("q", q.trim());
  if (category) qs.set("category", category);
  const { data, error, loading, reload } = useLoad<{ items: Prompt[] }>(`/api/studio/prompts?${qs}`);
  const [edit, setEdit] = useState<(typeof BLANK & { id?: string }) | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<Detail | null>(null);

  const copy = async (text: string, what = "Prompt") => {
    try {
      await navigator.clipboard.writeText(text);
      toast("ok", `${what} copied`);
    } catch {
      toast("error", "The browser blocked copying: select the text and copy it by hand");
    }
  };

  const save = async () => {
    if (!edit) return;
    setErrs({});
    const { id, tagsText, ...rest } = edit;
    const body = { ...rest, tags: tagsText.split(",").map((t) => t.trim()).filter(Boolean) };
    const r = id ? await api(`/api/studio/prompts/${id}`, { method: "PATCH", body }) : await api("/api/studio/prompts", { body });
    if (!r.ok) {
      setErrs(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      return toast("error", errorText(r));
    }
    toast("ok", id ? "Saved (a new version if the text changed)" : "Prompt added");
    setEdit(null);
    void reload();
  };

  const duplicate = async (p: Prompt) => {
    const r = await api(`/api/studio/prompts/${p.id}/duplicate`, { body: {} });
    toast(r.ok ? "ok" : "error", r.ok ? "Duplicated" : errorText(r));
    void reload();
  };

  const remove = async (p: Prompt) => {
    if (!(await confirm.ask(`Delete "${p.name}" and all ${p.versionCount} version(s)?`))) return;
    const r = await api(`/api/studio/prompts/${p.id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Deleted" : errorText(r));
    void reload();
  };

  const openHistory = async (p: Prompt) => {
    const r = await api<{ item: Detail }>(`/api/studio/prompts/${p.id}`);
    if (r.ok) setHistory(r.data.item);
  };

  return (
    <>
      <PageHeader
        title="Prompt library"
        icon="terminal"
        sub="Prompts you reuse. Editing the text keeps the older version."
        actions={
          <Button icon="add" onClick={() => setEdit({ ...BLANK })}>
            New prompt
          </Button>
        }
      />
      <Panel className="mb-4">
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
          <Field label="Search">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, description, tags or the prompt text" aria-label="Search prompts" />
          </Field>
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: "", label: "All categories" }, ...PROMPT_CATEGORIES]} />
          </Field>
        </div>
      </Panel>

      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorBox text={error} onRetry={reload} />
      ) : !data?.items.length ? (
        <Panel>
          <Empty icon="terminal" title={q || category ? "No prompt matches" : "No prompts yet"} text={q || category ? "Change or clear the search." : "Save the prompts that worked so the next video starts from them."} />
        </Panel>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2" data-testid="prompt-list">
          {data.items.map((p) => (
            <li key={p.id} className="pe-panel p-3 flex flex-col gap-2 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold break-words">{p.name}</h3>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    <Chip tone="blue">{p.category}</Chip>
                    <Chip>v{p.version}</Chip>
                    {p.tags.map((t) => (
                      <Chip key={t}>#{t}</Chip>
                    ))}
                  </div>
                </div>
                <span className="text-[11px] text-[var(--pe-slate)] whitespace-nowrap">{fmtDate(p.updatedAt)}</span>
              </div>
              {p.description && <p className="text-sm text-[var(--pe-muted)]">{p.description}</p>}
              <pre className="text-xs bg-[var(--pe-navy)] border-2 border-[var(--pe-line)] rounded p-2 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">{p.content}</pre>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon="content_copy" onClick={() => copy(p.content)}>
                  Copy prompt
                </Button>
                <Button size="sm" variant="secondary" icon="edit" onClick={() => setEdit({ id: p.id, name: p.name, category: p.category, description: p.description ?? "", tagsText: p.tags.join(", "), content: p.content, note: "" })}>
                  Edit
                </Button>
                <Button size="sm" variant="secondary" icon="file_copy" onClick={() => duplicate(p)}>
                  Duplicate
                </Button>
                {p.versionCount > 1 && (
                  <Button size="sm" variant="ghost" icon="history" onClick={() => openHistory(p)}>
                    {p.versionCount} versions
                  </Button>
                )}
                <Button size="sm" variant="danger" icon="delete" onClick={() => remove(p)} aria-label={`Delete ${p.name}`}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.id ? "Edit prompt" : "New prompt"}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save}>Save prompt</Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Prompt name" error={errs.name}>
              <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
            </Field>
            <Field label="Category" error={errs.category}>
              <Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} options={PROMPT_CATEGORIES} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Description">
                <Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Prompt" error={errs.content}>
                <Textarea rows={10} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} className="font-mono text-xs" />
              </Field>
            </div>
            <Field label="Tags" hint="Separated by commas">
              <Input value={edit.tagsText} onChange={(e) => setEdit({ ...edit, tagsText: e.target.value })} />
            </Field>
            <Field label="What changed (for the version)">
              <Input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
            </Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!history} onClose={() => setHistory(null)} title={history ? `Versions of ${history.name}` : ""} wide>
        <ul className="space-y-3">
          {history?.versions.map((v) => (
            <li key={v.version} className="border-2 border-[var(--pe-line)] rounded p-2">
              <div className="flex items-center justify-between gap-2 mb-1 text-xs text-[var(--pe-muted)]">
                <span>
                  v{v.version} · {fmtDate(v.createdAt, "Asia/Manila", true)}
                  {v.note ? ` · ${v.note}` : ""}
                </span>
                <Button size="sm" variant="secondary" onClick={() => copy(v.content, `Version ${v.version}`)}>
                  Copy
                </Button>
              </div>
              <pre className="text-xs whitespace-pre-wrap break-words max-h-40 overflow-y-auto">{v.content}</pre>
            </li>
          ))}
        </ul>
      </Dialog>
      {confirm.node}
    </>
  );
}

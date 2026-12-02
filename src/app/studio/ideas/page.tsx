"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useMemo, useState } from "react";
import { api, Button, Chip, Dialog, Empty, errorText, ErrorBox, Field, Input, Loading, PageHeader, Panel, Select, StatusChip, Textarea, useConfirm, useLoad, useToast } from "@/components/studio/ui";
import { IDEA_CATEGORIES, IDEA_STATUSES, PRIORITIES } from "@/shared/studio/model";

interface Idea {
  id: string;
  title: string;
  category: string;
  description: string | null;
  fact: string | null;
  hook: string | null;
  difficulty: number;
  interest: number;
  priority: string;
  status: string;
  favorite: boolean;
  references: { label: string; url: string }[];
  source: string;
  videos: { id: string; title: string; stage: string }[];
}

const BLANK = { title: "", category: "Household machines", description: "", fact: "", hook: "", difficulty: 3, interest: 3, priority: "medium", status: "new", favorite: false, referencesText: "" };

const refsToText = (r: Idea["references"]) => r.map((x) => `${x.label} | ${x.url}`).join("\n");
const textToRefs = (t: string) =>
  t
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [label, ...rest] = l.split("|");
      return rest.length ? { label: label.trim(), url: rest.join("|").trim() } : { label: l, url: l.startsWith("http") ? l : "" };
    });

const stars = (n: number) => "●".repeat(n) + "○".repeat(5 - n);

export default function IdeasPage() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [sort, setSort] = useState("updated");

  const settings = useLoad<{ settings: { categories: string[] } }>("/api/studio/settings");
  const categories = settings.data?.settings.categories ?? [...IDEA_CATEGORIES];
  const qs = new URLSearchParams();
  if (q.trim()) qs.set("q", q.trim());
  if (category) qs.set("category", category);
  if (status) qs.set("status", status);
  if (favOnly) qs.set("favorite", "true");
  const { data, error, loading, reload } = useLoad<{ items: Idea[] }>(`/api/studio/ideas?${qs}`);

  const [edit, setEdit] = useState<(typeof BLANK & { id?: string }) | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [produce, setProduce] = useState<Idea | null>(null);
  const [producing, setProducing] = useState(false);

  const items = useMemo(() => {
    const list = [...(data?.items ?? [])];
    if (sort === "interest") list.sort((a, b) => b.interest - a.interest);
    if (sort === "easy") list.sort((a, b) => a.difficulty - b.difficulty);
    if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title));
    return list;
  }, [data, sort]);

  const save = async () => {
    if (!edit) return;
    setSaving(true);
    setFieldErrors({});
    const { id, referencesText, ...rest } = edit;
    const body = { ...rest, references: textToRefs(referencesText) };
    const r = id ? await api(`/api/studio/ideas/${id}`, { method: "PATCH", body }) : await api("/api/studio/ideas", { body });
    setSaving(false);
    if (!r.ok) {
      setFieldErrors(Object.fromEntries((r.data.issues ?? []).map((i) => [i.path, i.message])));
      toast("error", errorText(r));
      return;
    }
    toast("ok", id ? "Idea saved" : "Idea added");
    setEdit(null);
    void reload();
  };

  const toggleFav = async (i: Idea) => {
    const r = await api(`/api/studio/ideas/${i.id}`, { method: "PATCH", body: { favorite: !i.favorite } });
    if (!r.ok) toast("error", errorText(r));
    void reload();
  };

  const remove = async (i: Idea) => {
    if (!(await confirm.ask(`Delete the idea "${i.title}"? Videos made from it stay.`))) return;
    const r = await api(`/api/studio/ideas/${i.id}`, { method: "DELETE" });
    toast(r.ok ? "ok" : "error", r.ok ? "Idea deleted" : errorText(r));
    void reload();
  };

  const start = async (write: boolean) => {
    if (!produce) return;
    setProducing(true);
    const r = await api<{ video: { id: string } }>(`/api/studio/ideas/${produce.id}/produce`, { body: { write } });
    setProducing(false);
    if (!r.ok) return toast("error", errorText(r));
    toast("ok", write ? "Video started and the script written" : "Video started");
    router.push(`/studio/videos/${r.data.video.id}`);
  };

  return (
    <>
      <PageHeader
        title="Idea library"
        icon="lightbulb"
        sub="Topics to make. Move one into production and it becomes a video with its own workspace."
        actions={
          <Button icon="add" onClick={() => setEdit({ ...BLANK })}>
            Add idea
          </Button>
        }
      />

      <Panel className="mb-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] items-end">
          <Field label="Search">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, hook, description, fact" aria-label="Search ideas" />
          </Field>
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: "", label: "All categories" }, ...categories]} />
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "Any status" }, ...IDEA_STATUSES]} />
          </Field>
          <Field label="Sort">
            <Select value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: "updated", label: "Recently changed" }, { value: "interest", label: "Audience interest" }, { value: "easy", label: "Easiest first" }, { value: "title", label: "Title" }]} />
          </Field>
          <label className="flex items-center gap-2 text-sm pb-2">
            <input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} /> Favorites
          </label>
        </div>
      </Panel>

      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorBox text={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <Panel>
          <Empty icon="lightbulb" title={q || category || status || favOnly ? "No idea matches" : "No ideas yet"} text={q || category || status || favOnly ? "Change or clear the filters." : "Add the first one."} />
        </Panel>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" data-testid="idea-list">
          {items.map((i) => (
            <li key={i.id} className="pe-panel p-3 flex flex-col gap-2 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold leading-snug break-words">{i.title}</h3>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    <Chip tone="blue">{i.category}</Chip>
                    <StatusChip status={i.status} />
                    <Chip tone={i.priority === "high" ? "orange" : "slate"}>{i.priority}</Chip>
                  </div>
                </div>
                <button onClick={() => toggleFav(i)} aria-pressed={i.favorite} aria-label={i.favorite ? "Remove from favorites" : "Mark as favorite"} className={i.favorite ? "text-[var(--pe-orange)]" : "text-[var(--pe-slate)] hover:text-white"}>
                  <span className="material-symbols-outlined" style={{ fontVariationSettings: i.favorite ? "'FILL' 1" : undefined }}>
                    star
                  </span>
                </button>
              </div>
              {i.hook && <p className="text-sm italic text-[var(--pe-muted)]">“{i.hook}”</p>}
              {i.description && <p className="text-sm break-words">{i.description}</p>}
              {i.fact && <p className="text-xs text-[var(--pe-muted)]">Fact: {i.fact}</p>}
              <div className="font-mono text-[11px] text-[var(--pe-muted)] flex gap-4">
                <span title="Production difficulty">Difficulty {stars(i.difficulty)}</span>
                <span title="Audience interest">Interest {stars(i.interest)}</span>
              </div>
              {i.references.length > 0 && (
                <ul className="text-xs space-y-0.5">
                  {i.references.map((r, n) => (
                    <li key={n} className="truncate">
                      {r.url ? (
                        <a href={r.url} target="_blank" rel="noreferrer" className="text-[var(--pe-blue)] hover:underline">
                          {r.label || r.url}
                        </a>
                      ) : (
                        r.label
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-auto pt-1 flex flex-wrap gap-2">
                {i.videos.length > 0 ? (
                  <Link href={`/studio/videos/${i.videos[0].id}`}>
                    <Button size="sm" variant="secondary" icon="movie">
                      Open video
                    </Button>
                  </Link>
                ) : (
                  <Button size="sm" icon="play_arrow" onClick={() => setProduce(i)} disabled={i.status === "dropped"}>
                    Move into production
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  icon="edit"
                  onClick={() => setEdit({ id: i.id, title: i.title, category: i.category, description: i.description ?? "", fact: i.fact ?? "", hook: i.hook ?? "", difficulty: i.difficulty, interest: i.interest, priority: i.priority, status: i.status, favorite: i.favorite, referencesText: refsToText(i.references) })}
                >
                  Edit
                </Button>
                <Button size="sm" variant="danger" icon="delete" onClick={() => remove(i)} aria-label={`Delete ${i.title}`}>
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
        title={edit?.id ? "Edit idea" : "Add idea"}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving..." : "Save idea"}
            </Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Topic title" error={fieldErrors.title}>
                <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} autoFocus />
              </Field>
            </div>
            <Field label="Category" error={fieldErrors.category}>
              <Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} options={categories} />
            </Field>
            <Field label="Status">
              <Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} options={IDEA_STATUSES} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Short description">
                <Textarea rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              </Field>
            </div>
            <Field label="Interesting fact">
              <Textarea rows={2} value={edit.fact} onChange={(e) => setEdit({ ...edit, fact: e.target.value })} />
            </Field>
            <Field label="Opening hook">
              <Textarea rows={2} value={edit.hook} onChange={(e) => setEdit({ ...edit, hook: e.target.value })} />
            </Field>
            <Field label="Production difficulty (1 easy - 5 hard)">
              <Select value={String(edit.difficulty)} onChange={(e) => setEdit({ ...edit, difficulty: Number(e.target.value) })} options={["1", "2", "3", "4", "5"]} />
            </Field>
            <Field label="Audience interest (1 low - 5 high)">
              <Select value={String(edit.interest)} onChange={(e) => setEdit({ ...edit, interest: Number(e.target.value) })} options={["1", "2", "3", "4", "5"]} />
            </Field>
            <Field label="Priority">
              <Select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })} options={PRIORITIES} />
            </Field>
            <label className="flex items-center gap-2 text-sm self-end pb-2">
              <input type="checkbox" checked={edit.favorite} onChange={(e) => setEdit({ ...edit, favorite: e.target.checked })} /> Favorite
            </label>
            <div className="sm:col-span-2">
              <Field label="Research references" hint="One per line: Label | https://link">
                <Textarea rows={3} value={edit.referencesText} onChange={(e) => setEdit({ ...edit, referencesText: e.target.value })} />
              </Field>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={!!produce}
        onClose={() => !producing && setProduce(null)}
        title="Move into production"
        footer={
          <>
            <Button variant="ghost" onClick={() => setProduce(null)} disabled={producing}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => start(false)} disabled={producing}>
              Create the video only
            </Button>
            <Button onClick={() => start(true)} disabled={producing}>
              {producing ? "The Writer is working..." : "Create it and write the script"}
            </Button>
          </>
        }
      >
        <p className="text-sm">
          <strong>{produce?.title}</strong> becomes a video with its own workspace.
        </p>
        <p className="text-sm text-[var(--pe-muted)] mt-2">
          &quot;Write the script&quot; also asks the Writer (OpenAI, about two cents) to make the treatment, script and caption in a new film folder; nothing is spoken or drawn until you approve the script. The check for repeated topics only looks at your film folders.
        </p>
      </Dialog>
      {confirm.node}
    </>
  );
}

"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface Flag {
  id: string;
  check: string;
  severity: "warn" | "info";
  stem?: string;
  shot?: number;
  message: string;
}

interface StillsView {
  machine: string;
  episodeNumber: number;
  shots: { index: number; kind: string; images: string[]; imagesUsed: string }[];
  prompts: { stem: string; prompt: string; shot?: string; editInstruction?: string }[];
  entries: Record<string, { stem: string; source: "generated" | "uploaded"; width: number; height: number; updatedAt: string }>;
  review?: { vision: "done" | "skipped"; flags: Flag[]; generatedAt: string };
}

export interface PeStillsStatus {
  /** images the plan needs that do not exist yet: approving is blocked */
  missing: number;
  /** review flags: approving needs a note */
  warnings: number;
}

/**
 * Pocket Engineer stills for Gate 2: images grouped by shot (pairs side by side, with a difference overlay), the
 * automated review flags with Reroll / Edit prompt / Upload replacement, and Copy prompt for the Gemini app.
 * Renders nothing for other modes.
 */
export function PeStillsGrid({ jobId, onStatus }: { jobId: string; onStatus?: (s: PeStillsStatus) => void }) {
  const [view, setView] = useState<StillsView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bust, setBust] = useState(0);
  const [diffShots, setDiffShots] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState<{ stem: string; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadStem = useRef<string>("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/stills`, { cache: "no-store" });
      if (!res.ok) {
        setView(null);
        return;
      }
      setView(await res.json());
      setBust((b) => b + 1);
    } catch {
      setView(null);
    }
  }, [jobId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!view) return;
    const expected = view.shots.flatMap((s) => s.images);
    onStatus?.({ missing: expected.filter((stem) => !view.entries[stem]).length, warnings: view.review?.flags.filter((f) => f.severity === "warn").length ?? 0 });
  }, [view, onStatus]);

  const post = async (key: string, init: RequestInit) => {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/stills`, { method: "POST", ...init });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const json = (body: unknown): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const reroll = (stem: string) => void post(stem, json({ action: "reroll", stem }));
  const upload = (stem: string) => {
    uploadStem.current = stem;
    fileInput.current?.click();
  };
  const startEdit = (stem: string) => {
    const p = view?.prompts.find((x) => x.stem === stem);
    setEditing({ stem, text: (stem.endsWith("-end") ? p?.editInstruction : p?.shot) ?? "" });
  };

  if (!view) return null;
  const promptOf = (stem: string) => view.prompts.find((p) => p.stem === stem)?.prompt ?? "";
  const flags = view.review?.flags ?? [];
  const flagsFor = (stem: string) => flags.filter((f) => f.stem === stem);

  const actions = (stem: string) => (
    <div className="flex gap-1">
      <button type="button" disabled={busy !== null} onClick={() => reroll(stem)} className="flex-1 px-1 py-0.5 rounded border border-primary text-primary text-[10px] disabled:opacity-40">
        {busy === stem ? "…" : "REROLL"}
      </button>
      <button type="button" disabled={busy !== null} onClick={() => startEdit(stem)} className="flex-1 px-1 py-0.5 rounded border border-secondary text-secondary text-[10px] disabled:opacity-40">
        EDIT
      </button>
      <button type="button" disabled={busy !== null} onClick={() => upload(stem)} className="flex-1 px-1 py-0.5 rounded border border-outline text-on-surface-variant text-[10px] disabled:opacity-40">
        UPLOAD
      </button>
    </div>
  );

  return (
    <div className="space-y-2" data-testid="pe-stills-grid">
      <div className="flex items-center justify-between text-label-xs">
        <span className="text-outline uppercase">
          Stills · Episode {view.episodeNumber}: {view.machine} ({Object.keys(view.entries).length} images)
        </span>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void post("review", json({ action: "review" }))}
          className="px-2 py-0.5 rounded border border-primary text-primary text-[10px] disabled:opacity-40"
        >
          {busy === "review" ? "REVIEWING…" : "RE-RUN REVIEW (VISION)"}
        </button>
      </div>
      {error && <div className="p-1.5 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}

      <div className={`p-2 rounded border text-[11px] ${flags.length ? "border-tertiary bg-tertiary-container/20" : "border-secondary/40 bg-secondary/10"}`} data-testid="pe-review-flags">
        <div className="font-bold uppercase text-[10px] mb-1">
          Image review · {flags.length ? `${flags.length} flag(s)` : "no flags"} · vision {view.review?.vision ?? "skipped"}
        </div>
        {flags.map((f) => (
          <div key={f.id} className="flex items-start justify-between gap-2 py-0.5">
            <span className="text-on-surface">{f.message}</span>
            {f.stem && (
              <span className="shrink-0 flex gap-1">
                <button type="button" onClick={() => reroll(f.stem as string)} className="px-1 rounded border border-primary text-primary text-[10px]">Reroll</button>
                <button type="button" onClick={() => startEdit(f.stem as string)} className="px-1 rounded border border-secondary text-secondary text-[10px]">Edit prompt</button>
                <button type="button" onClick={() => upload(f.stem as string)} className="px-1 rounded border border-outline text-[10px]">Upload</button>
              </span>
            )}
          </div>
        ))}
      </div>

      {editing && (
        <div className="p-2 bg-surface-container border border-secondary rounded space-y-1" data-testid="pe-edit-prompt">
          <div className="text-[10px] text-secondary font-bold uppercase">
            Edit {editing.stem.endsWith("-end") ? "edit instruction" : "shot description"} · {editing.stem}
          </div>
          <textarea value={editing.text} rows={3} onChange={(e) => setEditing({ ...editing, text: e.target.value })} className="w-full bg-surface-container-lowest border border-[#272a3b] rounded p-1 text-[11px]" />
          <div className="flex gap-1">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                const e = editing;
                setEditing(null);
                void post(e.stem, json({ action: "editPrompt", stem: e.stem, text: e.text }));
              }}
              className="px-2 py-0.5 rounded border border-primary text-primary text-[10px]"
            >
              SAVE &amp; REROLL
            </button>
            <button type="button" onClick={() => setEditing(null)} className="px-2 py-0.5 rounded border border-outline text-[10px]">CANCEL</button>
          </div>
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const form = new FormData();
          form.set("stem", uploadStem.current);
          form.set("file", file);
          void post(uploadStem.current, { body: form });
        }}
      />

      <div className="max-h-96 overflow-y-auto space-y-2">
        {view.shots.map((s) => {
          const isPair = s.kind === "vidu" || s.kind === "hardcut";
          return (
            <div key={s.index} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded">
              <div className="flex items-center justify-between text-[10px] mb-1">
                <span className="text-primary font-bold">SHOT {s.index} · {s.kind}</span>
                <span className="flex items-center gap-2">
                  {isPair && (
                    <button type="button" onClick={() => setDiffShots((d) => ({ ...d, [s.index]: !d[s.index] }))} className="px-1 rounded border border-outline text-[10px]" data-testid={`pe-diff-toggle-${s.index}`}>
                      {diffShots[s.index] ? "HIDE DIFF" : "SHOW DIFF"}
                    </button>
                  )}
                  <span className="text-outline" data-testid={`pe-grid-images-used-${s.index}`}>{s.imagesUsed}</span>
                </span>
              </div>
              <div className="flex gap-2 flex-wrap">
                {s.images.map((stem) => {
                  const entry = view.entries[stem];
                  const fl = flagsFor(stem);
                  return (
                    <div key={stem} className="w-28 space-y-1" data-testid={`pe-slot-${stem}`}>
                      {entry ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/jobs/${jobId}/pe/stills?stem=${encodeURIComponent(stem)}&v=${bust}`}
                          alt={stem}
                          className={`w-28 aspect-[9/16] object-cover rounded border bg-black ${fl.length ? "border-tertiary" : "border-[#272a3b]"}`}
                        />
                      ) : (
                        <div className="w-28 aspect-[9/16] rounded border border-dashed border-error flex items-center justify-center text-[10px] text-error">missing</div>
                      )}
                      <div className="text-[10px] font-bold truncate">
                        {stem}
                        {entry?.source === "uploaded" ? <span className="text-tertiary"> · uploaded</span> : null}
                        {fl.length ? <span className="text-tertiary"> · {fl.length} flag</span> : null}
                      </div>
                      {actions(stem)}
                      <button type="button" onClick={() => void navigator.clipboard?.writeText(promptOf(stem))} className="w-full px-1 py-0.5 rounded border border-[#272a3b] text-outline text-[10px]">
                        COPY PROMPT
                      </button>
                    </div>
                  );
                })}
                {isPair && diffShots[s.index] && (
                  <div className="w-28 space-y-1" data-testid={`pe-diff-${s.index}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/jobs/${jobId}/pe/stills?diff=${s.index}&v=${bust}`} alt={`difference for shot ${s.index}`} className="w-28 aspect-[9/16] object-cover rounded border border-secondary bg-black" />
                    <div className="text-[10px] text-secondary font-bold">difference</div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

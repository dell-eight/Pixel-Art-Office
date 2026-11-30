"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface QcCheck {
  id: string;
  name: string;
  status: "pass" | "warn" | "fail" | "skip";
  actual: string;
  expected: string;
  details?: string;
}

interface ExportView {
  machine: string;
  episodeNumber: number;
  episodeDir: string;
  awaiting: boolean;
  message?: string;
  file: string | null;
  qc: { passed: boolean; checks: QcCheck[]; checkedAt: string } | null;
}

export interface PeExportStatus {
  /** an export file exists */
  hasExport: boolean;
  /** failed checks: approving needs a note */
  fails: number;
}

const COLOR: Record<QcCheck["status"], string> = {
  pass: "text-secondary",
  warn: "text-tertiary",
  fail: "text-error",
  skip: "text-outline",
};

/**
 * Eve's side of the CapCut hand-off: drop the exported MP4 here (or into the episode's export folder), see the export
 * check (1080x1920, H.264, 30 fps, loudness, captions...), and fix loudness with one click. Renders nothing for other modes.
 */
export function PeExportPanel({ jobId, onStatus, compact = false }: { jobId: string; onStatus?: (s: PeExportStatus) => void; compact?: boolean }) {
  const [view, setView] = useState<ExportView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [bust, setBust] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/export`, { cache: "no-store" });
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
    if (view) onStatus?.({ hasExport: Boolean(view.file), fails: view.qc?.checks.filter((c) => c.status === "fail").length ?? 0 });
  }, [view, onStatus]);

  const run = async (key: string, init: RequestInit) => {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/export`, { method: "POST", ...init });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const upload = (file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    void run("upload", { body: form });
  };
  const json = (action: string): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });

  if (!view) return null;
  const checks = view.qc?.checks ?? [];
  const failedLoudness = checks.some((c) => (c.id === "loudness" || c.id === "true-peak") && c.status === "fail");

  return (
    <div className="space-y-2" data-testid="pe-export-panel">
      <div className="text-label-xs text-outline uppercase">CapCut export · Episode {view.episodeNumber}: {view.machine}</div>
      {error && <div className="p-1.5 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}

      <input ref={input} type="file" accept="video/mp4,.mp4" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      <div
        data-testid="pe-export-drop"
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files?.[0]); }}
        className={`p-3 rounded border border-dashed text-center text-[11px] ${dragging ? "border-primary bg-primary/10" : "border-[#272a3b]"}`}
      >
        {view.awaiting || !view.file ? <div className="text-primary font-bold">{view.message ?? "Edit kit ready — drop your CapCut export here."}</div> : <div className="text-on-surface">Current file: <strong>{view.file}</strong></div>}
        <div className="text-outline mt-1">Drop the .mp4 here, or put it in <code>{view.episodeDir}\export</code></div>
        <div className="flex justify-center gap-2 mt-2">
          <button type="button" disabled={busy !== null} onClick={() => input.current?.click()} className="px-2 py-0.5 rounded border border-primary text-primary text-[10px] disabled:opacity-40">
            {busy === "upload" ? "UPLOADING…" : "CHOOSE FILE"}
          </button>
          <button type="button" disabled={busy !== null || !view.file} onClick={() => void run("check", json("check"))} className="px-2 py-0.5 rounded border border-outline text-[10px] disabled:opacity-40">
            {busy === "check" ? "CHECKING…" : "RE-CHECK FOLDER"}
          </button>
        </div>
      </div>

      {view.file && !compact && (
        <video controls preload="metadata" src={`/api/jobs/${jobId}/pe/export?file=1&v=${bust}`} className="w-full max-h-56 rounded border border-[#272a3b] bg-black" />
      )}

      {checks.length > 0 && (
        <div className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-0.5" data-testid="pe-export-checks">
          <div className="text-[10px] uppercase font-bold">
            Export check · {view.qc?.passed ? "no failures" : `${checks.filter((c) => c.status === "fail").length} failed`}
          </div>
          {checks.map((c) => (
            <div key={c.id} className="flex items-start justify-between gap-2 text-[11px]" data-testid={`pe-qc-${c.id}`}>
              <span className={COLOR[c.status]}>
                {c.status === "pass" ? "✓" : c.status === "fail" ? "✗" : c.status === "warn" ? "!" : "–"} {c.name}
                {c.details ? <span className="text-outline"> · {c.details}</span> : null}
              </span>
              <span className="text-right text-outline shrink-0">{c.actual} <span className="opacity-60">(want {c.expected})</span></span>
            </div>
          ))}
          {failedLoudness && (
            <button type="button" disabled={busy !== null} onClick={() => void run("fix", json("fix-loudness"))} className="mt-1 px-2 py-0.5 rounded border border-primary text-primary text-[10px] disabled:opacity-40" data-testid="pe-fix-loudness">
              {busy === "fix" ? "FIXING…" : "FIX LOUDNESS (writes final-fixed.mp4)"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

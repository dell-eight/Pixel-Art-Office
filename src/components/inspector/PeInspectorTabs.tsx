"use client";

import React, { useEffect, useState } from "react";
import type { PePartsSheet } from "@/shared/schemas";

/** Dan's PARTS tab: the verified parts sheet (also used by his output view). */
export function PePartsSheetView({ sheet }: { sheet: PePartsSheet }) {
  return (
    <div className="space-y-2" data-testid="pe-parts-sheet">
      <div className="p-2 bg-surface-container border border-[#272a3b] rounded">
        <div className="text-[10px] text-outline uppercase">Parts sheet · {sheet.machine}</div>
        <div className="text-[10px] text-on-surface-variant">{sheet.parts.length} parts verified against the real machine</div>
      </div>
      {sheet.parts.map((p) => (
        <div key={p.id} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-primary font-bold">{p.name} <span className="text-outline">({p.id})</span></span>
            <span className="text-secondary">{p.material}</span>
          </div>
          <div className="text-[11px] text-on-surface">{p.whereItSits}</div>
          {p.connectsTo.length > 0 && <div className="text-[10px] text-outline">connects to {p.connectsTo.join(", ")}</div>}
        </div>
      ))}
      {sheet.mustNotDraw.length > 0 && (
        <div className="p-2 bg-error-container/20 border border-error/40 rounded text-[10px]">
          <div className="text-error font-bold uppercase">Must never be drawn</div>
          {sheet.mustNotDraw.map((m) => <div key={m} className="text-on-surface">{m}</div>)}
        </div>
      )}
      {sheet.simplifications.length > 0 && <div className="text-[10px] text-outline">Simplifications: {sheet.simplifications.join(" · ")}</div>}
      {sheet.sources.length > 0 && <div className="text-[10px] text-outline break-all">Sources: {sheet.sources.join(" · ")}</div>}
    </div>
  );
}

/** Eve's EDIT KIT tab: the edit sheet and CapCut checklist, and where the files are. */
export function PeEditKitPanel({ jobId }: { jobId: string }) {
  const [kit, setKit] = useState<{ episodeDir: string; editSheetMd: string; checklistMd: string | null; files: string[] } | null>(null);
  useEffect(() => {
    fetch(`/api/jobs/${jobId}/pe/kit`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setKit)
      .catch(() => setKit(null));
  }, [jobId]);
  if (!kit) return <div className="text-label-xs text-outline">The edit kit appears after the voiceover is recorded.</div>;
  return (
    <div className="space-y-2" data-testid="pe-edit-kit">
      <div className="p-2 bg-surface-container border border-[#272a3b] rounded text-[10px]">
        <div className="text-outline uppercase">Episode folder</div>
        <div className="text-on-surface break-all">{kit.episodeDir}</div>
        <div className="text-outline mt-1">{kit.files.length} files: {kit.files.slice(0, 6).join(", ")}{kit.files.length > 6 ? ", …" : ""}</div>
      </div>
      <details open className="bg-surface-container-lowest border border-[#272a3b] rounded p-2">
        <summary className="text-[10px] uppercase text-primary font-bold cursor-pointer">edit-sheet.md</summary>
        <pre className="text-[10px] whitespace-pre-wrap break-words mt-1 max-h-72 overflow-auto">{kit.editSheetMd}</pre>
      </details>
      {kit.checklistMd && (
        <details className="bg-surface-container-lowest border border-[#272a3b] rounded p-2">
          <summary className="text-[10px] uppercase text-primary font-bold cursor-pointer">capcut-checklist.md</summary>
          <pre className="text-[10px] whitespace-pre-wrap break-words mt-1 max-h-72 overflow-auto">{kit.checklistMd}</pre>
        </details>
      )}
    </div>
  );
}

/** Kai's CLIPS tab: credits per clip (what Vidu's dashboard shows), attempts and fallbacks. */
export function PeClipCredits({ jobId }: { jobId: string }) {
  const [rows, setRows] = useState<{ index: number; kind: string; entry: { status: string; attempts: number; credits: number; resolution: string } | null }[] | null>(null);
  useEffect(() => {
    fetch(`/api/jobs/${jobId}/pe/clips`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setRows(d ? d.shots.filter((s: { kind: string }) => s.kind === "vidu") : null))
      .catch(() => setRows(null));
  }, [jobId]);
  if (!rows) return <div className="text-label-xs text-outline">Clip credits appear once the hero clips are generated.</div>;
  const total = rows.reduce((a, r) => a + (r.entry?.credits ?? 0), 0);
  return (
    <div className="space-y-2" data-testid="pe-clip-credits">
      <div className="text-[10px] text-outline uppercase">Vidu credits per clip · total {total}</div>
      <table className="w-full text-[10px]">
        <thead className="text-outline uppercase"><tr><th className="text-left p-1">Shot</th><th className="text-left p-1">Status</th><th className="text-left p-1">Tries</th><th className="text-left p-1">Res</th><th className="text-right p-1">Credits</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.index} className="border-t border-[#272a3b]">
              <td className="p-1 text-primary font-bold">{r.index}</td>
              <td className="p-1">{r.entry?.status ?? "—"}</td>
              <td className="p-1">{r.entry?.attempts ?? 0}</td>
              <td className="p-1">{r.entry?.resolution ?? "—"}</td>
              <td className="p-1 text-right">{r.entry?.credits ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

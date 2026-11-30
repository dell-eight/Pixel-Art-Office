"use client";

import React, { useCallback, useEffect, useState } from "react";

interface ClipEntry {
  shot: number;
  status: "ok" | "fallback-hardcut" | "reverse";
  clipPath?: string;
  attempts: number;
  prompts: string[];
  reviews: { passed: boolean; issues: string[]; vision: string }[];
  credits: number;
  resolution: string;
  editNote?: string;
}

interface ClipsView {
  machine: string;
  episodeNumber: number;
  quote: { clips: number; credits720p: number; usd720p: number };
  shots: { index: number; kind: string; orangePart: string; entry: ClipEntry | null }[];
}

/** CLIP_REVIEW gate: each hero clip with its frame strip, the automated review result, retry/fallback status and a reroll. */
export function PeClipReview({ jobId }: { jobId: string }) {
  const [view, setView] = useState<ClipsView | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bust, setBust] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/clips`, { cache: "no-store" });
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

  const reroll = async (shot: number) => {
    setBusy(shot);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/clips`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reroll", shot }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Reroll failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  if (!view) return null;
  const hero = view.shots.filter((s) => s.kind === "vidu");
  const fallbacks = hero.filter((s) => s.entry?.status === "fallback-hardcut").length;
  const credits = view.shots.reduce((a, s) => a + (s.entry?.credits ?? 0), 0);

  return (
    <div className="space-y-2" data-testid="pe-clip-review">
      <div className="flex flex-wrap items-center justify-between gap-1 text-label-xs">
        <span className="text-outline uppercase">Clips · Episode {view.episodeNumber}: {view.machine}</span>
        <span className="text-on-surface-variant">{hero.length} hero clips · {credits} credits spent · {fallbacks} hard-cut fallback(s)</span>
      </div>
      {error && <div className="p-1.5 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}
      <div className="max-h-96 overflow-y-auto space-y-2">
        {view.shots
          .filter((s) => s.kind === "vidu" || s.kind === "reverse")
          .map((s) => {
            const e = s.entry;
            const last = e?.reviews[e.reviews.length - 1];
            return (
              <div key={s.index} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1" data-testid={`pe-clip-${s.index}`}>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-primary font-bold">SHOT {s.index} · {s.kind} · moves: {s.orangePart}</span>
                  <span className={e?.status === "ok" ? "text-secondary" : "text-tertiary"}>
                    {!e ? "not generated" : e.status === "ok" ? `OK · ${e.attempts} attempt(s)` : e.status === "reverse" ? "reverse in CapCut" : "HARD-CUT FALLBACK"}
                  </span>
                </div>
                {e?.clipPath && (
                  <div className="flex gap-2 items-start">
                    <video controls preload="metadata" src={`/api/jobs/${jobId}/pe/clips?clip=${s.index}&v=${bust}`} className="w-24 aspect-[9/16] rounded border border-[#272a3b] bg-black" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/jobs/${jobId}/pe/clips?strip=${s.index}&v=${bust}`} alt={`frames of shot ${s.index}`} className="h-24 rounded border border-[#272a3b]" />
                  </div>
                )}
                {e?.editNote && <div className="text-[11px] text-tertiary">Edit sheet: {e.editNote}</div>}
                {e?.reviews.map((r, i) => (
                  <div key={i} className={`text-[10px] ${r.passed ? "text-secondary" : "text-error"}`}>
                    Attempt {i + 1}: {r.passed ? "review passed" : r.issues.join("; ")} <span className="text-outline">(vision {r.vision})</span>
                  </div>
                ))}
                {last && !last.passed && e?.status === "ok" && <div className="text-[10px] text-error">Last review failed</div>}
                {s.kind === "vidu" && (
                  <button type="button" disabled={busy !== null} onClick={() => void reroll(s.index)} className="px-2 py-0.5 rounded border border-primary text-primary text-[10px] disabled:opacity-40">
                    {busy === s.index ? "…" : `REROLL CLIP (~${view.quote.credits720p / Math.max(1, view.quote.clips)} credits)`}
                  </button>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}

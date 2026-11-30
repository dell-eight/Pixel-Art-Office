"use client";

import React, { useCallback, useEffect, useState } from "react";

interface VoiceView {
  voiceId: string;
  durationSec: number;
  characters: number;
  words: { word: string; start: number; end: number }[];
  shotTimings: { shot: number; startSec: number; endSec: number; plannedSeconds: number; driftSec: number; firstWord: number; lastWord: number }[];
  respellings: Record<string, string>;
}

/**
 * Pocket Engineer voiceover: the one take, its per-shot timings, and the per-word "sounds wrong" respelling that
 * regenerates the WHOLE take (one pass is the rule). Renders nothing for other modes.
 */
export function PeVoicePanel({ jobId }: { jobId: string }) {
  const [view, setView] = useState<VoiceView | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [respelling, setRespelling] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bust, setBust] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/voice`, { cache: "no-store" });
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

  const submit = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/pe/voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "respell", word: selected.replace(/[^A-Za-z0-9'-]/g, ""), respelling }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Respelling failed");
      setSelected(null);
      setRespelling("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!view) return null;
  const shotOf = (i: number) => view.shotTimings.find((t) => i >= t.firstWord && i <= t.lastWord)?.shot;

  return (
    <div className="space-y-2" data-testid="pe-voice-panel">
      <div className="p-2 bg-surface-container border border-[#272a3b] rounded text-[10px]">
        <div className="text-outline uppercase">One take · voice {view.voiceId}</div>
        <div className="text-on-surface">{view.durationSec.toFixed(1)} s · {view.characters} characters</div>
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <audio controls preload="metadata" src={`/api/jobs/${jobId}/pe/voice?audio=1&v=${bust}`} className="w-full h-8 mt-1" />
      </div>
      {error && <div className="p-1.5 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}

      <div className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded">
        <div className="text-[10px] text-outline uppercase mb-1">Click a word that sounds wrong</div>
        <div className="flex flex-wrap gap-x-1 gap-y-0.5 text-[11px]">
          {view.words.map((w, i) => (
            <button
              type="button"
              key={i}
              onClick={() => { setSelected(w.word); setRespelling(""); }}
              title={`shot ${shotOf(i) ?? "?"} · ${w.start.toFixed(2)}s`}
              className={`px-0.5 rounded hover:bg-primary/20 ${selected === w.word ? "bg-primary/30 text-primary" : ""}`}
            >
              {w.word}
            </button>
          ))}
        </div>
        {selected && (
          <div className="mt-2 flex items-center gap-1" data-testid="pe-respell-form">
            <span className="text-[10px]">&ldquo;{selected}&rdquo; sounds like</span>
            <input value={respelling} onChange={(e) => setRespelling(e.target.value)} placeholder="bye-metallic" className="flex-1 bg-surface-container border border-[#272a3b] rounded px-1 py-0.5 text-[11px]" />
            <button type="button" disabled={busy || !respelling.trim()} onClick={() => void submit()} className="px-2 py-0.5 rounded border border-primary text-primary text-[10px] disabled:opacity-40">
              {busy ? "RE-RECORDING…" : "RESPELL & RE-RECORD"}
            </button>
          </div>
        )}
        {Object.keys(view.respellings).length > 0 && (
          <div className="mt-2 text-[10px] text-outline">Respellings: {Object.entries(view.respellings).map(([k, v]) => `${k} → ${v}`).join(" · ")}</div>
        )}
      </div>

      <div className="max-h-48 overflow-auto border border-[#272a3b] rounded">
        <table className="w-full text-[10px]">
          <thead className="bg-surface-container text-outline uppercase">
            <tr><th className="p-1 text-left">Shot</th><th className="p-1 text-left">In</th><th className="p-1 text-left">Out</th><th className="p-1 text-left">Plan</th><th className="p-1 text-left">Drift</th></tr>
          </thead>
          <tbody>
            {view.shotTimings.map((t) => (
              <tr key={t.shot} className="border-t border-[#272a3b]">
                <td className="p-1 text-primary font-bold">{t.shot}</td>
                <td className="p-1">{t.startSec.toFixed(2)}</td>
                <td className="p-1">{t.endSec.toFixed(2)}</td>
                <td className="p-1">{t.plannedSeconds}</td>
                <td className={`p-1 ${Math.abs(t.driftSec) > 2 ? "text-error" : ""}`}>{t.driftSec > 0 ? "+" : ""}{t.driftSec.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

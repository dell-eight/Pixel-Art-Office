"use client";

import React, { useEffect, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";

interface Candidate {
  machine: string;
  oneIdea: string;
  thingToFollow: string;
  hook: string;
}

const SIZE = 7;

/** "New week": Pip proposes 10 machines (60-day rule, none twice), you pick 7, episode numbers are assigned in order. */
export function NewWeekModal({ isOpen, onClose, onCreated }: { isOpen: boolean; onClose: () => void; onCreated?: () => void }) {
  const [batchId, setBatchId] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [picks, setPicks] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<{ totalPhp: number; clipCredits: number; projected: number; cap: number; hardStop: boolean } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    fetch("/api/budget/estimate?mode=pocket-engineer&episodes=7")
      .then((r) => r.json())
      .then((d) => d.pe && setEstimate({ totalPhp: d.pe.batch.totalPhp, clipCredits: d.pe.batch.clipCredits, projected: d.pe.projectedMonthSpendPhp, cap: d.budgetCapPhp, hardStop: d.pe.isHardStopAt100 }))
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const call = async (body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/pe/batches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const propose = async () => {
    const data = await call({ action: "propose" });
    if (data) {
      setBatchId(data.batch.id);
      setCandidates(data.batch.candidates);
      setPicks([]);
    }
  };
  const create = async () => {
    const data = await call({ action: "create", batchId, picks });
    if (data) {
      onCreated?.();
      onClose();
      setBatchId(null);
      setCandidates([]);
      setPicks([]);
    }
  };
  const toggle = (i: number) => setPicks((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length < SIZE ? [...p, i] : p));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-xl bg-surface-container-low border border-[#272a3b] rounded shadow-2xl max-h-[90vh] flex flex-col overflow-hidden" data-testid="new-week-modal">
        <div className="flex items-center justify-between px-4 py-2.5 bg-surface-container border-b border-[#272a3b]">
          <span className="font-headline font-bold text-headline-sm uppercase text-on-surface">New week · pick {SIZE} of 10</span>
          <button type="button" onClick={onClose} className="text-on-surface-variant hover:text-on-surface">
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto font-mono text-label-sm">
          {error && <div className="p-2 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}
          {candidates.length === 0 ? (
            <div className="space-y-2">
              <p className="text-on-surface-variant text-[11px]">Pip proposes 10 everyday machines, none used in the last 60 days and none twice. Pick seven; they become next week&apos;s episodes in the order you pick.</p>
              <MechanicalButton type="button" variant="primary" size="md" icon="lightbulb" disabled={busy} onClick={() => void propose()}>
                {busy ? "PIP IS THINKING…" : "PROPOSE 10 MACHINES"}
              </MechanicalButton>
            </div>
          ) : (
            <div className="space-y-1.5">
              {candidates.map((c, i) => {
                const order = picks.indexOf(i);
                return (
                  <button
                    type="button"
                    key={c.machine}
                    onClick={() => toggle(i)}
                    className={`w-full text-left p-2 rounded border ${order >= 0 ? "border-primary bg-primary-container/20" : "border-[#272a3b] bg-surface-container-high"}`}
                    data-testid={`new-week-candidate-${i}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-on-surface">{c.machine}</span>
                      <span className="text-[10px] text-primary">{order >= 0 ? `EPISODE +${order + 1}` : c.thingToFollow}</span>
                    </div>
                    <div className="text-[10px] text-outline">{c.hook} {c.oneIdea}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-[#272a3b]">
          <span className="text-label-xs text-on-surface-variant" data-testid="new-week-estimate">
            {candidates.length ? `${picks.length} / ${SIZE} picked` : ""}
            {estimate ? ` · week ≈ ₱${estimate.totalPhp.toLocaleString()} (${estimate.clipCredits} Vidu credits); month would reach ₱${estimate.projected.toLocaleString()} of ₱${estimate.cap.toLocaleString()}${estimate.hardStop ? " - OVER THE CAP" : ""}` : ""}
          </span>
          <div className="flex gap-2">
            <MechanicalButton type="button" variant="ghost" size="md" onClick={onClose}>CANCEL</MechanicalButton>
            <MechanicalButton type="button" variant="primary" size="md" icon="play_arrow" disabled={busy || picks.length !== SIZE} onClick={() => void create()}>
              CREATE WEEK
            </MechanicalButton>
          </div>
        </div>
      </div>
    </div>
  );
}

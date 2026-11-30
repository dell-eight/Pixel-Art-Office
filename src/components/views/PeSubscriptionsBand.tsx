"use client";

import React, { useCallback, useEffect, useState } from "react";

interface Line {
  id: string;
  name: string;
  php: number;
  enabled: boolean;
  note?: string;
}

interface BudgetPe {
  subscriptions?: { lines: Line[]; totalPhp: number; bookedPhp: number; episodeSpendPhp: number };
  viduCreditsMtd?: number;
  budgetCapPhp?: number;
  mtdPhp?: number;
}

/**
 * Pocket Engineer budget band: the fixed monthly subscription lines (booked on the 1st, Manila time) are shown apart from
 * per-episode spend, so per-episode cost stays readable, plus this month's Vidu credits (what Vidu's dashboard shows).
 */
export function PeSubscriptionsBand() {
  const [data, setData] = useState<BudgetPe | null>(null);
  const [draft, setDraft] = useState<Line[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/budget", { cache: "no-store" });
      if (!res.ok) return;
      const d: BudgetPe = await res.json();
      setData(d);
      setDraft(d.subscriptions?.lines ?? []);
    } catch {
      // keep the last view
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/budget/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines: draft }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Save failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const subs = data?.subscriptions;
  if (!subs) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(subs.lines);

  return (
    <div className="p-3 bg-surface-container-low border border-[#272a3b] rounded space-y-2 font-mono" data-testid="pe-subscriptions-band">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-headline font-bold text-label-md uppercase text-on-surface">Subscriptions (fixed monthly)</span>
        <span className="text-label-xs text-on-surface-variant">
          booked ₱{subs.bookedPhp.toLocaleString()} · episode spend ₱{subs.episodeSpendPhp.toLocaleString()} · Vidu credits this month {data?.viduCreditsMtd ?? 0}
        </span>
      </div>
      {error && <div className="p-1.5 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}
      <div className="grid gap-2 sm:grid-cols-3">
        {draft.map((l, i) => (
          <div key={l.id} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1" data-testid={`pe-sub-${l.id}`}>
            <label className="flex items-center justify-between text-label-xs font-bold text-on-surface">
              {l.name}
              <input type="checkbox" checked={l.enabled} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} />
            </label>
            <div className="flex items-center gap-1 text-label-xs">
              <span>₱</span>
              <input
                type="number"
                min={0}
                value={l.php}
                onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, php: Number(e.target.value) } : x)))}
                className="w-24 bg-surface-container border border-[#272a3b] rounded px-1 py-0.5"
              />
              <span className="text-outline">/ month</span>
            </div>
            {l.note && <div className="text-[10px] text-outline">{l.note}</div>}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between text-label-xs">
        <span className="text-on-surface-variant">Cap ₱{(data?.budgetCapPhp ?? 5000).toLocaleString()} includes these lines.</span>
        <button type="button" disabled={!dirty || saving} onClick={() => void save()} className="px-2 py-0.5 rounded border border-primary text-primary text-[10px] font-bold disabled:opacity-40">
          {saving ? "SAVING…" : "SAVE LINES"}
        </button>
      </div>
    </div>
  );
}

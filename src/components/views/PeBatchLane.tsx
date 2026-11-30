"use client";

import React, { useCallback, useEffect, useState } from "react";

interface Step {
  id: string;
  label: string;
  day: string;
  approves: string | null;
}
interface Episode {
  episodeNumber: number;
  machine: string;
  jobId: string;
  state: string;
  error: string | null;
  column: string;
}
interface BatchEstimate {
  perEpisodePhp: number;
  totalPhp: number;
  clipCredits: number;
  clipsStepPhp: number;
  projectedMonthSpendPhp: number;
  budgetCapPhp: number;
  hardStop: boolean;
  warn80: boolean;
}
interface Batch {
  id: string;
  weekOf: string;
  status: string;
  activeStep?: string;
  episodes: Episode[];
  ready: Record<string, number>;
}

/**
 * Weekly batch swimlane: one card per episode, one column per step of the playbook week. Every step is a button
 * (not a timer): it starts or resumes all the jobs that are ready for it, with the step's concurrency.
 * Renders nothing until a batch exists.
 */
export function PeBatchLane({ onOpenJob }: { onOpenJob?: (jobId: string) => void }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [est, setEst] = useState<BatchEstimate | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/pe/batches", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setSteps(data.steps ?? []);
      setBatches((data.batches ?? []).filter((b: Batch) => b.episodes.length > 0));
      const er = await fetch("/api/budget/estimate?mode=pocket-engineer&episodes=7", { cache: "no-store" });
      if (er.ok) {
        const e = await er.json();
        if (e.pe) setEst({ perEpisodePhp: e.pe.batch.perEpisode.totalPhp, totalPhp: e.pe.batch.totalPhp, clipCredits: e.pe.batch.clipCredits, clipsStepPhp: e.pe.batch.clipsStepPhp, projectedMonthSpendPhp: e.pe.projectedMonthSpendPhp, budgetCapPhp: e.budgetCapPhp, hardStop: e.pe.isHardStopAt100, warn80: e.pe.isWarningAt80 });
      }
    } catch {
      // keep the last view
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  const run = async (batchId: string, step: string) => {
    setError(null);
    const res = await fetch(`/api/pe/batches/${batchId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run-step", step }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error || "Could not start the step");
    await load();
  };

  if (batches.length === 0) return null;
  const batch = batches[0];

  return (
    <div className="p-3 bg-surface-container-low border border-primary/40 rounded space-y-2 shrink-0" data-testid="pe-batch-lane">
      <div className="flex items-center justify-between">
        <span className="font-headline font-bold text-label-md uppercase text-on-surface">
          Pocket Engineer week of {batch.weekOf} · {batch.episodes.length} episodes
        </span>
        <span className="text-label-xs text-on-surface-variant">{batch.activeStep ? `running: ${batch.activeStep}…` : batch.status}</span>
      </div>
      {error && <div className="p-1.5 bg-error-container/30 border border-error rounded text-label-xs text-error">{error}</div>}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length + 1}, minmax(0, 1fr))` }}>
        {steps.map((s) => {
          const n = batch.ready[s.id] ?? 0;
          return (
            <div key={s.id} className="space-y-1.5" data-testid={`pe-batch-col-${s.id}`}>
              <div className="p-1.5 bg-surface-container border border-[#272a3b] rounded">
                <div className="text-[10px] text-outline uppercase">{s.day}</div>
                <div className="text-label-xs font-bold text-on-surface">{s.label}</div>
                <button
                  type="button"
                  disabled={n === 0 || Boolean(batch.activeStep)}
                  onClick={() => void run(batch.id, s.id)}
                  className="mt-1 w-full px-1 py-0.5 rounded border border-primary text-primary text-[10px] font-bold disabled:opacity-40"
                  data-testid={`pe-batch-run-${s.id}`}
                >
                  {s.approves ? `APPROVE & RUN (${n})` : `START (${n})`}
                </button>
                {est && s.id === "plans" && (
                  <div className={`mt-1 text-[10px] ${est.hardStop ? "text-error" : est.warn80 ? "text-tertiary" : "text-outline"}`} data-testid="pe-batch-estimate">
                    ~₱{est.totalPhp.toLocaleString()} for the week (₱{est.perEpisodePhp.toLocaleString()} each){est.hardStop ? " · over the monthly cap" : ""}
                  </div>
                )}
                {est && s.id === "clips" && (
                  <div className="mt-1 text-[10px] text-outline" data-testid="pe-batch-clips-estimate">
                    ~{est.clipCredits} Vidu credits (₱{est.clipsStepPhp.toLocaleString()})
                  </div>
                )}
              </div>
              {batch.episodes
                .filter((e) => e.column === s.id)
                .map((e) => (
                  <button
                    type="button"
                    key={e.jobId}
                    onClick={() => onOpenJob?.(e.jobId)}
                    className="w-full text-left p-1.5 bg-surface-container-lowest border border-[#272a3b] rounded hover:border-primary"
                  >
                    <div className="text-[11px] font-bold text-on-surface truncate">Ep {e.episodeNumber} · {e.machine}</div>
                    <div className="text-[10px] text-outline">{e.state}</div>
                  </button>
                ))}
            </div>
          );
        })}
        <div className="space-y-1.5">
          <div className="p-1.5 bg-surface-container border border-error/40 rounded">
            <div className="text-[10px] text-error uppercase">Needs a look</div>
          </div>
          {batch.episodes
            .filter((e) => e.column === "problem")
            .map((e) => (
              <div key={e.jobId} className="p-1.5 bg-error-container/20 border border-error rounded text-[10px]">
                <div className="font-bold truncate">Ep {e.episodeNumber} · {e.machine}</div>
                <div>{e.state}{e.error ? `: ${e.error.slice(0, 60)}` : ""}</div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

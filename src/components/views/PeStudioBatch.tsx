"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import type { ToastItem } from "@/components/ui/ToastContainer";
import { RUN_STAGE_INFO, type QueueState, type RunStageId, type ScoutCandidate, type StudioSpend, type WeekState } from "@/shared/peStudio";

type Toast = (type: ToastItem["type"], title: string, message: string) => void;

interface Plan {
  films: { name: string; title: string; nextStage: RunStageId; voiceChars: number; roughUsd: number }[];
  skipped: { name: string; why: string }[];
  elevenLabsChars: number;
  roughOpenAiUsd: number;
}
interface QueueInfo {
  queue: QueueState | null;
  plan: Plan;
  spend: StudioSpend & { openaiPhp: number };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  return (await res.json()) as T;
}
async function postJson(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.ok !== false, status: res.status, data };
}

/** The studio's month: OpenAI and ElevenLabs spend, the queue, and the button to run every approved film. */
export function BatchBar({ onToast, onChanged }: { onToast: Toast; onChanged: () => void }) {
  const [info, setInfo] = useState<QueueInfo | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await getJson<{ ok: boolean } & QueueInfo>("/api/pe-studio/queue");
      if (d.ok) setInfo(d);
    } catch {
      /* keep the last numbers */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const running = !!info?.queue && !info.queue.finishedAt;
  useEffect(() => {
    if (!running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        onChanged();
        void load();
      }
      return;
    }
    wasRunning.current = true;
    const t = setInterval(() => {
      void load();
      onChanged();
    }, 4000);
    return () => clearInterval(t);
  }, [running, load, onChanged]);

  const start = async () => {
    setBusy(true);
    try {
      const r = await postJson("/api/pe-studio/queue", { action: "start", confirmed: true });
      if (!r.ok) onToast("error", "Queue", String(r.data.error ?? `Failed (HTTP ${r.status})`));
      else {
        setConfirm(false);
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const spend = info?.spend;
  const q = info?.queue;
  const done = q?.films.filter((f) => f.status === "done").length ?? 0;

  return (
    <div className="px-3 py-2 border-b border-[#272a3b] space-y-1.5" data-testid="pe-studio-batch">
      {spend && (
        <div className="font-mono text-label-xs text-on-surface-variant" data-testid="pe-studio-spend" title="OpenAI from the budget ledger (all desks in the app); ElevenLabs from the voice logs of the films">
          {spend.month}: OpenAI ${spend.openaiUsd.toFixed(2)} (₱{Math.round(spend.openaiPhp)}, {spend.openaiCalls} calls) · ElevenLabs {spend.elevenLabsChars.toLocaleString()} chars
        </div>
      )}
      {q && (
        <div className="font-mono text-label-xs text-on-surface-variant" data-testid="pe-studio-queue-state">
          Queue: {done}/{q.films.length} done{running ? " (running)" : q.cancelled ? " (cancelled)" : ""}
          {q.films
            .filter((f) => f.status === "failed")
            .map((f) => (
              <div key={f.name} className="text-error break-words">
                {f.name}: {f.error}
              </div>
            ))}
        </div>
      )}
      <div className="flex gap-2">
        {running ? (
          <MechanicalButton size="sm" variant="danger" onClick={() => void postJson("/api/pe-studio/queue", { action: "cancel" }).then(load)}>
            STOP QUEUE
          </MechanicalButton>
        ) : (
          <MechanicalButton size="sm" variant="secondary" disabled={!info || info.plan.films.length === 0} onClick={() => setConfirm(true)} data-testid="queue-open">
            RUN APPROVED ({info?.plan.films.length ?? 0})
          </MechanicalButton>
        )}
      </div>

      {confirm && info && (
        <div role="dialog" aria-modal="true" aria-labelledby="queue-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[#11131e] border-2 border-[#272a3b] rounded-lg shadow-2xl p-5 space-y-3 font-mono">
            <h2 id="queue-title" className="font-headline font-bold text-headline-sm text-on-surface uppercase">
              Run the approved films?
            </h2>
            <ul className="text-label-sm text-on-surface-variant space-y-0.5" data-testid="queue-films">
              {info.plan.films.map((f) => (
                <li key={f.name}>
                  {f.title}: from {RUN_STAGE_INFO[f.nextStage].label}
                </li>
              ))}
            </ul>
            {info.plan.skipped.length > 0 && (
              <ul className="text-label-xs text-outline space-y-0.5">
                {info.plan.skipped.map((s) => (
                  <li key={s.name}>
                    Skipped {s.name}: {s.why}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-label-sm text-on-surface-variant">
              One film at a time, as far as each can go: voice (ElevenLabs, about {info.plan.elevenLabsChars.toLocaleString()} characters), the Animator (OpenAI), sound,
              render, checks and the thumbnail (OpenAI). The OpenAI part is roughly ${info.plan.roughOpenAiUsd.toFixed(2)} in total; the real cost is counted per call. Each film stops
              at Gate 2 for you to watch it.
            </p>
            <div className="flex justify-end gap-2">
              <MechanicalButton size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(false)}>
                CANCEL
              </MechanicalButton>
              <MechanicalButton size="sm" disabled={busy} onClick={() => void start()} data-testid="queue-start">
                {busy ? "STARTING..." : "SPEND CREDITS AND RUN"}
              </MechanicalButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Topic ideas from the Scout, scored with the playbook. Clicking one hands the topic to the caller. */
export function SuggestTopics({ count, onPick, onToast }: { count: number; onPick: (c: ScoutCandidate) => void; onToast: Toast }) {
  const [items, setItems] = useState<ScoutCandidate[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const ask = async () => {
    setBusy(true);
    try {
      const r = await postJson("/api/pe-studio/week", { action: "propose", count });
      if (!r.ok) {
        onToast("error", "Scout", String(r.data.error ?? `Failed (HTTP ${r.status})`));
        return;
      }
      setItems(r.data.candidates as ScoutCandidate[]);
      const c = r.data.checked as { folders: number; playbookList: number; sheet: number | null };
      setNote(`Checked against ${c.folders} film folders and ${c.playbookList} topics in the playbook; ${c.sheet === null ? "the content sheet could not be read (see docs/apps-script-rows-action.md)" : `${c.sheet} rows of the content sheet`}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1.5" data-testid="suggest-topics">
      <MechanicalButton size="sm" variant="secondary" disabled={busy} onClick={() => void ask()} data-testid="suggest-ask">
        {busy ? "THE SCOUT IS THINKING..." : items ? "ASK AGAIN" : "SUGGEST TOPICS"}
      </MechanicalButton>
      {items && (
        <ul className="space-y-1 max-h-48 overflow-y-auto">
          {items.length === 0 && <li className="text-label-xs text-on-surface-variant">No new topic scored 7 of 10 or more.</li>}
          {items.map((c) => (
            <li key={c.topic}>
              <button onClick={() => onPick(c)} className="w-full text-left bg-[#06080c] border border-[#272a3b] hover:border-primary rounded px-2 py-1" data-testid="suggest-item">
                <span className="text-on-surface text-label-sm">{c.topic}</span>
                <span className="text-primary text-label-xs"> {c.score}/10 · {c.slot} · {c.pillar}</span>
                <div className="text-label-xs text-on-surface-variant">{c.hook}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <div className="text-label-xs text-outline">{note}</div>}
    </div>
  );
}

/** The weekly batch: the Scout proposes ten, you tick the ones you want, and the Writer makes them one after another. */
export function NewWeekModal({ open, writerReady, onClose, onChanged, onToast }: { open: boolean; writerReady: boolean; onClose: () => void; onChanged: () => void; onToast: Toast }) {
  const [cands, setCands] = useState<ScoutCandidate[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [week, setWeek] = useState<WeekState | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    void getJson<{ week: WeekState | null }>("/api/pe-studio/week").then((d) => setWeek(d.week));
  }, [open]);

  const writing = !!week && !week.finishedAt;
  useEffect(() => {
    if (!open || !writing) return;
    const t = setInterval(async () => {
      const d = await getJson<{ week: WeekState | null }>("/api/pe-studio/week");
      setWeek(d.week);
      onChanged();
    }, 3000);
    return () => clearInterval(t);
  }, [open, writing, onChanged]);

  const propose = async () => {
    setBusy(true);
    try {
      const r = await postJson("/api/pe-studio/week", { action: "propose", count: 10 });
      if (!r.ok) return onToast("error", "Scout", String(r.data.error ?? `Failed (HTTP ${r.status})`));
      const list = r.data.candidates as ScoutCandidate[];
      setCands(list);
      setPicked(new Set(list.slice(0, 7).map((c) => c.topic)));
      const c = r.data.checked as { folders: number; playbookList: number; sheet: number | null };
      setNote(`Checked against ${c.folders} film folders and ${c.playbookList} playbook topics; ${c.sheet === null ? "the content sheet could not be read" : `${c.sheet} sheet rows`}. About $${Number(r.data.costUsd).toFixed(3)} of OpenAI.`);
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    try {
      const r = await postJson("/api/pe-studio/week", { action: "start", topics: [...picked] });
      if (!r.ok) return onToast("error", "Week", String(r.data.error ?? `Failed (HTTP ${r.status})`));
      setWeek(r.data.week as WeekState);
      setCands(null);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="week-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[#11131e] border-2 border-[#272a3b] rounded-lg shadow-2xl p-5 space-y-3 font-mono">
        <h2 id="week-title" className="font-headline font-bold text-headline-sm text-on-surface uppercase">
          New week
        </h2>
        {week && (
          <div className="space-y-1" data-testid="week-progress">
            <div className="text-label-xs text-outline uppercase">{writing ? "The Writer is working through the list" : "Last week batch"}</div>
            <ul className="text-label-sm space-y-0.5">
              {week.items.map((i) => (
                <li key={i.topic} className={i.status === "failed" ? "text-error" : i.status === "done" ? "text-secondary" : "text-on-surface-variant"}>
                  {i.status === "done" ? "✓" : i.status === "failed" ? "✗" : i.status === "writing" ? "…" : "·"} {i.topic}
                  {i.error ? `: ${i.error}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {!writing && !cands && (
          <>
            <p className="text-label-sm text-on-surface-variant">
              The Scout proposes ten scored topics; you choose which ones to make. The Writer then writes them one after another and each film waits at Gate 1.
            </p>
            {!writerReady && <p className="text-label-sm text-error">OPENAI_API_KEY is not set in .env.</p>}
            <MechanicalButton size="sm" disabled={busy || !writerReady} onClick={() => void propose()} data-testid="week-propose">
              {busy ? "THE SCOUT IS THINKING..." : "PROPOSE TEN TOPICS"}
            </MechanicalButton>
          </>
        )}
        {cands && (
          <>
            <ul className="space-y-1" data-testid="week-candidates">
              {cands.length === 0 && <li className="text-label-sm text-on-surface-variant">No new topic scored 7 of 10 or more.</li>}
              {cands.map((c) => (
                <li key={c.topic}>
                  <label className="flex gap-2 items-start bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={picked.has(c.topic)}
                      onChange={(e) =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (e.target.checked) n.add(c.topic);
                          else n.delete(c.topic);
                          return n;
                        })
                      }
                    />
                    <span>
                      <span className="text-on-surface text-label-sm">{c.topic}</span>
                      <span className="text-primary text-label-xs"> {c.score}/10 · {c.slot} · {c.pillar}</span>
                      <span className="block text-label-xs text-on-surface-variant">{c.hook}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {note && <div className="text-label-xs text-outline">{note}</div>}
            <MechanicalButton size="sm" disabled={busy || picked.size === 0} onClick={() => void start()} data-testid="week-start">
              {busy ? "STARTING..." : `WRITE ${picked.size} FILM${picked.size === 1 ? "" : "S"}`}
            </MechanicalButton>
          </>
        )}
        <div className="flex justify-end">
          <MechanicalButton size="sm" variant="ghost" onClick={onClose}>
            CLOSE
          </MechanicalButton>
        </div>
      </div>
    </div>
  );
}

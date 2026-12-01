"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import type { ToastItem } from "@/components/ui/ToastContainer";
import type { FilmSummary, GateState } from "@/shared/peStudio";
import { SuggestTopics } from "./PeStudioBatch";

type Toast = (type: ToastItem["type"], title: string, message: string) => void;

const api = (name: string, tail: string) => `/api/pe-studio/films/${encodeURIComponent(name)}/${tail}`;

async function post(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.ok !== false, status: res.status, data };
}

const GATE_STYLE: Record<GateState["status"], string> = {
  waiting: "text-primary",
  approved: "text-secondary",
  changes: "text-primary",
  rejected: "text-error",
};

export function GateChip({ label, gate }: { label: string; gate: GateState | null }) {
  if (!gate) return null;
  return (
    <span className={`font-mono text-label-xs ${GATE_STYLE[gate.status]}`} data-testid={`gate-chip-${label.replace(/\s/g, "").toLowerCase()}`}>
      {label}: {gate.status.toUpperCase()}
    </span>
  );
}

/** New film: a topic goes to the Writer (OpenAI), which makes the folder and puts Gate 1 on waiting. */
export function NewFilmModal({
  open,
  writerReady,
  onClose,
  onCreated,
  onToast,
}: {
  open: boolean;
  writerReady: boolean;
  onClose: () => void;
  onCreated: (name: string) => void;
  onToast: Toast;
}) {
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [dup, setDup] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const create = useCallback(
    async (force: boolean) => {
      setBusy(true);
      setError(null);
      try {
        const r = await post("/api/pe-studio/films", { action: "create", topic, force });
        if (r.ok) {
          const cost = typeof r.data.costUsd === "number" ? ` (about $${(r.data.costUsd as number).toFixed(3)} of OpenAI)` : "";
          onToast("success", "Script ready", `The Writer finished${cost}. Review it at Gate 1.`);
          setTopic("");
          setDup(null);
          onCreated(String(r.data.name));
          onClose();
        } else if (r.status === 409 && r.data.duplicate) {
          setDup(String(r.data.error));
        } else {
          setError(String(r.data.error ?? `Failed (HTTP ${r.status})`));
        }
      } catch {
        setError("The request failed.");
      } finally {
        setBusy(false);
      }
    },
    [topic, onClose, onCreated, onToast],
  );

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="new-film-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-md bg-[#11131e] border-2 border-[#272a3b] rounded-lg shadow-2xl p-5 space-y-3 font-mono">
        <h2 id="new-film-title" className="font-headline font-bold text-headline-sm text-on-surface uppercase">
          New film
        </h2>
        <p className="text-label-sm text-on-surface-variant">
          Name a machine or a question. The Writer (OpenAI) makes the treatment, the script and the caption; nothing is spoken or rendered until you approve the
          script at Gate 1.
        </p>
        {!writerReady && <p className="text-label-sm text-error">OPENAI_API_KEY is not set in .env, so the Writer cannot run.</p>}
        <input
          autoFocus
          value={topic}
          onChange={(e) => {
            setTopic(e.target.value);
            setDup(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && topic.trim().length >= 3 && !busy) void create(false);
          }}
          disabled={busy}
          maxLength={160}
          placeholder="e.g. How a toaster pops up"
          aria-label="Topic"
          data-testid="new-film-topic"
          className="w-full bg-[#06080c] border border-[#272a3b] rounded px-3 py-2 text-label-md text-on-surface"
        />
        <SuggestTopics
          count={5}
          onToast={onToast}
          onPick={(c) => {
            setTopic(c.topic);
            setDup(null);
          }}
        />
        {dup && (
          <div className="text-label-sm text-primary" data-testid="new-film-duplicate">
            {dup}
            <div className="mt-2">
              <MechanicalButton size="sm" variant="secondary" disabled={busy} onClick={() => void create(true)}>
                MAKE IT ANYWAY
              </MechanicalButton>
            </div>
          </div>
        )}
        {error && <div className="text-label-sm text-error break-words">{error}</div>}
        <div className="text-label-xs text-outline">
          The check for repeats only looks at the films already in the output folder, not at the content sheet.
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <MechanicalButton size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            CANCEL
          </MechanicalButton>
          <MechanicalButton size="sm" disabled={busy || topic.trim().length < 3 || !writerReady} onClick={() => void create(false)} data-testid="new-film-create">
            {busy ? "WRITING..." : "WRITE IT"}
          </MechanicalButton>
        </div>
        {busy && <div className="text-label-xs text-on-surface-variant">The Writer can take up to a minute.</div>}
      </div>
    </div>
  );
}

interface ScriptData {
  script: { hook: { line1: string; line2: string }; keywords: string[]; labels: Record<string, string>; lines: string[] } | null;
  treatment: string;
  post: { caption: string; hashtags: string; slot?: string; pillar?: string; hook_type?: string; one_idea?: string; aha?: string } | null;
}

/** Gate 1: read, edit, approve, ask the Writer for changes, or park the film. */
export function ScriptGate({ film, onChanged, onToast }: { film: FilmSummary; onChanged: () => void; onToast: Toast }) {
  const [data, setData] = useState<ScriptData | null>(null);
  const [lines, setLines] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [keywords, setKeywords] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<null | "save" | "approve" | "changes" | "reject">(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [showTreatment, setShowTreatment] = useState(false);
  const gate = film.gate1!;

  const load = useCallback(async () => {
    const res = await fetch(api(film.name, "script"), { cache: "no-store" });
    const d = (await res.json()) as ScriptData;
    setData(d);
    if (d.script) {
      setLines(d.script.lines.join("\n"));
      setLine1(d.script.hook.line1);
      setLine2(d.script.hook.line2);
      setKeywords(d.script.keywords.join(", "));
    }
  }, [film.name]);

  // reload when the film changes or the Writer rewrote it (gate time changes)
  useEffect(() => {
    void load();
    setNote("");
    setProblem(null);
  }, [load, gate.at]);

  const dirty =
    !!data?.script &&
    (lines !== data.script.lines.join("\n") || line1 !== data.script.hook.line1 || line2 !== data.script.hook.line2 || keywords !== data.script.keywords.join(", "));

  const save = async (): Promise<boolean> => {
    setBusy("save");
    setProblem(null);
    try {
      const res = await fetch(api(film.name, "script"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: lines.split("\n").map((l) => l.trim()).filter(Boolean),
          hook: { line1, line2 },
          keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean),
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) {
        setProblem(String(d.error ?? "Could not save"));
        return false;
      }
      onChanged();
      return true;
    } finally {
      setBusy(null);
    }
  };

  const decide = async (decision: "approve" | "changes" | "reject") => {
    if (decision === "approve" && dirty && !(await save())) return;
    setBusy(decision);
    setProblem(null);
    try {
      const r = await post(api(film.name, "gate"), { gate: "script", decision, note });
      if (!r.ok) setProblem(String(r.data.error ?? `Failed (HTTP ${r.status})`));
      else {
        if (decision === "changes") onToast("success", "Rewritten", "The Writer made a new version. Read it again.");
        if (decision === "approve") onToast("success", "Gate 1", "Script approved. The voice stage can run.");
        setNote("");
        onChanged();
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-1.5" data-testid="pe-studio-gate1">
      <div className="flex items-center justify-between">
        <span className="font-mono text-label-xs text-outline uppercase tracking-wider">Gate 1: script</span>
        <GateChip label="Gate 1" gate={gate} />
      </div>
      {film.writing && <div className="font-mono text-label-xs text-primary">The Writer is rewriting...</div>}
      {data?.script && (
        <>
          <label className="block font-mono text-label-xs text-on-surface-variant">
            Hook (small line, then the big orange word)
            <div className="flex gap-1 mt-0.5">
              <input value={line1} onChange={(e) => setLine1(e.target.value)} className="flex-1 min-w-0 bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 text-on-surface" aria-label="Hook line 1" />
              <input value={line2} onChange={(e) => setLine2(e.target.value)} className="w-32 bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 text-primary" aria-label="Hook line 2" />
            </div>
          </label>
          <label className="block font-mono text-label-xs text-on-surface-variant">
            Narration, one line per row ({lines.split(/\s+/).filter(Boolean).length} words)
            <textarea
              value={lines}
              onChange={(e) => setLines(e.target.value)}
              rows={9}
              data-testid="gate1-lines"
              className="w-full mt-0.5 bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 text-on-surface leading-snug"
            />
          </label>
          <label className="block font-mono text-label-xs text-on-surface-variant">
            Orange keywords
            <input value={keywords} onChange={(e) => setKeywords(e.target.value)} className="w-full mt-0.5 bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 text-on-surface" />
          </label>
          <div className="font-mono text-label-xs text-on-surface-variant">
            Labels:{" "}
            {Object.entries(data.script.labels)
              .map(([k, v]) => `${k} ${v}`)
              .join(" · ")}
          </div>
          {data.post && (
            <div className="font-mono text-label-xs text-on-surface-variant whitespace-pre-wrap break-words" data-testid="gate1-caption">
              <span className="text-outline">Caption</span>
              {"\n"}
              {data.post.caption}
            </div>
          )}
          <button className="font-mono text-label-xs text-primary hover:underline" onClick={() => setShowTreatment((v) => !v)}>
            {showTreatment ? "HIDE TREATMENT" : "SHOW TREATMENT"}
          </button>
          {showTreatment && (
            <pre className="font-mono text-label-xs text-on-surface-variant bg-[#06080c] border border-[#272a3b] rounded p-2 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">{data.treatment}</pre>
          )}
        </>
      )}
      {gate.note && gate.status !== "approved" && <div className="font-mono text-label-xs text-on-surface-variant">Note: {gate.note}</div>}
      {problem && (
        <div className="font-mono text-label-xs text-error break-words" data-testid="gate1-problem">
          {problem}
        </div>
      )}
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="What should the Writer change? (for Request changes)"
        aria-label="Note for the Writer"
        className="w-full bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 font-mono text-label-xs text-on-surface"
      />
      <div className="flex flex-wrap gap-2">
        <MechanicalButton size="sm" disabled={busy !== null || gate.status === "rejected"} onClick={() => void decide("approve")} data-testid="gate1-approve">
          {busy === "approve" ? "..." : gate.status === "approved" && !dirty ? "APPROVED" : dirty ? "SAVE + APPROVE" : "APPROVE"}
        </MechanicalButton>
        {dirty && (
          <MechanicalButton size="sm" variant="secondary" disabled={busy !== null} onClick={() => void save()}>
            {busy === "save" ? "..." : "SAVE EDITS"}
          </MechanicalButton>
        )}
        <MechanicalButton size="sm" variant="secondary" disabled={busy !== null || note.trim().length < 3} onClick={() => void decide("changes")} data-testid="gate1-changes">
          {busy === "changes" ? "REWRITING..." : "REQUEST CHANGES"}
        </MechanicalButton>
        <MechanicalButton size="sm" variant="danger" disabled={busy !== null || gate.status === "rejected"} onClick={() => void decide("reject")}>
          REJECT
        </MechanicalButton>
      </div>
    </div>
  );
}

/** Watch the film, then Gate 2 (studio films only): approve for logging, send back with a note, or park. */
export function FinalGate({ film, onChanged, onToast, onRedraw }: { film: FilmSummary; onChanged: () => void; onToast: Toast; onRedraw?: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const gated = !!film.gate1;
  const gate = film.gate2;
  const v = film.run?.finishedAt ?? film.updatedAt;

  const decide = async (decision: "approve" | "changes" | "reject", redraw = false) => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await post(api(film.name, "gate"), { gate: "final", decision, note });
      if (!r.ok) setProblem(String(r.data.error ?? `Failed (HTTP ${r.status})`));
      else {
        if (decision === "approve") onToast("success", "Gate 2", "Final cut approved. It can be logged to the sheet.");
        setNote("");
        onChanged();
        if (redraw) onRedraw?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const problems = film.qc?.look?.problems ?? [];

  return (
    <div className="space-y-1.5" data-testid="pe-studio-final">
      <div className="flex items-center justify-between">
        <span className="font-mono text-label-xs text-outline uppercase tracking-wider">{gated ? "Gate 2: final cut" : "Watch"}</span>
        {gated && <GateChip label="Gate 2" gate={gate} />}
      </div>
      <video
        key={`${film.name}-${String(v)}`}
        src={api(film.name, "video")}
        controls
        preload="metadata"
        poster={film.files.thumbnail ? `${api(film.name, "file")}?path=thumbnail.png` : undefined}
        className="w-full max-h-72 rounded border border-[#272a3b] bg-black"
        data-testid="pe-studio-player"
      />
      {gated && (
        <>
          <div className="font-mono text-label-xs text-on-surface-variant">
            Watch it with the sound on: the checks only measure loudness, they cannot hear. {film.qc ? `Checks: ${film.qc.verdict.toUpperCase()}.` : "No checks yet."}
          </div>
          {gate?.note && gate.status !== "approved" && <div className="font-mono text-label-xs text-on-surface-variant">Note: {gate.note}</div>}
          {problems.length > 0 && (
            <button
              className="font-mono text-label-xs text-primary hover:underline"
              onClick={() => setNote((n) => [n, ...problems.map((p) => p.what)].filter(Boolean).join("\n"))}
              data-testid="gate2-use-checker"
            >
              ADD THE CHECKER&apos;S {problems.length} NOTE{problems.length > 1 ? "S" : ""} TO MY NOTE
            </button>
          )}
          {problem && <div className="font-mono text-label-xs text-error break-words">{problem}</div>}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="What is wrong? (for Send back)"
            aria-label="Note for the final cut"
            className="w-full bg-[#06080c] border border-[#272a3b] rounded px-2 py-1 font-mono text-label-xs text-on-surface"
          />
          <div className="flex flex-wrap gap-2">
            <MechanicalButton size="sm" disabled={busy || !film.files.video || gate?.status === "approved"} onClick={() => void decide("approve")} data-testid="gate2-approve">
              {gate?.status === "approved" ? "APPROVED" : "APPROVE"}
            </MechanicalButton>
            <MechanicalButton size="sm" variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => void decide("changes")}>
              SEND BACK
            </MechanicalButton>
            {onRedraw && (
              <MechanicalButton size="sm" variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => void decide("changes", true)} data-testid="gate2-redraw">
                SEND BACK + REDRAW
              </MechanicalButton>
            )}
            <MechanicalButton size="sm" variant="danger" disabled={busy || gate?.status === "rejected"} onClick={() => void decide("reject")}>
              REJECT
            </MechanicalButton>
          </div>
        </>
      )}
    </div>
  );
}

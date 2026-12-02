"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RUN_STAGES, RUN_STAGE_INFO, type FilmSummary, type RunStageId } from "@/shared/peStudio";
import { api, Button, Chip, Dialog, errorText, Panel, Progress, StatusChip, Textarea, useConfirm, useToast } from "./ui";

/**
 * The film runner inside a video's workspace: gates, the run stages, checks, the player, and the hand-off to the content
 * sheet. It talks to the same /api/pe-studio routes as the production console, so both always agree.
 */

const pe = (name: string, tail: string) => `/api/pe-studio/films/${encodeURIComponent(name)}/${tail}`;

interface ScriptData {
  script: { hook: { line1: string; line2: string }; lines: string[]; labels: Record<string, string> } | null;
  treatment: string;
}

export function FilmPanel({ videoId, onChange }: { videoId: string; onChange?: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [film, setFilm] = useState<FilmSummary | null | undefined>(undefined);
  const [script, setScript] = useState<ScriptData | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [runAsk, setRunAsk] = useState<RunStageId | "next" | null>(null);
  const [sheet, setSheet] = useState<{ title: string; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ film: FilmSummary | null }>(`/api/studio/videos/${videoId}/film`);
    if (r.ok) {
      setFilm(r.data.film);
      onChange?.();
    }
  }, [videoId, onChange]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!film?.running && !film?.writing) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [film?.running, film?.writing, load]);

  useEffect(() => {
    if (!film?.name || !film.gate1) return setScript(null);
    void api<ScriptData>(pe(film.name, "script")).then((r) => r.ok && setScript(r.data));
  }, [film?.name, film?.gate1?.at]);

  if (film === undefined) return <Panel title="Film">Loading...</Panel>;
  if (film === null) {
    return (
      <Panel title="Film">
        <p className="text-sm text-[var(--pe-muted)]">
          This video has no film folder yet. Move an idea into production with &quot;write the script&quot; to have the Writer make one, or create the folder in the{" "}
          <a href="/console" className="text-[var(--pe-blue)] hover:underline">
            production console
          </a>
          .
        </p>
      </Panel>
    );
  }

  const gate = async (g: "script" | "final", decision: "approve" | "changes" | "reject", redraw = false) => {
    setBusy(true);
    const r = await api(pe(film.name, "gate"), { body: { gate: g, decision, note } });
    setBusy(false);
    if (!r.ok) return toast("error", errorText(r));
    toast("ok", decision === "approve" ? "Approved" : decision === "changes" ? (g === "script" ? "The Writer rewrote the script" : "Sent back") : "Rejected");
    setNote("");
    await load();
    if (redraw) setRunAsk("draw");
  };

  const run = async (from?: RunStageId) => {
    setRunAsk(null);
    const r = await api(pe(film.name, "run"), { body: { action: "start", from: from === ("next" as never) ? undefined : from, allowPaid: true } });
    if (!r.ok) toast("error", errorText(r));
    await load();
  };

  const sendToSheet = async (dryRun: boolean) => {
    setBusy(true);
    const r = await api<{ result: { message: string; row?: unknown; slot?: string } }>(`/api/studio/videos/${videoId}/log`, { body: { dryRun } });
    setBusy(false);
    if (!r.ok) return toast("error", errorText(r));
    if (dryRun) setSheet({ title: "What would be sent", text: `${r.data.result.message}\n\n${JSON.stringify(r.data.result.row, null, 2)}` });
    else toast("ok", r.data.result.message);
    await load();
  };

  const first = film.nextStage;
  const spend = (from: RunStageId | "next") => {
    const start = from === "next" ? (first ?? "voice") : from;
    const stages = RUN_STAGES.slice(RUN_STAGES.indexOf(start));
    const parts: string[] = [];
    if (stages.includes("voice")) parts.push(`Voice sends about ${film.voiceChars} characters to ElevenLabs.`);
    const ai = stages.filter((s) => RUN_STAGE_INFO[s].cost === "openai").map((s) => RUN_STAGE_INFO[s].label);
    if (ai.length) parts.push(`${ai.join(" and ")} call OpenAI (the Animator is roughly 30 cents or more).`);
    return parts.join(" ") + " Sound, render and checks are free.";
  };

  return (
    <div className="space-y-4">
      <Panel title="Film runner" actions={film.usage ? <span className="text-xs text-[var(--pe-muted)]">OpenAI so far ≈ ${film.usage.estUsd.toFixed(3)} ({film.usage.calls} calls)</span> : undefined}>
        <ul className="space-y-1.5 mb-3">
          {RUN_STAGES.map((id) => {
            const st = film.run?.stages.find((s) => s.id === id);
            const status = st?.status ?? "pending";
            return (
              <li key={id} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-sm">
                <span>
                  {RUN_STAGE_INFO[id].label}
                  {RUN_STAGE_INFO[id].cost && <span className="text-[var(--pe-orange)]"> $</span>}
                </span>
                <Progress value={status === "done" ? 1 : (st?.progress ?? 0)} tone={status === "done" ? "green" : "orange"} />
                <button className="text-[var(--pe-muted)] hover:text-white disabled:opacity-30" disabled={film.running || !!film.gate1 && film.gate1.status !== "approved"} onClick={() => setRunAsk(id)} aria-label={`Run from ${RUN_STAGE_INFO[id].label}`} title={RUN_STAGE_INFO[id].what}>
                  <span className="material-symbols-outlined text-[18px]">replay</span>
                </button>
              </li>
            );
          })}
        </ul>
        {film.run?.status === "failed" && film.run.error && <p className="text-sm text-[var(--pe-red)] mb-2 break-words">{film.run.error}</p>}
        {film.run?.stages.filter((s) => s.status === "skipped" && s.message).map((s) => (
          <p key={s.id} className="text-xs text-[var(--pe-muted)]">
            {RUN_STAGE_INFO[s.id].label}: {s.message}
          </p>
        ))}
        <div className="flex flex-wrap gap-2 mt-2">
          {film.running ? (
            <Button variant="danger" onClick={() => void api(pe(film.name, "run"), { body: { action: "cancel" } }).then(load)}>
              Cancel run
            </Button>
          ) : (
            <Button disabled={!first || (!!film.gate1 && film.gate1.status !== "approved")} onClick={() => setRunAsk("next")} icon="play_arrow">
              {first ? `Run from ${RUN_STAGE_INFO[first].label}` : "Everything is up to date"}
            </Button>
          )}
        </div>
        {film.gate1 && film.gate1.status !== "approved" && <p className="text-xs text-[var(--pe-amber)] mt-2">Approve the script (Gate 1) before anything runs.</p>}
      </Panel>

      {film.gate1 && (
        <Panel title="Gate 1: script" actions={<StatusChip status={film.gate1.status} />}>
          {script?.script ? (
            <div className="space-y-2">
              <p className="text-sm">
                <strong>{script.script.hook.line1}</strong> <span className="text-[var(--pe-orange)] font-bold">{script.script.hook.line2}</span>
              </p>
              <ol className="text-sm space-y-1 list-decimal pl-5">
                {script.script.lines.map((l, i) => (
                  <li key={i} className="break-words">
                    {l} {script.script!.labels[String(i)] && <Chip tone="orange">{script.script!.labels[String(i)]}</Chip>}
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p className="text-sm text-[var(--pe-muted)]">No script yet.</p>
          )}
          {film.gate1.status !== "approved" && (
            <div className="mt-3 space-y-2">
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should the Writer change? (for Request changes)" aria-label="Note for the Writer" />
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => gate("script", "approve")}>
                  Approve script
                </Button>
                <Button variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => gate("script", "changes")}>
                  {busy ? "Rewriting..." : "Request changes"}
                </Button>
                <Button variant="danger" disabled={busy} onClick={async () => (await confirm.ask("Reject this script? Nothing will run for this film.")) && gate("script", "reject")}>
                  Reject
                </Button>
              </div>
              <p className="text-xs text-[var(--pe-slate)]">To edit lines by hand, use the production console.</p>
            </div>
          )}
        </Panel>
      )}

      {film.qc && (
        <Panel title="Checks" actions={<StatusChip status={film.qc.verdict === "fail" ? "failed" : film.qc.verdict === "warn" ? "draft" : "approved"} />}>
          <ul className="text-sm space-y-0.5">
            {film.qc.checks.map((c) => (
              <li key={c.id} className={c.status === "pass" ? "text-[var(--pe-muted)]" : c.status === "warn" ? "text-[var(--pe-amber)]" : "text-[var(--pe-red)]"}>
                {c.status === "pass" ? "✓" : c.status === "warn" ? "!" : "✗"} {c.label}: {c.detail}
              </li>
            ))}
          </ul>
          {film.qc.look && (
            <div className="mt-3 text-sm">
              <div className="font-semibold">Checker&apos;s look: {film.qc.look.verdict}</div>
              {film.qc.look.error && <div className="text-[var(--pe-muted)]">Could not look: {film.qc.look.error}</div>}
              {film.qc.look.problems.map((p, i) => (
                <div key={i} className={p.severity === "major" ? "text-[var(--pe-red)]" : "text-[var(--pe-amber)]"}>
                  {p.severity === "major" ? "✗" : "!"} {p.what}
                </div>
              ))}
            </div>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${pe(film.name, "file")}?path=qc/contact.jpg&v=${encodeURIComponent(film.qc.at)}`} alt="Contact sheet of 12 frames" className="w-full rounded border-2 border-[var(--pe-line)] mt-3" />
        </Panel>
      )}

      {film.files.video && (
        <Panel title={film.gate1 ? "Gate 2: final cut" : "Watch"} actions={film.gate1 && film.gate2 ? <StatusChip status={film.gate2.status} /> : undefined}>
          <video src={pe(film.name, "video")} controls preload="metadata" poster={film.files.thumbnail ? `${pe(film.name, "file")}?path=thumbnail.png` : undefined} className="w-full max-h-[70vh] rounded border-2 border-[var(--pe-line)] bg-black" />
          {film.gate1 && (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-[var(--pe-muted)]">Watch with the sound on: the checks only measure loudness, they cannot hear.</p>
              {film.gate2?.note && film.gate2.status !== "approved" && <p className="text-sm">Note: {film.gate2.note}</p>}
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is wrong? (for Send back)" aria-label="Note for the final cut" />
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || film.gate2?.status === "approved"} onClick={() => gate("final", "approve")}>
                  {film.gate2?.status === "approved" ? "Approved" : "Approve final cut"}
                </Button>
                <Button variant="secondary" disabled={busy || note.trim().length < 3} onClick={() => gate("final", "changes", true)}>
                  Send back and redraw
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => gate("final", "reject")}>
                  Reject
                </Button>
              </div>
            </div>
          )}
        </Panel>
      )}

      <Panel title="Content sheet">
        <p className="text-sm text-[var(--pe-muted)] mb-2">
          Copies the video and thumbnail to Drive and adds a &quot;Ready to post&quot; row with the next slot. {film.gate1 && film.gate2?.status !== "approved" ? "Approve the final cut first." : ""}
        </p>
        {film.logged && (
          <p className="text-sm mb-2">
            Logged: row {film.logged.rowNumber}, slot {film.logged.slot}.
          </p>
        )}
        <div className="flex gap-2">
          <Button variant="secondary" disabled={busy || !film.files.post || !film.files.video} onClick={() => sendToSheet(true)}>
            Preview row
          </Button>
          <Button disabled={busy || !film.files.video || (!!film.gate1 && film.gate2?.status !== "approved")} onClick={async () => (await confirm.ask("Copy the files to Drive and add this film to the content sheet?")) && sendToSheet(false)}>
            Send to the sheet
          </Button>
        </div>
      </Panel>

      <Dialog
        open={runAsk !== null}
        onClose={() => setRunAsk(null)}
        title="Spend credits?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRunAsk(null)}>
              Cancel
            </Button>
            <Button onClick={() => run(runAsk === "next" ? undefined : (runAsk ?? undefined))}>Spend credits and run</Button>
          </>
        }
      >
        <p className="text-sm">{runAsk ? spend(runAsk) : ""}</p>
      </Dialog>
      <Dialog open={!!sheet} onClose={() => setSheet(null)} title={sheet?.title ?? ""} wide>
        <pre className="text-xs whitespace-pre-wrap break-words max-h-[60vh] overflow-y-auto">{sheet?.text}</pre>
      </Dialog>
      {confirm.node}
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COURIER_PALETTE, drawCharacterSprite, drawPixelText, ROLE_PALETTES } from "@/components/office/pixelSprites";
import { ROLE_WORK_ACTION } from "@/shared/officeState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import { FinalGate, GateChip, NewFilmModal, ScriptGate } from "./PeStudioGates";
import { BatchBar, NewWeekModal } from "./PeStudioBatch";
import type { ToastItem } from "@/components/ui/ToastContainer";
import {
  FILM_STAGES,
  RUN_STAGES,
  RUN_STAGE_INFO,
  STAGE_LABEL,
  STUDIO_DESKS,
  STUDIO_GRID,
  stageIndex,
  type FilmStage,
  type FilmSummary,
  type LogResult,
  type RunStageId,
  type StudioDesk,
  type StudioRunEvent,
} from "@/shared/peStudio";

const ORANGE = "#FF5A1F";
const BLUE = "#168BFF";
const INK = "#171B22";
const KIND_COLOR = { ai: ORANGE, script: BLUE, human: "#F4F4F0" } as const;

const W = STUDIO_GRID.cols * STUDIO_GRID.tile;
const H = STUDIO_GRID.rows * STUDIO_GRID.tile;

/** One frame of the studio floor. `stage` lights the desks whose work the selected film already has. */
interface Handoff {
  from: string;
  to: string;
  /** performance.now() when the courier set off */
  t0: number;
}
const HANDOFF_MS = 1400;
const deskById = (id: string): StudioDesk | undefined => STUDIO_DESKS.find((d) => d.id === id);

function drawStudio(
  ctx: CanvasRenderingContext2D,
  frame: number,
  stage: FilmStage | null,
  activeDesk: string | null,
  handoff: Handoff | null,
  banner: string,
): void {
  ctx.imageSmoothingEnabled = false;
  const T = STUDIO_GRID.tile;

  // floor: charcoal checker
  for (let r = 0; r < STUDIO_GRID.rows; r++) {
    for (let c = 0; c < STUDIO_GRID.cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? INK : "#1b2029";
      ctx.fillRect(c * T, r * T, T, T);
    }
  }
  // back wall with the preview screen
  ctx.fillStyle = "#0e1117";
  ctx.fillRect(0, 0, W, T * 2);
  ctx.fillStyle = "#272a3b";
  ctx.fillRect(0, T * 2 - 2, W, 2);
  ctx.fillStyle = "#06080c";
  ctx.fillRect(T * 9, 3, T * 10, T * 2 - 9);
  ctx.fillStyle = BLUE;
  ctx.fillRect(T * 9, 3, T * 10, 1);
  drawPixelText(ctx, "POCKET ENGINEER STUDIO", T * 9 + 10, 8, ORANGE);
  drawPixelText(ctx, banner || (stage ? `FILM: ${STAGE_LABEL[stage]}` : "NO FILM SELECTED"), T * 9 + 10, 16, banner ? "#2dd4bf" : "#F4F4F0");

  const reached = stage ? stageIndex(stage) : -1;

  for (const d of STUDIO_DESKS) {
    const x = d.col * T;
    const y = d.row * T;
    // desk top and front
    ctx.fillStyle = "#2b303b";
    ctx.fillRect(x - 8, y, T * 3 + 16, T + 6);
    ctx.fillStyle = "#3a404d";
    ctx.fillRect(x - 8, y, T * 3 + 16, 3);
    ctx.fillStyle = "#14171d";
    ctx.fillRect(x - 8, y + T + 6, T * 3 + 16, 3);
    // monitor
    ctx.fillStyle = "#06080c";
    ctx.fillRect(x + 14, y + 3, 20, 11);
    const working = activeDesk === d.id;
    const done = reached >= stageIndex(d.doneAt);
    ctx.fillStyle = working ? (frame % 2 === 0 ? "#f59e0b" : "#fbbf24") : done ? "#2dd4bf" : "#35607f";
    ctx.fillRect(x + 16, y + 5, 16, 7);
    // status diode and kind tag
    ctx.fillStyle = working ? "#f59e0b" : done ? "#22c55e" : "#4b5563";
    ctx.fillRect(x - 5, y + 6, 4, 4);
    ctx.fillStyle = KIND_COLOR[d.kind];
    ctx.fillRect(x - 5, y + 12, 4, 2);
    // character sitting behind the desk, idle
    drawCharacterSprite(ctx, ROLE_PALETTES[d.look], x + 12, y - 26, working ? "working" : "idle", frame, ROLE_WORK_ACTION[d.look], "down");
    // name plate
    drawPixelText(ctx, d.code, x + 2, y + T + 8, "#F4F4F0");
    drawPixelText(ctx, d.name, x + 2, y + T + 15, "#9aa3b2");
  }

  // the courier carries the film from the desk that finished to the next one
  if (handoff) {
    const a = deskById(handoff.from);
    const b = deskById(handoff.to);
    if (a && b) {
      const p = Math.min(1, (performance.now() - handoff.t0) / HANDOFF_MS);
      const ax = a.col * T + 12;
      const ay = a.row * T + 24;
      const bx = b.col * T + 12;
      const by = b.row * T + 24;
      const dx = bx - ax;
      const dy = by - ay;
      const facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
      drawCharacterSprite(ctx, COURIER_PALETTE, ax + dx * p, ay + dy * p, "walking", frame, "launching", facing, { isCourier: true });
    }
  }

  // the two gate doors on the right wall
  const gates = [
    { label: "GATE 1", sub: "SCRIPT", row: 6, color: ORANGE },
    { label: "GATE 2", sub: "FINAL CUT", row: 12, color: BLUE },
  ];
  for (const g of gates) {
    const gx = (STUDIO_GRID.cols - 3) * T;
    const gy = g.row * T;
    ctx.fillStyle = "#0e1117";
    ctx.fillRect(gx, gy, T * 2, T * 3);
    ctx.fillStyle = g.color;
    ctx.fillRect(gx, gy, T * 2, 2);
    ctx.fillRect(gx, gy, 2, T * 3);
    ctx.fillRect(gx + T * 2 - 2, gy, 2, T * 3);
    ctx.fillStyle = "#06080c";
    ctx.fillRect(gx + 4, gy + 6, T * 2 - 8, T * 3 - 6);
    drawPixelText(ctx, g.label, gx + 3, gy + T * 3 + 3, "#F4F4F0");
    drawPixelText(ctx, g.sub, gx + 3, gy + T * 3 + 10, "#9aa3b2");
  }
}

function StudioFloor({ stage, activeDesk, handoff, banner }: { stage: FilmStage | null; activeDesk: string | null; handoff: Handoff | null; banner: string }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [scale, setScale] = useState(2);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setScale(Math.max(1, Math.floor(Math.min(el.clientWidth / W, el.clientHeight / H))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // faster while something moves (a desk is working or the courier is walking)
    const t = setInterval(() => setFrame((f) => (f + 1) % 8), activeDesk || handoff ? 160 : 450);
    return () => clearInterval(t);
  }, [activeDesk, handoff]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStudio(ctx, frame, stage, activeDesk, handoff, banner);
  }, [frame, stage, scale, activeDesk, handoff, banner]);

  return (
    <div ref={wrapRef} className="flex-1 min-h-0 min-w-0 flex items-center justify-center bg-[#0b0d19] border border-[#272a3b] rounded">
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        data-testid="pe-studio-floor"
        aria-label="Pocket Engineer Studio floor: eight desks and two gate doors"
        role="img"
        style={{ width: W * scale, height: H * scale, imageRendering: "pixelated" }}
      />
    </div>
  );
}

function StageBar({ stage }: { stage: FilmStage }) {
  const reached = stageIndex(stage);
  return (
    <div className="flex gap-0.5" aria-label={`Stage: ${STAGE_LABEL[stage]}`}>
      {FILM_STAGES.slice(1).map((s, i) => (
        <span key={s} title={STAGE_LABEL[s]} className={`h-1.5 w-3 rounded-sm ${i + 1 <= reached ? "bg-primary" : "bg-[#272a3b]"}`} />
      ))}
    </div>
  );
}

const FILE_LABELS: { key: keyof FilmSummary["files"]; label: string }[] = [
  { key: "script", label: "script.json" },
  { key: "voice", label: "voice + timings" },
  { key: "page", label: "index.html (film)" },
  { key: "video", label: "final .mp4" },
  { key: "thumbnail", label: "thumbnail.png" },
  { key: "post", label: "post.json" },
];

const STATUS_STYLE: Record<string, string> = {
  pending: "text-outline",
  running: "text-primary",
  done: "text-secondary",
  skipped: "text-outline",
  failed: "text-error",
};

function RunPanel({
  film,
  live,
  otherRunning,
  starting,
  onRun,
  onCancel,
}: {
  film: FilmSummary;
  live: { stage: RunStageId | null; progress?: number; message: string } | null;
  otherRunning: string | null;
  starting: boolean;
  onRun: (from?: RunStageId) => void;
  onCancel: () => void;
}) {
  const [showLog, setShowLog] = useState(false);
  const run = film.run;
  const stageState = (id: RunStageId) => run?.stages.find((s) => s.id === id);

  if (!film.runnable.ok) {
    return (
      <div className="font-mono text-label-xs text-on-surface-variant" data-testid="pe-studio-notrunnable">
        Older folder layout, so the studio cannot run it (missing {film.runnable.missing.join(", ")}). It can still be logged.
      </div>
    );
  }

  const next = film.nextStage;
  return (
    <div className="space-y-1.5" data-testid="pe-studio-run">
      <div className="font-mono text-label-xs text-outline uppercase tracking-wider">Run</div>
      <ul className="space-y-0.5">
        {RUN_STAGES.map((id) => {
          const st = stageState(id);
          const status = film.running && st?.status === "running" ? "running" : (st?.status ?? "pending");
          const pct = status === "running" ? (live?.stage === id ? live.progress : st?.progress) : undefined;
          return (
            <li key={id} className="flex items-center gap-2 font-mono text-label-xs">
              <span className={`w-16 ${STATUS_STYLE[status]}`}>{RUN_STAGE_INFO[id].label}{RUN_STAGE_INFO[id].cost ? " $" : ""}</span>
              <span className="flex-1 h-1 bg-[#272a3b] rounded overflow-hidden">
                <span
                  className={`block h-full ${status === "failed" ? "bg-error" : status === "done" ? "bg-secondary" : "bg-primary"}`}
                  style={{ width: `${Math.round((status === "done" ? 1 : (pct ?? 0)) * 100)}%` }}
                />
              </span>
              <button
                className="text-outline hover:text-primary disabled:opacity-40 disabled:hover:text-outline"
                disabled={film.running || starting || !!otherRunning}
                onClick={() => onRun(id)}
                title={`Run from ${RUN_STAGE_INFO[id].label}: ${RUN_STAGE_INFO[id].what}`}
                aria-label={`Run from ${RUN_STAGE_INFO[id].label}`}
              >
                ↻
              </button>
            </li>
          );
        })}
      </ul>

      {film.gate1 && film.drawSheet && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/pe-studio/films/${encodeURIComponent(film.name)}/file?path=draw/contact.jpg&v=${encodeURIComponent(String(film.updatedAt))}-${film.usage?.calls ?? 0}`}
          alt="The Animator's page at 8 moments in the film"
          className="w-full rounded border border-[#272a3b]"
          data-testid="pe-studio-draw-sheet"
        />
      )}
      {run?.stages.filter((s) => s.status === "skipped" && s.message).map((s) => (
        <div key={s.id} className="font-mono text-label-xs text-on-surface-variant" data-testid="pe-studio-skipped">
          {RUN_STAGE_INFO[s.id].label}: {s.message}
        </div>
      ))}
      {!run && film.runnable.missing.length > 0 && (
        <div className="font-mono text-label-xs text-on-surface-variant">Next stage needs: {film.runnable.missing.join(", ")}</div>
      )}
      {film.running && live?.message && <div className="font-mono text-label-xs text-on-surface-variant truncate" title={live.message}>{live.message}</div>}
      {run?.status === "failed" && run.error && <div className="font-mono text-label-xs text-error break-words" data-testid="pe-studio-run-error">{run.error}</div>}
      {run?.status === "interrupted" && <div className="font-mono text-label-xs text-on-surface-variant">The last run was cut off (the server restarted).</div>}
      {run?.status === "cancelled" && <div className="font-mono text-label-xs text-on-surface-variant">Cancelled.</div>}
      {otherRunning && <div className="font-mono text-label-xs text-on-surface-variant">&quot;{otherRunning}&quot; is running. One film at a time.</div>}

      <div className="flex flex-wrap gap-2 items-center">
        {film.running ? (
          <MechanicalButton size="sm" variant="danger" onClick={onCancel}>CANCEL</MechanicalButton>
        ) : (
          <MechanicalButton size="sm" disabled={!next || starting || !!otherRunning} onClick={() => onRun()}>
            {starting ? "STARTING..." : next ? `RUN FROM ${RUN_STAGE_INFO[next].label.toUpperCase()}` : "UP TO DATE"}
          </MechanicalButton>
        )}
        {run && run.log.length > 0 && (
          <button className="font-mono text-label-xs text-primary hover:underline" onClick={() => setShowLog((v) => !v)}>
            {showLog ? "HIDE LOG" : "SHOW LOG"}
          </button>
        )}
      </div>
      {showLog && run && (
        <pre className="font-mono text-label-xs text-on-surface-variant bg-[#06080c] border border-[#272a3b] rounded p-2 whitespace-pre-wrap break-words max-h-32 overflow-y-auto" data-testid="pe-studio-log">
          {run.log.slice(-40).join("\n")}
        </pre>
      )}

      {film.qc && (
        <div className="pt-1 space-y-1" data-testid="pe-studio-qc">
          <div className="font-mono text-label-xs text-outline uppercase tracking-wider">
            Checks: <span className={film.qc.verdict === "pass" ? "text-secondary" : film.qc.verdict === "warn" ? "text-primary" : "text-error"}>{film.qc.verdict.toUpperCase()}</span>
          </div>
          <ul className="font-mono text-label-xs space-y-0.5">
            {film.qc.checks.map((c) => (
              <li key={c.id} className={c.status === "pass" ? "text-on-surface-variant" : c.status === "warn" ? "text-primary" : "text-error"}>
                {c.status === "pass" ? "✓" : c.status === "warn" ? "!" : "✗"} {c.label}: {c.detail}
              </li>
            ))}
          </ul>
          {film.qc.look && (
            <div className="font-mono text-label-xs space-y-0.5" data-testid="pe-studio-look">
              <div className="text-outline uppercase tracking-wider">
                Checker&apos;s look: <span className={film.qc.look.verdict === "pass" ? "text-secondary" : "text-primary"}>{film.qc.look.verdict.toUpperCase()}</span>
              </div>
              {film.qc.look.error && <div className="text-on-surface-variant">Could not look: {film.qc.look.error}</div>}
              {film.qc.look.problems.map((p, i) => (
                <div key={i} className={p.severity === "major" ? "text-error" : "text-primary"}>
                  {p.severity === "major" ? "✗" : "!"} {p.what}
                </div>
              ))}
            </div>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/pe-studio/films/${encodeURIComponent(film.name)}/file?path=qc/contact.jpg&v=${encodeURIComponent(film.qc.at)}`}
            alt="Contact sheet: 12 frames spread over the film"
            className="w-full rounded border border-[#272a3b]"
          />
        </div>
      )}
    </div>
  );
}

export interface PeStudioViewProps {
  onToast: (type: ToastItem["type"], title: string, message: string) => void;
}

export function PeStudioView({ onToast }: PeStudioViewProps) {
  const [films, setFilms] = useState<FilmSummary[]>([]);
  const [sheetConfigured, setSheetConfigured] = useState(false);
  const [writerReady, setWriterReady] = useState(false);
  const [newFilmOpen, setNewFilmOpen] = useState(false);
  const [reopenGate1, setReopenGate1] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "dry-run" | "log" | "link">(null);
  const [confirmLog, setConfirmLog] = useState(false);
  const [preview, setPreview] = useState<LogResult | null>(null);
  const [live, setLive] = useState<{ film: string; stage: RunStageId | null; progress?: number; message: string } | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [confirmRun, setConfirmRun] = useState<{ from?: RunStageId } | null>(null);
  const [newWeekOpen, setNewWeekOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const lastEnded = useRef<RunStageId | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/pe-studio/films", { cache: "no-store" });
      const data = await res.json();
      setFilms(data.films ?? []);
      setSheetConfigured(!!data.sheetConfigured);
      setWriterReady(!!data.writerReady);
    } catch {
      onToast("error", "Studio", "Could not read the film folders.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  // live stage events: which desk is working, the courier between desks, and a refresh when a stage ends
  useEffect(() => {
    const es = new EventSource("/api/pe-studio/events");
    es.onmessage = (m) => {
      let msg: { kind: string; event?: StudioRunEvent; running?: string[] };
      try {
        msg = JSON.parse(m.data);
      } catch {
        return;
      }
      if (msg.kind === "snapshot") {
        if (msg.running?.length) void load();
        return;
      }
      const e = msg.event;
      if (!e) return;
      if (e.type === "stage:start" && e.stage) {
        const from = lastEnded.current;
        lastEnded.current = null;
        if (from && from !== e.stage) {
          const h: Handoff = { from: RUN_STAGE_INFO[from].desk, to: RUN_STAGE_INFO[e.stage].desk, t0: performance.now() };
          setHandoff(h);
          setTimeout(() => setHandoff((cur) => (cur === h ? null : cur)), HANDOFF_MS + 100);
        }
        setLive({ film: e.film, stage: e.stage, progress: 0, message: e.message });
      } else if (e.type === "stage:progress") {
        setLive((cur) => (cur && cur.film === e.film ? { ...cur, progress: e.progress ?? cur.progress, message: e.message } : cur));
      } else if (e.type === "stage:end") {
        if (e.status === "done" && e.stage) lastEnded.current = e.stage;
        void load();
      } else if (e.type === "run:end") {
        lastEnded.current = null;
        setLive(null);
        void load();
        onToast(e.level === "error" ? "error" : e.level === "warn" ? "warning" : "success", "Studio run", `${e.film}: ${e.message}`);
      } else if (e.type === "run:start") {
        void load();
      }
    };
    return () => es.close();
  }, [load, onToast]);

  const film = useMemo(() => films.find((f) => f.name === selected) ?? null, [films, selected]);

  const run = useCallback(
    async (action: "dry-run" | "log" | "link") => {
      if (!film) return;
      setBusy(action);
      try {
        const res = await fetch(`/api/pe-studio/films/${encodeURIComponent(film.name)}/log`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          onToast("error", "Log to sheet", data.error ?? `Failed (HTTP ${res.status})`);
          return;
        }
        if (action === "dry-run") setPreview(data as LogResult);
        else {
          setPreview(null);
          onToast("success", action === "log" ? "Logged" : "Drive link", data.message);
          await load();
        }
      } catch {
        onToast("error", "Log to sheet", "The request failed.");
      } finally {
        setBusy(null);
      }
    },
    [film, load, onToast],
  );

  const startRun = useCallback(
    async (from?: RunStageId, allowPaid = false) => {
      if (!film) return;
      setStarting(true);
      try {
        const res = await fetch(`/api/pe-studio/films/${encodeURIComponent(film.name)}/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "start", from, allowPaid }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) onToast("error", "Run", data.error ?? `Failed (HTTP ${res.status})`);
        else await load();
      } catch {
        onToast("error", "Run", "The request failed.");
      } finally {
        setStarting(false);
      }
    },
    [film, load, onToast],
  );

  /** voice (ElevenLabs) and the AI desks (OpenAI) spend credits, so a run always goes through the confirm dialog */
  const requestRun = (from?: RunStageId) => setConfirmRun({ from });

  /** what a run from this stage can spend, for the dialog */
  const spendText = (from?: RunStageId): string => {
    const first = from ?? film?.nextStage ?? "voice";
    const stages = RUN_STAGES.slice(RUN_STAGES.indexOf(first));
    const parts: string[] = [];
    if (stages.includes("voice")) {
      parts.push(`Voice sends about ${film?.voiceChars ?? 0} characters to ElevenLabs (Jarnathan, eleven_v4) and replaces voice/voice.mp3 (the old take is kept as voice_prev.mp3).`);
    }
    const ai = stages.filter((s) => RUN_STAGE_INFO[s].cost === "openai").map((s) => RUN_STAGE_INFO[s].label);
    if (ai.length) parts.push(`${ai.join(" and ")} call OpenAI: the Animator is the big one, roughly $0.30 and up to about $1 with fixes; the cost is counted per call.`);
    parts.push("Sound, render and checks are free and run in between.");
    return parts.join(" ");
  };

  const cancelRun = useCallback(async () => {
    if (!film) return;
    await fetch(`/api/pe-studio/films/${encodeURIComponent(film.name)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
  }, [film]);

  const anyRunning = films.some((f) => f.running) || !!live;
  const runningFilm = films.find((f) => f.running)?.name ?? live?.film ?? null;
  const activeDesk = live?.stage ? RUN_STAGE_INFO[live.stage].desk : null;
  const banner = live?.stage ? `${RUN_STAGE_INFO[live.stage].label.toUpperCase()} ${live.progress !== undefined ? Math.round(live.progress * 100) + "%" : ""}` : "";

  const gate2Blocks = !!film?.gate1 && film.gate2?.status !== "approved";
  const canLog = !!film && film.files.post && film.files.video && sheetConfigured && !gate2Blocks;
  const blocker = !film
    ? ""
    : !film.files.post
      ? "No post.json yet, so there is nothing to log."
      : !film.files.video
        ? "No final video in this folder yet."
        : !sheetConfigured
          ? "Set PE_SHEET_WEBHOOK_URL, PE_SHEET_SECRET and PE_DRIVE_DIR in .env."
          : gate2Blocks
            ? "Approve the final cut at Gate 2 to log this film."
            : "";

  return (
    <div className="flex-1 min-h-0 flex gap-3" data-testid="pe-studio-view">
      <StudioFloor stage={film?.stage ?? null} activeDesk={activeDesk} handoff={handoff} banner={banner} />

      <aside className="w-80 shrink-0 min-h-0 flex flex-col bg-[#0b0d19] border border-[#272a3b] rounded" aria-label="Films">
        <div className="flex items-center justify-between px-3 py-2 border-b border-[#272a3b]">
          <span className="font-mono text-label-sm text-outline uppercase tracking-wider">Films ({films.length})</span>
          <span className="flex items-center gap-3">
            <button onClick={() => setNewWeekOpen(true)} className="font-mono text-label-xs text-primary hover:underline" data-testid="new-week-open">
              + NEW WEEK
            </button>
            <button onClick={() => setNewFilmOpen(true)} className="font-mono text-label-xs text-primary hover:underline" data-testid="new-film-open">
              + NEW FILM
            </button>
            <button onClick={() => void load()} className="font-mono text-label-xs text-primary hover:underline" disabled={loading}>
              {loading ? "READING..." : "REFRESH"}
            </button>
          </span>
        </div>

        <BatchBar onToast={onToast} onChanged={() => void load()} />

        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#272a3b]" data-testid="pe-studio-films">
          {films.length === 0 && !loading && (
            <li className="p-3 font-mono text-label-sm text-on-surface-variant">No film folders found in the output folder.</li>
          )}
          {films.map((f) => (
            <li key={f.name}>
              <button
                onClick={() => {
                  setSelected(f.name);
                  setPreview(null);
                }}
                className={`w-full text-left px-3 py-2 ${selected === f.name ? "bg-surface-container shadow-[inset_2px_0_0_0_#f59e0b]" : "hover:bg-surface-container-low"}`}
              >
                <div className="font-headline text-headline-sm text-on-surface truncate">{f.title}</div>
                <div className="flex items-center justify-between mt-1">
                  <span className="font-mono text-label-xs text-secondary">{STAGE_LABEL[f.stage].toUpperCase()}</span>
                  <StageBar stage={f.stage} />
                </div>
                {f.gate1 && f.stage !== "logged" && (
                  <div className="mt-0.5 flex gap-2">
                    <GateChip label="Gate 1" gate={f.gate1} />
                    {f.files.video && <GateChip label="Gate 2" gate={f.gate2} />}
                  </div>
                )}
              </button>
            </li>
          ))}
        </ul>

        {film && (
          <div className="border-t border-[#272a3b] p-3 space-y-2 max-h-[55%] overflow-y-auto" data-testid="pe-studio-film-detail">
            <div className="font-headline text-headline-sm text-on-surface">{film.title}</div>
            <ul className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-label-xs">
              {FILE_LABELS.map(({ key, label }) => (
                <li key={key} className={film.files[key] ? "text-secondary" : "text-outline"}>
                  {film.files[key] ? "✓" : "·"} {label}
                </li>
              ))}
            </ul>

            {film.gate1 &&
              (film.gate1.status !== "approved" || reopenGate1 ? (
                <ScriptGate film={film} onChanged={() => void load()} onToast={onToast} />
              ) : (
                <div className="flex items-center justify-between font-mono text-label-xs">
                  <GateChip label="Gate 1" gate={film.gate1} />
                  <button className="text-primary hover:underline" onClick={() => setReopenGate1(true)}>
                    REOPEN SCRIPT
                  </button>
                </div>
              ))}

            {film.usage && (
              <div className="font-mono text-label-xs text-on-surface-variant" data-testid="pe-studio-usage">
                OpenAI so far: about ${film.usage.estUsd.toFixed(3)} ({film.usage.calls} {film.usage.calls === 1 ? "call" : "calls"})
              </div>
            )}

            <RunPanel
              film={film}
              live={live && live.film === film.name ? live : null}
              otherRunning={anyRunning && runningFilm !== film.name ? runningFilm : null}
              starting={starting}
              onRun={requestRun}
              onCancel={() => void cancelRun()}
            />

            {film.files.video && <FinalGate film={film} onChanged={() => void load()} onToast={onToast} onRedraw={() => setConfirmRun({ from: "draw" })} />}

            {film.logged && (
              <div className="font-mono text-label-xs text-on-surface-variant" data-testid="pe-studio-logged">
                Logged: sheet row {film.logged.rowNumber}, slot {film.logged.slot}
                {film.logged.driveLink ? (
                  <>
                    {" · "}
                    <a href={film.logged.driveLink} target="_blank" rel="noreferrer" className="text-primary underline">
                      Drive link
                    </a>
                  </>
                ) : (
                  " · Drive link not filled yet"
                )}
              </div>
            )}

            {blocker && <div className="font-mono text-label-xs text-on-surface-variant">{blocker}</div>}

            <div className="flex flex-wrap gap-2">
              <MechanicalButton size="sm" variant="secondary" disabled={!canLog || busy !== null} onClick={() => void run("dry-run")}>
                {busy === "dry-run" ? "CHECKING..." : "PREVIEW ROW"}
              </MechanicalButton>
              <MechanicalButton size="sm" disabled={!canLog || busy !== null} onClick={() => setConfirmLog(true)}>
                {busy === "log" ? "LOGGING..." : film.logged ? "LOG AGAIN" : "LOG TO SHEET"}
              </MechanicalButton>
              {film.logged && !film.logged.driveLink && (
                <MechanicalButton size="sm" variant="secondary" disabled={busy !== null} onClick={() => void run("link")}>
                  {busy === "link" ? "ASKING..." : "FILL LINK"}
                </MechanicalButton>
              )}
            </div>

            {preview && (
              <pre className="font-mono text-label-xs text-on-surface-variant bg-[#06080c] border border-[#272a3b] rounded p-2 whitespace-pre-wrap break-words max-h-48 overflow-y-auto" data-testid="pe-studio-preview">
                {preview.message}
                {"\n\n"}
                {JSON.stringify(preview.row, null, 2)}
              </pre>
            )}
          </div>
        )}
      </aside>

      <NewFilmModal
        open={newFilmOpen}
        writerReady={writerReady}
        onClose={() => setNewFilmOpen(false)}
        onCreated={(name) => {
          setSelected(name);
          setReopenGate1(false);
          void load();
        }}
        onToast={onToast}
      />

      <ConfirmDialog
        isOpen={confirmRun !== null}
        danger={false}
        title="Spend credits?"
        message={`${film?.title ?? ""}: ${spendText(confirmRun?.from)}`}
        confirmLabel="SPEND CREDITS AND RUN"
        onCancel={() => setConfirmRun(null)}
        onConfirm={() => {
          const from = confirmRun?.from;
          setConfirmRun(null);
          void startRun(from, true);
        }}
      />

      <NewWeekModal open={newWeekOpen} writerReady={writerReady} onClose={() => setNewWeekOpen(false)} onChanged={() => void load()} onToast={onToast} />

      <ConfirmDialog
        isOpen={confirmLog}
        danger={false}
        title="Log to sheet"
        message={`Copy "${film?.title ?? ""}" to the Drive folder and add it to the Content Schedule sheet with the next free posting slot. Logging again updates the same row.`}
        confirmLabel="LOG IT"
        onCancel={() => setConfirmLog(false)}
        onConfirm={() => {
          setConfirmLog(false);
          void run("log");
        }}
      />
    </div>
  );
}

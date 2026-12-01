"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { drawCharacterSprite, drawPixelText, ROLE_PALETTES } from "@/components/office/pixelSprites";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import type { ToastItem } from "@/components/ui/ToastContainer";
import {
  FILM_STAGES,
  STAGE_LABEL,
  STUDIO_DESKS,
  STUDIO_GRID,
  stageIndex,
  type FilmStage,
  type FilmSummary,
  type LogResult,
} from "@/shared/peStudio";

const ORANGE = "#FF5A1F";
const BLUE = "#168BFF";
const INK = "#171B22";
const KIND_COLOR = { ai: ORANGE, script: BLUE, human: "#F4F4F0" } as const;

const W = STUDIO_GRID.cols * STUDIO_GRID.tile;
const H = STUDIO_GRID.rows * STUDIO_GRID.tile;

/** One frame of the studio floor. `stage` lights the desks whose work the selected film already has. */
function drawStudio(ctx: CanvasRenderingContext2D, frame: number, stage: FilmStage | null): void {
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
  drawPixelText(ctx, stage ? `FILM: ${STAGE_LABEL[stage]}` : "NO FILM SELECTED", T * 9 + 10, 16, "#F4F4F0");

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
    const done = reached >= stageIndex(d.doneAt);
    ctx.fillStyle = done ? "#2dd4bf" : "#35607f";
    ctx.fillRect(x + 16, y + 5, 16, 7);
    // status diode and kind tag
    ctx.fillStyle = done ? "#22c55e" : "#4b5563";
    ctx.fillRect(x - 5, y + 6, 4, 4);
    ctx.fillStyle = KIND_COLOR[d.kind];
    ctx.fillRect(x - 5, y + 12, 4, 2);
    // character sitting behind the desk, idle
    drawCharacterSprite(ctx, ROLE_PALETTES[d.look], x + 12, y - 26, "idle", frame, "typing", "down");
    // name plate
    drawPixelText(ctx, d.code, x + 2, y + T + 8, "#F4F4F0");
    drawPixelText(ctx, d.name, x + 2, y + T + 15, "#9aa3b2");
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

function StudioFloor({ stage }: { stage: FilmStage | null }) {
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
    const t = setInterval(() => setFrame((f) => (f + 1) % 8), 450);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStudio(ctx, frame, stage);
  }, [frame, stage, scale]);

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

export interface PeStudioViewProps {
  onToast: (type: ToastItem["type"], title: string, message: string) => void;
}

export function PeStudioView({ onToast }: PeStudioViewProps) {
  const [films, setFilms] = useState<FilmSummary[]>([]);
  const [sheetConfigured, setSheetConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "dry-run" | "log" | "link">(null);
  const [confirmLog, setConfirmLog] = useState(false);
  const [preview, setPreview] = useState<LogResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/pe-studio/films", { cache: "no-store" });
      const data = await res.json();
      setFilms(data.films ?? []);
      setSheetConfigured(!!data.sheetConfigured);
    } catch {
      onToast("error", "Studio", "Could not read the film folders.");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const canLog = !!film && film.files.post && film.files.video && sheetConfigured;
  const blocker = !film
    ? ""
    : !film.files.post
      ? "No post.json yet, so there is nothing to log."
      : !film.files.video
        ? "No final video in this folder yet."
        : !sheetConfigured
          ? "Set PE_SHEET_WEBHOOK_URL, PE_SHEET_SECRET and PE_DRIVE_DIR in .env."
          : "";

  return (
    <div className="flex-1 min-h-0 flex gap-3" data-testid="pe-studio-view">
      <StudioFloor stage={film?.stage ?? null} />

      <aside className="w-80 shrink-0 min-h-0 flex flex-col bg-[#0b0d19] border border-[#272a3b] rounded" aria-label="Films">
        <div className="flex items-center justify-between px-3 py-2 border-b border-[#272a3b]">
          <span className="font-mono text-label-sm text-outline uppercase tracking-wider">Films ({films.length})</span>
          <button onClick={() => void load()} className="font-mono text-label-xs text-primary hover:underline" disabled={loading}>
            {loading ? "READING..." : "REFRESH"}
          </button>
        </div>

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

"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { CELL_H, CELL_W, cellOrigin, createSim, drawOffice, H, PLATE, stepSim, think, visit, W, type Dept, type Sim } from "@/components/studio/officeArt";
import { RUN_STAGE_INFO, type StudioRunEvent } from "@/shared/peStudio";
import { DEPT_INFO, DEPTS, type DeptId } from "@/shared/studio/model";

/**
 * The pixel office: nine departments in a 3x3 floor plan. It is the studio's front door: every desk is a real link to its
 * module (as an HTML link laid over the picture, so keyboards and screen readers get them too), and the badges show real
 * counts. The picture is drawn on one small canvas and scaled with crisp pixels.
 *
 * The people walk and talk: they wander to the coffee machine and to each other's desks with short ambient lines, and real
 * studio events (a stage starting or finishing, a film done, from /api/pe-studio/events) send them to the right desk with the
 * real words. Reduced motion: a still picture, no walking.
 */

// which desk does each film stage's work
const STAGE_DESK: Record<string, Dept> = { voice: "script", draw: "animation", sound: "editing", render: "editing", qc: "analytics", thumb: "thumbnail" };

// the picture is drawn by officeArt.ts (Lemo, 16-bit Pixel RPG style); see assets/office-art/TREATMENT.md
const room = (i: number) => {
  const [x, y] = cellOrigin(i);
  return { left: `${((x - 2) / W) * 100}%`, top: `${((y - 7) / H) * 100}%`, width: `${((CELL_W + 2) / W) * 100}%`, height: `${((CELL_H + 8) / H) * 100}%` };
};

export function OfficeMap({ counts, reduceMotion = false }: { counts: Partial<Record<DeptId, number>>; reduceMotion?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<DeptId | null>(null);
  const simRef = useRef<Sim | null>(null);
  const live = useRef({ counts, hover });
  live.current = { counts, hover };

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const still = reduceMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      drawOffice(ctx, 0, { counts, hover });
      return;
    }
    const sim = createSim(true);
    simRef.current = sim;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      stepSim(sim, Math.min(0.1, (now - last) / 1000));
      last = now;
      drawOffice(ctx, Math.floor(sim.t * 2), { counts: live.current.counts, hover: live.current.hover, sim });
    };
    tick();
    const timer = setInterval(tick, 66);

    // real studio events
    let lastEnded: { desk: Dept; label: string } | null = null;
    const es = new EventSource("/api/pe-studio/events");
    es.onmessage = (m) => {
      let msg: { kind: string; event?: StudioRunEvent };
      try {
        msg = JSON.parse(m.data);
      } catch {
        return;
      }
      const e = msg.event;
      if (!e) return;
      const desk = e.stage ? STAGE_DESK[e.stage] : undefined;
      const label = e.stage ? RUN_STAGE_INFO[e.stage].label : "";
      if (e.type === "run:start") {
        visit(sim, "director", "script", "NEW FILM", "ON IT");
      } else if (e.type === "stage:start" && desk) {
        if (lastEnded && lastEnded.desk !== desk) visit(sim, lastEnded.desk, desk, `${lastEnded.label} DONE`, "ON IT");
        lastEnded = null;
        think(sim, desk, label);
      } else if (e.type === "stage:end" && desk) {
        think(sim, desk, null);
        if (e.status === "done") lastEnded = { desk, label };
      } else if (e.type === "run:end") {
        for (const d of Object.values(STAGE_DESK)) think(sim, d, null);
        if (lastEnded) visit(sim, lastEnded.desk, "director", "FILM DONE", "NICE");
        lastEnded = null;
      }
    };
    return () => {
      clearInterval(timer);
      es.close();
      simRef.current = null;
    };
  }, [reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  // the still picture follows counts and hover
  useEffect(() => {
    if (simRef.current) return;
    const ctx = ref.current?.getContext("2d");
    if (ctx) drawOffice(ctx, 0, { counts, hover });
  }, [counts, hover]);

  return (
    <div className="relative w-full select-none" style={{ aspectRatio: `${W} / ${H}`, containerType: "inline-size" }}>
      <canvas ref={ref} width={W} height={H} className="pe-pixel w-full h-full block rounded border-2 border-[var(--pe-line)]" role="img" aria-label="The Pocket Engineer studio floor with nine departments" />
      {/* desk name tags: real text (the pixel font was too small to read) */}
      {DEPTS.map((dept, i) => {
        const n = counts[dept] ?? 0;
        const [x, y] = cellOrigin(i);
        return (
          <div
            key={`tag-${dept}`}
            aria-hidden
            className="pointer-events-none absolute flex items-stretch overflow-hidden rounded-[3px] border border-[var(--pe-orange)] bg-[var(--pe-navy)] font-bold leading-none tracking-wide text-white shadow"
            style={{ left: `${((x + 2) / W) * 100}%`, top: `${((y - 9) / H) * 100}%`, fontSize: "max(9px, 1.8cqw)" }}
          >
            <span className={`px-[0.45em] py-[0.3em] ${hover === dept ? "text-[var(--pe-orange)]" : ""}`}>{PLATE[dept]}</span>
            {n > 0 && <span className="bg-[var(--pe-orange)] px-[0.45em] py-[0.3em]">{Math.min(n, 99)}</span>}
          </div>
        );
      })}
      {DEPTS.map((dept, i) => {
        const n = counts[dept] ?? 0;
        return (
          <Link
            key={dept}
            href={DEPT_INFO[dept].href}
            aria-label={`${DEPT_INFO[dept].label}: ${DEPT_INFO[dept].what}${n ? `, ${n} waiting` : ""}`}
            title={DEPT_INFO[dept].what}
            onMouseEnter={() => setHover(dept)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(dept)}
            onBlur={() => setHover(null)}
            className="absolute rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--pe-blue)]"
            style={room(i)}
          />
        );
      })}
    </div>
  );
}

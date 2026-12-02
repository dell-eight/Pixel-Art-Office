"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { drawCharacterSprite, drawPixelText, ROLE_PALETTES } from "@/components/office/pixelSprites";
import { DEPT_INFO, DEPTS, type DeptId } from "@/shared/studio/model";

/**
 * The pixel office: nine departments in a 3x3 floor plan. It is the studio's front door: every desk is a real link to its
 * module (as an HTML link laid over the picture, so keyboards and screen readers get them too), and the badges show real
 * counts. The picture is drawn on one small canvas and scaled with crisp pixels.
 */

const ROOM_W = 160;
const ROOM_H = 96;
const W = ROOM_W * 3;
const H = ROOM_H * 3;

const LOOK: Record<DeptId, keyof typeof ROLE_PALETTES> = {
  director: "producer",
  research: "artDirector",
  script: "scriptwriter",
  animation: "animator",
  editing: "editor",
  thumbnail: "illustrator",
  publishing: "socialManager",
  analytics: "voiceActor",
  finance: "producer",
};

const FLOOR: Record<DeptId, [string, string]> = {
  director: ["#1d2a40", "#22314a"],
  research: ["#1a2b3a", "#1f3345"],
  script: ["#2a2438", "#30293f"],
  animation: ["#1a2f33", "#1f383c"],
  editing: ["#2b2a3e", "#313047"],
  thumbnail: ["#33261f", "#3a2c24"],
  publishing: ["#1f3128", "#25392f"],
  analytics: ["#1a2a3f", "#1f3149"],
  finance: ["#33301a", "#3a3720"],
};

/** What stands on each desk, so the rooms read differently at a glance. */
function drawProp(ctx: CanvasRenderingContext2D, dept: DeptId, x: number, y: number) {
  const r = (px: number, py: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x + px, y + py, w, h);
  };
  switch (dept) {
    case "director": // a board with pins
      r(100, 26, 38, 26, "#e2e8f0");
      r(103, 30, 8, 6, "#ff5a1f");
      r(114, 30, 8, 6, "#168bff");
      r(125, 30, 8, 6, "#22c55e");
      r(103, 40, 30, 2, "#64748b");
      break;
    case "research": // shelves of books
      r(104, 24, 34, 3, "#8b6b4a");
      r(104, 40, 34, 3, "#8b6b4a");
      for (let i = 0; i < 6; i++) r(106 + i * 5, 14, 4, 10, ["#ff5a1f", "#168bff", "#fbbf24"][i % 3]);
      for (let i = 0; i < 6; i++) r(106 + i * 5, 30, 4, 10, ["#22c55e", "#f8fafc", "#ff5a1f"][i % 3]);
      break;
    case "script": // a paper stack
      r(108, 36, 20, 14, "#f8fafc");
      r(110, 34, 20, 14, "#e2e8f0");
      r(113, 38, 14, 1, "#64748b");
      r(113, 41, 12, 1, "#64748b");
      break;
    case "animation": // a gear
      r(110, 30, 18, 18, "#64748b");
      r(114, 34, 10, 10, "#1d2a40");
      r(116, 26, 6, 4, "#64748b");
      r(116, 48, 6, 4, "#64748b");
      r(106, 36, 4, 6, "#ff5a1f");
      break;
    case "editing": // a timeline
      r(100, 34, 40, 14, "#0b1220");
      r(103, 37, 14, 3, "#ff5a1f");
      r(119, 37, 10, 3, "#168bff");
      r(103, 42, 22, 3, "#168bff");
      break;
    case "thumbnail": // a framed picture
      r(106, 22, 26, 34, "#f8fafc");
      r(109, 25, 20, 28, "#168bff");
      r(113, 36, 12, 10, "#ff5a1f");
      break;
    case "publishing": // a calendar
      r(104, 24, 32, 30, "#f8fafc");
      r(104, 24, 32, 7, "#ff5a1f");
      for (let i = 0; i < 12; i++) r(107 + (i % 4) * 7, 34 + Math.floor(i / 4) * 6, 4, 3, i === 5 ? "#168bff" : "#94a3b8");
      break;
    case "analytics": // bars
      r(104, 24, 34, 30, "#0b1220");
      [8, 14, 11, 19, 15].forEach((h, i) => r(107 + i * 6, 52 - h, 4, h, i === 3 ? "#ff5a1f" : "#168bff"));
      break;
    case "finance": // coins
      r(108, 44, 14, 5, "#fbbf24");
      r(108, 39, 14, 5, "#f59e0b");
      r(124, 46, 12, 4, "#fbbf24");
      r(112, 34, 6, 4, "#fde68a");
      break;
  }
}

function draw(ctx: CanvasRenderingContext2D, frame: number, counts: Partial<Record<DeptId, number>>, hover: DeptId | null) {
  ctx.imageSmoothingEnabled = false;
  DEPTS.forEach((dept, i) => {
    const x = (i % 3) * ROOM_W;
    const y = Math.floor(i / 3) * ROOM_H;
    const [a, b] = FLOOR[dept];
    for (let ty = 0; ty < ROOM_H / 8; ty++) for (let tx = 0; tx < ROOM_W / 8; tx++) {
      ctx.fillStyle = (tx + ty) % 2 ? a : b;
      ctx.fillRect(x + tx * 8, y + ty * 8, 8, 8);
    }
    // back wall and baseboard
    ctx.fillStyle = "#0e1626";
    ctx.fillRect(x, y, ROOM_W, 18);
    ctx.fillStyle = "#2a3850";
    ctx.fillRect(x, y + 18, ROOM_W, 2);
    // window
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(x + 8, y + 3, 22, 12);
    ctx.fillStyle = frame % 4 < 2 ? "#168bff" : "#38a0ff";
    ctx.fillRect(x + 10, y + 5, 18, 8);
    drawProp(ctx, dept, x, y);
    // the desk and its monitor
    ctx.fillStyle = "#2b3a54";
    ctx.fillRect(x + 36, y + 56, 64, 16);
    ctx.fillStyle = "#3b4d6b";
    ctx.fillRect(x + 36, y + 56, 64, 3);
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(x + 56, y + 40, 24, 16);
    const live = (counts[dept] ?? 0) > 0;
    ctx.fillStyle = live ? (frame % 2 ? "#168bff" : "#38a0ff") : "#35607f";
    ctx.fillRect(x + 58, y + 42, 20, 12);
    // the worker
    drawCharacterSprite(ctx, ROLE_PALETTES[LOOK[dept]], x + 62, y + 18, live ? "working" : "idle", frame, "typing", "down");
    // plate and count
    drawPixelText(ctx, DEPT_INFO[dept].label.replace("'s", ""), x + 6, y + ROOM_H - 10, hover === dept ? "#ffffff" : "#cbd5e1");
    const n = counts[dept] ?? 0;
    if (n > 0) {
      const t = String(Math.min(n, 99));
      ctx.fillStyle = "#ff5a1f";
      ctx.fillRect(x + ROOM_W - 8 - (t.length * 4 + 4), y + 24, t.length * 4 + 4, 9);
      drawPixelText(ctx, t, x + ROOM_W - 6 - t.length * 4, y + 26, "#ffffff");
    }
    if (hover === dept) {
      ctx.strokeStyle = "#ff5a1f";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, ROOM_W - 2, ROOM_H - 2);
    } else {
      ctx.strokeStyle = "#0b1220";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, ROOM_W - 1, ROOM_H - 1);
    }
  });
}

export function OfficeMap({ counts, reduceMotion = false }: { counts: Partial<Record<DeptId, number>>; reduceMotion?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [frame, setFrame] = useState(0);
  const [hover, setHover] = useState<DeptId | null>(null);

  useEffect(() => {
    if (reduceMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % 8), 500);
    return () => clearInterval(t);
  }, [reduceMotion]);

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) draw(ctx, frame, counts, hover);
  }, [frame, counts, hover]);

  return (
    <div className="relative w-full select-none" style={{ aspectRatio: `${W} / ${H}` }}>
      <canvas ref={ref} width={W} height={H} className="pe-pixel w-full h-full block rounded border-2 border-[var(--pe-line)]" role="img" aria-label="The Pocket Engineer studio floor with nine departments" />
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
            style={{ left: `${((i % 3) / 3) * 100}%`, top: `${(Math.floor(i / 3) / 3) * 100}%`, width: `${100 / 3}%`, height: `${100 / 3}%` }}
          />
        );
      })}
    </div>
  );
}

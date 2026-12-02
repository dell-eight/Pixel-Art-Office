"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { drawOffice, H, ROOM_H, ROOM_W, roomOrigin, W } from "@/components/studio/officeArt";
import { DEPT_INFO, DEPTS, type DeptId } from "@/shared/studio/model";

/**
 * The pixel office: nine departments in a 3x3 floor plan. It is the studio's front door: every desk is a real link to its
 * module (as an HTML link laid over the picture, so keyboards and screen readers get them too), and the badges show real
 * counts. The picture is drawn on one small canvas and scaled with crisp pixels.
 */

// the picture is drawn by officeArt.ts (Lemo, 16-bit Pixel RPG style); see assets/office-art/TREATMENT.md
const room = (i: number) => {
  const [x, y] = roomOrigin(i);
  return { left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, width: `${(ROOM_W / W) * 100}%`, height: `${(ROOM_H / H) * 100}%` };
};

export function OfficeMap({ counts, reduceMotion = false }: { counts: Partial<Record<DeptId, number>>; reduceMotion?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [frame, setFrame] = useState(0);
  const [hover, setHover] = useState<DeptId | null>(null);

  useEffect(() => {
    if (reduceMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % 4), 500);
    return () => clearInterval(t);
  }, [reduceMotion]);

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) drawOffice(ctx, frame, { counts, hover });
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
            style={room(i)}
          />
        );
      })}
    </div>
  );
}

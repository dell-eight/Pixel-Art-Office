"use client";

import React, { useEffect, useRef } from "react";
import { ROLE_WORK_ACTION, type EmployeeAnimState } from "@/shared/officeState";
import type { EmployeeStatus, Role } from "@/shared/roster";
import { drawCharacterSprite, ROLE_PALETTES } from "./pixelSprites";

export interface PixelAvatarProps {
  role: Role;
  status?: EmployeeStatus | EmployeeAnimState | string;
  jobState?: string;
  /** Integer pixel scale factor applied to the 16x24 sprite canvas. Defaults to 2 (32x48). */
  scale?: number;
  className?: string;
}

function mapStatusToAnim(status?: string, jobState?: string): EmployeeAnimState {
  if (status === "error") return "error";
  if (status === "waiting") return "waiting";
  if (status === "walking") return "walking";
  if (status === "working" || status === "thinking") return "working";
  if (status === "celebrating" || (status === "done" && jobState === "DONE")) return "celebrating";
  return "idle";
}

/** Crisp integer-scaled 16x24 pixel portrait of an employee in their current state. */
export function PixelAvatar({
  role,
  status,
  jobState,
  scale = 2,
  className = "",
}: PixelAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const intScale = Math.max(1, Math.floor(scale));
  const width = 24 * intScale;
  const height = 32 * intScale;
  const anim = mapStatusToAnim(status, jobState);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(intScale, 0, 0, intScale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    const palette = ROLE_PALETTES[role] ?? ROLE_PALETTES.producer;
    drawCharacterSprite(ctx, palette, 0, 0, anim, 0, ROLE_WORK_ACTION[role], "down");
  }, [anim, height, intScale, role, width]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ width, height }}
      aria-hidden="true"
      className={`pixelated shrink-0 block ${className}`}
    />
  );
}

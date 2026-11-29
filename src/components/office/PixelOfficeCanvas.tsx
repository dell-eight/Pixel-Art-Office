"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { GateReviewSubmission } from "@/components/gates/GateReviewPanel";
import type { StudioEvent } from "@/server/pipeline/events";
import { computeIntegerScale, SPRITE_CADENCE, stepFrame } from "@/shared/motion";
import {
  BASE_HEIGHT,
  BASE_WIDTH,
  DESK_BY_ROLE,
  DESK_STATIONS,
  GATE_DOORS,
  OFFICE_PROPS,
} from "@/shared/officeGrid";
import {
  applyStudioEventToFloor,
  CELEBRATION_MS,
  createInitialOfficeSceneState,
  getDayNightAmbience,
  getEmployeePlacementState,
  stepOfficeScene,
  syncSceneWithSnapshot,
  type EmployeeAnimState,
  type OfficeSceneState,
} from "@/shared/officeState";
import { ROLES, type EmployeeStatus, type Role } from "@/shared/roster";
import {
  COURIER_PALETTE,
  drawCharacterSprite,
  drawDeskStation,
  drawEmptyDeskChair,
  drawGateDoor,
  drawOfficeArchitecture,
  drawOfficeProp,
  drawPixelText,
  ROLE_PALETTES,
} from "./pixelSprites";

export interface CanvasEmployeeSnapshot {
  id: Role;
  name: string;
  title: string;
  desk: string;
  prop: string;
  status: EmployeeStatus;
  progress?: number;
  taskMessage?: string;
}

export interface CanvasGateSnapshot {
  name: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW";
  label: string;
  isWaiting: boolean;
  jobId?: string;
}

export interface PixelOfficeCanvasProps {
  employees: CanvasEmployeeSnapshot[];
  gates: CanvasGateSnapshot[];
  selectedEmployee: Role | null;
  activeJobId?: string;
  activeJobState?: string;
  /** Monotonic SSE event queue entries pushed as live studio events arrive. */
  incomingEvents?: { seq: number; event: StudioEvent }[];
  isPaused?: boolean;
  budgetMtdPhp?: number;
  budgetCapPhp?: number;
  onSelectEmployee: (role: Role) => void;
  onOpenGateModal: (jobId: string, gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW") => void;
  onGateSubmit: (
    jobId: string,
    gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW",
    payload: GateReviewSubmission,
  ) => Promise<void> | void;
  onRetryJob?: () => Promise<void> | void;
  onAmbienceChange?: (label: string, timeText: string) => void;
}

type HoverTarget =
  | { kind: "employee"; role: Role; anim: EmployeeAnimState; progress: number; taskMessage?: string }
  | { kind: "gate"; gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW"; label: string; isWaiting: boolean };

function formatAnimLabel(anim: EmployeeAnimState, progress: number): string {
  switch (anim) {
    case "working":
      return progress > 0 && progress < 100 ? `WORKING ${progress}%` : "WORKING";
    case "walking":
      return "WALKING";
    case "waiting":
      return "WAITING AT GATE";
    case "celebrating":
      return "CELEBRATING";
    case "error":
      return "ERROR (!)";
    default:
      return "IDLE";
  }
}

export function PixelOfficeCanvas({
  employees,
  gates,
  selectedEmployee,
  activeJobId,
  activeJobState,
  incomingEvents,
  isPaused = false,
  budgetMtdPhp = 0,
  budgetCapPhp = 6000,
  onSelectEmployee,
  onOpenGateModal,
  onGateSubmit,
  onRetryJob,
  onAmbienceChange,
}: PixelOfficeCanvasProps) {
  const measureRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<OfficeSceneState>(createInitialOfficeSceneState());
  const lastEventSeqRef = useRef<number>(0);
  const currentTintRef = useRef<[number, number, number, number]>([15, 23, 42, 0.05]);
  const lastElapsedRef = useRef<number>(0);

  const [scale, setScale] = useState<number>(2);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ left: number; bottom?: number; top?: number }>({
    left: 0,
  });
  const celebrationTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Clear celebration timer on unmount
  useEffect(() => {
    return () => {
      if (celebrationTimerRef.current) {
        clearTimeout(celebrationTimerRef.current);
        celebrationTimerRef.current = null;
      }
    };
  }, []);

  // Latest prop refs read inside single RAF loop without tearing down loop per render
  const propsRef = useRef({
    employees,
    gates,
    selectedEmployee,
    activeJobId,
    activeJobState,
    isPaused,
    reducedMotion,
    hoverTarget,
    budgetMtdPhp,
    budgetCapPhp,
  });
  propsRef.current = {
    employees,
    gates,
    selectedEmployee,
    activeJobId,
    activeJobState,
    isPaused,
    reducedMotion,
    hoverTarget,
    budgetMtdPhp,
    budgetCapPhp,
  };

  // Track prefers-reduced-motion live
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Whole-number integer responsive scaling against stage container bounds
  useEffect(() => {
    const el = measureRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateScale = (w: number, h: number) => {
      const next = computeIntegerScale(w, h, BASE_WIDTH, BASE_HEIGHT);
      setScale((prev) => (prev === next ? prev : next));
    };
    const rect = el.getBoundingClientRect();
    updateScale(rect.width, rect.height);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        updateScale(entry.contentRect.width, entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Apply live SSE studio events monotonically onto the scene graph
  useEffect(() => {
    if (!incomingEvents || incomingEvents.length === 0) return;
    for (const item of incomingEvents) {
      if (item.seq <= lastEventSeqRef.current) continue;
      lastEventSeqRef.current = item.seq;
      sceneRef.current = applyStudioEventToFloor(sceneRef.current, item.event, {
        reducedMotion,
      });
      if (item.event.type === "job:done") {
        if (celebrationTimerRef.current) clearTimeout(celebrationTimerRef.current);
        celebrationTimerRef.current = setTimeout(() => {
          for (const role of ROLES) {
            const emp = sceneRef.current.employees[role];
            if (emp && emp.anim === "celebrating") {
              emp.anim = "idle";
              emp.facing = "down";
            }
          }
          sceneRef.current.paperPlane = { active: false, progress: 0 };
        }, CELEBRATION_MS);
      }
    }
  }, [incomingEvents, reducedMotion]);

  // Reconcile DB/polled snapshot cleanly
  useEffect(() => {
    syncSceneWithSnapshot(sceneRef.current, employees, gates, activeJobState, reducedMotion);
  }, [activeJobState, employees, gates, reducedMotion]);

  // Draw one complete frame onto canvas at exact integer transform
  const renderCanvasFrame = useCallback(
    (elapsedMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const scene = sceneRef.current;
      const {
        selectedEmployee: selRole,
        reducedMotion: reduce,
        hoverTarget: hovered,
      } = propsRef.current;

      const now = new Date();
      const ambience = getDayNightAmbience(now);
      const monitorFrame = stepFrame(
        elapsedMs,
        SPRITE_CADENCE.monitor.frames,
        SPRITE_CADENCE.monitor.cycleMs,
        reduce,
      );

      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.imageSmoothingEnabled = false;

      // 1. Architecture, sky window, real-time clock, partition wall & launch plane
      drawOfficeArchitecture(ctx, ambience, now, monitorFrame, scene.paperPlane, reduce);

      // 2. Unlabeled cozy decorative props
      for (const prop of OFFICE_PROPS) {
        drawOfficeProp(ctx, prop, monitorFrame, reduce);
      }

      // 3. Employee desks & role props
      for (const desk of DESK_STATIONS) {
        const actor = scene.employees[desk.role];
        const isHoveredDesk = hovered?.kind === "employee" && hovered.role === desk.role;
        drawDeskStation(
          ctx,
          desk,
          actor.anim,
          actor.completed,
          selRole === desk.role,
          isHoveredDesk,
          actor.progress,
          monitorFrame,
          reduce,
          propsRef.current.budgetMtdPhp,
        );

        // When employee is walking or at gate, leave empty desk chair visible at desk
        const placement = getEmployeePlacementState(actor, desk.seat);
        if (placement === "walking" || placement === "atGate") {
          drawEmptyDeskChair(ctx, desk.seat.col * 16, desk.seat.row * 16);
        }
      }

      // 4. Sliding Gate 1 & Gate 2 doors
      for (const gateSpec of GATE_DOORS) {
        const door = scene.doors[gateSpec.name];
        const isHoveredGate = hovered?.kind === "gate" && hovered.gate === gateSpec.name;
        drawGateDoor(
          ctx,
          door,
          gateSpec.code,
          gateSpec.frameCols[0],
          gateSpec.doorTile.row,
          isHoveredGate,
          elapsedMs,
          reduce,
        );
      }

      // 5. Y-sorted entities (deduped strictly by employee role ID: exactly ONE sprite per employee)
      type DrawableEntity = {
        id: string;
        sortY: number;
        draw: () => void;
      };

      const entityMap = new Map<string, DrawableEntity>();

      for (const role of ROLES) {
        const actor = scene.employees[role];
        entityMap.set(role, {
          id: role,
          sortY: actor.py,
          draw: () => {
            const cadence = SPRITE_CADENCE[actor.anim] ?? SPRITE_CADENCE.idle;
            const frame = stepFrame(elapsedMs, cadence.frames, cadence.cycleMs, reduce);
            drawCharacterSprite(
              ctx,
              ROLE_PALETTES[role],
              actor.px - 4,
              actor.py - 16,
              actor.anim,
              frame,
              actor.workAction,
              actor.facing,
            );
            if (selRole === role) {
              ctx.fillStyle = "#4edea3";
              ctx.fillRect(Math.round(actor.px + 5), Math.round(actor.py + 15), 6, 1);
            }
          },
        });
      }

      if (scene.courier.active) {
        const c = scene.courier;
        entityMap.set("courier", {
          id: "courier",
          sortY: c.py + 1,
          draw: () => {
            const cFrame = stepFrame(
              elapsedMs,
              SPRITE_CADENCE.walking.frames,
              SPRITE_CADENCE.walking.cycleMs,
              reduce,
            );
            drawCharacterSprite(
              ctx,
              COURIER_PALETTE,
              c.px - 4,
              c.py - 16,
              "walking",
              cFrame,
              "launching",
              c.facing,
              { isCourier: true },
            );
          },
        });
      }

      const entities = Array.from(entityMap.values()).sort((a, b) => a.sortY - b.sortY);
      for (const ent of entities) ent.draw();

      // 6. Smooth Local-time day/night room tint OR budget warning tint transition
      const curSpend = propsRef.current.budgetMtdPhp || 0;
      const curCap = propsRef.current.budgetCapPhp || 6000;
      const bRatio = curCap > 0 ? curSpend / curCap : 0;
      const activeState = propsRef.current.activeJobState;
      const isBudgetPaused = activeState === "PAUSED_BUDGET" || bRatio >= 1.0;

      let targetR = 255, targetG = 221, targetB = 184, targetA = 0.04;
      if (isBudgetPaused) {
        targetR = 220; targetG = 38; targetB = 38; targetA = 0.22;
      } else if (bRatio >= 0.8) {
        targetR = 245; targetG = 158; targetB = 11; targetA = 0.18;
      } else {
        const m = ambience.floorTintRgba.match(/rgba?\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/);
        if (m) {
          targetR = Number(m[1]); targetG = Number(m[2]); targetB = Number(m[3]); targetA = Number(m[4]);
        }
      }

      const dt = Math.max(1, Math.min(100, elapsedMs - lastElapsedRef.current));
      lastElapsedRef.current = elapsedMs;
      const lerpFactor = reduce ? 1 : Math.min(1, dt / 400); // 400ms smooth transition
      const curTint = currentTintRef.current;
      curTint[0] += (targetR - curTint[0]) * lerpFactor;
      curTint[1] += (targetG - curTint[1]) * lerpFactor;
      curTint[2] += (targetB - curTint[2]) * lerpFactor;
      curTint[3] += (targetA - curTint[3]) * lerpFactor;

      ctx.fillStyle = `rgba(${Math.round(curTint[0])}, ${Math.round(curTint[1])}, ${Math.round(curTint[2])}, ${curTint[3].toFixed(3)})`;
      ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);

      if (isBudgetPaused) {
        // Flashing retro warning banner
        const bannerW = 212;
        const bannerH = 14;
        const bx = Math.round((BASE_WIDTH - bannerW) / 2);
        const by = 8;
        const flash = monitorFrame % 2 === 0;

        ctx.fillStyle = flash ? "#ef4444" : "#7f1d1d";
        ctx.fillRect(bx - 1, by - 1, bannerW + 2, bannerH + 2);
        ctx.fillStyle = "#0b0d19";
        ctx.fillRect(bx, by, bannerW, bannerH);

        // Warning badges at ends
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(bx + 2, by + 2, 4, bannerH - 4);
        ctx.fillRect(bx + bannerW - 6, by + 2, 4, bannerH - 4);

        drawPixelText(
          ctx,
          "BUDGET PAUSED - MONTHLY CAP REACHED",
          bx + 10,
          by + 5,
          flash ? "#ffffff" : "#fca5a5",
        );
      }
    },
    [scale],
  );

  // Publish ambience & real time to the parent status strip every 15s (or on mount)
  useEffect(() => {
    if (!onAmbienceChange) return;
    const emit = () => {
      const now = new Date();
      const amb = getDayNightAmbience(now);
      const t = now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
      onAmbienceChange(amb.label, t);
    };
    emit();
    const timer = setInterval(emit, 15_000);
    return () => clearInterval(timer);
  }, [onAmbienceChange]);

  // Single 60fps requestAnimationFrame loop; pauses on hidden tab & stops on prefers-reduced-motion
  useEffect(() => {
    if (reducedMotion) {
      stepOfficeScene(sceneRef.current, 0, { reducedMotion: true });
      renderCanvasFrame(0);
      const minTick = setInterval(() => renderCanvasFrame(0), 30_000);
      return () => clearInterval(minTick);
    }

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;
    let stopped = false;

    const tick = (ts: number) => {
      if (stopped || document.hidden) return;
      const dt = ts - lastTs;
      lastTs = ts;
      if (!propsRef.current.isPaused) {
        elapsed += dt;
        stepOfficeScene(sceneRef.current, dt, { reducedMotion: false });
      }
      renderCanvasFrame(elapsed);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (document.hidden || stopped) return;
      cancelAnimationFrame(rafId);
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
      } else {
        startLoop();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    renderCanvasFrame(0);
    startLoop();

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [reducedMotion, renderCanvasFrame]);

  // Hit-testing from pointer coordinates into 304x272 scene space
  const hitTestBasePoint = useCallback((bx: number, by: number): HoverTarget | null => {
    const scene = sceneRef.current;

    // Check moving/standing employee sprites first (top-to-bottom reverse sort)
    const sortedRoles = [...ROLES].sort((a, b) => scene.employees[b].py - scene.employees[a].py);
    for (const role of sortedRoles) {
      const actor = scene.employees[role];
      const left = actor.px - 4;
      const right = actor.px + 20;
      const top = actor.py - 16;
      const bottom = actor.py + 16;
      if (bx >= left && bx <= right && by >= top && by <= bottom) {
        return {
          kind: "employee",
          role,
          anim: actor.anim,
          progress: actor.progress,
          taskMessage: actor.taskMessage,
        };
      }
    }

    // Check Gate 1 & Gate 2 doors across their doorway + GATE plaque
    for (const gateSpec of GATE_DOORS) {
      const gx0 = gateSpec.frameCols[0] * 16 - 22;
      const gx1 = (gateSpec.frameCols[1] + 1) * 16;
      const gy0 = gateSpec.doorTile.row * 16 - 2;
      const gy1 = (gateSpec.doorTile.row + 1) * 16 + 2;
      if (bx >= gx0 && bx <= gx1 && by >= gy0 && by <= gy1) {
        const door = scene.doors[gateSpec.name];
        return {
          kind: "gate",
          gate: gateSpec.name,
          label: gateSpec.label,
          isWaiting: door.waiting,
        };
      }
    }

    // Check solid desk footprints so clicking anywhere on a workstation selects its owner
    for (const role of ROLES) {
      const d = DESK_BY_ROLE[role].deskRect;
      const dx0 = d.col * 16;
      const dy0 = d.row * 16;
      const dx1 = dx0 + d.w * 16;
      const dy1 = dy0 + d.h * 16;
      if (bx >= dx0 && bx <= dx1 && by >= dy0 && by <= dy1) {
        const actor = scene.employees[role];
        return {
          kind: "employee",
          role,
          anim: actor.anim,
          progress: actor.progress,
          taskMessage: actor.taskMessage,
        };
      }
    }

    return null;
  }, []);

  const pointerToBase = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    return {
      localX,
      localY,
      bx: localX / scale,
      by: localY / scale,
    };
  };

  const anchorTooltipForTarget = useCallback(
    (target: HoverTarget): { left: number; bottom?: number; top?: number } => {
      const sW = BASE_WIDTH * scale;
      const sH = BASE_HEIGHT * scale;
      const tipW = 164;
      if (target.kind === "employee") {
        const desk = DESK_BY_ROLE[target.role];
        const deskRightPx = (desk.deskRect.col + desk.deskRect.w) * 16 * scale;
        const deskLeftPx = desk.deskRect.col * 16 * scale;
        let left: number;
        if (deskRightPx + tipW + 8 <= sW) {
          left = deskRightPx + 8;
        } else {
          left = Math.max(6, deskLeftPx - tipW - 8);
        }
        const top = Math.max(8, Math.min(sH - 90, desk.deskRect.row * 16 * scale));
        return { left, top };
      }
      const gateSpec = GATE_DOORS.find((g) => g.name === target.gate) ?? GATE_DOORS[0];
      const doorRightPx = (gateSpec.frameCols[1] + 1) * 16 * scale;
      const doorLeftPx = gateSpec.frameCols[0] * 16 * scale;
      let left: number;
      if (doorRightPx + tipW + 8 <= sW) {
        left = doorRightPx + 8;
      } else {
        left = Math.max(6, doorLeftPx - tipW - 8);
      }
      const top = Math.max(8, Math.min(sH - 80, gateSpec.doorTile.row * 16 * scale - 6));
      return { left, top };
    },
    [scale],
  );

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { bx, by } = pointerToBase(e);
    const target = hitTestBasePoint(bx, by);
    setHoverTarget(target);
    if (target) {
      setTooltipPos(anchorTooltipForTarget(target));
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { bx, by } = pointerToBase(e);
    const target = hitTestBasePoint(bx, by);
    if (!target) return;
    if (target.kind === "employee") {
      onSelectEmployee(target.role);
    } else if (target.kind === "gate") {
      const gateInfo = gates.find((g) => g.name === target.gate);
      const targetJobId = gateInfo?.jobId ?? activeJobId;
      if (targetJobId) {
        onOpenGateModal(targetJobId, target.gate);
      }
    }
  };

  const stageW = BASE_WIDTH * scale;
  const stageH = BASE_HEIGHT * scale;
  const hoveredEmployeeMeta =
    hoverTarget?.kind === "employee"
      ? employees.find((e) => e.id === hoverTarget.role) ?? null
      : null;

  return (
    <div
      ref={measureRef}
      className="w-full h-full flex items-center justify-center relative select-none overflow-hidden"
    >
      <div
        data-testid="pixel-office-stage"
        data-scale={scale}
        style={{ width: stageW, height: stageH }}
        className="relative shrink-0 border border-[#272a3b] bg-[#0b0d19] shadow-[0_0_24px_rgba(0,0,0,0.65)] overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          width={stageW}
          height={stageH}
          style={{ width: stageW, height: stageH }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverTarget(null)}
          onClick={handleCanvasClick}
          className={`block pixelated ${hoverTarget ? "cursor-pointer" : "cursor-default"}`}
        />

        {/* Accessible screen-reader / keyboard buttons aligned with desks and gate doors */}
        {DESK_STATIONS.map((desk) => {
          const emp = employees.find((e) => e.id === desk.role);
          const isErrored = emp?.status === "error" && Boolean(onRetryJob);
          return (
            <React.Fragment key={desk.role}>
              <button
                type="button"
                aria-label={`Select ${emp?.name ?? desk.role} (${emp?.title ?? desk.code})`}
                onClick={() => onSelectEmployee(desk.role)}
                style={{
                  left: desk.deskRect.col * 16 * scale,
                  top: desk.deskRect.row * 16 * scale,
                  width: desk.deskRect.w * 16 * scale,
                  height: desk.deskRect.h * 16 * scale,
                }}
                className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:ring-2 focus:ring-secondary focus:outline-none bg-transparent"
              />
              {isErrored && (
                <div
                  style={{
                    left: Math.round((desk.deskRect.col + desk.deskRect.w / 2) * 16 * scale),
                    top: Math.round((desk.seat.row + 1) * 16 * scale + 1),
                    transform: "translateX(-50%)",
                  }}
                  className="absolute z-20 flex items-center gap-1 px-1 py-0.5 bg-error-container/95 border border-error rounded shadow-[0_0_10px_rgba(239,68,68,0.5)] whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEmployee(desk.role);
                      onRetryJob?.();
                    }}
                    className="px-1.5 py-0.5 rounded bg-error text-[#0b0d19] font-mono text-[9px] font-bold leading-none hover:brightness-110 active:translate-y-[1px]"
                  >
                    RETRY
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}

        {GATE_DOORS.map((gateSpec) => {
          const gateInfo = gates.find((g) => g.name === gateSpec.name);
          const waitingJobId = gateInfo?.jobId ?? activeJobId;
          const leftPx = gateSpec.frameCols[0] * 16 * scale;
          const topPx = gateSpec.doorTile.row * 16 * scale;
          return (
            <React.Fragment key={gateSpec.name}>
              <button
                type="button"
                aria-label={`${gateSpec.label} door`}
                onClick={() => waitingJobId && onOpenGateModal(waitingJobId, gateSpec.name)}
                style={{
                  left: leftPx,
                  top: topPx,
                  width: 48 * scale,
                  height: 16 * scale,
                }}
                className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:ring-2 focus:ring-primary focus:outline-none bg-transparent"
              />
              {gateInfo?.isWaiting && gateInfo.jobId && (
                <div
                  style={{
                    left: Math.round((gateSpec.doorTile.col + 0.5) * 16 * scale),
                    top: Math.round((gateSpec.doorTile.row + 1) * 16 * scale + 2),
                    transform: "translateX(-50%)",
                  }}
                  className="absolute z-20 flex items-center gap-1 px-1 py-0.5 bg-[#0b0d19]/95 border border-primary rounded shadow-[0_0_10px_rgba(245,158,11,0.45)] whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onGateSubmit(gateInfo.jobId!, gateSpec.name, { decision: "approved" });
                    }}
                    className="px-1.5 py-0.5 rounded bg-primary-container hover:bg-[#fbbf24] active:translate-y-[1px] text-[#0b0d19] font-mono text-[9px] font-bold leading-none transition-all"
                  >
                    APPROVE
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenGateModal(gateInfo.jobId!, gateSpec.name);
                    }}
                    className="px-1.5 py-0.5 rounded bg-surface-container-high hover:border-primary active:translate-y-[1px] text-on-surface border border-[#272a3b] font-mono text-[9px] font-bold leading-none transition-all"
                  >
                    REVIEW
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}

        {/* Hover Tooltip anchored above sprite head / gate door */}
        {hoverTarget && (
          <div
            role="tooltip"
            style={tooltipPos}
            className="pointer-events-none absolute z-30 w-40 px-2 py-1 bg-[#0b0d19]/95 border border-primary/80 rounded shadow-xl font-mono text-[10px] leading-tight"
          >
            {hoverTarget.kind === "employee" && hoveredEmployeeMeta ? (
              <>
                <div className="flex items-center justify-between gap-1 text-on-surface font-bold">
                  <span>{hoveredEmployeeMeta.name}</span>
                  <span className="text-primary">{hoveredEmployeeMeta.desk}</span>
                </div>
                <div className="text-secondary">{hoveredEmployeeMeta.title}</div>
                <div className="text-outline mt-0.5 truncate">Prop: {hoveredEmployeeMeta.prop}</div>
                <div className="text-primary/90 mt-0.5 font-bold">
                  {formatAnimLabel(hoverTarget.anim, hoverTarget.progress)}
                </div>
              </>
            ) : hoverTarget.kind === "gate" ? (
              <>
                <div className="text-primary font-bold">{hoverTarget.label}</div>
                <div className={hoverTarget.isWaiting ? "text-error mt-0.5" : "text-secondary mt-0.5"}>
                  {hoverTarget.isWaiting ? "PAUSED · Click door to review" : "GATE CLEAR · Click to inspect"}
                </div>
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

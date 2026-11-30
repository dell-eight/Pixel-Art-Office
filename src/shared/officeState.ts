import type { StudioEvent } from "@/server/pipeline/events";
import { SPRITE_CADENCE } from "./motion";
import {
  createOfficeGrid,
  DESK_BY_ROLE,
  findTilePath,
  GATE_BY_NAME,
  TILE_SIZE,
  WAYPOINT_TILES,
  type DoorStates,
  type TileCoord,
  type TileKind,
} from "./officeGrid";
import { ROLES, type EmployeeStatus, type Role } from "./roster";

export type EmployeeAnimState =
  | "idle"
  | "working"
  | "walking"
  | "waiting"
  | "celebrating"
  | "error";

export type WorkActionKind =
  | "whiteboard"
  | "typing"
  | "painting"
  | "drawing"
  | "animating"
  | "recording"
  | "editing"
  | "launching";

export type FacingDir = "down" | "up" | "left" | "right";

export const ROLE_WORK_ACTION: Record<Role, WorkActionKind> = {
  producer: "whiteboard",
  scriptwriter: "typing",
  artDirector: "painting",
  illustrator: "drawing",
  animator: "animating",
  voiceActor: "recording",
  editor: "editing",
  socialManager: "launching",
};

export interface EmployeeSceneActor {
  role: Role;
  anim: EmployeeAnimState;
  queuedAnim: EmployeeAnimState | null;
  workAction: WorkActionKind;
  facing: FacingDir;
  /** Current grid tile (snaps step-by-step along path). */
  tile: TileCoord;
  /** Integer base pixel offset relative to tile origin `(0..GRID_COLS*16)`. */
  px: number;
  py: number;
  /** Remaining tile path (including next tile at index 0). */
  path: TileCoord[];
  stepProgress: number;
  stepFrom: TileCoord;
  progress: number;
  completed: boolean;
  taskMessage?: string;
}

export interface CourierSceneActor {
  active: boolean;
  tile: TileCoord;
  px: number;
  py: number;
  facing: FacingDir;
  path: TileCoord[];
  stepProgress: number;
  stepFrom: TileCoord;
  label: string;
  jobTitle: string;
  lingerMs: number;
}

export interface GateDoorActor {
  name: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW";
  open: boolean;
  waiting: boolean;
  /** Discrete 4-frame sliding door index: 0 = fully closed, 3 = fully open. */
  frame: number;
  frameTimerMs: number;
}

export const CELEBRATION_MS = 5000;

export type EmployeePlacementState = "atDesk" | "walking" | "atGate" | "celebrating";

/**
 * Returns the single placement state of an employee.
 * Each employee has exactly ONE active placement state and ONE rendered sprite.
 */
export function getEmployeePlacementState(
  actor: EmployeeSceneActor,
  homeSeat: TileCoord,
): EmployeePlacementState {
  if (actor.anim === "walking" || actor.path.length > 0) {
    return "walking";
  }
  if (actor.anim === "celebrating") {
    return "celebrating";
  }
  if (
    actor.anim === "waiting" ||
    actor.tile.col !== homeSeat.col ||
    actor.tile.row !== homeSeat.row
  ) {
    return "atGate";
  }
  return "atDesk";
}

/**
 * Computes rendered sprite count for every employee to guarantee exact 1-to-1 rendering.
 */
export function countRenderedEmployeeSprites(scene: OfficeSceneState): Record<Role, number> {
  const counts = {} as Record<Role, number>;
  for (const role of ROLES) {
    counts[role] = scene.employees[role] ? 1 : 0;
  }
  return counts;
}

export interface OfficeSceneState {
  grid: TileKind[][];
  employees: Record<Role, EmployeeSceneActor>;
  courier: CourierSceneActor;
  doors: Record<"SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW", GateDoorActor>;
  paperPlane: { active: boolean; progress: number };
  celebrationRemainingMs?: number;
}

export interface DayNightAmbience {
  phase: "dawn" | "day" | "dusk" | "night";
  label: string;
  skyTop: string;
  skyBottom: string;
  horizonColor: string;
  floorTintRgba: string;
  showStars: boolean;
  showSun: boolean;
  monitorGlow: number;
}

export const EMPLOYEE_SPEED_TILES_PER_SEC = 8;
export const COURIER_SPEED_TILES_PER_SEC = 18;
const COURIER_LINGER_MS = 400;
const PAPER_PLANE_DURATION_MS = 1200;

function tileToPx(t: TileCoord): { px: number; py: number } {
  return { px: t.col * TILE_SIZE, py: t.row * TILE_SIZE };
}

function directionBetween(a: TileCoord, b: TileCoord, fallback: FacingDir = "down"): FacingDir {
  const dc = b.col - a.col;
  const dr = b.row - a.row;
  if (Math.abs(dc) >= Math.abs(dr)) {
    if (dc > 0) return "right";
    if (dc < 0) return "left";
  } else {
    if (dr > 0) return "down";
    if (dr < 0) return "up";
  }
  return fallback;
}

export function getDoorStates(scene: OfficeSceneState): DoorStates {
  return {
    gate1Open: scene.doors.SCRIPT_REVIEW.open,
    gate2Open: scene.doors.KEYFRAME_REVIEW.open,
    gate3Open: scene.doors.FINAL_REVIEW.open,
  };
}

export function createInitialOfficeSceneState(): OfficeSceneState {
  const grid = createOfficeGrid();
  const employees = {} as Record<Role, EmployeeSceneActor>;

  for (const role of ROLES) {
    const seat = DESK_BY_ROLE[role].seat;
    const { px, py } = tileToPx(seat);
    employees[role] = {
      role,
      anim: "idle",
      queuedAnim: null,
      workAction: ROLE_WORK_ACTION[role],
      facing: "up",
      tile: { ...seat },
      px,
      py,
      path: [],
      stepProgress: 0,
      stepFrom: { ...seat },
      progress: 0,
      completed: false,
    };
  }

  const startTile = { ...WAYPOINT_TILES.producer };
  const startPx = tileToPx(startTile);

  return {
    grid,
    employees,
    courier: {
      active: false,
      tile: startTile,
      px: startPx.px,
      py: startPx.py,
      facing: "right",
      path: [],
      stepProgress: 0,
      stepFrom: { ...startTile },
      label: "",
      jobTitle: "",
      lingerMs: 0,
    },
    doors: {
      SCRIPT_REVIEW: { name: "SCRIPT_REVIEW", open: true, waiting: false, frame: 3, frameTimerMs: 0 },
      KEYFRAME_REVIEW: { name: "KEYFRAME_REVIEW", open: true, waiting: false, frame: 3, frameTimerMs: 0 },
      FINAL_REVIEW: { name: "FINAL_REVIEW", open: true, waiting: false, frame: 3, frameTimerMs: 0 },
    },
    paperPlane: { active: false, progress: 0 },
    celebrationRemainingMs: 0,
  };
}

function moveEmployeeTo(
  scene: OfficeSceneState,
  emp: EmployeeSceneActor,
  goal: TileCoord,
  arrivalAnim: EmployeeAnimState,
  reducedMotion: boolean,
) {
  if (reducedMotion || (emp.tile.col === goal.col && emp.tile.row === goal.row)) {
    const pos = tileToPx(goal);
    emp.tile = { ...goal };
    emp.stepFrom = { ...goal };
    emp.px = pos.px;
    emp.py = pos.py;
    emp.path = [];
    emp.stepProgress = 0;
    emp.queuedAnim = null;
    emp.anim = arrivalAnim;
    emp.facing = arrivalAnim === "working" ? "up" : "down";
    return;
  }

  const path = findTilePath(emp.tile, goal, getDoorStates(scene), scene.grid);
  if (!path || path.length <= 1) {
    const pos = tileToPx(goal);
    emp.tile = { ...goal };
    emp.stepFrom = { ...goal };
    emp.px = pos.px;
    emp.py = pos.py;
    emp.path = [];
    emp.stepProgress = 0;
    emp.queuedAnim = null;
    emp.anim = arrivalAnim;
    emp.facing = arrivalAnim === "working" ? "up" : "down";
    return;
  }

  emp.path = path.slice(1);
  emp.stepFrom = { ...emp.tile };
  emp.stepProgress = 0;
  emp.queuedAnim = arrivalAnim;
  emp.anim = "walking";
  emp.facing = directionBetween(emp.tile, emp.path[0], emp.facing);
}

/**
 * Pure reducer applying a pipeline `StudioEvent` onto the scene graph.
 * Drives role-specific work poses, tile-by-tile walking, gate door states,
 * celebrations, error shakes, and reduced-motion static placement.
 */
export function applyStudioEventToFloor(
  scene: OfficeSceneState,
  event: Pick<StudioEvent, "type" | "employee" | "progress" | "fromDesk" | "toDesk" | "gate" | "stage" | "message" | "jobTitle">,
  opts: { reducedMotion?: boolean } = {},
): OfficeSceneState {
  const reducedMotion = Boolean(opts.reducedMotion);

  if (event.type === "demo:reset") {
    return createInitialOfficeSceneState();
  }

  if (event.type === "stage:start" && event.employee) {
    const role = event.employee;
    const emp = scene.employees[role];
    if (emp) {
      emp.workAction = ROLE_WORK_ACTION[role];
      emp.progress = event.progress ?? 0;
      emp.completed = false;
      emp.taskMessage = event.message;
      const home = DESK_BY_ROLE[role].seat;
      moveEmployeeTo(scene, emp, home, "working", reducedMotion);
    }
    return scene;
  }

  if (event.type === "stage:progress" && event.employee) {
    const emp = scene.employees[event.employee];
    if (emp) {
      emp.progress = event.progress ?? emp.progress;
      emp.taskMessage = event.message;
      if (emp.anim !== "walking" && emp.anim !== "error") {
        emp.anim = "working";
        emp.facing = "up";
      } else if (emp.anim === "walking") {
        emp.queuedAnim = "working";
      }
    }
    return scene;
  }

  if (event.type === "stage:end" && event.employee) {
    const emp = scene.employees[event.employee];
    if (emp) {
      emp.progress = 100;
      emp.completed = true;
      emp.taskMessage = event.message;
      const home = DESK_BY_ROLE[event.employee].seat;
      if (emp.tile.col === home.col && emp.tile.row === home.row && emp.path.length === 0) {
        emp.anim = "idle";
        emp.queuedAnim = null;
        emp.facing = "down";
      } else {
        moveEmployeeTo(scene, emp, home, "idle", reducedMotion);
      }
    }
    return scene;
  }

  if (event.type === "courier:handoff" && event.fromDesk && event.toDesk) {
    if (event.fromDesk === "SCRIPT_REVIEW") {
      scene.doors.SCRIPT_REVIEW.open = true;
      scene.doors.SCRIPT_REVIEW.waiting = false;
      if (reducedMotion) scene.doors.SCRIPT_REVIEW.frame = 3;
    } else if (event.fromDesk === "KEYFRAME_REVIEW") {
      scene.doors.KEYFRAME_REVIEW.open = true;
      scene.doors.KEYFRAME_REVIEW.waiting = false;
      if (reducedMotion) scene.doors.KEYFRAME_REVIEW.frame = 3;
    } else if (event.fromDesk === "FINAL_REVIEW") {
      scene.doors.FINAL_REVIEW.open = true;
      scene.doors.FINAL_REVIEW.waiting = false;
      if (reducedMotion) scene.doors.FINAL_REVIEW.frame = 3;
    }

    const fromTile = WAYPOINT_TILES[event.fromDesk] ?? WAYPOINT_TILES.producer;
    const toTile = WAYPOINT_TILES[event.toDesk] ?? WAYPOINT_TILES.POSTED;
    scene.courier.active = true;
    scene.courier.label = event.message;
    scene.courier.jobTitle = event.jobTitle ?? "Active Reel";
    scene.courier.lingerMs = COURIER_LINGER_MS;

    if (reducedMotion) {
      const pos = tileToPx(toTile);
      scene.courier.tile = { ...toTile };
      scene.courier.stepFrom = { ...toTile };
      scene.courier.px = pos.px;
      scene.courier.py = pos.py;
      scene.courier.path = [];
      scene.courier.stepProgress = 0;
      scene.courier.facing = directionBetween(fromTile, toTile, "right");
      return scene;
    }

    const pos = tileToPx(fromTile);
    scene.courier.tile = { ...fromTile };
    scene.courier.stepFrom = { ...fromTile };
    scene.courier.px = pos.px;
    scene.courier.py = pos.py;
    const path = findTilePath(fromTile, toTile, getDoorStates(scene), scene.grid);
    if (path && path.length > 1) {
      scene.courier.path = path.slice(1);
      scene.courier.stepProgress = 0;
      scene.courier.facing = directionBetween(fromTile, scene.courier.path[0], "right");
    } else {
      const endPos = tileToPx(toTile);
      scene.courier.tile = { ...toTile };
      scene.courier.px = endPos.px;
      scene.courier.py = endPos.py;
      scene.courier.path = [];
      scene.courier.stepProgress = 0;
    }
    return scene;
  }

  // The floor has three doors; the Pocket Engineer clip gate reuses the Gate 2 door.
  const doorGate = event.gate === "CLIP_REVIEW" ? "KEYFRAME_REVIEW" : event.gate;

  if (event.type === "gate:waiting" && doorGate) {
    const spec = GATE_BY_NAME[doorGate];
    const door = scene.doors[doorGate];
    door.open = false;
    door.waiting = true;
    if (reducedMotion) door.frame = 0;

    scene.courier.active = false;
    scene.courier.path = [];

    const emp = scene.employees[spec.responsibleRole];
    if (emp) {
      emp.taskMessage = event.message;
      moveEmployeeTo(scene, emp, spec.employeeWaitTile, "waiting", reducedMotion);
    }
    return scene;
  }

  if (event.type === "gate:resolved" && doorGate) {
    const spec = GATE_BY_NAME[doorGate];
    const door = scene.doors[doorGate];
    door.open = true;
    door.waiting = false;
    if (reducedMotion) door.frame = 3;

    const emp = scene.employees[spec.responsibleRole];
    if (emp) {
      emp.taskMessage = event.message;
      moveEmployeeTo(scene, emp, DESK_BY_ROLE[spec.responsibleRole].seat, "idle", reducedMotion);
    }
    return scene;
  }

  if (event.type === "job:done") {
    scene.courier.active = false;
    scene.courier.path = [];
    for (const g of ["SCRIPT_REVIEW", "KEYFRAME_REVIEW", "FINAL_REVIEW"] as const) {
      scene.doors[g].open = true;
      scene.doors[g].waiting = false;
      if (reducedMotion) scene.doors[g].frame = 3;
    }
    for (const role of ROLES) {
      const emp = scene.employees[role];
      if (emp.anim !== "error") {
        emp.completed = true;
        emp.progress = 100;
        moveEmployeeTo(scene, emp, DESK_BY_ROLE[role].seat, "celebrating", reducedMotion);
      }
    }
    scene.paperPlane = reducedMotion ? { active: false, progress: 0 } : { active: true, progress: 0 };
    scene.celebrationRemainingMs = CELEBRATION_MS;
    return scene;
  }

  if (event.type === "job:error") {
    scene.courier.active = false;
    scene.courier.path = [];
    for (const g of ["SCRIPT_REVIEW", "KEYFRAME_REVIEW", "FINAL_REVIEW"] as const) {
      scene.doors[g].open = true;
      scene.doors[g].waiting = false;
      if (reducedMotion) scene.doors[g].frame = 3;
    }
    if (event.employee && scene.employees[event.employee]) {
      const emp = scene.employees[event.employee];
      emp.anim = "error";
      emp.queuedAnim = null;
      emp.path = [];
      emp.facing = "down";
      emp.taskMessage = event.message;
    } else if (event.stage !== "REJECTED") {
      for (const role of ROLES) {
        const emp = scene.employees[role];
        if (emp.anim === "working" || emp.queuedAnim === "working") {
          emp.anim = "error";
          emp.queuedAnim = null;
          emp.path = [];
          emp.facing = "down";
          emp.taskMessage = event.message;
        }
      }
    }
    return scene;
  }

  return scene;
}

/**
 * Reconciles polled/initial API status into the canvas scene without tearing down
 * smooth in-flight tile walks triggered by SSE events.
 */
export function syncSceneWithSnapshot(
  scene: OfficeSceneState,
  employees: readonly {
    id: Role;
    status: EmployeeStatus;
    progress?: number;
    taskMessage?: string;
  }[],
  gates: readonly { name: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW"; isWaiting: boolean }[],
  activeJobState: string | undefined,
  reducedMotion: boolean,
): void {
  for (const gate of gates) {
    const door = scene.doors[gate.name];
    door.waiting = gate.isWaiting;
    door.open = !gate.isWaiting;
    if (reducedMotion) {
      door.frame = door.open ? 3 : 0;
    }
  }

  for (const item of employees) {
    const actor = scene.employees[item.id];
    if (!actor) continue;
    if (typeof item.progress === "number") actor.progress = item.progress;
    if (item.taskMessage) actor.taskMessage = item.taskMessage;

    if (actor.anim === "walking") continue;

    if (item.status === "error") {
      actor.anim = "error";
      actor.facing = "down";
    } else if (item.status === "waiting") {
      const targetGate = item.id === "illustrator" ? "KEYFRAME_REVIEW" : "SCRIPT_REVIEW";
      const waitTile = GATE_BY_NAME[targetGate].employeeWaitTile;
      if (actor.tile.col !== waitTile.col || actor.tile.row !== waitTile.row) {
        moveEmployeeTo(scene, actor, waitTile, "waiting", reducedMotion);
      } else {
        actor.anim = "waiting";
        actor.facing = "down";
      }
    } else if (item.status === "working" || item.status === "thinking") {
      const home = DESK_BY_ROLE[item.id].seat;
      if (actor.tile.col !== home.col || actor.tile.row !== home.row) {
        moveEmployeeTo(scene, actor, home, "working", reducedMotion);
      } else {
        actor.anim = "working";
        actor.facing = "up";
      }
    } else if (item.status === "done" && activeJobState === "DONE") {
      actor.completed = true;
      const home = DESK_BY_ROLE[item.id].seat;
      if (actor.tile.col !== home.col || actor.tile.row !== home.row) {
        moveEmployeeTo(scene, actor, home, "celebrating", reducedMotion);
      } else {
        actor.anim = "celebrating";
        actor.facing = "down";
      }
    } else {
      actor.completed = item.status === "done";
      const home = DESK_BY_ROLE[item.id].seat;
      if (actor.tile.col !== home.col || actor.tile.row !== home.row) {
        moveEmployeeTo(scene, actor, home, "idle", reducedMotion);
      } else {
        actor.anim = "idle";
        actor.facing = "down";
      }
    }
  }
}

function advanceWalker(
  walker: {
    tile: TileCoord;
    px: number;
    py: number;
    facing: FacingDir;
    path: TileCoord[];
    stepProgress: number;
    stepFrom: TileCoord;
  },
  speedTilesPerSec: number,
  dtSec: number,
  reducedMotion: boolean,
): boolean {
  if (walker.path.length === 0) return false;

  if (reducedMotion) {
    const dest = walker.path[walker.path.length - 1];
    const pos = tileToPx(dest);
    walker.tile = { ...dest };
    walker.stepFrom = { ...dest };
    walker.px = pos.px;
    walker.py = pos.py;
    walker.path = [];
    walker.stepProgress = 0;
    return true;
  }

  let budget = speedTilesPerSec * dtSec;
  while (walker.path.length > 0 && budget > 0) {
    const nextTile = walker.path[0];
    walker.facing = directionBetween(walker.stepFrom, nextTile, walker.facing);
    const remain = 1 - walker.stepProgress;
    if (budget >= remain) {
      budget -= remain;
      walker.tile = { ...nextTile };
      walker.stepFrom = { ...nextTile };
      walker.path.shift();
      walker.stepProgress = 0;
      const pos = tileToPx(walker.tile);
      walker.px = pos.px;
      walker.py = pos.py;
    } else {
      walker.stepProgress += budget;
      budget = 0;
      const fx = walker.stepFrom.col * TILE_SIZE;
      const fy = walker.stepFrom.row * TILE_SIZE;
      const tx = nextTile.col * TILE_SIZE;
      const ty = nextTile.row * TILE_SIZE;
      walker.px = Math.round(fx + (tx - fx) * walker.stepProgress);
      walker.py = Math.round(fy + (ty - fy) * walker.stepProgress);
    }
  }

  return walker.path.length === 0;
}

/**
 * Advances walking paths, courier linger, Gate 1/2 4-step door slides,
 * and outbox paper-plane flight by `dtMs`.
 */
export function stepOfficeScene(
  scene: OfficeSceneState,
  rawDtMs: number,
  opts: { reducedMotion?: boolean } = {},
): void {
  const reducedMotion = Boolean(opts.reducedMotion);
  const dtMs = Math.max(0, Math.min(100, rawDtMs));
  const dtSec = dtMs / 1000;

  // Auto-stop celebration after CELEBRATION_MS (5s), returning employees to idle/desk state
  if (scene.celebrationRemainingMs && scene.celebrationRemainingMs > 0) {
    scene.celebrationRemainingMs = Math.max(0, scene.celebrationRemainingMs - rawDtMs);
    if (scene.celebrationRemainingMs === 0) {
      for (const role of ROLES) {
        const emp = scene.employees[role];
        if (emp.anim === "celebrating") {
          emp.anim = "idle";
          emp.facing = "down";
        }
      }
      scene.paperPlane = { active: false, progress: 0 };
    }
  }

  for (const role of ROLES) {
    const emp = scene.employees[role];
    if (emp.path.length > 0) {
      const finished = advanceWalker(emp, EMPLOYEE_SPEED_TILES_PER_SEC, dtSec, reducedMotion);
      if (finished) {
        emp.anim = emp.queuedAnim ?? "idle";
        emp.queuedAnim = null;
        emp.facing = emp.anim === "working" ? "up" : "down";
      }
    }
  }

  if (scene.courier.active) {
    if (scene.courier.path.length > 0) {
      advanceWalker(scene.courier, COURIER_SPEED_TILES_PER_SEC, dtSec, reducedMotion);
    } else if (!reducedMotion) {
      scene.courier.lingerMs = Math.max(0, scene.courier.lingerMs - dtMs);
      if (scene.courier.lingerMs <= 0) {
        scene.courier.active = false;
      }
    }
  }

  for (const key of ["SCRIPT_REVIEW", "KEYFRAME_REVIEW", "FINAL_REVIEW"] as const) {
    const door = scene.doors[key];
    const targetFrame = door.open ? 3 : 0;
    if (reducedMotion) {
      door.frame = targetFrame;
      door.frameTimerMs = 0;
    } else if (door.frame !== targetFrame) {
      door.frameTimerMs += dtMs;
      while (door.frameTimerMs >= SPRITE_CADENCE.door.stepMs && door.frame !== targetFrame) {
        door.frameTimerMs -= SPRITE_CADENCE.door.stepMs;
        door.frame += door.frame < targetFrame ? 1 : -1;
      }
    } else {
      door.frameTimerMs = 0;
    }
  }

  if (scene.paperPlane.active) {
    if (reducedMotion) {
      scene.paperPlane = { active: false, progress: 0 };
    } else {
      scene.paperPlane.progress += dtMs / PAPER_PLANE_DURATION_MS;
      if (scene.paperPlane.progress >= 1) {
        scene.paperPlane = { active: false, progress: 0 };
      }
    }
  }
}

/** Computes subtle sky window and room ambience palette from local wall-clock time. */
export function getDayNightAmbience(now: Date = new Date()): DayNightAmbience {
  const hour = now.getHours();
  if (hour >= 5 && hour <= 7) {
    return {
      phase: "dawn",
      label: "Dawn Shift",
      skyTop: "#1e1b4b",
      skyBottom: "#f59e0b",
      horizonColor: "#7c2d12",
      floorTintRgba: "rgba(245, 158, 11, 0.05)",
      showStars: true,
      showSun: true,
      monitorGlow: 0.75,
    };
  }
  if (hour >= 8 && hour <= 16) {
    return {
      phase: "day",
      label: "Daylight Studio",
      skyTop: "#0369a1",
      skyBottom: "#7dd3fc",
      horizonColor: "#0c4a6e",
      floorTintRgba: "rgba(255, 221, 184, 0.04)",
      showStars: false,
      showSun: true,
      monitorGlow: 0.55,
    };
  }
  if (hour >= 17 && hour <= 19) {
    return {
      phase: "dusk",
      label: "Golden Hour",
      skyTop: "#311042",
      skyBottom: "#d97706",
      horizonColor: "#451a03",
      floorTintRgba: "rgba(217, 119, 6, 0.06)",
      showStars: true,
      showSun: true,
      monitorGlow: 0.85,
    };
  }
  return {
    phase: "night",
    label: "Midnight Shift",
    skyTop: "#070913",
    skyBottom: "#17203d",
    horizonColor: "#0b0d19",
    floorTintRgba: "rgba(11, 13, 25, 0.14)",
    showStars: true,
    showSun: false,
    monitorGlow: 1.0,
  };
}

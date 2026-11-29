import type { Role } from "./roster";

export const TILE_SIZE = 16;
export const GRID_COLS = 19;
export const GRID_ROWS = 17;
export const BASE_WIDTH = GRID_COLS * TILE_SIZE; // 304
export const BASE_HEIGHT = GRID_ROWS * TILE_SIZE; // 272

export interface TileCoord {
  col: number;
  row: number;
}

export type TileKind = "floor" | "wall" | "desk" | "prop" | "gate1" | "gate2" | "gate3";

export interface DoorStates {
  gate1Open: boolean;
  gate2Open: boolean;
  gate3Open?: boolean;
}

export interface DeskStationSpec {
  role: Role;
  code: string;
  /** Top-left col/row and tile span of the solid desk obstacle (blocked). */
  deskRect: { col: number; row: number; w: number; h: number };
  /** Walkable tile immediately in front of the desk where the employee works/stands. */
  seat: TileCoord;
  wing: "north" | "south";
}

export interface GateDoorSpec {
  name: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW";
  code: "G1" | "G2" | "G3";
  label: string;
  /** Walkable/closable doorway tile on the partition wall (row 8). */
  doorTile: TileCoord;
  /** Visual 3-tile frame span across row 8 for drawing the sliding door. */
  frameCols: [number, number];
  courierWaitTile: TileCoord;
  employeeWaitTile: TileCoord;
  responsibleRole: Role;
}

export interface OfficePropSpec {
  id: "espresso" | "bonsai" | "cooler" | "plantLeft" | "plantRight";
  tile: TileCoord;
  blocking: boolean;
}

export const DESK_STATIONS: readonly DeskStationSpec[] = [
  { role: "producer", code: "PRO", deskRect: { col: 2, row: 4, w: 3, h: 2 }, seat: { col: 3, row: 6 }, wing: "north" },
  { role: "scriptwriter", code: "SCR", deskRect: { col: 6, row: 4, w: 3, h: 2 }, seat: { col: 7, row: 6 }, wing: "north" },
  { role: "artDirector", code: "DIR", deskRect: { col: 10, row: 4, w: 3, h: 2 }, seat: { col: 11, row: 6 }, wing: "north" },
  { role: "illustrator", code: "ILL", deskRect: { col: 14, row: 4, w: 3, h: 2 }, seat: { col: 15, row: 6 }, wing: "north" },
  { role: "animator", code: "ANI", deskRect: { col: 2, row: 11, w: 3, h: 2 }, seat: { col: 3, row: 13 }, wing: "south" },
  { role: "voiceActor", code: "VOX", deskRect: { col: 6, row: 11, w: 3, h: 2 }, seat: { col: 7, row: 13 }, wing: "south" },
  { role: "editor", code: "EDI", deskRect: { col: 10, row: 11, w: 3, h: 2 }, seat: { col: 11, row: 13 }, wing: "south" },
  { role: "socialManager", code: "SOC", deskRect: { col: 14, row: 11, w: 3, h: 2 }, seat: { col: 15, row: 13 }, wing: "south" },
] as const;

export const DESK_BY_ROLE: Record<Role, DeskStationSpec> = Object.fromEntries(
  DESK_STATIONS.map((d) => [d.role, d]),
) as Record<Role, DeskStationSpec>;

export const GATE_DOORS: readonly GateDoorSpec[] = [
  {
    name: "SCRIPT_REVIEW",
    code: "G1",
    label: "Gate 1: Script Review",
    doorTile: { col: 5, row: 8 },
    frameCols: [4, 6],
    courierWaitTile: { col: 5, row: 7 },
    employeeWaitTile: { col: 5, row: 7 },
    responsibleRole: "scriptwriter",
  },
  {
    name: "KEYFRAME_REVIEW",
    code: "G2",
    label: "Gate 2: Keyframe Review",
    doorTile: { col: 13, row: 8 },
    frameCols: [12, 14],
    courierWaitTile: { col: 13, row: 7 },
    employeeWaitTile: { col: 13, row: 7 },
    responsibleRole: "illustrator",
  },
  {
    name: "FINAL_REVIEW",
    code: "G3",
    label: "Gate 3: Final Cut Review",
    doorTile: { col: 9, row: 8 },
    frameCols: [8, 10],
    courierWaitTile: { col: 9, row: 7 },
    employeeWaitTile: { col: 9, row: 7 },
    responsibleRole: "editor",
  },
] as const;

export const GATE_BY_NAME: Record<"SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW", GateDoorSpec> = {
  SCRIPT_REVIEW: GATE_DOORS[0],
  KEYFRAME_REVIEW: GATE_DOORS[1],
  FINAL_REVIEW: GATE_DOORS[2],
};

/** Unlabeled cozy decorative props placed on blocked tiles to preserve open floor aisles. */
export const OFFICE_PROPS: readonly OfficePropSpec[] = [
  { id: "espresso", tile: { col: 2, row: 3 }, blocking: true },
  { id: "bonsai", tile: { col: 9, row: 3 }, blocking: true },
  { id: "cooler", tile: { col: 16, row: 3 }, blocking: true },
  { id: "plantLeft", tile: { col: 1, row: 15 }, blocking: true },
  { id: "plantRight", tile: { col: 17, row: 15 }, blocking: true },
] as const;

/** Pipeline destination tiles used for courier handoffs and gate transitions. */
export const WAYPOINT_TILES: Record<string, TileCoord> = {
  producer: DESK_BY_ROLE.producer.seat,
  scriptwriter: DESK_BY_ROLE.scriptwriter.seat,
  artDirector: DESK_BY_ROLE.artDirector.seat,
  illustrator: DESK_BY_ROLE.illustrator.seat,
  SCRIPT_REVIEW: GATE_BY_NAME.SCRIPT_REVIEW.courierWaitTile,
  KEYFRAME_REVIEW: GATE_BY_NAME.KEYFRAME_REVIEW.courierWaitTile,
  FINAL_REVIEW: GATE_BY_NAME.FINAL_REVIEW.courierWaitTile,
  animator: DESK_BY_ROLE.animator.seat,
  voiceActor: DESK_BY_ROLE.voiceActor.seat,
  editor: DESK_BY_ROLE.editor.seat,
  socialManager: DESK_BY_ROLE.socialManager.seat,
  POSTED: { col: 17, row: 13 },
};

/** Builds the canonical 19x17 office collision grid (`grid[row][col]`). */
export function createOfficeGrid(): TileKind[][] {
  const grid: TileKind[][] = Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLS }, () => "floor" as TileKind),
  );

  // Outer perimeter walls (back wall + panoramic window rows 0..2, bottom wall row 16, side walls cols 0 & 18)
  for (let c = 0; c < GRID_COLS; c++) {
    grid[0][c] = "wall";
    grid[1][c] = "wall";
    grid[2][c] = "wall";
    grid[GRID_ROWS - 1][c] = "wall";
  }
  for (let r = 0; r < GRID_ROWS; r++) {
    grid[r][0] = "wall";
    grid[r][GRID_COLS - 1] = "wall";
  }

  // Central partition wall across row 8 with Gate 1 & Gate 2 doorways
  for (let c = 0; c < GRID_COLS; c++) {
    grid[8][c] = "wall";
  }
  grid[GATE_BY_NAME.SCRIPT_REVIEW.doorTile.row][GATE_BY_NAME.SCRIPT_REVIEW.doorTile.col] = "gate1";
  grid[GATE_BY_NAME.KEYFRAME_REVIEW.doorTile.row][GATE_BY_NAME.KEYFRAME_REVIEW.doorTile.col] = "gate2";
  grid[GATE_BY_NAME.FINAL_REVIEW.doorTile.row][GATE_BY_NAME.FINAL_REVIEW.doorTile.col] = "gate3";

  // Solid 3x2 desk obstacles
  for (const desk of DESK_STATIONS) {
    for (let r = desk.deskRect.row; r < desk.deskRect.row + desk.deskRect.h; r++) {
      for (let c = desk.deskRect.col; c < desk.deskRect.col + desk.deskRect.w; c++) {
        grid[r][c] = "desk";
      }
    }
  }

  // Blocking decorative props
  for (const prop of OFFICE_PROPS) {
    if (prop.blocking) {
      grid[prop.tile.row][prop.tile.col] = "prop";
    }
  }

  return grid;
}

export function isTileWalkable(
  grid: TileKind[][],
  col: number,
  row: number,
  doors: DoorStates = { gate1Open: true, gate2Open: true, gate3Open: true },
): boolean {
  if (row < 0 || row >= GRID_ROWS || col < 0 || col >= GRID_COLS) return false;
  const kind = grid[row][col];
  if (kind === "floor") return true;
  if (kind === "gate1") return doors.gate1Open;
  if (kind === "gate2") return doors.gate2Open;
  if (kind === "gate3") return Boolean(doors.gate3Open);
  return false;
}

const CARDINAL_DIRS: readonly TileCoord[] = [
  { col: 1, row: 0 },
  { col: -1, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: -1 },
];

function tileKey(c: TileCoord): string {
  return `${c.col},${c.row}`;
}

/**
 * Shortest 4-directional cardinal path from `start` to `goal` (inclusive),
 * or `null` if either endpoint is blocked or unreachable (e.g. closed gates).
 */
export function findTilePath(
  start: TileCoord,
  goal: TileCoord,
  doors: DoorStates = { gate1Open: true, gate2Open: true, gate3Open: true },
  grid: TileKind[][] = createOfficeGrid(),
): TileCoord[] | null {
  if (!isTileWalkable(grid, start.col, start.row, doors)) return null;
  if (!isTileWalkable(grid, goal.col, goal.row, doors)) return null;
  if (start.col === goal.col && start.row === goal.row) return [{ col: start.col, row: start.row }];

  const startK = tileKey(start);
  const goalK = tileKey(goal);
  const visited = new Set<string>([startK]);
  const parent = new Map<string, TileCoord>();
  const queue: TileCoord[] = [{ col: start.col, row: start.row }];

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const curK = tileKey(cur);
    if (curK === goalK) {
      const path: TileCoord[] = [];
      let trace: TileCoord | undefined = cur;
      while (trace) {
        path.push({ col: trace.col, row: trace.row });
        trace = parent.get(tileKey(trace));
      }
      path.reverse();
      return path;
    }

    for (const d of CARDINAL_DIRS) {
      const nextCol = cur.col + d.col;
      const nextRow = cur.row + d.row;
      if (!isTileWalkable(grid, nextCol, nextRow, doors)) continue;
      const nextK = `${nextCol},${nextRow}`;
      if (visited.has(nextK)) continue;
      visited.add(nextK);
      const nextCoord = { col: nextCol, row: nextRow };
      parent.set(nextK, cur);
      queue.push(nextCoord);
    }
  }

  return null;
}

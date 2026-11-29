import { describe, expect, it } from "vitest";
import { computeIntegerScale, SPRITE_CADENCE, stepFrame } from "@/shared/motion";
import {
  BASE_HEIGHT,
  BASE_WIDTH,
  createOfficeGrid,
  DESK_BY_ROLE,
  DESK_STATIONS,
  findTilePath,
  GATE_BY_NAME,
  GRID_COLS,
  GRID_ROWS,
  isTileWalkable,
  OFFICE_PROPS,
  WAYPOINT_TILES,
  type TileCoord,
} from "@/shared/officeGrid";
import {
  applyStudioEventToFloor,
  createInitialOfficeSceneState,
  getDayNightAmbience,
  ROLE_WORK_ACTION,
  stepOfficeScene,
} from "@/shared/officeState";
import { ROLES } from "@/shared/roster";

function assertValidWalkPath(path: TileCoord[] | null, grid = createOfficeGrid()) {
  expect(path).not.toBeNull();
  const steps = path!;
  expect(steps.length).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < steps.length; i++) {
    const t = steps[i];
    expect(grid[t.row][t.col]).not.toBe("wall");
    expect(grid[t.row][t.col]).not.toBe("desk");
    expect(grid[t.row][t.col]).not.toBe("prop");
    if (i > 0) {
      const prev = steps[i - 1];
      const manhattan = Math.abs(t.col - prev.col) + Math.abs(t.row - prev.row);
      expect(manhattan).toBe(1);
    }
  }
}

describe("Phase 3 office path grid & employee animation state machine", () => {
  it("blocks walls, desks, and decorative props while keeping seats and aisles connected", () => {
    const grid = createOfficeGrid();
    expect(grid.length).toBe(GRID_ROWS);
    expect(grid[0].length).toBe(GRID_COLS);

    // Every desk rectangle tile is unwalkable
    for (const desk of DESK_STATIONS) {
      for (let r = desk.deskRect.row; r < desk.deskRect.row + desk.deskRect.h; r++) {
        for (let c = desk.deskRect.col; c < desk.deskRect.col + desk.deskRect.w; c++) {
          expect(isTileWalkable(grid, c, r)).toBe(false);
        }
      }
      expect(isTileWalkable(grid, desk.seat.col, desk.seat.row)).toBe(true);
    }

    // Blocking props are unwalkable
    for (const prop of OFFICE_PROPS) {
      if (prop.blocking) {
        expect(isTileWalkable(grid, prop.tile.col, prop.tile.row)).toBe(false);
      }
    }

    // Partition wall blocks traversal outside Gate 1 & Gate 2
    for (let c = 0; c < GRID_COLS; c++) {
      if (c === GATE_BY_NAME.SCRIPT_REVIEW.doorTile.col || c === GATE_BY_NAME.KEYFRAME_REVIEW.doorTile.col) {
        expect(isTileWalkable(grid, c, 8, { gate1Open: true, gate2Open: true })).toBe(true);
      } else {
        expect(isTileWalkable(grid, c, 8, { gate1Open: true, gate2Open: true })).toBe(false);
      }
    }
  });

  it("finds cardinal non-blocked paths for every pipeline handoff and respects closed gates", () => {
    const grid = createOfficeGrid();
    const handoffPairs: [string, string][] = [
      ["producer", "scriptwriter"],
      ["scriptwriter", "SCRIPT_REVIEW"],
      ["SCRIPT_REVIEW", "artDirector"],
      ["SCRIPT_REVIEW", "voiceActor"],
      ["artDirector", "illustrator"],
      ["illustrator", "KEYFRAME_REVIEW"],
      ["KEYFRAME_REVIEW", "animator"],
      ["animator", "editor"],
      ["editor", "socialManager"],
      ["socialManager", "POSTED"],
    ];

    for (const [fromKey, toKey] of handoffPairs) {
      const path = findTilePath(WAYPOINT_TILES[fromKey], WAYPOINT_TILES[toKey], {
        gate1Open: true,
        gate2Open: true,
      }, grid);
      assertValidWalkPath(path, grid);
    }

    // Closed Gate 1 forces North -> South traffic through open Gate 2
    const viaGate2 = findTilePath(
      DESK_BY_ROLE.producer.seat,
      DESK_BY_ROLE.animator.seat,
      { gate1Open: false, gate2Open: true },
      grid,
    );
    assertValidWalkPath(viaGate2, grid);
    expect(viaGate2!.some((t) => t.col === 5 && t.row === 8)).toBe(false);
    expect(viaGate2!.some((t) => t.col === 13 && t.row === 8)).toBe(true);

    // Closed Gate 2 forces North -> South traffic through open Gate 1
    const viaGate1 = findTilePath(
      DESK_BY_ROLE.illustrator.seat,
      DESK_BY_ROLE.socialManager.seat,
      { gate1Open: true, gate2Open: false },
      grid,
    );
    assertValidWalkPath(viaGate1, grid);
    expect(viaGate1!.some((t) => t.col === 13 && t.row === 8)).toBe(false);
    expect(viaGate1!.some((t) => t.col === 5 && t.row === 8)).toBe(true);

    // Both gates closed blocks all North <-> South crossing
    const blocked = findTilePath(
      DESK_BY_ROLE.scriptwriter.seat,
      DESK_BY_ROLE.voiceActor.seat,
      { gate1Open: false, gate2Open: false },
      grid,
    );
    expect(blocked).toBeNull();
  });

  it("maps SSE stage, gate, courier, completion, and error events to employee animations", () => {
    let scene = createInitialOfficeSceneState();

    // All 8 employees map stage:start -> distinct role workAction, stage:end -> idle
    for (const role of ROLES) {
      scene = applyStudioEventToFloor(scene, {
        type: "stage:start",
        employee: role,
        stage: "STAGE",
        progress: 0,
        message: `Started ${role}`,
      });
      expect(scene.employees[role].anim).toBe("working");
      expect(scene.employees[role].workAction).toBe(ROLE_WORK_ACTION[role]);

      scene = applyStudioEventToFloor(scene, {
        type: "stage:progress",
        employee: role,
        stage: "STAGE",
        progress: 65,
        message: "65%",
      });
      expect(scene.employees[role].progress).toBe(65);
      expect(scene.employees[role].anim).toBe("working");

      scene = applyStudioEventToFloor(scene, {
        type: "stage:end",
        employee: role,
        stage: "STAGE",
        progress: 100,
        message: "Done",
      });
      expect(scene.employees[role].anim).toBe("idle");
      expect(scene.employees[role].completed).toBe(true);
    }

    // Courier walks tile-by-tile from Gate 2 through open doorway to Animator
    scene = applyStudioEventToFloor(scene, {
      type: "courier:handoff",
      fromDesk: "KEYFRAME_REVIEW",
      toDesk: "animator",
      message: "Gate 2 approved -> Animator",
      jobTitle: "Test Reel",
    });
    expect(scene.courier.active).toBe(true);
    expect(scene.courier.path.length).toBeGreaterThan(4);
    for (let i = 0; i < 40 && scene.courier.path.length > 0; i++) {
      stepOfficeScene(scene, 50);
      expect(isTileWalkable(scene.grid, scene.courier.tile.col, scene.courier.tile.row)).toBe(true);
    }
    expect(scene.courier.tile).toEqual(DESK_BY_ROLE.animator.seat);

    // Gate 1 waiting closes Gate 1 and walks Sam from desk to gate wait tile
    scene = applyStudioEventToFloor(scene, {
      type: "gate:waiting",
      gate: "SCRIPT_REVIEW",
      stage: "SCRIPT_REVIEW",
      message: "Waiting at Gate 1",
    });
    expect(scene.doors.SCRIPT_REVIEW.open).toBe(false);
    expect(scene.doors.SCRIPT_REVIEW.waiting).toBe(true);
    expect(scene.employees.scriptwriter.anim).toBe("walking");

    for (let i = 0; i < 20; i++) stepOfficeScene(scene, 50);
    expect(scene.employees.scriptwriter.anim).toBe("waiting");
    expect(scene.employees.scriptwriter.tile).toEqual(GATE_BY_NAME.SCRIPT_REVIEW.employeeWaitTile);
    expect(scene.doors.SCRIPT_REVIEW.frame).toBe(0);

    // Gate 1 revision note restarts SCRIPTING -> walks Sam from gate wait tile back to desk into working
    scene = applyStudioEventToFloor(scene, {
      type: "stage:start",
      employee: "scriptwriter",
      stage: "SCRIPTING",
      progress: 0,
      message: "Rewriting hook",
    });
    expect(scene.employees.scriptwriter.anim).toBe("walking");
    for (let i = 0; i < 20; i++) stepOfficeScene(scene, 50);
    expect(scene.employees.scriptwriter.tile).toEqual(DESK_BY_ROLE.scriptwriter.seat);
    expect(scene.employees.scriptwriter.anim).toBe("working");

    // Job completion sends all employees into celebrating state and launches paper plane
    scene = applyStudioEventToFloor(scene, {
      type: "job:done",
      stage: "DONE",
      message: "Job moved to DONE",
    });
    for (const role of ROLES) {
      expect(scene.employees[role].anim).toBe("celebrating");
    }
    expect(scene.paperPlane.active).toBe(true);

    // Error sets offending employee to error state
    scene = applyStudioEventToFloor(scene, {
      type: "job:error",
      employee: "animator",
      stage: "ANIMATING",
      message: "Render failed",
    });
    expect(scene.employees.animator.anim).toBe("error");
  });

  it("honors prefers-reduced-motion, whole-number responsive scaling, and day/night tints", () => {
    let scene = createInitialOfficeSceneState();
    scene = applyStudioEventToFloor(
      scene,
      { type: "gate:waiting", gate: "KEYFRAME_REVIEW", stage: "KEYFRAME_REVIEW", message: "Paused" },
      { reducedMotion: true },
    );
    expect(scene.employees.illustrator.anim).toBe("waiting");
    expect(scene.employees.illustrator.path).toHaveLength(0);
    expect(scene.employees.illustrator.tile).toEqual(GATE_BY_NAME.KEYFRAME_REVIEW.employeeWaitTile);
    expect(scene.doors.KEYFRAME_REVIEW.frame).toBe(0);

    // Step frame always stays at static pose 0 when reducedMotion is true
    expect(stepFrame(420, SPRITE_CADENCE.walking.frames, SPRITE_CADENCE.walking.cycleMs, true)).toBe(0);
    expect(stepFrame(450, SPRITE_CADENCE.walking.frames, SPRITE_CADENCE.walking.cycleMs, false)).toBe(3);

    // Whole-number integer scale for 1280x800 floor container (~636x593) and 1920x1080 (~1232x868)
    expect(computeIntegerScale(636, 593, BASE_WIDTH, BASE_HEIGHT)).toBe(2);
    expect(computeIntegerScale(1232, 868, BASE_WIDTH, BASE_HEIGHT)).toBe(3);
    expect(computeIntegerScale(200, 180, BASE_WIDTH, BASE_HEIGHT)).toBe(1);

    // Local time ambience phases
    expect(getDayNightAmbience(new Date(2026, 10, 24, 6, 0)).phase).toBe("dawn");
    expect(getDayNightAmbience(new Date(2026, 10, 24, 12, 0)).phase).toBe("day");
    expect(getDayNightAmbience(new Date(2026, 10, 24, 18, 0)).phase).toBe("dusk");
    expect(getDayNightAmbience(new Date(2026, 10, 24, 23, 55)).phase).toBe("night");
  });
});

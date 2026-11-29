import { describe, expect, it } from "vitest";
import {
  applyStudioEventToFloor,
  CELEBRATION_MS,
  countRenderedEmployeeSprites,
  createInitialOfficeSceneState,
  getEmployeePlacementState,
  stepOfficeScene,
  type EmployeePlacementState,
} from "@/shared/officeState";
import { DESK_BY_ROLE } from "@/shared/officeGrid";
import { ROLES, type Role } from "@/shared/roster";

describe("Office Floor Fixes — Single Sprite Per Employee & Celebration Timeout", () => {
  it("defines CELEBRATION_MS constant as exactly 5000ms", () => {
    expect(CELEBRATION_MS).toBe(5000);
  });

  it("classifies employee placement strictly into single state: atDesk | walking | atGate | celebrating", () => {
    const scene = createInitialOfficeSceneState();
    const role: Role = "producer";
    const emp = scene.employees[role];
    const homeSeat = DESK_BY_ROLE[role].seat;

    // 1. Initial state at desk
    expect(getEmployeePlacementState(emp, homeSeat)).toBe("atDesk");

    // 2. Walking state
    emp.anim = "walking";
    emp.path = [{ col: 5, row: 8 }];
    expect(getEmployeePlacementState(emp, homeSeat)).toBe("walking");

    // 3. At gate state
    emp.path = [];
    emp.anim = "waiting";
    emp.tile = { col: 9, row: 8 }; // Gate wait tile
    expect(getEmployeePlacementState(emp, homeSeat)).toBe("atGate");

    // 4. Celebrating state
    emp.anim = "celebrating";
    emp.tile = { ...homeSeat };
    expect(getEmployeePlacementState(emp, homeSeat)).toBe("celebrating");
  });

  it("guarantees exactly ONE rendered sprite per employee in every state (atDesk, walking, atGate, celebrating)", () => {
    const scene = createInitialOfficeSceneState();
    const states: EmployeePlacementState[] = ["atDesk", "walking", "atGate", "celebrating"];

    for (const testState of states) {
      for (const role of ROLES) {
        const emp = scene.employees[role];
        const home = DESK_BY_ROLE[role].seat;

        if (testState === "atDesk") {
          emp.anim = "working";
          emp.tile = { ...home };
          emp.path = [];
        } else if (testState === "walking") {
          emp.anim = "walking";
          emp.path = [{ col: 10, row: 10 }];
          emp.px = 80;
          emp.py = 120;
        } else if (testState === "atGate") {
          emp.anim = "waiting";
          emp.tile = { col: 9, row: 8 };
          emp.path = [];
        } else if (testState === "celebrating") {
          emp.anim = "celebrating";
          emp.tile = { ...home };
          emp.path = [];
        }

        const counts = countRenderedEmployeeSprites(scene);
        expect(counts[role]).toBe(1);
      }
    }
  });

  it("dedupes entities by role key so repeated events never spawn duplicate sprites", () => {
    const scene = createInitialOfficeSceneState();
    const role: Role = "scriptwriter";

    // Simulate multiple stage start / progress / gate events on same employee
    applyStudioEventToFloor(scene, { type: "stage:start", employee: role, message: "Started" });
    applyStudioEventToFloor(scene, { type: "stage:progress", employee: role, progress: 40 });
    applyStudioEventToFloor(scene, { type: "stage:progress", employee: role, progress: 80 });

    const counts = countRenderedEmployeeSprites(scene);
    for (const r of ROLES) {
      expect(counts[r]).toBe(1);
    }
  });

  it("only moves the walking employee while keeping all other employees in place", () => {
    const scene = createInitialOfficeSceneState();
    const walkerRole: Role = "illustrator";
    const idleRole: Role = "animator";

    const idlePosBefore = { ...scene.employees[idleRole] };

    // Trigger walker movement
    scene.employees[walkerRole].anim = "walking";
    scene.employees[walkerRole].path = [
      { col: 15, row: 7 },
      { col: 14, row: 8 },
    ];
    scene.employees[walkerRole].stepFrom = { ...scene.employees[walkerRole].tile };

    // Step simulation by 100ms
    stepOfficeScene(scene, 100);

    // Walker progressed
    expect(scene.employees[walkerRole].stepProgress).toBeGreaterThan(0);

    // Idle employee did not change coordinates
    expect(scene.employees[idleRole].px).toBe(idlePosBefore.px);
    expect(scene.employees[idleRole].py).toBe(idlePosBefore.py);
    expect(scene.employees[idleRole].tile).toEqual(idlePosBefore.tile);
  });

  it("auto-stops celebration after 5s (CELEBRATION_MS) and returns employees to idle state", () => {
    const scene = createInitialOfficeSceneState();

    // Trigger job:done
    applyStudioEventToFloor(scene, { type: "job:done" });
    expect(scene.celebrationRemainingMs).toBe(CELEBRATION_MS);

    // All valid employees should be celebrating
    for (const role of ROLES) {
      expect(scene.employees[role].anim).toBe("celebrating");
    }

    // Step forward 4000ms (still celebrating)
    stepOfficeScene(scene, 4000);
    expect(scene.celebrationRemainingMs).toBe(1000);
    expect(scene.employees.producer.anim).toBe("celebrating");

    // Step forward remaining 1000ms (total 5000ms reached)
    stepOfficeScene(scene, 1000);
    expect(scene.celebrationRemainingMs).toBe(0);

    // All employees returned to idle at desk
    for (const role of ROLES) {
      expect(scene.employees[role].anim).toBe("idle");
      expect(scene.employees[role].facing).toBe("down");
    }
    expect(scene.paperPlane.active).toBe(false);
  });
});

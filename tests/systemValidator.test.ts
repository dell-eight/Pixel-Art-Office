import { describe, expect, it } from "vitest";
import { SystemGraphSchema, systemToLayoutParts, type SystemGraph } from "@/shared/schemas";
import { checkScale } from "@/shared/scaleRules";
import { validateSystemGraph } from "@/shared/systemValidator";
import { planSystemWithRetries, SystemValidationError } from "@/server/pipeline/systemPlanning";
import { WATER_TOWER_NARRATION, WATER_TOWER_SYSTEM } from "@/server/providers/mock/waterTowerSystem";

const beats = WATER_TOWER_NARRATION.map((narration, index) => ({ index, narration }));
const fresh = (): SystemGraph => structuredClone(WATER_TOWER_SYSTEM);
const codes = (g: SystemGraph) => validateSystemGraph(g, { beats }).issues.map((i) => i.code);

describe("system graph validator", () => {
  it("accepts the good water tower graph", () => {
    const parsed = SystemGraphSchema.parse(fresh());
    const res = validateSystemGraph(parsed, { beats });
    expect(res.issues).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.stats.revealedParts).toBe(9);
    expect(res.stats.houseHeight).toBe(600);
  });

  it("rejects a dangling pipe with no connection path to the source", () => {
    const g = fresh();
    g.parts.find((p) => p.id === "main")!.connectsTo = []; // main no longer attached to the pump
    const res = validateSystemGraph(g, { beats });
    expect(res.ok).toBe(false);
    const ids = res.issues.filter((i) => i.code === "NOT_CONNECTED_TO_SOURCE").map((i) => i.partId);
    expect(ids).toContain("main");
    expect(ids).toContain("tower"); // everything downstream is cut off too
    expect(codes(g)).toContain("SINK_UNREACHABLE");
  });

  it("rejects ports that are more than 40px apart", () => {
    const g = fresh();
    const plant = g.parts.find((p) => p.id === "plant")!;
    plant.ports.find((p) => p.name === "in")!.x = 440 + 41;
    expect(codes(g)).toContain("PORT_MISMATCH");
    plant.ports.find((p) => p.name === "in")!.x = 440 + 40;
    expect(codes(g)).not.toContain("PORT_MISMATCH");
  });

  it("rejects a floating pump (above ground with nothing under it)", () => {
    const g = fresh();
    const pump = g.parts.find((p) => p.id === "pump")!;
    pump.layer = "above";
    pump.bbox = { x: 1600, y: 1000, w: 220, h: 180 }; // hovering over the house
    pump.ports = [{ name: "in", x: 1600, y: 1090 }, { name: "out", x: 1820, y: 1090 }];
    const c = codes(g);
    expect(c).toContain("ABOVE_UNSUPPORTED");
    // a "ground" pump that does not touch the ground is rejected too
    pump.layer = "ground";
    expect(codes(g)).toContain("GROUND_NOT_ON_GROUND");
  });

  it("accepts an above-ground part resting on another part", () => {
    const g = fresh();
    g.parts.push({
      id: "beacon", name: "beacon", kind: "tank", layer: "above",
      bbox: { x: 1200, y: 600, w: 200, h: 200 }, // sits on the tower top (y=800)
      ports: [], connectsTo: [{ partId: "tower", fromPort: "none", toPort: "none" }],
    } as never);
    expect(codes(g)).not.toContain("ABOVE_UNSUPPORTED");
  });

  it("rejects an oversized pump (> 0.5x house height)", () => {
    const g = fresh();
    const pump = g.parts.find((p) => p.id === "pump")!;
    pump.bbox = { x: 800, y: 2100, w: 220, h: 400 }; // 0.67x
    const res = validateSystemGraph(g, { beats });
    expect(res.issues.some((i) => i.code === "SCALE" && i.partId === "pump")).toBe(true);
  });

  it("enforces tower 1.5-3x and pipe diameter <= 0.15x", () => {
    expect(checkScale({ kind: "tower", bbox: { w: 300, h: 600 } }, 600)).toMatch(/min 1.5/);
    expect(checkScale({ kind: "tower", bbox: { w: 300, h: 2000 } }, 600)).toMatch(/max 3/);
    expect(checkScale({ kind: "tower", bbox: { w: 300, h: 1200 } }, 600)).toBeNull();
    expect(checkScale({ kind: "pipe", bbox: { w: 900, h: 120 } }, 600)).toMatch(/diameter/);
    expect(checkScale({ kind: "pipe", bbox: { w: 900, h: 90 } }, 600)).toBeNull();
  });

  it("rejects an underground part sitting above ground level", () => {
    const g = fresh();
    g.parts.find((p) => p.id === "plant")!.bbox.y = 1700;
    expect(codes(g)).toContain("UNDERGROUND_ABOVE_GROUND");
  });

  it("rejects flow paths that skip a part the narration names, or miss the source/sink", () => {
    const g = fresh();
    g.flowPaths = [
      { id: "supply", medium: "water", terminal: "sink", points: [{ x: 140, y: 2160 }, { x: 440, y: 2160 }, { x: 1820, y: 2160 }, { x: 1820, y: 2000 }] },
    ];
    const res = validateSystemGraph(g, { beats });
    // the straight line still passes through plant/pump/main (it is a straight segment), but not the tower
    expect(res.issues.some((i) => i.code === "FLOWPATH_MISSES_NAMED_PART" && i.partId === "tower")).toBe(true);

    const g2 = fresh();
    g2.flowPaths[0].points[0] = { x: 600, y: 2160 };
    expect(codes(g2)).toContain("FLOWPATH_SOURCE");
    const g3 = fresh();
    g3.flowPaths[0].points[g3.flowPaths[0].points.length - 1] = { x: 1000, y: 2160 };
    expect(codes(g3)).toContain("FLOWPATH_TERMINAL");
  });

  it("requires each beat to reveal exactly one part, attached to something already revealed", () => {
    const g = fresh();
    g.parts.find((p) => p.id === "valve")!.beat = 5; // two parts on beat 5, none on beat 6
    const c = codes(g);
    expect(c.filter((x) => x === "BEAT_REVEAL_COUNT").length).toBeGreaterThanOrEqual(2);

    const g2 = fresh();
    g2.parts.find((p) => p.id === "tower")!.beat = 1; // tower revealed before the riser pipe it hangs from
    expect(codes(g2)).toContain("REVEAL_NOT_CONNECTED");
  });

  it("derives the flat layout parts in beat order", () => {
    const parts = systemToLayoutParts(fresh());
    expect(parts.map((p) => p.name)).toEqual([
      "intake pipe", "treatment plant", "booster pump", "main pipe", "riser pipe",
      "water tower", "pressure valve", "service line", "house feed",
    ]);
  });
});

describe("Dan retry loop", () => {
  const asPlan = (system: SystemGraph) => ({ layout: { parts: [], system } });

  it("retries with validator feedback and succeeds on the second attempt", async () => {
    const feedbacks: (string | null)[] = [];
    const out = await planSystemWithRetries(
      async (feedback, attempt) => {
        feedbacks.push(feedback);
        const g = fresh();
        if (attempt === 1) g.parts.find((p) => p.id === "pump")!.bbox.h = 500; // oversized
        return asPlan(g);
      },
      { beats },
    );
    expect(out.attempts).toBe(2);
    expect(feedbacks[0]).toBeNull();
    expect(feedbacks[1]).toContain("SCALE");
    expect(out.result.ok).toBe(true);
  });

  it("fails loudly after 1 try + 2 retries (no silent fallback)", async () => {
    let calls = 0;
    await expect(
      planSystemWithRetries(
        async () => {
          calls++;
          const g = fresh();
          g.parts.find((p) => p.id === "main")!.connectsTo = [];
          return asPlan(g);
        },
        { beats },
      ),
    ).rejects.toBeInstanceOf(SystemValidationError);
    expect(calls).toBe(3);
  });

  it("treats a missing layout.system as invalid", async () => {
    await expect(planSystemWithRetries(async () => ({ layout: { parts: [] } }), { beats, maxRetries: 0 })).rejects.toThrow(/layout\.system is missing/);
  });
});

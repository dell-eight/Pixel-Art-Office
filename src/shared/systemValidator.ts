import { checkScale } from "./scaleRules";
import type { FlowPath, SystemGraph, SystemPart } from "./schemas";

/** Max distance (canvas px) between two connected ports, and tolerance for ground contact. */
export const PORT_TOLERANCE_PX = 40;

/** Kinds that exist in the base scene or are scenery/structure; they are exempt from flow-path coverage. */
const NON_FLOW_KINDS = new Set([
  "house",
  "tree",
  "road",
  "terrain",
  "support",
  "legs",
  "leg",
  "piling",
  "pilings",
  "foundation",
  "structure",
  "vent",
  "vents",
  "dome",
]);

export function isNonFlowKind(kind: string): boolean {
  const k = kind.toLowerCase();
  return (
    NON_FLOW_KINDS.has(k) ||
    k.includes("vent") ||
    k.includes("roof") ||
    k.includes("dome") ||
    k.includes("screen") ||
    k.includes("cowl") ||
    k.includes("ladder") ||
    k.includes("support") ||
    k.includes("foundation") ||
    k.includes("frame") ||
    k.includes("stilt") ||
    k.includes("lattice") ||
    k.includes("stand") ||
    k.includes("sensor") ||
    k.includes("meter") ||
    k.includes("gauge") ||
    k.includes("baffle") ||
    k.includes("indicator")
  );
}

export type SystemIssueCode =
  | "NO_HOUSE"
  | "DUPLICATE_ID"
  | "UNKNOWN_PART"
  | "UNKNOWN_PORT"
  | "PORT_OUTSIDE_PART"
  | "PORT_MISMATCH"
  | "NOT_CONNECTED_TO_SOURCE"
  | "SINK_UNREACHABLE"
  | "UNDERGROUND_ABOVE_GROUND"
  | "GROUND_NOT_ON_GROUND"
  | "ABOVE_UNSUPPORTED"
  | "SCALE"
  | "BEAT_REVEAL_COUNT"
  | "REVEAL_NOT_CONNECTED"
  | "FLOWPATH_SOURCE"
  | "FLOWPATH_TERMINAL"
  | "FLOWPATH_MISSES_NAMED_PART";

export interface SystemIssue {
  code: SystemIssueCode;
  partId?: string;
  message: string;
}

export interface SystemValidationResult {
  ok: boolean;
  issues: SystemIssue[];
  /** Reachability + house reference used, for reports. */
  stats: { parts: number; revealedParts: number; flowPaths: number; houseHeight: number | null };
}

export interface ValidateOptions {
  /** Script beats. When provided: each beat must reveal exactly one part, and named parts must lie on a flow path. */
  beats?: { index: number; narration: string }[];
}

interface Node {
  id: string;
  ports: { name: string; x: number; y: number }[];
  bbox?: { x: number; y: number; w: number; h: number };
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

function inflate(b: { x: number; y: number; w: number; h: number }, pad: number) {
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
}

function pointInRect(p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** Does the segment a-b touch the rectangle? (Liang–Barsky clip.) */
function segmentHitsRect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  r: { x: number; y: number; w: number; h: number },
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - r.x, r.x + r.w - a.x, a.y - r.y, r.y + r.h - a.y];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export function pathTouchesPart(path: FlowPath, part: SystemPart, pad = PORT_TOLERANCE_PX): boolean {
  const rect = inflate(part.bbox, pad);
  for (let i = 0; i < path.points.length; i++) {
    if (pointInRect(path.points[i], rect)) return true;
    if (i > 0 && segmentHitsRect(path.points[i - 1], path.points[i], rect)) return true;
  }
  return false;
}

export function validateSystemGraph(system: SystemGraph, opts: ValidateOptions = {}): SystemValidationResult {
  const issues: SystemIssue[] = [];
  const add = (code: SystemIssueCode, message: string, partId?: string) => issues.push({ code, message, partId });
  const tol = PORT_TOLERANCE_PX;

  // --- nodes ---
  const nodes = new Map<string, Node>();
  nodes.set("source", {
    id: "source",
    ports: [
      { name: "out", x: system.source.x, y: system.source.y },
      { name: "source", x: system.source.x, y: system.source.y },
      { name: "water", x: system.source.x, y: system.source.y },
    ],
  });
  nodes.set("sink", {
    id: "sink",
    ports: [
      { name: "in", x: system.sink.x, y: system.sink.y },
      { name: "tap", x: system.sink.x, y: system.sink.y },
      { name: "sink", x: system.sink.x, y: system.sink.y },
      { name: "house", x: system.sink.x, y: system.sink.y },
      { name: "feed", x: system.sink.x, y: system.sink.y },
    ],
  });
  for (const p of system.parts) {
    if (nodes.has(p.id)) add("DUPLICATE_ID", `Duplicate part id "${p.id}"`, p.id);
    nodes.set(p.id, { id: p.id, ports: p.ports, bbox: p.bbox });
  }

  // --- reference house + scale ---
  const house = system.parts.find((p) => p.kind.toLowerCase() === "house");
  let houseHeight: number | null = null;
  if (!house) {
    add("NO_HOUSE", 'Layout needs one part with kind "house" as the scale reference');
  } else {
    houseHeight = house.bbox.h;
    for (const p of system.parts) {
      if (p === house) continue;
      const v = checkScale(p, houseHeight);
      if (v) add("SCALE", `"${p.name}" (${p.id}): ${v}`, p.id);
    }
  }

  // --- ports inside part, connections, port distance ---
  for (const p of system.parts) {
    for (const port of p.ports) {
      if (!pointInRect(port, inflate(p.bbox, tol))) {
        add("PORT_OUTSIDE_PART", `Port "${port.name}" of "${p.id}" at (${port.x},${port.y}) is not on the part's bbox`, p.id);
      }
    }
  }
  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  };
  for (const p of system.parts) {
    for (const c of p.connectsTo) {
      const other = nodes.get(c.partId);
      if (!other) {
        add("UNKNOWN_PART", `"${p.id}" connects to unknown part "${c.partId}"`, p.id);
        continue;
      }
      const from = p.ports.find((x) => x.name === c.fromPort);
      const to = other.ports.find((x) => x.name === c.toPort);
      if (!from) {
        add("UNKNOWN_PORT", `"${p.id}" has no port named "${c.fromPort}"`, p.id);
        continue;
      }
      if (!to) {
        add("UNKNOWN_PORT", `"${c.partId}" has no port named "${c.toPort}"`, p.id);
        continue;
      }
      const d = dist(from, to);
      if (d > tol) {
        add(
          "PORT_MISMATCH",
          `Port "${p.id}.${from.name}" (${from.x},${from.y}) is ${Math.round(d)}px from "${c.partId}.${to.name}" (${to.x},${to.y}); max ${tol}px`,
          p.id,
        );
        continue; // a broken port link does not count as a connection
      }
      link(p.id, c.partId);
    }
  }

  // --- reachability from source ---
  const reach = new Set<string>(["source"]);
  const queue = ["source"];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const n of adjacency.get(cur) ?? []) {
      if (!reach.has(n)) {
        reach.add(n);
        queue.push(n);
      }
    }
  }
  // Base-scene scenery (house, trees...) need not touch the graph; the house must still reach it via the sink.
  for (const p of system.parts) {
    if (isNonFlowKind(p.kind)) continue;
    if (!reach.has(p.id)) add("NOT_CONNECTED_TO_SOURCE", `"${p.name}" (${p.id}) has no connection path to the source`, p.id);
  }
  if (!reach.has("sink")) add("SINK_UNREACHABLE", `The sink "${system.sink.name}" is not connected to the source`);

  // --- layers ---
  const g = system.groundY;
  for (const p of system.parts) {
    const b = p.bbox;
    if (p.layer === "underground") {
      if (b.y < g - tol) add("UNDERGROUND_ABOVE_GROUND", `Underground part "${p.name}" (${p.id}) top y=${b.y} is above ground level y=${g}`, p.id);
    } else if (p.layer === "ground") {
      if (Math.abs(b.y + b.h - g) > tol) {
        add("GROUND_NOT_ON_GROUND", `Ground part "${p.name}" (${p.id}) bottom y=${b.y + b.h} is not on the ground line y=${g} (±${tol}px)`, p.id);
      }
    } else {
      const bottom = b.y + b.h;
      const supported =
        Math.abs(bottom - g) <= tol ||
        system.parts.some(
          (o) =>
            o !== p &&
            Math.abs(o.bbox.y - bottom) <= tol &&
            o.bbox.x < b.x + b.w &&
            o.bbox.x + o.bbox.w > b.x,
        );
      if (!supported) add("ABOVE_UNSUPPORTED", `"${p.name}" (${p.id}) floats: nothing supports its bottom edge (y=${bottom})`, p.id);
    }
  }

  // --- reveal order: one part per beat, each connects to something already revealed ---
  const revealed = system.parts.filter((p) => p.beat !== undefined).sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));
  if (opts.beats) {
    for (const beat of opts.beats) {
      const n = revealed.filter((p) => p.beat === beat.index).length;
      if (n !== 1) add("BEAT_REVEAL_COUNT", `Beat ${beat.index} reveals ${n} parts; it must reveal exactly 1`);
    }
    const beatIdx = new Set(opts.beats.map((b) => b.index));
    for (const p of revealed) {
      if (!beatIdx.has(p.beat!)) add("BEAT_REVEAL_COUNT", `Part "${p.id}" is revealed on beat ${p.beat}, which does not exist`, p.id);
    }
  }
  const seen = new Set<string>(["source", "sink"]);
  for (const p of system.parts) if (p.beat === undefined) seen.add(p.id);
  for (const p of revealed) {
    const touchesEarlier =
      p.connectsTo.some((c) => seen.has(c.partId)) ||
      system.parts.some((o) => seen.has(o.id) && o.connectsTo.some((c) => c.partId === p.id)) ||
      system.parts.some(
        (o) =>
          seen.has(o.id) &&
          Math.abs(o.bbox.y - (p.bbox.y + p.bbox.h)) <= tol &&
          o.bbox.x < p.bbox.x + p.bbox.w &&
          o.bbox.x + o.bbox.w > p.bbox.x,
      ) ||
      system.parts.some(
        (o) =>
          seen.has(o.id) &&
          Math.abs(p.bbox.y - (o.bbox.y + o.bbox.h)) <= tol &&
          o.bbox.x < p.bbox.x + p.bbox.w &&
          o.bbox.x + o.bbox.w > p.bbox.x,
      ) ||
      (isNonFlowKind(p.kind) && Math.abs(p.bbox.y + p.bbox.h - system.groundY) <= tol);
    // The source and the first reveal chain from it; anything else must attach to an already revealed part.
    if (!touchesEarlier) add("REVEAL_NOT_CONNECTED", `Beat ${p.beat} reveals "${p.name}" (${p.id}) but it connects to nothing already revealed`, p.id);
    seen.add(p.id);
  }

  // --- flow paths ---
  const src = system.source;
  const snk = system.sink;
  system.flowPaths.forEach((fp, i) => {
    const label = fp.id ?? `flowPath[${i}]`;
    if (dist(fp.points[0], src) > tol) add("FLOWPATH_SOURCE", `${label} must start at the source (${src.x},${src.y}); starts at (${fp.points[0].x},${fp.points[0].y})`);
    const last = fp.points[fp.points.length - 1];
    if (fp.terminal === "sink") {
      if (dist(last, snk) > tol) add("FLOWPATH_TERMINAL", `${label} ends at (${last.x},${last.y}), not at the sink (${snk.x},${snk.y})`);
    } else {
      const t = system.parts.find((p) => p.id === fp.terminal);
      if (!t) add("FLOWPATH_TERMINAL", `${label} terminal "${fp.terminal}" is not a part id`);
      else if (!pointInRect(last, inflate(t.bbox, tol))) add("FLOWPATH_TERMINAL", `${label} does not end inside terminal part "${t.id}"`);
    }
  });
  if (!system.flowPaths.some((fp) => fp.terminal === "sink")) {
    add("FLOWPATH_TERMINAL", "At least one flowPath must run from the source all the way to the sink");
  }
  if (opts.beats) {
    const text = opts.beats.map((b) => b.narration.toLowerCase()).join(" \n ");
    for (const p of system.parts) {
      if (isNonFlowKind(p.kind)) continue;
      if (text.includes(p.name.toLowerCase()) && !system.flowPaths.some((fp) => pathTouchesPart(fp, p))) {
        add("FLOWPATH_MISSES_NAMED_PART", `Narration names "${p.name}" but no flowPath passes through it`, p.id);
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    stats: { parts: system.parts.length, revealedParts: revealed.length, flowPaths: system.flowPaths.length, houseHeight },
  };
}

export function formatSystemIssues(issues: SystemIssue[]): string {
  return issues.map((i, n) => `${n + 1}. [${i.code}] ${i.message}`).join("\n");
}

/** Prompt block that tells Dan exactly what the connected-system layout must look like. */
export const SYSTEM_GRAPH_PROMPT_HINT = `Also return layout.system describing ONE physically connected 2D/3D cutaway system on a 2160x3840 canvas:
{"canvas":{"width":2160,"height":3840},"groundY":2000,
 "source":{"name":"source inlet","x":140,"y":2160},"sink":{"name":"output terminal","x":1820,"y":2000},
 "parts":[{"id":string,"name":string,"kind":"house|pump|tower|pipe|main|valve|plant|tank|...","layer":"underground|ground|above","beat":integer (omit for base-scene parts like the house),"bbox":{"x":number,"y":number,"w":number,"h":number},"ports":[{"name":string,"x":number,"y":number}],"connectsTo":[{"partId":string,"fromPort":string,"toPort":string}]}],
 "flowPaths":[{"id":string,"medium":string,"terminal":"sink"|partId,"points":[{"x":number,"y":number}]}]}
PORT-TO-PORT & GEOMETRY RULES (machine-validated; rejected on any violation):
- Include ONE scale-reference part with kind "house" (no beat, bbox: x=1560, y=1400, w=520, h=600, ports: [{"name":"tap","x":1820,"y":2000}]).
- Source connects as partId "source" (port "out" at x=140, y=2160); sink as partId "sink" (port "in" at x=1820, y=2000).
- Each beat reveals EXACTLY ONE part (beat == script beat index) connected to "source" or an earlier-beat part.
- Part names must appear verbatim in the narration of the beat that reveals them.
- Connected ports must be within 40px (ideally identical coordinates), each lying on its part's bbox boundary. Zero floating pipes or gaps.
- Layer bounds: underground bbox.y >= 2000; ground bbox bottom == 2000; above parts rest on another part or ground (zero sky-dropping or floating).
- Scale vs house height (600px): pump <= 0.5x (300px), tower 1.5-3x (900-1800px), pipe diameter <= 0.15x (90px), valve <= 0.3x (180px).
- At least one flowPath with terminal "sink" runs from source through every revealed flow part to sink.`;

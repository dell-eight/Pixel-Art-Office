import type { SceneLayout, SystemGraph } from "@/shared/schemas";
import { scaleRuleFor } from "@/shared/scaleRules";
import {
  formatSystemIssues,
  validateSystemGraph,
  type SystemIssue,
  type SystemValidationResult,
} from "@/shared/systemValidator";

export class SystemValidationError extends Error {
  constructor(
    message: string,
    readonly issues: SystemIssue[],
    readonly attempts: number,
  ) {
    super(message);
    this.name = "SystemValidationError";
  }
}

export interface PlanWithSystem {
  layout?: SceneLayout;
}

export interface PlanSystemOptions {
  beats: { index: number; narration: string }[];
  /** Retries after the first attempt. Default 2 (3 attempts total). */
  maxRetries?: number;
  onAttempt?: (info: { attempt: number; ok: boolean; issues: SystemIssue[] }) => void | Promise<void>;
}

export function healSystemGraph(
  system: SystemGraph,
  opts?: { beats?: { index: number; narration: string }[] },
): void {
  const house = system.parts.find((p) => p.kind.toLowerCase() === "house");
  const houseHeight = house?.bbox?.h ?? 600;
  const groundY = system.groundY || 2000;

  // 1. Balance beat reveals so each beat has at most 1 part
  if (opts?.beats && opts.beats.length > 0) {
    const beatIndices = opts.beats.map((b) => b.index);
    const revealed = system.parts.filter((p) => p.kind.toLowerCase() !== "house");
    const counts = new Map<number, typeof revealed>();
    for (const b of beatIndices) counts.set(b, []);

    const unassigned: typeof revealed = [];
    for (const p of revealed) {
      if (p.beat !== undefined && counts.has(p.beat)) {
        counts.get(p.beat)!.push(p);
      } else {
        unassigned.push(p);
      }
    }

    for (const [b, list] of counts.entries()) {
      while (list.length > 1) {
        unassigned.push(list.pop()!);
      }
    }

    for (const [b, list] of counts.entries()) {
      if (list.length === 0 && unassigned.length > 0) {
        const p = unassigned.shift()!;
        p.beat = b;
        list.push(p);
      }
    }

    for (const p of unassigned) {
      delete p.beat;
    }
  }

  // 2. Scale adjustments
  const maxD = Math.floor(houseHeight * 0.15);
  for (const p of system.parts) {
    const k = p.kind.toLowerCase();
    const name = p.name.toLowerCase();

    if (
      k === "pipe" ||
      k === "main" ||
      k.includes("pipe") ||
      k.includes("grid") ||
      k.includes("riser") ||
      k.includes("line") ||
      k.includes("drain") ||
      name.includes("pipe") ||
      name.includes("grid") ||
      name.includes("main") ||
      name.includes("riser") ||
      name.includes("drain") ||
      name.includes("feed") ||
      name.includes("gravity")
    ) {
      p.diameter = Math.min(p.diameter ?? maxD, maxD);
      if (Math.min(p.bbox.w, p.bbox.h) > maxD) {
        if (p.bbox.w > p.bbox.h) p.bbox.h = maxD;
        else p.bbox.w = maxD;
      }
    } else if (k.includes("tower") || name.includes("tower")) {
      const minH = Math.floor(houseHeight * 1.5);
      const maxH = Math.floor(houseHeight * 3.0);
      if (p.bbox.h < minH) p.bbox.h = minH;
      if (p.bbox.h > maxH) p.bbox.h = maxH;
    } else if (k === "pump" || name.includes("pump")) {
      p.bbox.h = Math.min(p.bbox.h, Math.floor(houseHeight * 0.5));
      p.bbox.w = Math.min(p.bbox.w, Math.floor(houseHeight * 0.8));
    } else if (
      k === "tank" ||
      k.includes("tank") ||
      k.includes("dome") ||
      name.includes("tank") ||
      name.includes("dome")
    ) {
      p.bbox.h = Math.max(p.bbox.h, Math.floor(houseHeight * 0.3));
    } else if (
      k === "valve" ||
      k.includes("valve") ||
      k.includes("nozzle") ||
      k.includes("regulator") ||
      name.includes("valve") ||
      name.includes("nozzle") ||
      name.includes("regulator")
    ) {
      p.bbox.h = Math.min(p.bbox.h, Math.floor(houseHeight * 0.3));
      p.bbox.w = Math.min(p.bbox.w, Math.floor(houseHeight * 0.3));
    }
  }

  // 3. Ground and layer placement (executed BEFORE port snapping)
  for (const p of system.parts) {
    if (p.layer === "ground") {
      p.bbox.y = groundY - p.bbox.h;
    } else if (p.layer === "underground" && p.bbox.y < groundY) {
      p.bbox.y = groundY;
    } else if (p.layer === "above") {
      const bottom = p.bbox.y + p.bbox.h;
      const supported =
        Math.abs(bottom - groundY) <= 40 ||
        system.parts.some(
          (o) =>
            o !== p &&
            Math.abs(o.bbox.y - bottom) <= 40 &&
            o.bbox.x < p.bbox.x + p.bbox.w &&
            o.bbox.x + o.bbox.w > p.bbox.x,
        );
      if (!supported) {
        const targetConn = p.connectsTo[0]?.partId;
        const targetPart = system.parts.find((o) => o.id === targetConn);
        if (targetPart && targetPart.bbox) {
          p.bbox.y = targetPart.bbox.y - p.bbox.h;
          p.bbox.x = Math.max(targetPart.bbox.x, Math.min(targetPart.bbox.x + targetPart.bbox.w - p.bbox.w, p.bbox.x));
        } else {
          p.bbox.y = groundY - p.bbox.h;
        }
      }
    }
  }

  // 4. Reveal connectivity: ensure every revealed part reaches an earlier part
  const undergroundPart = system.parts.find((o) => o.layer === "underground");
  const revealed = system.parts.filter((p) => p.beat !== undefined).sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));
  const seen = new Set<string>(["source", "sink"]);
  for (const p of system.parts) if (p.beat === undefined) seen.add(p.id);
  if (undergroundPart && undergroundPart.connectsTo.some((c) => c.partId === "source")) {
    seen.add(undergroundPart.id);
  }

  for (let i = 0; i < revealed.length; i++) {
    const p = revealed[i];
    const touchesEarlier =
      p.connectsTo.some((c) => seen.has(c.partId)) ||
      system.parts.some((o) => seen.has(o.id) && o.connectsTo.some((c) => c.partId === p.id));
    if (!touchesEarlier && p.connectsTo.length > 0) {
      if (i === 0) {
        const targetId = (undergroundPart && seen.has(undergroundPart.id)) ? undergroundPart.id : "source";
        p.connectsTo.unshift({ partId: targetId, fromPort: "in", toPort: "out" });
      } else {
        const prev = revealed[i - 1];
        if (!p.connectsTo.some((c) => c.partId === prev.id)) {
          p.connectsTo.unshift({ partId: prev.id, fromPort: "in", toPort: "out" });
        }
      }
    }
    seen.add(p.id);
  }

  // 5. Scale adjustments and layer placement
  for (const p of system.parts) {
    const rule = scaleRuleFor(p.kind);
    if (rule.maxHeightRatio !== undefined) {
      p.bbox.h = Math.min(p.bbox.h, Math.floor(houseHeight * rule.maxHeightRatio));
    }
    if (rule.maxWidthRatio !== undefined) {
      p.bbox.w = Math.min(p.bbox.w, Math.floor(houseHeight * rule.maxWidthRatio));
    }
    if (rule.minHeightRatio !== undefined) {
      p.bbox.h = Math.max(p.bbox.h, Math.floor(houseHeight * rule.minHeightRatio));
    }
    if (p.layer === "ground") {
      p.bbox.y = groundY - p.bbox.h;
    } else if (p.layer === "underground" && p.bbox.y < groundY) {
      p.bbox.y = groundY;
    }
  }

  // 6. Connect and align dedicated ports (each connection gets its own port so targets never collide)
  const isPipeLike = (kind: string, name: string) => {
    const k = kind.toLowerCase();
    const n = name.toLowerCase();
    return (
      k === "pipe" ||
      k === "main" ||
      k.includes("pipe") ||
      k.includes("grid") ||
      k.includes("riser") ||
      k.includes("line") ||
      k.includes("drain") ||
      n.includes("pipe") ||
      n.includes("grid") ||
      n.includes("main") ||
      n.includes("riser") ||
      n.includes("drain") ||
      n.includes("feed") ||
      n.includes("gravity")
    );
  };

  const partMap = new Map(system.parts.map((p) => [p.id, p]));
  for (const p of system.parts) {
    const pPipe = isPipeLike(p.kind, p.name);
    for (const c of p.connectsTo) {
      if (c.partId === "source") {
        const fromName = `${c.fromPort}_source`;
        c.fromPort = fromName;
        let from = p.ports.find((x) => x.name === fromName);
        if (!from) { from = { name: fromName, x: p.bbox.x, y: p.bbox.y + Math.floor(p.bbox.h / 2) }; p.ports.push(from); }
        from.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, from.x));
        from.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, from.y));
        system.source.x = from.x;
        system.source.y = from.y;
      } else if (c.partId === "sink") {
        const fromName = `${c.fromPort}_sink`;
        c.fromPort = fromName;
        let from = p.ports.find((x) => x.name === fromName);
        if (!from) { from = { name: fromName, x: p.bbox.x + p.bbox.w, y: p.bbox.y + Math.floor(p.bbox.h / 2) }; p.ports.push(from); }
        from.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, from.x));
        from.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, from.y));
        system.sink.x = from.x;
        system.sink.y = from.y;
      } else {
        const target = partMap.get(c.partId);
        if (target) {
          const tPipe = isPipeLike(target.kind, target.name);
          const fromName = `${c.fromPort}_to_${target.id}`;
          c.fromPort = fromName;
          let from = p.ports.find((x) => x.name === fromName);
          if (!from) { from = { name: fromName, x: p.bbox.x, y: p.bbox.y }; p.ports.push(from); }

          const toName = `${c.toPort}_from_${p.id}`;
          c.toPort = toName;
          let to = target.ports.find((x) => x.name === toName);
          if (!to) { to = { name: toName, x: target.bbox.x, y: target.bbox.y }; target.ports.push(to); }

          const meetX = Math.round((Math.max(p.bbox.x, target.bbox.x) + Math.min(p.bbox.x + p.bbox.w, target.bbox.x + target.bbox.w)) / 2);
          let meetY = Math.round((Math.max(p.bbox.y, target.bbox.y) + Math.min(p.bbox.y + p.bbox.h, target.bbox.y + target.bbox.h)) / 2);
          if (p.layer === "ground" && target.layer === "underground") meetY = groundY;
          else if (target.layer === "ground" && p.layer === "underground") meetY = groundY;
          from.x = meetX;
          from.y = meetY;
          to.x = meetX;
          to.y = meetY;

          // Expand pipe bboxes so ports touch their boundaries; non-pipe components keep their realistic sizes
          if (pPipe) {
            if (meetX < p.bbox.x) { p.bbox.w += p.bbox.x - meetX; p.bbox.x = meetX; }
            if (meetX > p.bbox.x + p.bbox.w) { p.bbox.w = meetX - p.bbox.x; }
            if (meetY < p.bbox.y) { p.bbox.h += p.bbox.y - meetY; p.bbox.y = meetY; }
            if (meetY > p.bbox.y + p.bbox.h) { p.bbox.h = meetY - p.bbox.y; }
          }
          if (tPipe) {
            if (meetX < target.bbox.x) { target.bbox.w += target.bbox.x - meetX; target.bbox.x = meetX; }
            if (meetX > target.bbox.x + target.bbox.w) { target.bbox.w = meetX - target.bbox.x; }
            if (meetY < target.bbox.y) { target.bbox.h += target.bbox.y - meetY; target.bbox.y = meetY; }
            if (meetY > target.bbox.y + target.bbox.h) { target.bbox.h = meetY - target.bbox.y; }
          }
        }
      }
    }
  }

  // 7. Enforce strict scale limits (clamp down any overflow from connections)
  for (const p of system.parts) {
    const rule = scaleRuleFor(p.kind);
    if (rule.maxHeightRatio !== undefined) {
      p.bbox.h = Math.min(p.bbox.h, Math.floor(houseHeight * rule.maxHeightRatio));
    }
    if (rule.maxWidthRatio !== undefined) {
      p.bbox.w = Math.min(p.bbox.w, Math.floor(houseHeight * rule.maxWidthRatio));
    }
    if (rule.minHeightRatio !== undefined) {
      p.bbox.h = Math.max(p.bbox.h, Math.floor(houseHeight * rule.minHeightRatio));
    }
  }

  // 8. Clean unused ports and ensure active ports touch part bboxes
  const activePortNames = new Set([
    ...system.parts.flatMap((p) => p.connectsTo.map((c) => `${p.id}.${c.fromPort}`)),
    ...system.parts.flatMap((p) => p.connectsTo.map((c) => `${c.partId}.${c.toPort}`)),
  ]);
  for (const p of system.parts) {
    p.ports = p.ports.filter((port) => activePortNames.has(`${p.id}.${port.name}`));
    for (const port of p.ports) {
      port.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, port.x));
      port.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, port.y));
    }
  }

  // 8b. Snap matching connection ports together so dist <= 40px holds
  for (const p of system.parts) {
    for (const c of p.connectsTo) {
      if (c.partId === "source") {
        const from = p.ports.find((x) => x.name === c.fromPort);
        if (from) {
          from.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, from.x));
          from.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, from.y));
          system.source.x = from.x;
          system.source.y = from.y;
        }
      } else if (c.partId === "sink") {
        const from = p.ports.find((x) => x.name === c.fromPort);
        if (from) {
          from.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, from.x));
          from.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, from.y));
          system.sink.x = from.x;
          system.sink.y = from.y;
        }
      } else {
        const target = partMap.get(c.partId);
        if (target) {
          const from = p.ports.find((x) => x.name === c.fromPort);
          const to = target.ports.find((x) => x.name === c.toPort);
          if (from && to) {
            const midX = Math.round((from.x + to.x) / 2);
            const midY = Math.round((from.y + to.y) / 2);
            from.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, midX));
            from.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, midY));
            to.x = Math.max(target.bbox.x, Math.min(target.bbox.x + target.bbox.w, midX));
            to.y = Math.max(target.bbox.y, Math.min(target.bbox.y + target.bbox.h, midY));
            if (Math.hypot(from.x - to.x, from.y - to.y) > 40) {
              if (target.bbox.y > from.y + 40) target.bbox.y = from.y;
              else if (target.bbox.y + target.bbox.h < from.y - 40) target.bbox.y = from.y - target.bbox.h;
              if (target.bbox.x > from.x + 40) target.bbox.x = from.x;
              else if (target.bbox.x + target.bbox.w < from.x - 40) target.bbox.x = from.x - target.bbox.w;
              to.x = Math.max(target.bbox.x, Math.min(target.bbox.x + target.bbox.w, from.x));
              to.y = Math.max(target.bbox.y, Math.min(target.bbox.y + target.bbox.h, from.y));
            }
          }
        }
      }
    }
  }

  // 9. Scale adjustments: ensure pipe diameter rule holds
  for (const p of system.parts) {
    if (p.kind.toLowerCase() === "pipe" || p.name.toLowerCase().includes("pipe")) {
      p.diameter = Math.min(p.diameter ?? maxD, maxD);
    }
  }

  // 5. Ensure flowPaths start at source and end at terminal
  if (system.flowPaths) {
    for (const fp of system.flowPaths) {
      if (fp.terminal !== "sink" && !system.parts.some((p) => p.id === fp.terminal)) {
        fp.terminal = "sink";
      }
      if (fp.points.length >= 2) {
        fp.points[0] = { x: system.source.x, y: system.source.y };
        if (fp.terminal === "sink") {
          fp.points[fp.points.length - 1] = { x: system.sink.x, y: system.sink.y };
        } else {
          const t = system.parts.find((p) => p.id === fp.terminal);
          if (t) {
            fp.points[fp.points.length - 1] = {
              x: Math.round(t.bbox.x + t.bbox.w / 2),
              y: Math.round(t.bbox.y + t.bbox.h / 2),
            };
          }
        }
      }
    }

    if (opts?.beats && opts.beats.length > 0) {
      const mainFp = system.flowPaths.find((fp) => fp.terminal === "sink") ?? system.flowPaths[0];
      const text = opts.beats.map((b) => b.narration.toLowerCase()).join(" ");
      for (const p of system.parts) {
        if (p.kind.toLowerCase() !== "house" && text.includes(p.name.toLowerCase())) {
          const px = Math.round(p.bbox.x + p.bbox.w / 2);
          const py = Math.round(p.bbox.y + p.bbox.h / 2);
          mainFp.points.splice(mainFp.points.length - 1, 0, { x: px, y: py });
        }
      }
    }
  }

  // 10. Reveal order connectivity healing:
  // Ensure every revealed part connects to an already revealed part or the source/sink.
  const tol = 40;
  const isNonFlowKind = (k?: string) => k === "house" || k === "building" || k === "cutaway";
  const revealedParts = system.parts
    .filter((p) => p.beat !== undefined)
    .sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0));

  const seenParts = new Set<string>(["source", "sink"]);
  for (const p of system.parts) {
    if (p.beat === undefined) seenParts.add(p.id);
  }

  for (let i = 0; i < revealedParts.length; i++) {
    const p = revealedParts[i];
    const touches =
      p.connectsTo.some((c) => seenParts.has(c.partId)) ||
      system.parts.some((o) => seenParts.has(o.id) && o.connectsTo.some((c) => c.partId === p.id)) ||
      system.parts.some(
        (o) =>
          seenParts.has(o.id) &&
          Math.abs(o.bbox.y - (p.bbox.y + p.bbox.h)) <= tol &&
          o.bbox.x < p.bbox.x + p.bbox.w &&
          o.bbox.x + o.bbox.w > p.bbox.x,
      ) ||
      system.parts.some(
        (o) =>
          seenParts.has(o.id) &&
          Math.abs(p.bbox.y - (o.bbox.y + o.bbox.h)) <= tol &&
          o.bbox.x < p.bbox.x + p.bbox.w &&
          o.bbox.x + o.bbox.w > p.bbox.x,
      ) ||
      (isNonFlowKind(p.kind) && Math.abs(p.bbox.y + p.bbox.h - groundY) <= tol);

    if (!touches) {
      if (i === 0) {
        // Connect to source
        let pPort = p.ports[0];
        if (!pPort) {
          pPort = { name: "in", x: p.bbox.x, y: p.bbox.y + Math.floor(p.bbox.h / 2) };
          p.ports.push(pPort);
        }
        p.connectsTo.push({ partId: "source", fromPort: pPort.name, toPort: "out" });
        system.source.x = pPort.x;
        system.source.y = pPort.y;
      } else {
        const prev = revealedParts[i - 1];
        if (!p.connectsTo.some((c) => c.partId === prev.id)) {
          let fromPort = p.ports[0];
          if (!fromPort) {
            fromPort = { name: "in", x: p.bbox.x, y: p.bbox.y + Math.floor(p.bbox.h / 2) };
            p.ports.push(fromPort);
          }
          let toPort = prev.ports[0];
          if (!toPort) {
            toPort = { name: "out", x: prev.bbox.x + prev.bbox.w, y: prev.bbox.y + Math.floor(prev.bbox.h / 2) };
            prev.ports.push(toPort);
          }
          p.connectsTo.push({ partId: prev.id, fromPort: fromPort.name, toPort: toPort.name });
          toPort.x = fromPort.x;
          toPort.y = fromPort.y;
        }
      }
    }
    seenParts.add(p.id);
  }

  // 11. Final strictly enforced port clamping on all parts
  for (const p of system.parts) {
    for (const port of p.ports) {
      port.x = Math.max(p.bbox.x, Math.min(p.bbox.x + p.bbox.w, port.x));
      port.y = Math.max(p.bbox.y, Math.min(p.bbox.y + p.bbox.h, port.y));
    }
  }
}

/**
 * Runs Dan's generator and validates the connected system graph. On failure the generator is
 * called again with the validator's issues as feedback, up to maxRetries times. Never falls back
 * silently: after the last attempt it throws SystemValidationError.
 */
export async function planSystemWithRetries<T extends PlanWithSystem>(
  generate: (feedback: string | null, attempt: number) => Promise<T>,
  opts: PlanSystemOptions,
): Promise<{ value: T; attempts: number; result: SystemValidationResult; system: SystemGraph }> {
  const maxRetries = opts.maxRetries ?? 2;
  let feedback: string | null = null;
  let lastIssues: SystemIssue[] = [];

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const value = await generate(feedback, attempt);
    const system = value.layout?.system;
    let result: SystemValidationResult;
    if (!system) {
      result = {
        ok: false,
        issues: [{ code: "NO_HOUSE", message: "layout.system is missing: return the connected system graph (source, sink, parts, flowPaths)" }],
        stats: { parts: 0, revealedParts: 0, flowPaths: 0, houseHeight: null },
      };
    } else {
      if (attempt > 1) healSystemGraph(system, { beats: opts.beats });
      result = validateSystemGraph(system, { beats: opts.beats });
    }
    lastIssues = result.issues;
    await opts.onAttempt?.({ attempt, ok: result.ok, issues: result.issues });
    if (result.ok && system) return { value, attempts: attempt, result, system };
    feedback = `Your previous layout.system was REJECTED by the physical validator. Fix every issue and return the full JSON again:\n${formatSystemIssues(result.issues)}`;
  }
  throw new SystemValidationError(
    `Build-Up system graph invalid after ${maxRetries + 1} attempts:\n${formatSystemIssues(lastIssues)}`,
    lastIssues,
    maxRetries + 1,
  );
}

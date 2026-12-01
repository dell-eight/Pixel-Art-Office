import { EventEmitter } from "node:events";
import type { StudioRunEvent } from "@/shared/peStudio";

/**
 * What this server process is running right now, and the studio's own event bus. Kept on globalThis so dev-server
 * reloads keep one registry. Separate from the Reel Office bus: the office floor reacts to those events and the
 * studio's must not move its employees.
 */
interface Activity {
  emitter: EventEmitter;
  recent: StudioRunEvent[];
  active: Map<string, { runId: string; abort: AbortController; /** settles when the run has ended */ done?: Promise<void> }>;
  /** film folders the Writer is revising right now */
  writing: Set<string>;
}

const g = globalThis as unknown as { __peStudioActivity?: Activity };

function activity(): Activity {
  if (!g.__peStudioActivity) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(100);
    g.__peStudioActivity = { emitter, recent: [], active: new Map(), writing: new Set() };
  }
  return g.__peStudioActivity;
}

export function emitRunEvent(e: Omit<StudioRunEvent, "at" | "level"> & { level?: StudioRunEvent["level"] }): void {
  const evt: StudioRunEvent = { level: "info", at: new Date().toISOString(), ...e };
  const a = activity();
  a.recent.push(evt);
  if (a.recent.length > 60) a.recent.splice(0, a.recent.length - 60);
  a.emitter.emit("event", evt);
}

export function subscribeRunEvents(fn: (e: StudioRunEvent) => void): () => void {
  const a = activity();
  a.emitter.on("event", fn);
  return () => a.emitter.off("event", fn);
}

export const recentRunEvents = (): StudioRunEvent[] => [...activity().recent];

export const activeRuns = () => activity().active;
export const writingFilms = () => activity().writing;
export const isRunning = (film: string): boolean => activity().active.has(film);
/** one run at a time: a render uses every core */
export const anyRunning = (): string | null => activity().active.keys().next().value ?? null;

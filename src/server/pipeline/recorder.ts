import type { Role } from "@/shared/roster";
import { assertWithinBudget } from "./budget";

export interface GateDecisionRecord {
  id?: string;
  decision: "approved" | "request_changes" | "rejected" | "waiting";
  comment?: string;
  frameIndex?: number;
}

export interface RevisionRequest {
  id: string;
  comment: string;
  frameIndex?: number;
  targetStage?: "script" | "keyframe" | "voice" | "shot";
}

/**
 * Gate check provider interface: returns whether a gate is approved, request_changes, rejected, or waiting.
 */
export interface GateChecker {
  checkGate(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW"): Promise<GateDecisionRecord>;
}

export interface CachedStageRun {
  status: string;
  outputJson: string | null;
}

export interface RecordedStudioEvent {
  kind: "state" | "stage:start" | "stage:progress" | "stage:end" | "handoff" | "gate:waiting" | "log";
  stage?: string;
  employee?: Role | null;
  progress?: number;
  fromDesk?: string;
  toDesk?: string;
  gate?: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW";
  message?: string;
}

export function parseFramePrefix(comment?: string | null): {
  frameIndex?: number;
  targetStage?: "script" | "keyframe" | "voice" | "shot";
  cleanComment: string;
} {
  let text = (comment ?? "").trim();
  let frameIndex: number | undefined;
  let targetStage: "script" | "keyframe" | "voice" | "shot" | undefined;

  const stageMatch = text.match(/^\[Stage:\s*(script|keyframe|voice|shot)\]\s*([\s\S]*)$/i);
  if (stageMatch) {
    targetStage = stageMatch[1].toLowerCase() as any;
    text = stageMatch[2].trim();
  }

  const frameMatch = text.match(/^\[Frame\s+K(\d+)\]\s*([\s\S]*)$/i);
  if (frameMatch) {
    frameIndex = Number(frameMatch[1]);
    text = frameMatch[2].trim();
  }

  return { frameIndex, targetStage, cleanComment: text };
}

export interface RecordedCostEntry {
  stageRunId?: string;
  provider: string;
  model: string;
  units: number;
  unit: string;
  estUsd: number;
  actualUsd: number;
  voiceId?: string;
}

/** Where the pipeline reports progress. DB-backed in the app, console-only as fallback. */
export interface Recorder {
  setState(state: string, error?: string): Promise<void>;
  stageStart(stage: string, employee: Role, inputHash: string): Promise<string>;
  stageProgress?(stage: string, employee: Role, progress: number, message?: string): Promise<void>;
  stageEnd(runId: string, status: "done" | "error", output?: unknown, error?: string): Promise<void>;
  handoff?(fromDesk: string, toDesk: string, message?: string): Promise<void>;
  gateWaiting?(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW", message?: string): Promise<void>;
  artifact(kind: string, filePath: string, mime: string, meta?: unknown): Promise<void>;
  log(level: "info" | "warn" | "error", employee: Role | null, message: string, data?: unknown): Promise<void>;
  findCachedRun?(stage: string, inputHash: string, opts?: { sameJobOnly?: boolean }): Promise<CachedStageRun | null>;
  getGateDecision?(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW"): Promise<GateDecisionRecord>;
  getLatestRevision?(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW"): Promise<RevisionRequest | null>;
  /** Pocket Engineer: machines/topics of other jobs created in the last `days` days (the 60-day repeat rule). */
  getRecentTopics?(days: number): Promise<string[]>;
  /** Pocket Engineer: get-or-create this job's daily post slot. `pick` receives the slots other jobs already hold. */
  reservePostSlot?(pick: (taken: string[]) => string): Promise<string>;
  checkBudget?(estUsd: number): Promise<void>;
  shouldUseDraftTier?(): Promise<boolean>;
  recordCost?(entry: RecordedCostEntry): Promise<void>;
}

export class ConsoleRecorder implements Recorder {
  private n = 0;
  private gSeq = 0;
  private cache = new Map<string, CachedStageRun>();
  private runMeta = new Map<string, { stage: string; employee: Role; inputHash: string }>();
  private gateHistory: Record<
    "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW",
    Array<{ id: string; decision: "approved" | "request_changes" | "rejected"; comment?: string; frameIndex?: number; targetStage?: "script" | "keyframe" | "voice" | "shot" }>
  > = {
    SCRIPT_REVIEW: [],
    KEYFRAME_REVIEW: [],
    CLIP_REVIEW: [],
    FINAL_REVIEW: [],
  };
  private budgetCapPhp?: number;
  private fxUsdPhp: number;
  private initialMtdUsd: number;
  public enforceDraftAt80: boolean;
  public forceDraftTier: boolean;
  public perReelSoftCapPhp?: number;
  public reelEstimatedPhp?: number;
  /** job key -> reserved post slot; share one Map between recorders to schedule several jobs without clashes */
  public slotRegistry = new Map<string, string>();
  private readonly slotKey = `console-${Math.random().toString(16).slice(2)}`;
  public readonly events: RecordedStudioEvent[] = [];
  public readonly ledger: RecordedCostEntry[] = [];

  constructor(
    private autoApproveGates = true,
    budgetOpts: {
      budgetCapPhp?: number;
      fxUsdPhp?: number;
      initialMtdUsd?: number;
      enforceDraftAt80?: boolean;
      forceDraftTier?: boolean;
      perReelSoftCapPhp?: number;
      reelEstimatedPhp?: number;
    } = {},
  ) {
    this.budgetCapPhp = budgetOpts.budgetCapPhp;
    this.fxUsdPhp = budgetOpts.fxUsdPhp ?? 58;
    this.initialMtdUsd = budgetOpts.initialMtdUsd ?? 0;
    this.enforceDraftAt80 = budgetOpts.enforceDraftAt80 ?? true;
    this.forceDraftTier = budgetOpts.forceDraftTier ?? false;
    this.perReelSoftCapPhp = budgetOpts.perReelSoftCapPhp;
    this.reelEstimatedPhp = budgetOpts.reelEstimatedPhp;
  }

  setGateDecision(
    gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW",
    decision: "approved" | "request_changes" | "rejected",
    comment?: string,
    frameIndex?: number,
    targetStage?: "script" | "keyframe" | "voice" | "shot",
  ) {
    this.gateHistory[gate].push({
      id: `gate-${++this.gSeq}`,
      decision,
      comment,
      frameIndex,
      targetStage,
    });
  }

  async reservePostSlot(pick: (taken: string[]) => string): Promise<string> {
    const existing = this.slotRegistry.get(this.slotKey);
    if (existing) return existing;
    const slot = pick([...this.slotRegistry.values()]);
    this.slotRegistry.set(this.slotKey, slot);
    return slot;
  }

  async setState(state: string, error?: string) {
    this.events.push({ kind: "state", stage: state, message: error });
    console.log(`  [state] ${state}${error ? ` - ${error}` : ""}`);
  }

  async stageStart(stage: string, employee: Role, inputHash: string) {
    const id = `run-${++this.n}`;
    this.runMeta.set(id, { stage, employee, inputHash });
    this.events.push({ kind: "stage:start", stage, employee, progress: 0 });
    console.log(`  [${employee}] ${stage} ...`);
    return id;
  }

  async stageProgress(stage: string, employee: Role, progress: number, message?: string) {
    this.events.push({ kind: "stage:progress", stage, employee, progress, message });
  }

  async stageEnd(id: string, status: "done" | "error", output?: unknown, error?: string) {
    const meta = this.runMeta.get(id);
    if (status === "done" && meta && output !== undefined) {
      this.cache.set(`${meta.stage}:${meta.inputHash}`, {
        status: "done",
        outputJson: JSON.stringify(output),
      });
    }
    this.events.push({
      kind: "stage:end",
      stage: meta?.stage,
      employee: meta?.employee,
      progress: status === "done" ? 100 : undefined,
      message: error,
    });
    if (status === "error") console.log(`    x ${error}`);
  }

  async handoff(fromDesk: string, toDesk: string, message?: string) {
    this.events.push({ kind: "handoff", fromDesk, toDesk, message });
  }

  async gateWaiting(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW", message?: string) {
    this.events.push({ kind: "gate:waiting", gate, message: message ?? `Waiting at ${gate}` });
  }

  async artifact(kind: string, filePath: string) {
    console.log(`    + ${kind}: ${filePath}`);
  }

  async log(level: string, employee: Role | null, message: string) {
    this.events.push({ kind: "log", employee, message });
    if (level !== "info") console.log(`  [${level}] ${employee ?? "system"}: ${message}`);
  }

  async findCachedRun(stage: string, inputHash: string): Promise<CachedStageRun | null> {
    return this.cache.get(`${stage}:${inputHash}`) ?? null;
  }

  async getGateDecision(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW"): Promise<GateDecisionRecord> {
    const history = this.gateHistory[gate];
    const latest = history.at(-1);
    if (latest) return latest;
    if (this.autoApproveGates) {
      return { decision: "approved", comment: "auto-approved in console mode" };
    }
    return { decision: "waiting" };
  }

  async getLatestRevision(gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW"): Promise<RevisionRequest | null> {
    const history = this.gateHistory[gate];
    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i];
      if (h.decision === "request_changes") {
        return {
          id: h.id,
          comment: h.comment ?? "",
          frameIndex: h.frameIndex,
          targetStage: h.targetStage,
        };
      }
    }
    return null;
  }

  async checkBudget(estUsd: number): Promise<void> {
    if (this.budgetCapPhp === undefined) return;
    const spentUsd = this.initialMtdUsd + this.ledger.reduce((s, item) => s + item.actualUsd, 0);
    assertWithinBudget({
      mtdUsd: spentUsd,
      nextEstUsd: estUsd,
      fxUsdPhp: this.fxUsdPhp,
      budgetCapPhp: this.budgetCapPhp,
      reelEstPhp: this.reelEstimatedPhp,
      perReelSoftCapPhp: this.perReelSoftCapPhp,
    });
  }

  async shouldUseDraftTier(): Promise<boolean> {
    if (this.forceDraftTier) return true;
    if (!this.enforceDraftAt80 || this.budgetCapPhp === undefined) return false;
    const spentUsd = this.initialMtdUsd + this.ledger.reduce((s, item) => s + item.actualUsd, 0);
    const spentPhp = spentUsd * this.fxUsdPhp;
    return (spentPhp / this.budgetCapPhp) >= 0.8;
  }

  async recordCost(entry: RecordedCostEntry): Promise<void> {
    this.ledger.push(entry);
  }
}

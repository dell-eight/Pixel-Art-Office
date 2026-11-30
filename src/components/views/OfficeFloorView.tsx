"use client";

import React, { useEffect, useState } from "react";
import {
  GateReviewPanel,
  type GateDecisionItem,
  type GateReviewSubmission,
  type KeyframeItem,
} from "@/components/gates/GateReviewPanel";
import { PixelAvatar } from "@/components/office/PixelAvatar";
import { PixelOfficeCanvas } from "@/components/office/PixelOfficeCanvas";
import { DiodeChip } from "@/components/ui/DiodeChip";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import { PeExportPanel } from "@/components/gates/PeExportPanel";
import { PeClipCredits, PeEditKitPanel, PePartsSheetView } from "@/components/inspector/PeInspectorTabs";
import { PeVoicePanel } from "@/components/inspector/PeVoicePanel";
import { VoiceCaptionInspector } from "@/components/inspector/VoiceCaptionInspector";
import { VideoAssemblyInspector } from "@/components/inspector/VideoAssemblyInspector";
import { EveQcInspector } from "@/components/inspector/EveQcInspector";
import { SocialCopyInspector } from "@/components/inspector/SocialCopyInspector";
import type { StudioEvent } from "@/server/pipeline/events";
import type { Role } from "@/shared/roster";
import type { ArtPlan, PeEpisodePlan, PePartsSheet, Script, Social } from "@/shared/schemas";

export interface EmployeeInfo {
  id: Role;
  name: string;
  title: string;
  desk: string;
  status: "idle" | "thinking" | "working" | "done" | "error" | "waiting";
  progress?: number;
  taskMessage?: string;
  prop: string;
  color: string;
}

export interface GateInfo {
  name: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW";
  label: string;
  isWaiting: boolean;
  jobId?: string;
}

export interface CourierState {
  pos: string;
  fromDesk: string;
  toDesk: string;
  label: string;
  jobTitle: string;
  active: boolean;
}

export interface SkillHistoryItem {
  version: number;
  note?: string | null;
  createdAt: string;
  prompt: string;
}

export interface EmployeeStatsData {
  runsThisMonth: number;
  successRatePercent: number;
  avgDurationSec: number;
  avgCostEstPhp: number;
  monthSpendEstUsd: number;
  monthSpendEstPhp: number;
  monthUnitsEst: number;
  jobSpendEstUsd: number;
  jobSpendEstPhp: number;
  jobUnitsEst: number;
}

export interface JobArtifactsBundle {
  keyframes: KeyframeItem[];
  voice: { id: string; beat?: number; durationSec?: number; costUsd?: number; cached?: boolean }[];
  clips: {
    id: string;
    beat?: number;
    index?: number;
    seconds?: number;
    durationSec?: number;
    costUsd?: number;
    cached?: boolean;
  }[];
  reelId?: string;
  thumbnailId?: string;
  voiceoverId?: string;
  captionsSrtId?: string;
  captionsAssId?: string;
  draftVideoId?: string;
  finalVideoId?: string;
  posterId?: string;
  shotPlanId?: string;
}

export interface OfficeFloorViewProps {
  employees: EmployeeInfo[];
  selectedEmployee: Role | null;
  onSelectEmployee: (role: Role) => void;
  activeJob?: {
    id: string;
    title: string;
    state: string;
    progressPercent?: number;
    mode?: string;
    episodeLabel?: string;
  } | null;
  courier?: CourierState | null;
  incomingEvents?: { seq: number; event: StudioEvent }[];
  isPaused?: boolean;
  fxUsdPhp?: number;
  budgetMtdPhp?: number;
  budgetCapPhp?: number;
  gates: GateInfo[];
  onOpenGateModal: (jobId: string, gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW") => void;
  onGateSubmit: (
    jobId: string,
    gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW",
    payload: GateReviewSubmission,
  ) => Promise<void> | void;
  onRetryStage?: (jobId: string) => Promise<void> | void;
  onResumeJob?: (jobId: string, action: "RESUME" | "RESUME_DRAFT" | "CANCEL") => Promise<void> | void;
  onSaveSkill: (role: Role, prompt: string, note?: string) => Promise<void>;
  onRollbackSkill: (role: Role, version: number) => Promise<void>;
  inspectorData?: {
    skillPrompt?: string;
    provider?: string;
    model?: string;
    activeVersion?: number;
    checklist?: readonly string[];
    skillHistory?: SkillHistoryItem[];
    latestOutput?: string;
    parsedScript?: Script | null;
    parsedPePlan?: PeEpisodePlan | null;
    parsedArtPlan?: ArtPlan | null;
    parsedPePartsSheet?: PePartsSheet | null;
    parsedSocial?: Social | null;
    jobError?: string | null;
    artifacts?: JobArtifactsBundle;
    gateHistory?: GateDecisionItem[];
    logs?: { id: string; level: string; message: string; timestamp: string }[];
    stats?: EmployeeStatsData;
  } | null;
}

const PIPELINE_STEPS = [
  { key: "BRIEFED", label: "Brief" },
  { key: "SCRIPTING", label: "Script" },
  { key: "SCRIPT_REVIEW", label: "Gate 1" },
  { key: "ART_PLANNING", label: "Art" },
  { key: "ILLUSTRATING", label: "Frames" },
  { key: "KEYFRAME_REVIEW", label: "Gate 2" },
  { key: "ANIMATING", label: "Animate" },
  { key: "FINAL_REVIEW", label: "Gate 3" },
  { key: "DONE", label: "Post" },
];

/** The pixel floor has three gate doors; the Pocket Engineer clip gate lights the Gate 2 door. */
function canvasGates(gates: GateInfo[]) {
  const clipWaiting = gates.some((g) => g.name === "CLIP_REVIEW" && g.isWaiting);
  return gates
    .filter((g): g is GateInfo & { name: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" } => g.name !== "CLIP_REVIEW")
    .map((g) => (g.name === "KEYFRAME_REVIEW" && clipWaiting ? { ...g, isWaiting: true } : g));
}

/** Extra inspector tabs for Pocket Engineer jobs: Dan PARTS, Eve EDIT KIT + EXPORT CHECK, Kai CLIPS (credits). */
function peRoleTabs(role: string, mode?: string): readonly ("parts" | "kit" | "export" | "clips")[] {
  if (mode !== "pocket-engineer") return [];
  if (role === "artDirector") return ["parts"];
  if (role === "editor") return ["kit", "export"];
  if (role === "animator") return ["clips"];
  return [];
}

function stepIndexForState(state?: string): number {
  if (!state) return -1;
  const map: Record<string, number> = {
    BRIEFED: 0,
    AWAITING_RESEARCH: 0,
    SCRIPTING: 1,
    SCRIPT_REVIEW: 2,
    ANATOMY: 3,
    ART_PLANNING: 3,
    VOICING: 4,
    ILLUSTRATING: 4,
    KEYFRAME_REVIEW: 5,
    ANIMATING: 6,
    CLIP_REVIEW: 6,
    AWAITING_EDIT: 6,
    EDITING: 6,
    FINAL_REVIEW: 7,
    SOCIAL: 8,
    READY_TO_POST: 8,
    DONE: 8,
  };
  return map[state] ?? -1;
}

export function OfficeFloorView({
  employees,
  selectedEmployee,
  onSelectEmployee,
  activeJob,
  courier,
  incomingEvents,
  isPaused = false,
  fxUsdPhp = 58,
  budgetMtdPhp = 0,
  budgetCapPhp = 5000,
  gates,
  onOpenGateModal,
  onGateSubmit,
  onRetryStage,
  onResumeJob,
  onSaveSkill,
  onRollbackSkill,
  inspectorData,
}: OfficeFloorViewProps) {
  const [isInspectorCollapsed, setIsInspectorCollapsed] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"skill" | "output" | "logs" | "cost" | "parts" | "kit" | "export" | "clips">("skill");
  const [editedPrompt, setEditedPrompt] = useState("");
  const [versionNote, setVersionNote] = useState("");
  const [savingSkill, setSavingSkill] = useState(false);
  const [copiedPlatform, setCopiedPlatform] = useState<string | null>(null);
  const [ambienceMeta, setAmbienceMeta] = useState<{ label: string; timeText: string }>({
    label: "Studio Shift",
    timeText: "",
  });

  const activeEmp = employees.find((e) => e.id === selectedEmployee) ?? employees[0];
  const waitingGate = gates.find((g) => g.isWaiting);
  const currentStep = stepIndexForState(activeJob?.state);

  const handleAmbienceChange = React.useCallback((label: string, timeText: string) => {
    setAmbienceMeta({ label, timeText });
  }, []);

  useEffect(() => {
    setEditedPrompt(inspectorData?.skillPrompt ?? "");
  }, [activeEmp.id, inspectorData?.skillPrompt, inspectorData?.activeVersion]);

  const handleSaveSkill = async () => {
    if (savingSkill || !editedPrompt.trim()) return;
    setSavingSkill(true);
    try {
      await onSaveSkill(activeEmp.id, editedPrompt, versionNote.trim() || undefined);
      setVersionNote("");
    } finally {
      setSavingSkill(false);
    }
  };

  const renderRoleOutput = () => {
    const arts = inspectorData?.artifacts;
    const role = activeEmp.id;

    if (role === "artDirector" && inspectorData?.parsedPePartsSheet && !inspectorData?.parsedArtPlan) {
      const sheet = inspectorData.parsedPePartsSheet;
      return (
        <div className="space-y-2" data-testid="pe-parts-sheet">
          <div className="p-2 bg-surface-container border border-[#272a3b] rounded">
            <div className="text-[10px] text-outline uppercase">Parts sheet · {sheet.machine}</div>
            <div className="text-[10px] text-on-surface-variant">{sheet.parts.length} parts verified against the real machine</div>
          </div>
          {sheet.parts.map((p) => (
            <div key={p.id} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-0.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-primary font-bold">{p.name} <span className="text-outline">({p.id})</span></span>
                <span className="text-secondary">{p.material}</span>
              </div>
              <div className="text-[11px] text-on-surface">{p.whereItSits}</div>
              {p.connectsTo.length > 0 && <div className="text-[10px] text-outline">connects to {p.connectsTo.join(", ")}</div>}
            </div>
          ))}
          {sheet.mustNotDraw.length > 0 && (
            <div className="p-2 bg-error-container/20 border border-error/40 rounded text-[10px]">
              <div className="text-error font-bold uppercase">Must never be drawn</div>
              {sheet.mustNotDraw.map((m) => <div key={m} className="text-on-surface">{m}</div>)}
            </div>
          )}
          {sheet.simplifications.length > 0 && (
            <div className="text-[10px] text-outline">Simplifications: {sheet.simplifications.join(" · ")}</div>
          )}
        </div>
      );
    }

    if (role === "artDirector" && inspectorData?.parsedArtPlan) {
      const art = inspectorData.parsedArtPlan;
      return (
        <div className="space-y-2.5 text-[11px]">
          <div className="p-2 bg-surface-container border border-[#272a3b] rounded space-y-1.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-outline uppercase">Style Bible</span>
              <span className="text-primary font-bold">Seed {art.seed ?? 42016}</span>
            </div>
            <div className="text-on-surface font-bold">{art.style}</div>
            {art.styleBible && (
              <>
                <div className="text-[10px] text-on-surface-variant">
                  <strong className="text-outline">Camera:</strong> {art.styleBible.camera}
                </div>
                <div className="text-[10px] text-on-surface-variant">
                  <strong className="text-outline">Lighting:</strong> {art.styleBible.lighting}
                </div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {art.styleBible.palette.map((c, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-surface-container-lowest border border-[#272a3b] rounded text-[10px]"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm border border-white/20 shrink-0"
                        style={{ backgroundColor: c.hex }}
                      />
                      <span className="text-on-surface">{c.name}</span>
                      <span className="text-outline">{c.hex}</span>
                    </span>
                  ))}
                </div>
                {art.styleBible.propsAndCharacters.length > 0 && (
                  <div className="pt-1 space-y-0.5 text-[10px] text-secondary">
                    {art.styleBible.propsAndCharacters.map((p, i) => (
                      <div key={i}>• {p}</div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded">
            <div className="text-[10px] text-primary font-bold">K0 Base Prompt</div>
            <div className="text-[10px] text-on-surface mt-0.5">{art.k0Prompt}</div>
          </div>
          {art.edits.map((ed) => (
            <div key={ed.beatIndex} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded">
              <div className="text-[10px] text-secondary font-bold">
                K{ed.beatIndex + 1} (+{ed.addObject})
              </div>
              <div className="text-[10px] text-on-surface-variant mt-0.5">{ed.instruction}</div>
            </div>
          ))}
        </div>
      );
    }

    if (role === "scriptwriter" && inspectorData?.parsedScript) {
      const s = inspectorData.parsedScript;
      return (
        <div className="space-y-2">
          <div className="p-2 bg-surface-container border border-[#272a3b] rounded">
            <div className="text-[10px] text-outline uppercase">Title & Hook</div>
            <div className="text-label-sm font-bold text-on-surface">{s.title}</div>
            <div className="text-label-xs text-primary mt-1">{s.hook}</div>
          </div>
          {s.beats.map((b) => (
            <div key={b.index} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-primary font-bold">Beat {b.index + 1} (+{b.so_you_add})</span>
                <span className="text-secondary">{b.seconds}s</span>
              </div>
              <div className="text-[11px] text-on-surface">{b.narration}</div>
            </div>
          ))}
        </div>
      );
    }

    if (role === "illustrator" && arts && arts.keyframes.length > 0) {
      return (
        <div className="grid min-w-0 grid-cols-2 gap-2">
          {arts.keyframes.map((kf) => (
            <div key={kf.id} className="min-w-0 overflow-hidden p-1.5 bg-surface-container-lowest border border-[#272a3b] rounded">
              <div className="h-36 w-full bg-black rounded overflow-hidden mb-1 flex items-center justify-center">
                <img
                  src={`/api/artifacts/${kf.id}`}
                  alt={`Keyframe K${kf.index}`}
                  className="max-w-full max-h-full w-auto h-full object-contain pixelated block"
                />
              </div>
              <div className="text-[10px] text-primary font-bold">
                K{kf.index} {kf.revised ? "(REVISED)" : ""}
              </div>
              {kf.addObject && <div className="text-[10px] text-on-surface-variant truncate">{kf.addObject}</div>}
            </div>
          ))}
        </div>
      );
    }

    // Pocket Engineer: Eve waits for the CapCut export (drag-drop here)
    if (role === "editor" && activeJob?.state === "AWAITING_EDIT") {
      return <PeExportPanel jobId={activeJob.id} compact />;
    }

    if (role === "voiceActor") {
      if (activeJob) {
        return (
          <div className="space-y-3">
            <PeVoicePanel jobId={activeJob.id} />
            <VoiceCaptionInspector
              jobId={activeJob.id}
              voiceoverArtifactId={arts?.voiceoverId}
              voiceTakes={arts?.voice}
              fxUsdPhp={fxUsdPhp}
            />
          </div>
        );
      }
      if (arts && arts.voice.length > 0) {
        return (
          <div className="space-y-2">
            {arts.voice.map((v, idx) => (
              <div key={v.id} className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-primary font-bold">Beat {(v.beat ?? idx) + 1} Voice</span>
                  {v.durationSec && <span className="text-secondary">{v.durationSec}s</span>}
                </div>
                <audio controls preload="metadata" src={`/api/artifacts/${v.id}`} className="w-full h-8" />
              </div>
            ))}
          </div>
        );
      }
    }

    if (role === "editor") {
      if (activeJob) {
        return (
          <EveQcInspector
            jobId={activeJob.id}
            finalVideoArtifactId={arts?.finalVideoId || arts?.reelId}
            posterArtifactId={arts?.posterId || arts?.thumbnailId}
          />
        );
      }
    }

    if (role === "animator") {
      if (activeJob) {
        return (
          <VideoAssemblyInspector
            jobId={activeJob.id}
            draftVideoId={arts?.draftVideoId}
            finalVideoId={arts?.finalVideoId}
            posterId={arts?.posterId}
            reelId={arts?.reelId}
            clips={arts?.clips}
            keyframes={arts?.keyframes}
            fxUsdPhp={fxUsdPhp}
          />
        );
      }
      if (arts && arts.clips.length > 0) {
        return (
          <div className="grid grid-cols-2 gap-2">
            {arts.clips.map((c, idx) => (
              <div key={c.id} className="p-1.5 bg-surface-container-lowest border border-[#272a3b] rounded space-y-1">
                <div className="text-[10px] text-primary font-bold">
                  Clip {(c.index ?? c.beat ?? idx) + 1} {c.seconds ? `(${c.seconds}s)` : ""}
                </div>
                <video controls preload="metadata" src={`/api/artifacts/${c.id}`} className="w-full rounded bg-black" />
              </div>
            ))}
          </div>
        );
      }
    }

    if (role === "socialManager") {
      return (
        <SocialCopyInspector
          jobId={activeJob?.id ?? ""}
          initialSocial={inspectorData?.parsedSocial}
        />
      );
    }

    return (
      <div className="space-y-2">
        {arts?.reelId && role === "editor" && (
          <video
            controls
            preload="metadata"
            src={`/api/artifacts/${arts.reelId}`}
            poster={arts.thumbnailId ? `/api/artifacts/${arts.thumbnailId}` : undefined}
            className="w-full max-h-64 rounded border border-[#272a3b] bg-black"
          />
        )}
        <div className="p-2.5 bg-surface-container-lowest border border-[#272a3b] rounded text-body-xs text-on-surface max-h-72 overflow-y-auto whitespace-pre-wrap">
          {inspectorData?.latestOutput || "No recent output generated for this employee yet."}
        </div>
      </div>
    );
  };

  const stats = inspectorData?.stats;

  return (
    <div className="flex w-full h-full min-h-0 min-w-0 gap-2 sm:gap-3 md:gap-4 overflow-hidden">
      {/* Floor Area */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface-container-low border border-[#272a3b] rounded-lg shadow-xl relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-1 bg-surface-container border-b border-[#272a3b] text-on-surface shrink-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[18px]">domain</span>
            <span className="font-headline font-bold text-headline-sm uppercase">
              STUDIO FLOOR PLAN
            </span>
          </div>

          <div className="hidden xl:flex items-center gap-1 bg-surface-container-lowest px-2 py-1 rounded border border-[#272a3b]">
            {PIPELINE_STEPS.map((st, idx) => {
              const done = currentStep > idx || activeJob?.state === "DONE";
              const active = currentStep === idx && activeJob?.state !== "DONE";
              return (
                <div
                  key={st.key}
                  title={st.label}
                  className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[10px] font-bold transition-colors ${
                    done
                      ? "bg-secondary/25 text-secondary border border-secondary/40"
                      : active
                        ? "bg-primary-container text-[#0b0d19] animate-pulse"
                        : "bg-surface-container text-outline"
                  }`}
                >
                  {st.label}
                </div>
              );
            })}
          </div>

          {activeJob && (
            <div
              className={`flex items-center gap-2 px-2.5 py-0.5 bg-surface-container-lowest rounded border ${
                activeJob.state === "DONE"
                  ? "border-secondary/40"
                  : activeJob.state === "REJECTED"
                    ? "border-error/40"
                    : "border-primary/40"
              }`}
            >
              <span
                className={`material-symbols-outlined text-[16px] ${
                  activeJob.state === "DONE"
                    ? "text-secondary"
                    : activeJob.state === "REJECTED"
                      ? "text-error"
                      : "text-primary animate-bounce"
                }`}
              >
                {activeJob.state === "DONE" ? "task_alt" : activeJob.state === "REJECTED" ? "block" : "folder"}
              </span>
              <span
                className={`font-mono text-label-sm font-bold truncate max-w-[180px] ${
                  activeJob.state === "DONE"
                    ? "text-secondary"
                    : activeJob.state === "REJECTED"
                      ? "text-error"
                      : "text-primary"
                }`}
              >
                {activeJob.title}
              </span>
              <span className="font-mono text-label-xs text-on-surface-variant">
                ({activeJob.state})
              </span>
            </div>
          )}
        </div>

        {/* Single-Loop 60fps Integer-Scaled Pixel Canvas */}
        <div className="flex-1 min-h-0 min-w-0 p-1 bg-[#0b0d19] flex flex-col overflow-hidden">
          <PixelOfficeCanvas
            employees={employees}
            gates={canvasGates(gates)}
            selectedEmployee={selectedEmployee}
            activeJobId={activeJob?.id}
            activeJobState={activeJob?.state}
            incomingEvents={incomingEvents}
            isPaused={isPaused}
            budgetMtdPhp={budgetMtdPhp}
            budgetCapPhp={budgetCapPhp}
            onSelectEmployee={onSelectEmployee}
            onOpenGateModal={onOpenGateModal}
            onGateSubmit={onGateSubmit}
            onRetryJob={
              activeJob &&
              (activeJob.state === "ERROR" || activeJob.state === "PAUSED_BUDGET") &&
              onRetryStage
                ? () => onRetryStage(activeJob.id)
                : undefined
            }
            onAmbienceChange={handleAmbienceChange}
          />
        </div>

        {/* Compact Floor Ambience & Interaction Strip */}
        <div className="flex items-center justify-between gap-2 px-3 py-0.5 bg-surface-container border-t border-[#272a3b] font-mono text-[10px] text-on-surface-variant shrink-0">
          <span className="truncate">
            {ambienceMeta.label}
            {ambienceMeta.timeText ? ` · ${ambienceMeta.timeText}` : ""}
          </span>
          <span className="truncate text-primary/90 font-bold">
            {courier?.active
              ? `Courier: ${courier.label}`
              : waitingGate
                ? `${waitingGate.label} paused — click door or APPROVE`
                : "Hover/click sprite to inspect · Click G1/G2 door to review"}
          </span>
        </div>
      </div>

      {/* Docked Right Inspector */}
      {isInspectorCollapsed ? (
        <div className="w-10 h-full flex flex-col items-center py-3 bg-surface-container-low border border-[#272a3b] rounded-lg shadow-xl shrink-0 overflow-hidden min-h-0">
          <button
            type="button"
            aria-label="Expand Inspector"
            onClick={() => setIsInspectorCollapsed(false)}
            className="p-1.5 rounded hover:bg-surface-container text-on-surface-variant hover:text-primary transition-colors font-mono text-label-xs"
            title="Expand Inspector"
          >
            ◀
          </button>
          <div
            className="flex-1 mt-6 font-mono text-label-xs text-outline tracking-widest uppercase [writing-mode:vertical-rl] rotate-180 select-none flex items-center justify-center gap-2 cursor-pointer"
            onClick={() => setIsInspectorCollapsed(false)}
          >
            <span>{activeEmp.name}</span>
            <span className="text-primary font-bold">({activeEmp.desk})</span>
          </div>
        </div>
      ) : (
        <div className="w-80 lg:w-[21rem] 2xl:w-[25rem] min-w-0 min-h-0 h-full flex flex-col bg-surface-container-low border border-[#272a3b] rounded-lg shadow-xl overflow-hidden shrink-0">
          <div className="p-2.5 bg-surface-container border-b border-[#272a3b] shrink-0">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-label-xs text-outline uppercase">EMPLOYEE INSPECTOR</span>
              <div className="flex items-center gap-1.5">
                <DiodeChip status={activeEmp.status} />
                <button
                  type="button"
                  aria-label="Collapse Inspector"
                  onClick={() => setIsInspectorCollapsed(true)}
                  className="p-1 rounded hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors font-mono text-label-xs ml-1"
                  title="Collapse Inspector"
                >
                  ▶
                </button>
              </div>
            </div>

          <div className="flex items-center gap-3">
            <div
              className="w-[52px] h-[68px] rounded border border-[#272a3b] flex items-center justify-center shrink-0 overflow-hidden bg-surface-container-lowest"
            >
              <PixelAvatar
                role={activeEmp.id}
                status={activeEmp.status}
                jobState={activeJob?.state}
                scale={2}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-headline font-bold text-headline-sm text-on-surface truncate">
                {activeEmp.name}
              </div>
              <div className="font-mono text-label-sm text-on-surface-variant">
                {activeEmp.title} ({activeEmp.desk})
              </div>
            </div>
          </div>

          {/* Real Employee Stats Strip */}
          {stats && (
            <div className="grid grid-cols-3 gap-1.5 mt-2.5 pt-2 border-t border-[#272a3b] font-mono text-[10px] text-center">
              <div className="bg-surface-container-lowest rounded py-1 border border-[#272a3b]">
                <span className="text-outline block">SUCCESS</span>
                <span className="text-secondary font-bold">{stats.successRatePercent}%</span>
              </div>
              <div className="bg-surface-container-lowest rounded py-1 border border-[#272a3b]">
                <span className="text-outline block">RUNS (MO)</span>
                <span className="text-on-surface font-bold">{stats.runsThisMonth}</span>
              </div>
              <div className="bg-surface-container-lowest rounded py-1 border border-[#272a3b]">
                <span className="text-outline block">AVG DUR</span>
                <span className="text-primary font-bold">{stats.avgDurationSec}s</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex border-b border-[#272a3b] bg-surface-container-lowest shrink-0">
          {([...(["skill", "output", "logs", "cost"] as const), ...peRoleTabs(activeEmp.id, activeJob?.mode)] as const).map((t) => (
            <button
              key={t}
              onClick={() => setInspectorTab(t)}
              className={`flex-1 py-2 font-mono text-label-sm uppercase transition-all border-b-2 ${
                inspectorTab === t
                  ? "border-primary text-primary font-bold bg-surface-container-high"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 min-w-0 p-3 overflow-y-auto overflow-x-hidden font-mono text-body-sm space-y-3">
          {/* Job Error / Budget Hard-Stop Banner with Resume / Retry */}
          {activeJob && (activeJob.state === "ERROR" || activeJob.state === "PAUSED_BUDGET") && (
            <div className="p-2.5 bg-error-container/25 border border-error rounded space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-error">
                <span>
                  {activeJob.state === "PAUSED_BUDGET" ? "BUDGET HARD-STOP (PAUSED)" : "STAGE FAILED"}
                </span>
                <span>{activeEmp.status === "error" ? `${activeEmp.name} (!)` : activeJob.state}</span>
              </div>
              {(inspectorData?.jobError || activeEmp.taskMessage) && (
                <div className="text-[11px] text-on-surface break-words">
                  {inspectorData?.jobError || activeEmp.taskMessage}
                </div>
              )}
              {activeJob.state === "PAUSED_BUDGET" ? (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[10px] text-on-surface-variant font-mono">
                    Spend: ₱{budgetMtdPhp.toLocaleString()} / ₱{budgetCapPhp.toLocaleString()} cap.
                    Choose an action:
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {onResumeJob && (
                      <>
                        <MechanicalButton
                          size="sm"
                          variant="primary"
                          icon="play_arrow"
                          onClick={() => onResumeJob(activeJob.id, "RESUME")}
                          className="w-full"
                        >
                          RESUME (STANDARD TIER)
                        </MechanicalButton>
                        <MechanicalButton
                          size="sm"
                          variant="secondary"
                          icon="speed"
                          onClick={() => onResumeJob(activeJob.id, "RESUME_DRAFT")}
                          className="w-full"
                        >
                          RESUME WITH DRAFT TIER
                        </MechanicalButton>
                        <MechanicalButton
                          size="sm"
                          variant="ghost"
                          icon="cancel"
                          onClick={() => onResumeJob(activeJob.id, "CANCEL")}
                          className="w-full text-error hover:bg-error-container/20"
                        >
                          CANCEL REEL
                        </MechanicalButton>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                onRetryStage && (
                  <MechanicalButton
                    size="sm"
                    variant="primary"
                    icon="refresh"
                    onClick={() => onRetryStage(activeJob.id)}
                    className="w-full"
                  >
                    RETRY STAGE
                  </MechanicalButton>
                )
              )}
            </div>
          )}

          {/* Embedded Gate Review Panel when paused at Gate 1 or Gate 2 */}
          {waitingGate && waitingGate.jobId && (
            <div className="p-2.5 bg-surface-container border border-primary/40 rounded">
              <GateReviewPanel
                jobId={waitingGate.jobId}
                jobTitle={activeJob?.title ?? "Active Reel"}
                gate={waitingGate.name}
                script={inspectorData?.parsedScript}
                pePlan={inspectorData?.parsedPePlan}
                keyframes={inspectorData?.artifacts?.keyframes}
                gateHistory={inspectorData?.gateHistory}
                compact
                onSubmit={(payload) => onGateSubmit(waitingGate.jobId!, waitingGate.name, payload)}
              />
            </div>
          )}

          {inspectorTab === "skill" && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-label-xs">
                  <span className="text-outline uppercase">
                    System Prompt (v{inspectorData?.activeVersion ?? 1})
                  </span>
                  <span className="text-primary font-bold">
                    {inspectorData?.provider || "gemini"} · {inspectorData?.model || "mock"}
                  </span>
                </div>
                <textarea
                  value={editedPrompt}
                  onChange={(e) => setEditedPrompt(e.target.value)}
                  rows={8}
                  className="w-full p-2 bg-surface-container-lowest border border-[#272a3b] rounded text-body-xs text-on-surface font-mono focus:outline-none focus:border-primary"
                />
                <input
                  type="text"
                  value={versionNote}
                  onChange={(e) => setVersionNote(e.target.value)}
                  placeholder="Optional version note..."
                  className="w-full px-2 py-1 bg-surface-container-lowest border border-[#272a3b] rounded text-label-xs text-on-surface"
                />
                <MechanicalButton
                  size="sm"
                  variant="primary"
                  disabled={savingSkill}
                  onClick={handleSaveSkill}
                  className="w-full"
                >
                  {savingSkill ? "SAVING..." : "SAVE AS NEW VERSION"}
                </MechanicalButton>
              </div>

              {/* Quality Checklist */}
              {inspectorData?.checklist && inspectorData.checklist.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-[#272a3b]">
                  <div className="text-label-xs text-outline uppercase">Quality Checklist</div>
                  <ul className="space-y-1 text-[11px] text-on-surface-variant">
                    {inspectorData.checklist.map((c, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-secondary">✓</span>
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Version History & Rollback */}
              {inspectorData?.skillHistory && inspectorData.skillHistory.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[#272a3b]">
                  <div className="text-label-xs text-outline uppercase">Version History</div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {inspectorData.skillHistory.map((h) => {
                      const isActive = h.version === inspectorData.activeVersion;
                      return (
                        <div
                          key={h.version}
                          className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded flex items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-on-surface">
                              v{h.version}{" "}
                              {isActive && <span className="text-secondary">(ACTIVE)</span>}
                            </div>
                            <div className="text-[10px] text-outline truncate">
                              {h.note || new Date(h.createdAt).toLocaleString()}
                            </div>
                          </div>
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => onRollbackSkill(activeEmp.id, h.version)}
                              className="px-2 py-0.5 bg-surface-container border border-[#272a3b] rounded text-[10px] text-primary hover:border-primary shrink-0"
                            >
                              ROLLBACK
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {inspectorTab === "parts" && inspectorData?.parsedPePartsSheet && <PePartsSheetView sheet={inspectorData.parsedPePartsSheet} />}
          {inspectorTab === "parts" && !inspectorData?.parsedPePartsSheet && <div className="text-label-xs text-outline">The parts sheet appears after Gate 1.</div>}
          {inspectorTab === "kit" && activeJob && <PeEditKitPanel jobId={activeJob.id} />}
          {inspectorTab === "export" && activeJob && <PeExportPanel jobId={activeJob.id} />}
          {inspectorTab === "clips" && activeJob && <PeClipCredits jobId={activeJob.id} />}

          {inspectorTab === "output" && (
            <div className="space-y-2">
              <div className="text-label-xs text-outline uppercase">
                Latest Output ({activeEmp.title})
              </div>
              {renderRoleOutput()}
            </div>
          )}

          {inspectorTab === "logs" && (
            <div className="space-y-2">
              <div className="text-label-xs text-outline uppercase">Activity & Stage Logs</div>
              <div className="space-y-1.5 max-h-80 overflow-y-auto">
                {inspectorData?.logs && inspectorData.logs.length > 0 ? (
                  inspectorData.logs.map((log) => (
                    <div
                      key={log.id}
                      className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded text-label-sm"
                    >
                      <div className="flex items-center justify-between text-outline text-label-xs mb-1">
                        <span>[{log.timestamp.slice(11, 19)}]</span>
                        <span className={log.level === "error" ? "text-error" : "text-secondary"}>
                          {log.level.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-on-surface">{log.message}</div>
                    </div>
                  ))
                ) : (
                  <div className="text-on-surface-variant text-label-sm">No logs recorded yet.</div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === "cost" && (
            <div className="space-y-3">
              <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-1">
                <div className="text-label-xs text-outline uppercase">Selected Job Cost (est.)</div>
                <div className="font-mono text-headline-sm font-bold text-primary">
                  ₱{(stats?.jobSpendEstPhp ?? 0).toLocaleString()} est.
                </div>
                <div className="text-label-xs text-on-surface-variant">
                  ${(stats?.jobSpendEstUsd ?? 0).toFixed(4)} USD · est. {stats?.jobUnitsEst ?? 0} units/tokens
                </div>
              </div>
              <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-1">
                <div className="text-label-xs text-outline uppercase">Month to Date (est.)</div>
                <div className="font-mono text-headline-sm font-bold text-secondary">
                  ₱{(stats?.monthSpendEstPhp ?? 0).toLocaleString()} est.
                </div>
                <div className="text-label-xs text-on-surface-variant">
                  ${(stats?.monthSpendEstUsd ?? 0).toFixed(4)} USD · est. {stats?.monthUnitsEst ?? 0} units/tokens
                </div>
              </div>
              <div className="p-3 bg-surface-container border border-[#272a3b] rounded grid grid-cols-3 gap-2 text-center text-label-xs">
                <div>
                  <span className="text-outline block">SUCCESS</span>
                  <span className="text-secondary font-bold">{stats?.successRatePercent ?? 100}%</span>
                </div>
                <div>
                  <span className="text-outline block">RUNS (MO)</span>
                  <span className="text-on-surface font-bold">{stats?.runsThisMonth ?? 0}</span>
                </div>
                <div>
                  <span className="text-outline block">AVG DUR</span>
                  <span className="text-primary font-bold">{stats?.avgDurationSec ?? 0}s</span>
                </div>
              </div>

              {activeEmp.id === "illustrator" &&
                inspectorData?.artifacts &&
                inspectorData.artifacts.keyframes.length > 0 && (
                  <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
                    <div className="flex items-center justify-between text-label-xs">
                      <span className="text-outline uppercase">Per-Keyframe Cost Breakdown (est.)</span>
                      <span className="text-primary font-bold">
                        {inspectorData.artifacts.keyframes.length} frames
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {inspectorData.artifacts.keyframes.map((kf) => {
                        const usd = kf.costActualUsd ?? kf.costEstUsd ?? (kf.cached ? 0 : 0.039);
                        const php = Math.round(usd * fxUsdPhp * 100) / 100;
                        return (
                          <div
                            key={kf.id}
                            className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-on-surface flex items-center gap-1.5">
                                <span>K{kf.index}</span>
                                <span className="text-outline font-normal truncate">
                                  {kf.addObject ? `+${kf.addObject}` : "Base T2I"}
                                </span>
                                {kf.revised && (
                                  <span className="px-1 rounded bg-primary-container/20 text-primary text-[9px]">
                                    REV
                                  </span>
                                )}
                                {kf.cached && (
                                  <span className="px-1 rounded bg-secondary/20 text-secondary text-[9px]">
                                    CACHED
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-outline truncate">
                                {(kf.provider || "mock")} · {(kf.model || "mock-v1")}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-bold text-primary">
                                {kf.cached ? "₱0.00 est." : `₱${php.toFixed(2)} est.`}
                              </div>
                              <div className="text-[10px] text-on-surface-variant">
                                ${usd.toFixed(4)} USD
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Animator/Editor Per-Shot Video Cost Breakdown (visible on Kai and Eve) */}
              {(activeEmp.id === "animator" || activeEmp.id === "editor") &&
                inspectorData?.artifacts &&
                inspectorData.artifacts.clips.length > 0 && (
                  <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
                    <div className="flex items-center justify-between text-label-xs">
                      <span className="text-outline uppercase">Per-Shot Video Cost Breakdown (est.)</span>
                      <span className="text-primary font-bold">
                        {inspectorData.artifacts.clips.length} shots
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {inspectorData.artifacts.clips.map((clip, idx) => {
                        const usd = clip.costUsd ?? (clip.cached ? 0 : 0.4);
                        const php = Math.round(usd * fxUsdPhp * 100) / 100;
                        return (
                          <div
                            key={clip.id}
                            className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-on-surface flex items-center gap-1.5">
                                <span>Shot #{(clip.index ?? clip.beat ?? idx) + 1}</span>
                                {(clip.durationSec ?? clip.seconds) && (
                                  <span className="text-secondary text-[10px]">
                                    ({clip.durationSec ?? clip.seconds}s)
                                  </span>
                                )}
                                {clip.cached && (
                                  <span className="px-1 rounded bg-secondary/20 text-secondary text-[9px]">
                                    CACHED
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-outline truncate">
                                Vidu / Veo / Ken Burns
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-bold text-primary">
                                {clip.cached ? "₱0.00 est." : `₱${php.toFixed(2)} est.`}
                              </div>
                              <div className="text-[10px] text-on-surface-variant">
                                ${usd.toFixed(4)} USD
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* Voice Actor Per-Line Narration Cost Breakdown (visible on Vox) */}
              {(activeEmp.id === "voiceActor") &&
                inspectorData?.artifacts &&
                inspectorData.artifacts.voice.length > 0 && (
                  <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2">
                    <div className="flex items-center justify-between text-label-xs">
                      <span className="text-outline uppercase">Per-Line Voice Cost Breakdown (est.)</span>
                      <span className="text-primary font-bold">
                        {inspectorData.artifacts.voice.length} lines
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {inspectorData.artifacts.voice.map((v, idx) => {
                        const usd = v.costUsd ?? (v.cached ? 0 : 0.014);
                        const php = Math.round(usd * fxUsdPhp * 100) / 100;
                        return (
                          <div
                            key={v.id}
                            className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-on-surface flex items-center gap-1.5">
                                <span>Beat {(v.beat ?? idx) + 1} Line</span>
                                {v.durationSec && (
                                  <span className="text-secondary text-[10px]">
                                    ({v.durationSec}s)
                                  </span>
                                )}
                                {v.cached && (
                                  <span className="px-1 rounded bg-secondary/20 text-secondary text-[9px]">
                                    CACHED
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-outline truncate">
                                ElevenLabs / Gemini TTS
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-bold text-primary">
                                {v.cached ? "₱0.00 est." : `₱${php.toFixed(2)} est.`}
                              </div>
                              <div className="text-[10px] text-on-surface-variant">
                                ${usd.toFixed(4)} USD
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

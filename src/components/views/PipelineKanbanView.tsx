"use client";

import React, { useState } from "react";
import type { GateDecisionItem } from "@/components/gates/GateReviewPanel";
import { DiodeChip } from "@/components/ui/DiodeChip";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import { PeBatchLane } from "@/components/views/PeBatchLane";

export interface KanbanJob {
  id: string;
  title: string;
  state: string;
  progressPercent: number;
  costEstPhp: number;
  thumbnailUrl?: string;
  error?: string;
  createdAt: string;
  mode?: string;
  /** Pocket Engineer: "Ep N · machine" */
  episodeLabel?: string;
  templateId?: string;
  gates?: GateDecisionItem[];
}

export interface PipelineKanbanViewProps {
  jobs: KanbanJob[];
  onSelectJob: (job: KanbanJob) => void;
  selectedJobId?: string | null;
  onApproveGate: (
    jobId: string,
    gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW",
    decision: "approved" | "request_changes" | "rejected",
    comment?: string,
  ) => void;
  onOpenGateModal: (jobId: string, gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW") => void;
  onRetryStage: (jobId: string) => void;
  onOpenNewReelModal: () => void;
}

export function PipelineKanbanView({
  jobs,
  onSelectJob,
  selectedJobId,
  onApproveGate,
  onOpenGateModal,
  onRetryStage,
  onOpenNewReelModal,
}: PipelineKanbanViewProps) {
  const [filter, setFilter] = useState<"all" | "approval" | "errors" | "rejected" | "progress" | "posted">("all");
  const [search, setSearch] = useState("");

  const columns: { state: string; label: string; role: string; gate?: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW" }[] = [
    { state: "BRIEFED", label: "Idea", role: "PRODUCER" },
    { state: "AWAITING_RESEARCH", label: "Research", role: "YOU (RESEARCH)" },
    { state: "SCRIPTING", label: "Script", role: "SCRIPTWRITER" },
    { state: "SCRIPT_REVIEW", label: "Script Review", role: "HUMAN GATE", gate: "SCRIPT_REVIEW" },
    { state: "ANATOMY", label: "Anatomy", role: "ART DIRECTOR" },
    { state: "ART_PLANNING", label: "Art", role: "ART DIRECTOR" },
    { state: "ILLUSTRATING", label: "Illustrate", role: "ILLUSTRATOR" },
    { state: "KEYFRAME_REVIEW", label: "Keyframe Review", role: "HUMAN GATE", gate: "KEYFRAME_REVIEW" },
    { state: "VOICING", label: "Voice", role: "VOICE ACTOR" },
    { state: "ANIMATING", label: "Animation", role: "ANIMATOR" },
    { state: "CLIP_REVIEW", label: "Clip Review", role: "HUMAN GATE", gate: "CLIP_REVIEW" },
    { state: "EDITING", label: "Editing", role: "EDITOR" },
    { state: "AWAITING_EDIT", label: "Awaiting CapCut", role: "YOU (CAPCUT)" },
    { state: "FINAL_VIDEO_REVIEW", label: "Video Critic", role: "AUTO GATE" },
    { state: "FINAL_REVIEW", label: "Final Review", role: "HUMAN GATE", gate: "FINAL_REVIEW" },
    { state: "NEEDS_HUMAN_REVIEW", label: "Needs Human", role: "ESCALATED" },
    { state: "SOCIAL", label: "Social", role: "SOCIAL MGR" },
    { state: "READY_TO_POST", label: "Ready to Post", role: "REVIEW" },
    { state: "DONE", label: "Posted", role: "COMPLETED" },
    { state: "REJECTED", label: "Rejected", role: "ARCHIVED" },
    { state: "PAUSED_BUDGET", label: "Paused (Budget)", role: "HARD STOP" },
    { state: "ERROR", label: "Error", role: "FAILED" },
  ];

  const filteredJobs = jobs.filter((j) => {
    if (search && !j.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (filter === "approval") return j.state === "SCRIPT_REVIEW" || j.state === "KEYFRAME_REVIEW";
    if (filter === "errors") return j.state === "ERROR" || j.state === "PAUSED_BUDGET";
    if (filter === "rejected") return j.state === "REJECTED";
    if (filter === "progress")
      return !["DONE", "ERROR", "REJECTED", "PAUSED_BUDGET", "READY_TO_POST"].includes(j.state);
    if (filter === "posted") return j.state === "DONE";
    return true;
  });

  const visibleColumns = columns.filter((col) => {
    if (filter === "approval") return col.state === "SCRIPT_REVIEW" || col.state === "KEYFRAME_REVIEW";
    if (filter === "errors") return col.state === "ERROR" || col.state === "PAUSED_BUDGET";
    if (filter === "rejected") return col.state === "REJECTED";
    if (filter === "progress")
      return !["DONE", "ERROR", "REJECTED", "PAUSED_BUDGET", "READY_TO_POST"].includes(col.state);
    if (filter === "posted") return col.state === "DONE";
    return true;
  });

  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? null;

  return (
    <div className="flex flex-col w-full h-full min-h-0 min-w-0 gap-3 overflow-hidden">
      {/* Pocket Engineer weekly batch swimlane (renders nothing until a batch exists) */}
      <PeBatchLane />

      {/* Top Filter and Search Bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-surface-container-low border border-[#272a3b] rounded shrink-0">
        <div className="flex items-center gap-3">
          <span className="font-headline font-bold text-headline-sm uppercase text-on-surface">
            PIPELINE KANBAN
          </span>

          <div className="flex items-center gap-1.5 font-mono text-label-xs">
            {(["all", "approval", "progress", "errors", "rejected", "posted"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-2 py-1 rounded border capitalize transition-all ${
                  filter === f
                    ? "bg-primary-container text-[#0b0d19] font-bold border-primary"
                    : "bg-surface-container border-[#272a3b] text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Search reel title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-surface-container-lowest border border-[#272a3b] rounded px-2.5 py-1 text-label-sm font-mono text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
          />
          <MechanicalButton size="sm" variant="primary" icon="add" onClick={onOpenNewReelModal}>
            NEW REEL
          </MechanicalButton>
        </div>
      </div>

      {/* Kanban Board Horizontal Scroll */}
      <div className="flex-1 min-h-0 min-w-0 flex gap-3 overflow-x-auto pb-2">
        {visibleColumns.map((col) => {
          const colJobs = filteredJobs.filter((j) => j.state === col.state);
          const isGateCol = Boolean(col.gate);

          return (
            <div
              key={col.state}
              className={`w-64 shrink-0 flex flex-col min-h-0 bg-surface-container-low border rounded overflow-hidden ${
                isGateCol ? "border-primary/40 shadow-[0_0_8px_rgba(245,158,11,0.1)]" : "border-[#272a3b]"
              }`}
            >
              <div
                className={`p-2.5 border-b flex items-center justify-between shrink-0 ${
                  isGateCol
                    ? "bg-primary-container/15 border-primary/40 text-primary"
                    : "bg-surface-container border-[#272a3b] text-on-surface"
                }`}
              >
                <div>
                  <div className="font-headline font-bold text-label-md uppercase">{col.label}</div>
                  <div className="font-mono text-label-xs text-on-surface-variant">{col.role}</div>
                </div>
                <span className="font-mono text-label-xs px-1.5 py-0.5 bg-surface-container-lowest border border-[#272a3b] rounded font-bold">
                  {colJobs.length}
                </span>
              </div>

              <div className="flex-1 min-h-0 p-2 space-y-2 overflow-y-auto">
                {colJobs.map((job) => {
                  const isSelected = selectedJobId === job.id;
                  const isGateWaiting = col.gate && job.state === col.gate;

                  return (
                    <div
                      key={job.id}
                      onClick={() => onSelectJob(job)}
                      className={`p-2.5 rounded border cursor-pointer select-none transition-all ${
                        isSelected
                          ? "bg-surface-container border-primary ring-1 ring-primary"
                          : isGateWaiting
                            ? "bg-primary-container/10 border-primary animate-pulse"
                            : "bg-surface-container-high border-[#272a3b] hover:border-outline"
                      }`}
                    >
                      <div className="flex items-center justify-between text-label-xs font-mono text-outline mb-1">
                        <span>#{job.id.slice(0, 6)}<span data-testid="job-mode-badge" className={`ml-1 px-1 rounded border font-bold uppercase ${job.mode === "build-up" || job.mode === "pocket-engineer" ? "border-primary text-primary" : "border-outline text-on-surface-variant"}`}>{job.mode === "pocket-engineer" ? "Pocket Eng." : job.mode === "build-up" ? "Build-Up" : "Standard"}</span><span data-testid="job-template-badge" className={`ml-1 px-1 rounded border font-bold uppercase text-[10px] ${job.templateId ? "border-secondary/60 text-secondary bg-secondary/10" : "border-outline text-on-surface-variant"}`}>{job.templateId ? `Template: ${job.templateId}` : "Procedural"}</span></span>
                        <span className="text-primary font-bold">₱{job.costEstPhp} est.</span>
                      </div>

                      {job.thumbnailUrl && (
                        <div className="mb-2 h-24 w-full bg-black rounded overflow-hidden border border-[#272a3b]">
                          <img
                            src={job.thumbnailUrl}
                            alt={job.title}
                            className="w-full h-full object-cover pixelated"
                          />
                        </div>
                      )}

                      <div className="font-headline font-bold text-label-md text-on-surface line-clamp-2 mb-2">
                        {job.episodeLabel ? <span className="text-primary mr-1" data-testid="job-episode-label">{job.episodeLabel} ·</span> : null}{job.title}
                      </div>

                      <div className="w-full h-1 bg-surface-container-lowest rounded overflow-hidden mb-2">
                        <div
                          className="h-full bg-primary transition-all duration-300"
                          style={{ width: `${job.progressPercent}%` }}
                        />
                      </div>

                      {isGateWaiting && col.gate && (
                        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[#272a3b]">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onApproveGate(job.id, col.gate!, "approved");
                            }}
                            className="flex-1 py-0.5 bg-primary-container text-[#0b0d19] font-mono text-[10px] font-bold rounded"
                          >
                            APPROVE
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenGateModal(job.id, col.gate!);
                            }}
                            className="px-1.5 py-0.5 bg-surface-container-highest text-primary font-mono text-[10px] rounded border border-primary/40"
                          >
                            CHANGES
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenGateModal(job.id, col.gate!);
                            }}
                            className="px-1.5 py-0.5 bg-error-container text-on-error-container font-mono text-[10px] rounded"
                          >
                            REJECT
                          </button>
                        </div>
                      )}

                      {(job.state === "ERROR" || job.state === "PAUSED_BUDGET") && (
                        <div className="pt-1 border-t border-[#272a3b] space-y-1">
                          {job.error && (
                            <div className="text-[10px] text-error line-clamp-2">{job.error}</div>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onRetryStage(job.id);
                            }}
                            className="w-full py-0.5 bg-surface-container-highest text-primary font-mono text-label-xs rounded hover:bg-surface-bright"
                          >
                            RETRY STAGE
                          </button>
                        </div>
                      )}

                      {job.state === "REJECTED" && job.error && (
                        <div className="pt-1 border-t border-[#272a3b] text-[10px] text-error line-clamp-2">
                          {job.error}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Selected Job Inspection Tray */}
      {selectedJob && (
        <div className="p-3 bg-surface-container-low border border-[#272a3b] rounded flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <div>
              <span className="font-mono text-label-xs text-outline block">SELECTED REEL</span>
              <span className="font-headline font-bold text-label-lg text-on-surface">
                {selectedJob.title}
              </span>
            </div>
            <DiodeChip status={selectedJob.state} />
            <div className="font-mono text-label-sm text-primary font-bold">
              Cost: ₱{selectedJob.costEstPhp} est.
            </div>
            {selectedJob.gates && selectedJob.gates.length > 0 && (
              <div className="hidden lg:block font-mono text-[11px] text-on-surface-variant truncate max-w-md">
                Last gate: {selectedJob.gates[0].gate} · {selectedJob.gates[0].decision.toUpperCase()}
                {selectedJob.gates[0].comment ? ` (${selectedJob.gates[0].comment})` : ""}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {(selectedJob.state === "SCRIPT_REVIEW" || selectedJob.state === "KEYFRAME_REVIEW") && (
              <>
                <MechanicalButton
                  size="sm"
                  variant="primary"
                  onClick={() =>
                    onApproveGate(
                      selectedJob.id,
                      selectedJob.state as "SCRIPT_REVIEW" | "KEYFRAME_REVIEW",
                      "approved",
                    )
                  }
                >
                  APPROVE GATE
                </MechanicalButton>
                <MechanicalButton
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    onOpenGateModal(
                      selectedJob.id,
                      selectedJob.state as "SCRIPT_REVIEW" | "KEYFRAME_REVIEW",
                    )
                  }
                >
                  REVIEW / REQUEST CHANGES
                </MechanicalButton>
                <MechanicalButton
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    onOpenGateModal(
                      selectedJob.id,
                      selectedJob.state as "SCRIPT_REVIEW" | "KEYFRAME_REVIEW",
                    )
                  }
                >
                  REJECT
                </MechanicalButton>
              </>
            )}
            {selectedJob.state === "ERROR" && (
              <MechanicalButton size="sm" variant="secondary" onClick={() => onRetryStage(selectedJob.id)}>
                RETRY FAILED STAGE
              </MechanicalButton>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

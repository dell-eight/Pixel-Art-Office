"use client";

import React, { useEffect, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import { PeEpisodePlanReview } from "./PeEpisodePlanReview";
import { PeClipReview } from "./PeClipReview";
import { PeExportPanel, type PeExportStatus } from "./PeExportPanel";
import { PeStillsGrid, type PeStillsStatus } from "./PeStillsGrid";
import { PeEpisodePlanSchema, REEL, ScriptSchema, type PeEpisodePlan, type Script } from "@/shared/schemas";

export interface GateDecisionItem {
  id: string;
  gate: string;
  decision: string;
  comment?: string | null;
  createdAt: string;
}

export interface KeyframeItem {
  id: string;
  index: number;
  addObject?: string;
  revised?: boolean;
  provider?: string;
  model?: string;
  cached?: boolean;
  costEstUsd?: number;
  costActualUsd?: number;
  seed?: number;
}

export interface GateReviewSubmission {
  decision: "approved" | "request_changes" | "rejected";
  comment?: string;
  frameIndex?: number;
  targetStage?: "script" | "keyframe" | "voice" | "shot";
  editedScript?: Script;
  /** Pocket Engineer Gate 1: the episode plan after the reviewer applied sync moves / edited narration. */
  editedPePlan?: PeEpisodePlan;
}

export interface GateReviewPanelProps {
  jobId: string;
  jobTitle: string;
  gate: "SCRIPT_REVIEW" | "KEYFRAME_REVIEW" | "FINAL_REVIEW" | "CLIP_REVIEW";
  script?: Script | null;
  /** Pocket Engineer episode plan (Gate 1). When present it replaces the legacy script editor. */
  pePlan?: PeEpisodePlan | null;
  keyframes?: KeyframeItem[];
  finalVideoArtifactId?: string;
  posterArtifactId?: string;
  gateHistory?: GateDecisionItem[];
  compact?: boolean;
  onSubmit: (payload: GateReviewSubmission) => Promise<void> | void;
}

export function GateReviewPanel({
  jobId,
  jobTitle,
  gate,
  script,
  pePlan,
  keyframes = [],
  finalVideoArtifactId,
  posterArtifactId,
  gateHistory = [],
  compact = false,
  onSubmit,
}: GateReviewPanelProps) {
  const [comment, setComment] = useState("");
  const [selectedFrame, setSelectedFrame] = useState<number | undefined>(undefined);
  const [targetStage, setTargetStage] = useState<"script" | "keyframe" | "voice" | "shot">("shot");
  const [draftScript, setDraftScript] = useState<Script | null>(script ?? null);
  const [isDirty, setIsDirty] = useState(false);
  const [draftPePlan, setDraftPePlan] = useState<PeEpisodePlan | null>(pePlan ?? null);
  const [peDirty, setPeDirty] = useState(false);
  const [stillsStatus, setStillsStatus] = useState<PeStillsStatus | null>(null);
  const [exportStatus, setExportStatus] = useState<PeExportStatus | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [gate2Estimate, setGate2Estimate] = useState<any>(null);

  useEffect(() => {
    if (gate === "KEYFRAME_REVIEW") {
      fetch(`/api/budget/estimate?keyframes=${keyframes.length || 5}&duration=25`)
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setGate2Estimate(d);
        })
        .catch(() => {});
    }
  }, [gate, keyframes.length]);

  useEffect(() => {
    setDraftScript(script ?? null);
    setDraftPePlan(pePlan ?? null);
    setPeDirty(false);
    setIsDirty(false);
    setErrorMsg(null);
    setSelectedFrame(undefined);
    setComment("");
  }, [jobId, gate, script, pePlan]);

  const totalSeconds = draftScript ? draftScript.beats.reduce((sum, b) => sum + b.seconds, 0) : 0;

  const updateBeat = (idx: number, patch: Partial<Script["beats"][number]>) => {
    if (!draftScript) return;
    setDraftScript({
      ...draftScript,
      beats: draftScript.beats.map((b, i) => (i === idx ? { ...b, ...patch } : b)),
    });
    setIsDirty(true);
    setErrorMsg(null);
  };

  const handleAction = async (decision: "approved" | "request_changes" | "rejected") => {
    setErrorMsg(null);
    const trimmed = comment.trim();

    if ((decision === "request_changes" || decision === "rejected") && !trimmed) {
      setErrorMsg(
        decision === "rejected"
          ? "Please enter a rejection reason."
          : "Please enter a note describing what changes to make.",
      );
      return;
    }

    let validatedScript: Script | undefined;
    if (decision === "approved" && gate === "SCRIPT_REVIEW" && draftScript && isDirty) {
      const parsed = ScriptSchema.safeParse(draftScript);
      if (!parsed.success) {
        setErrorMsg(parsed.error.issues.map((i) => i.message).join("; "));
        return;
      }
      validatedScript = parsed.data;
    }

    // Pocket Engineer Gate 2: approving is blocked only by a missing image; review flags need an override note.
    if (gate === "KEYFRAME_REVIEW" && decision === "approved" && stillsStatus) {
      if (stillsStatus.missing > 0) {
        setErrorMsg(`Cannot approve: ${stillsStatus.missing} image(s) are missing. Reroll or upload them first.`);
        return;
      }
      if (stillsStatus.warnings > 0 && !trimmed) {
        setErrorMsg(`${stillsStatus.warnings} review flag(s) are open. Add a note to approve anyway, or fix them first.`);
        return;
      }
    }

    // Pocket Engineer Gate 3: needs the CapCut export; failed checks need an override note.
    if (gate === "FINAL_REVIEW" && decision === "approved" && exportStatus) {
      if (!exportStatus.hasExport) {
        setErrorMsg("Cannot approve: there is no CapCut export yet.");
        return;
      }
      if (exportStatus.fails > 0 && !trimmed) {
        setErrorMsg(`${exportStatus.fails} export check(s) failed. Fix the file, or add a note to approve anyway.`);
        return;
      }
    }

    let validatedPePlan: PeEpisodePlan | undefined;
    if (gate === "SCRIPT_REVIEW" && draftPePlan && decision === "approved") {
      const parsed = PeEpisodePlanSchema.safeParse(draftPePlan);
      if (!parsed.success) {
        setErrorMsg(parsed.error.issues.map((i) => i.message).join("; "));
        return;
      }
      if (peDirty) validatedPePlan = parsed.data;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        decision,
        comment: trimmed || undefined,
        frameIndex: gate === "KEYFRAME_REVIEW" ? selectedFrame : undefined,
        targetStage: gate === "FINAL_REVIEW" && decision === "request_changes" ? targetStage : undefined,
        editedScript: validatedScript,
        editedPePlan: validatedPePlan,
      });
      setComment("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3 min-w-0 font-mono text-body-sm">
      {/* Header Banner */}
      <div className="p-2.5 bg-primary-container/10 border border-primary/40 rounded">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-primary font-bold text-label-sm">
            <span className="material-symbols-outlined text-[16px]">gavel</span>
            <span>
              {gate === "SCRIPT_REVIEW"
                ? "GATE 1: SCRIPT REVIEW"
                : gate === "KEYFRAME_REVIEW"
                  ? "GATE 2: KEYFRAME REVIEW"
                  : gate === "CLIP_REVIEW"
                    ? "CLIP REVIEW"
                    : "GATE 3: FINAL CUT REVIEW"}
            </span>
          </div>
          <span className="text-label-xs text-on-surface-variant truncate max-w-[160px]">{jobTitle}</span>
        </div>
      </div>

      {/* Gate 1 (Pocket Engineer): 10-shot episode plan */}
      {gate === "SCRIPT_REVIEW" && draftPePlan && (
        <PeEpisodePlanReview
          plan={draftPePlan}
          onChange={(p) => {
            setDraftPePlan(p);
            setPeDirty(true);
          }}
          onError={setErrorMsg}
        />
      )}

      {/* Gate 1: Full Script (Editable before Approve) */}
      {gate === "SCRIPT_REVIEW" && !draftPePlan && draftScript && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-label-xs">
            <span className="text-outline uppercase">Script (Editable before Approve)</span>
            <span
              className={`font-bold px-1.5 py-0.5 rounded border ${
                totalSeconds >= REEL.minSeconds && totalSeconds <= REEL.maxSeconds
                  ? "border-secondary/40 text-secondary bg-secondary/10"
                  : "border-error text-error bg-error-container/20"
              }`}
            >
              {totalSeconds}s ({REEL.minSeconds}-{REEL.maxSeconds}s)
            </span>
          </div>

          <div className="p-2.5 bg-surface-container-lowest border border-[#272a3b] rounded space-y-2 max-h-72 overflow-y-auto">
            <div>
              <label className="text-[10px] text-outline block uppercase">Title</label>
              <input
                type="text"
                value={draftScript.title}
                onChange={(e) => {
                  setDraftScript({ ...draftScript, title: e.target.value });
                  setIsDirty(true);
                }}
                className="w-full bg-surface-container border border-[#272a3b] rounded px-2 py-1 text-label-sm text-on-surface"
              />
            </div>
            <div>
              <label className="text-[10px] text-outline block uppercase">Hook</label>
              <input
                type="text"
                value={draftScript.hook}
                onChange={(e) => {
                  setDraftScript({ ...draftScript, hook: e.target.value });
                  setIsDirty(true);
                }}
                className="w-full bg-surface-container border border-[#272a3b] rounded px-2 py-1 text-label-sm text-primary"
              />
            </div>

            <div className="space-y-2 pt-1">
              {draftScript.beats.map((b, i) => (
                <div key={b.index} className="p-2 bg-surface-container border border-[#272a3b] rounded space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-primary font-bold">
                      BEAT {i + 1}: +{b.so_you_add}
                    </span>
                    <label className="flex items-center gap-1 text-outline">
                      <span>Sec:</span>
                      <input
                        type="number"
                        min={REEL.minBeatSeconds}
                        max={REEL.maxBeatSeconds}
                        value={b.seconds}
                        onChange={(e) => updateBeat(i, { seconds: Number(e.target.value) })}
                        className="w-12 bg-surface-container-lowest border border-[#272a3b] rounded px-1 py-0.5 text-center text-on-surface"
                      />
                    </label>
                  </div>
                  <div className="text-[10px] text-on-surface-variant">
                    {b.you_do} → <em>{b.problem}</em> → <span className="text-secondary">{b.so_you_add}</span>
                  </div>
                  <textarea
                    rows={2}
                    value={b.narration}
                    onChange={(e) => updateBeat(i, { narration: e.target.value })}
                    className="w-full bg-surface-container-lowest border border-[#272a3b] rounded p-1.5 text-label-xs text-on-surface"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Clip review (Pocket Engineer): hero clips, automated review, retry / fallback status */}
      {gate === "CLIP_REVIEW" && <PeClipReview jobId={jobId} />}

      {/* Gate 2 (Pocket Engineer): stills with reroll / upload; renders nothing for other modes */}
      {gate === "KEYFRAME_REVIEW" && <PeStillsGrid jobId={jobId} onStatus={setStillsStatus} />}

      {/* Gate 2: Keyframe Image Grid with Single-Frame Selector */}
      {gate === "KEYFRAME_REVIEW" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-label-xs">
            <span className="text-outline uppercase">Keyframes (Click a frame to target edits)</span>
            <button
              type="button"
              onClick={() => setSelectedFrame(undefined)}
              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                selectedFrame === undefined
                  ? "border-primary bg-primary-container/20 text-primary font-bold"
                  : "border-[#272a3b] text-on-surface-variant"
              }`}
            >
              All frames
            </button>
          </div>

          {keyframes.length > 0 ? (
            <div className={`grid min-w-0 gap-2 ${compact ? "grid-cols-2" : "grid-cols-3 sm:grid-cols-5"}`}>
              {keyframes.map((kf) => {
                const isPicked = selectedFrame === kf.index;
                return (
                  <button
                    type="button"
                    key={kf.id}
                    onClick={() => setSelectedFrame(isPicked ? undefined : kf.index)}
                    className={`min-w-0 overflow-hidden text-left p-1.5 rounded border transition-all ${
                      isPicked
                        ? "border-primary bg-primary-container/20 ring-1 ring-primary"
                        : "border-[#272a3b] bg-surface-container-lowest hover:border-outline"
                    }`}
                  >
                    <div
                      className={`${compact ? "h-36" : "h-44"} w-full bg-black rounded overflow-hidden mb-1 flex items-center justify-center`}
                    >
                      <img
                        src={`/api/artifacts/${kf.id}`}
                        alt={`Keyframe K${kf.index}`}
                        className="max-w-full max-h-full w-auto h-full object-contain pixelated block"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className={isPicked ? "text-primary font-bold" : "text-on-surface"}>
                        K{kf.index}
                      </span>
                      {kf.revised && <span className="text-secondary font-bold">REV</span>}
                    </div>
                    {kf.addObject && (
                      <div className="text-[10px] text-on-surface-variant truncate">{kf.addObject}</div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded text-label-xs text-outline">
              No keyframe images recorded yet.
            </div>
          )}

          {/* Gate 2 Pre-flight Cost Estimate Breakdown */}
          {gate2Estimate?.estimate?.breakdown && (
            <div className="p-2.5 bg-surface-container border border-[#272a3b] rounded space-y-2 font-mono text-[11px]">
              <div className="flex items-center justify-between text-label-xs">
                <span className="font-bold text-outline uppercase flex items-center gap-1">
                  <span className="material-symbols-outlined text-[14px] text-primary">price_change</span>
                  DOWNSTREAM STAGE ESTIMATE (GATE 2)
                </span>
                <span className="text-primary font-bold">
                  Total Reel Est: ₱{gate2Estimate.estimate.totalEstPhp.toFixed(2)} (${gate2Estimate.estimate.totalEstUsd.toFixed(3)} USD)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
                <div className="p-1.5 bg-surface-container-lowest rounded border border-[#272a3b]">
                  <span className="text-outline block truncate">Voice ({gate2Estimate.estimate.breakdown.voice.provider})</span>
                  <span className="font-bold text-on-surface">₱{gate2Estimate.estimate.breakdown.voice.estPhp.toFixed(2)}</span>
                  <span className="text-outline text-[9px] block">(${gate2Estimate.estimate.breakdown.voice.estUsd.toFixed(4)})</span>
                </div>
                <div className="p-1.5 bg-surface-container-lowest rounded border border-[#272a3b]">
                  <span className="text-outline block truncate">Video ({gate2Estimate.estimate.breakdown.video.provider})</span>
                  <span className="font-bold text-on-surface">₱{gate2Estimate.estimate.breakdown.video.estPhp.toFixed(2)}</span>
                  <span className="text-outline text-[9px] block">(${gate2Estimate.estimate.breakdown.video.estUsd.toFixed(4)})</span>
                </div>
                <div className="p-1.5 bg-surface-container-lowest rounded border border-[#272a3b]">
                  <span className="text-outline block truncate">Social ({gate2Estimate.estimate.breakdown.social.provider})</span>
                  <span className="font-bold text-on-surface">₱{gate2Estimate.estimate.breakdown.social.estPhp.toFixed(2)}</span>
                  <span className="text-outline text-[9px] block">(${gate2Estimate.estimate.breakdown.social.estUsd.toFixed(4)})</span>
                </div>
                <div className="p-1.5 bg-surface-container-lowest rounded border border-[#272a3b]">
                  <span className="text-outline block truncate">Month Cap Impact</span>
                  <span className={`font-bold ${gate2Estimate.isHardStopAt100 ? "text-error" : gate2Estimate.isWarningAt80 ? "text-tertiary" : "text-secondary"}`}>
                    {Math.round(gate2Estimate.projectedRatio * 100)}% of ₱{gate2Estimate.budgetCapPhp}
                  </span>
                  <span className="text-outline text-[9px] block">₱{gate2Estimate.projectedMonthSpendPhp.toFixed(2)} proj.</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Gate 3 (Pocket Engineer): the CapCut export and its check; renders nothing for other modes */}
      {gate === "FINAL_REVIEW" && <PeExportPanel jobId={jobId} onStatus={setExportStatus} />}

      {/* Gate 3: Final Cut Video Preview & Target Stage Routing */}
      {gate === "FINAL_REVIEW" && (
        <div className="space-y-2">
          <div className="text-label-xs text-outline uppercase">Final Cut Video</div>
          {finalVideoArtifactId ? (
            <video
              controls
              preload="metadata"
              src={`/api/artifacts/${finalVideoArtifactId}`}
              poster={posterArtifactId ? `/api/artifacts/${posterArtifactId}` : undefined}
              className="w-full max-h-56 rounded border border-[#272a3b] bg-black shadow-inner"
            />
          ) : (
            <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded text-label-xs text-outline text-center">
              Final video assembly in progress...
            </div>
          )}

          <div className="space-y-1 pt-1">
            <span className="text-[10px] text-outline uppercase block">
              If Requesting Changes, route back to stage:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: "script", label: "Script (Sam)" },
                { id: "keyframe", label: "Keyframes (Mia)" },
                { id: "voice", label: "Voice (Vox)" },
                { id: "shot", label: "Shots (Kai)" },
              ].map((st) => (
                <button
                  type="button"
                  key={st.id}
                  onClick={() => setTargetStage(st.id as any)}
                  className={`p-1.5 rounded border text-[10px] font-bold transition-colors ${
                    targetStage === st.id
                      ? "border-primary bg-primary/20 text-primary"
                      : "border-[#272a3b] bg-surface-container-lowest text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Note / Reason + Decision Buttons */}
      <div className="space-y-2">
        <textarea
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            setErrorMsg(null);
          }}
          placeholder={
            gate === "KEYFRAME_REVIEW" && selectedFrame !== undefined
              ? `Revision note for Frame K${selectedFrame} (required for Request changes / Reject)...`
              : "Revision note or rejection reason (required for Request changes / Reject)..."
          }
          className="w-full bg-surface-container-lowest border border-[#272a3b] rounded p-2 text-label-sm font-mono text-on-surface focus:outline-none focus:border-primary"
          rows={2}
        />

        {errorMsg && (
          <div className="p-2 bg-error-container/30 border border-error rounded text-label-xs text-error">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <MechanicalButton
            size="sm"
            variant="primary"
            disabled={submitting}
            onClick={() => handleAction("approved")}
          >
            {isDirty ? "SAVE & APPROVE" : "APPROVE"}
          </MechanicalButton>
          <MechanicalButton
            size="sm"
            variant="secondary"
            disabled={submitting}
            onClick={() => handleAction("request_changes")}
          >
            {gate === "KEYFRAME_REVIEW" && selectedFrame !== undefined
              ? `REQUEST CHANGES (K${selectedFrame})`
              : "REQUEST CHANGES"}
          </MechanicalButton>
          <MechanicalButton
            size="sm"
            variant="danger"
            disabled={submitting}
            onClick={() => handleAction("rejected")}
          >
            REJECT
          </MechanicalButton>
        </div>
      </div>

      {/* Gate Decision History */}
      {gateHistory.length > 0 && (
        <div className="pt-2 border-t border-[#272a3b] space-y-1.5">
          <div className="text-[10px] text-outline uppercase">Gate Decision History</div>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {gateHistory.map((h) => (
              <div
                key={h.id}
                className="p-1.5 bg-surface-container-lowest border border-[#272a3b] rounded text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-bold ${
                      h.decision === "approved"
                        ? "text-secondary"
                        : h.decision === "rejected"
                          ? "text-error"
                          : "text-primary"
                    }`}
                  >
                    {h.gate} · {h.decision.toUpperCase()}
                  </span>
                  <span className="text-[10px] text-outline">
                    Human · {new Date(h.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                {h.comment && <div className="text-on-surface-variant mt-0.5">{h.comment}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export interface GateReviewModalProps extends GateReviewPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GateReviewModal({ isOpen, onClose, ...panelProps }: GateReviewModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-surface-container-low border border-[#272a3b] rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-surface-container border-b border-[#272a3b]">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[18px]">fact_check</span>
            <span className="font-headline font-bold text-headline-sm uppercase text-on-surface">
              Human Gate Review
            </span>
          </div>
          <button type="button" onClick={onClose} className="text-on-surface-variant hover:text-on-surface">
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
        <div className="p-4 overflow-y-auto">
          <GateReviewPanel
            {...panelProps}
            onSubmit={async (payload) => {
              await panelProps.onSubmit(payload);
              onClose();
            }}
          />
        </div>
      </div>
    </div>
  );
}

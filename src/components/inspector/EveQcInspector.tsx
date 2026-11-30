"use client";

import React, { useEffect, useState } from "react";
import type { QcReport } from "@/shared/schemas";

export interface EveQcInspectorProps {
  jobId: string;
  finalVideoArtifactId?: string;
  posterArtifactId?: string;
  qcReport?: QcReport | null;
}

export function EveQcInspector({
  jobId,
  finalVideoArtifactId,
  posterArtifactId,
  qcReport: initialQc,
}: EveQcInspectorProps) {
  const [qc, setQc] = useState<QcReport | null>(initialQc ?? null);
  const [criticData, setCriticData] = useState<{
    jobState?: string;
    stopReason?: string | null;
    stopDetail?: string | null;
    mode?: string | null;
    templateId?: string | null;
    attempts: {
      attempt: number;
      overallScore: number;
      verdict: string;
      passedGate?: boolean;
      passed?: boolean;
      stopReason?: string;
      stopDetail?: string;
      redoFromStage?: string;
      costUsd?: number;
      spendUsdSnapshot?: number;
      issuesCount: number;
      routedEmployees?: string[];
    }[];
    latestReview: {
      overallScore: number;
      verdict: string;
      summary: string;
      issues: { severity: string; timestampSec: number; category: string; problem: string; fix: string }[];
    } | null;
    reviewMarkdown: string | null;
    teamFeedback: {
      ts?: string;
      jobId?: string;
      attempt?: number;
      employee?: string;
      severity?: string;
      timestampSec?: number;
      problem?: string;
      fix?: string;
    }[];
  } | null>(null);
  const [showReviewMd, setShowReviewMd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchQc = async () => {
    try {
      setLoading(true);
      setError(null);
      const [res, criticRes] = await Promise.all([
        fetch(`/api/jobs/${jobId}/qc`),
        fetch(`/api/jobs/${jobId}/critic`).catch(() => null),
      ]);
      if (!res.ok) {
        throw new Error(`QC report not found (${res.status})`);
      }
      const data = await res.json();
      setQc(data.report);
      if (criticRes && criticRes.ok) {
        const cData = await criticRes.json();
        if (cData.ok) setCriticData(cData);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (jobId) {
      void fetch(`/api/jobs/${jobId}/critic`)
        .then((r) => (r.ok ? r.json() : null))
        .then((cData) => {
          if (cData?.ok) setCriticData(cData);
        })
        .catch(() => {});
    }
    if (initialQc) {
      setQc(initialQc);
    } else if (jobId) {
      void fetchQc();
    }
  }, [jobId, initialQc]);

  const passedCount = qc?.checks.filter((c) => c.passed).length ?? 0;
  const totalCount = qc?.checks.length ?? 8;
  const isAllPassed = qc?.passed ?? false;

  return (
    <div className="space-y-4 font-mono text-label-xs">
      {/* Video Preview */}
      {finalVideoArtifactId ? (
        <div className="space-y-1">
          <div className="text-[10px] text-on-surface-variant uppercase tracking-wider">
            Final Cut Preview (Burned Captions & AI Badge)
          </div>
          <video
            controls
            preload="metadata"
            src={`/api/artifacts/${finalVideoArtifactId}`}
            poster={posterArtifactId ? `/api/artifacts/${posterArtifactId}` : undefined}
            className="w-full max-h-56 rounded border border-[#272a3b] bg-black shadow-inner"
          />
        </div>
      ) : (
        <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded text-center text-on-surface-variant text-[11px]">
          Video assembly in progress or not yet ready.
        </div>
      )}

      {/* QC Summary Card */}
      <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-bold text-on-surface text-[12px]">AUTOMATED QC CHECKLIST</span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                isAllPassed
                  ? "bg-[#00a572]/20 text-[#4edea3] border border-[#00a572]/40"
                  : "bg-error/20 text-error border border-error/40"
              }`}
            >
              {isAllPassed ? "PASSED" : "ATTENTION NEEDED"}
            </span>
          </div>
          <button
            type="button"
            onClick={fetchQc}
            disabled={loading}
            className="px-2 py-0.5 text-[10px] bg-surface-container border border-[#272a3b] rounded text-on-surface hover:border-primary disabled:opacity-50"
          >
            {loading ? "CHECKING..." : "RE-CHECK"}
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
          <span>
            Compliance Score: <strong className="text-on-surface">{passedCount} / {totalCount}</strong> checks passing
          </span>
          {qc?.mediaSpecs.durationSec !== undefined && (
            <span>Duration: {qc.mediaSpecs.durationSec.toFixed(1)}s</span>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-[#272a3b]/60">
          <span className="text-on-surface-variant">Pipeline 3D Mode:</span>
          <span
            data-testid="qc-pipeline-mode"
            className={`font-bold px-1.5 py-0.5 rounded border uppercase text-[10px] ${
              criticData?.mode === "TEMPLATE" || criticData?.templateId
                ? "bg-secondary-container/20 text-secondary border-secondary/40"
                : "bg-surface-container text-on-surface-variant border-[#272a3b]"
            }`}
          >
            {criticData?.mode === "TEMPLATE" || criticData?.templateId
              ? `Template: ${criticData?.templateId || "toilet_siphon_hero"}`
              : "Procedural"}
          </span>
        </div>

        {error && (
          <div className="p-2 bg-error/10 border border-error/30 rounded text-error text-[11px]">
            {error}
          </div>
        )}
      </div>

      {/* Individual Checks List */}
      <div className="space-y-2">
        {qc?.checks && qc.checks.length > 0 ? (
          qc.checks.map((item) => (
            <div
              key={item.id}
              className={`p-2.5 rounded border transition-colors ${
                item.passed
                  ? "bg-surface-container-lowest/80 border-[#272a3b]"
                  : "bg-error/5 border-error/40"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-on-surface text-[11px]">{item.name}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider ${
                    item.passed
                      ? "bg-[#00a572]/20 text-[#4edea3]"
                      : "bg-error/20 text-error"
                  }`}
                >
                  {item.passed ? "PASS" : "FAIL"}
                </span>
              </div>

              <div className="mt-1 grid grid-cols-2 gap-2 text-[10px]">
                <div>
                  <span className="text-on-surface-variant">Actual: </span>
                  <span className={item.passed ? "text-on-surface font-semibold" : "text-error font-semibold"}>
                    {item.actual}
                  </span>
                </div>
                <div>
                  <span className="text-on-surface-variant">Expected: </span>
                  <span className="text-secondary">{item.expected}</span>
                </div>
              </div>

              {item.details && (
                <div className="mt-1 text-[10px] text-on-surface-variant italic">
                  {item.details}
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="p-4 text-center text-on-surface-variant text-[11px] bg-surface-container-lowest border border-[#272a3b] rounded">
            {loading ? "Running QC inspection with ffprobe and loudnorm..." : "No QC report available yet."}
          </div>
        )}
      </div>

      {/* FINAL_VIDEO_REVIEW Gate & Attempt Comparison */}
      {criticData && (criticData.latestReview || criticData.attempts.length > 0) && (
        <div className="p-3 bg-surface-container-lowest border border-[#272a3b] rounded space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-on-surface tracking-wider">FINAL_VIDEO_REVIEW GATE</span>
              {(criticData.stopReason || criticData.latestReview) && (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    criticData.stopReason === "PASSED" || criticData.attempts.some((a) => a.passedGate ?? a.passed)
                      ? "bg-[#00a572]/20 text-[#4edea3] border border-[#00a572]/40"
                      : criticData.stopReason === "KIT_GAP" || criticData.jobState === "NEEDS_HUMAN_REVIEW"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                        : "bg-error/20 text-error border border-error/40"
                  }`}
                >
                  {criticData.stopReason
                    ? criticData.stopReason
                    : criticData.attempts.some((a) => a.passedGate ?? a.passed)
                      ? "PASSED"
                      : criticData.jobState === "NEEDS_HUMAN_REVIEW"
                        ? "NEEDS HUMAN REVIEW"
                        : criticData.latestReview?.verdict}
                </span>
              )}
            </div>
            {criticData.reviewMarkdown && (
              <button
                type="button"
                onClick={() => setShowReviewMd((v) => !v)}
                className="px-2 py-0.5 text-[10px] bg-surface-container border border-[#272a3b] rounded text-on-surface hover:border-primary"
              >
                {showReviewMd ? "Hide video_review.md" : "View video_review.md"}
              </button>
            )}
          </div>

          {criticData.latestReview && (
            <div className="text-[11px] text-on-surface-variant">
              Score: <strong className="text-on-surface">{criticData.latestReview.overallScore.toFixed(1)} / 10</strong>
              {" — "}
              <span>{criticData.latestReview.summary}</span>
            </div>
          )}

          {showReviewMd && criticData.reviewMarkdown && (
            <pre className="p-2 bg-black/50 border border-[#272a3b] rounded text-[10px] text-on-surface-variant whitespace-pre-wrap max-h-60 overflow-y-auto">
              {criticData.reviewMarkdown}
            </pre>
          )}

          {criticData.attempts.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                Attempts ({criticData.attempts.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {criticData.attempts.map((att) => (
                  <div
                    key={att.attempt}
                    className={`p-2 rounded border text-[10px] ${
                      (att.passedGate ?? att.passed) ? "border-[#00a572]/40 bg-[#00a572]/5" : "border-[#272a3b] bg-surface-container/40"
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-on-surface">
                      <span>Attempt #{att.attempt}</span>
                      <span>{att.overallScore.toFixed(1)}/10 · {att.verdict}</span>
                    </div>
                    <div className="text-on-surface-variant mt-0.5">
                      Issues: {att.issuesCount}
                      {att.redoFromStage ? ` · Redo from ${att.redoFromStage}` : ""}
                      {(att.costUsd ?? att.spendUsdSnapshot) !== undefined ? ` · $${(att.costUsd ?? att.spendUsdSnapshot)!.toFixed(2)}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {criticData.teamFeedback.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-[#272a3b]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">
                Team Feedback Log (team_feedback.jsonl)
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {criticData.teamFeedback.slice(-8).reverse().map((entry, idx) => (
                  <div key={idx} className="p-1.5 rounded bg-black/30 border border-[#272a3b] text-[10px]">
                    <span className="font-bold text-primary">@{entry.employee}</span>
                    {entry.severity ? ` [${entry.severity}]` : ""}
                    {entry.timestampSec !== undefined ? ` (${entry.timestampSec}s)` : ""}:{" "}
                    <span className="text-on-surface">{entry.problem}</span>
                    {entry.fix ? <span className="text-on-surface-variant"> → {entry.fix}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import React from "react";
import { applyPeSyncMove, countWords } from "@/shared/peEpisode";
import { PE_REEL, PeEpisodePlanSchema, type PeEpisodePlan } from "@/shared/schemas";

export interface PeEpisodePlanReviewProps {
  plan: PeEpisodePlan;
  /** Called with the new plan after the reviewer applies a sync move or edits a narration line. */
  onChange: (plan: PeEpisodePlan) => void;
  onError: (message: string | null) => void;
}

const KIND_STYLE: Record<string, string> = {
  still: "border-outline text-on-surface-variant",
  vidu: "border-primary text-primary",
  hardcut: "border-tertiary text-tertiary",
  reverse: "border-secondary text-secondary",
};

/** Gate 1 view for a Pocket Engineer episode: word/second meters, shot table with "Images used", sync suggestions. */
export function PeEpisodePlanReview({ plan, onChange, onError }: PeEpisodePlanReviewProps) {
  const totalSeconds = Math.round(plan.shots.reduce((a, s) => a + s.seconds, 0) * 10) / 10;
  const secondsOk = totalSeconds >= PE_REEL.minSeconds && totalSeconds <= PE_REEL.maxSeconds;
  const wordsOk = plan.wordCount >= 115 && plan.wordCount <= 145;
  const viduCount = plan.shots.filter((s) => s.kind === "vidu").length;
  const meter = (ok: boolean) =>
    `font-bold px-1.5 py-0.5 rounded border ${ok ? "border-secondary/40 text-secondary bg-secondary/10" : "border-error text-error bg-error-container/20"}`;

  const commit = (next: PeEpisodePlan) => {
    const parsed = PeEpisodePlanSchema.safeParse(next);
    if (!parsed.success) {
      // Still show the edit, but tell the reviewer what is now wrong; approving is blocked by the panel.
      onError(parsed.error.issues.map((i) => i.message).join("; "));
      onChange(next);
      return;
    }
    onError(null);
    onChange(parsed.data);
  };

  const editNarration = (index: number, narration: string) => {
    const shots = plan.shots.map((s) => (s.index === index ? { ...s, narration } : s));
    const script = shots.map((s) => s.narration.trim()).join(" ");
    const wordCount = countWords(script);
    commit({ ...plan, shots, script, wordCount, estSeconds: Math.round((wordCount / 2.3) * 10) / 10 });
  };

  return (
    <div className="space-y-2" data-testid="pe-episode-plan-review">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-label-xs">
        <span className="text-outline uppercase">
          Episode {plan.episodeNumber}: {plan.machine} · follow the {plan.thingToFollow}
        </span>
        <span className="flex items-center gap-1.5">
          <span data-testid="pe-words-meter" className={meter(wordsOk)}>{plan.wordCount} words (115-145)</span>
          <span data-testid="pe-seconds-meter" className={meter(secondsOk)}>{totalSeconds}s ({PE_REEL.minSeconds}-{PE_REEL.maxSeconds}s)</span>
          <span className={meter(viduCount >= 3 && viduCount <= 5)}>{viduCount} Vidu</span>
        </span>
      </div>

      <div className="p-2 bg-surface-container-lowest border border-[#272a3b] rounded text-label-sm">
        <span className="text-[10px] text-outline uppercase block">Hook</span>
        <span className="text-primary">{plan.hook}</span>
      </div>

      {plan.syncCheck && plan.syncCheck.suggestions.length > 0 && (
        <div className="p-2 bg-tertiary-container/20 border border-tertiary rounded space-y-1.5" data-testid="pe-sync-suggestions">
          <div className="text-[10px] text-tertiary uppercase font-bold">Narration sync suggestions</div>
          {plan.syncCheck.suggestions.map((s, i) => (
            <div key={`${s.fromShot}-${s.toShot}-${i}`} className="flex items-start justify-between gap-2 text-[11px]">
              <span className="text-on-surface">
                Move <em>&ldquo;{s.sentence}&rdquo;</em> from shot {s.fromShot} to shot {s.toShot}. <span className="text-outline">{s.reason}</span>
              </span>
              <button
                type="button"
                className="shrink-0 px-2 py-0.5 rounded border border-tertiary text-tertiary text-[10px] font-bold hover:bg-tertiary/10"
                onClick={() => {
                  const res = applyPeSyncMove(plan, s);
                  if (res.error) onError(`Cannot apply move: ${res.error}`);
                  else commit(res.plan);
                }}
              >
                APPLY MOVE
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="max-h-80 overflow-auto border border-[#272a3b] rounded">
        <table className="w-full text-[10px]" data-testid="pe-shot-table">
          <thead className="bg-surface-container text-outline uppercase sticky top-0">
            <tr>
              <th className="p-1 text-left">#</th>
              <th className="p-1 text-left">Sec</th>
              <th className="p-1 text-left">Narration</th>
              <th className="p-1 text-left">Orange</th>
              <th className="p-1 text-left">Kind</th>
              <th className="p-1 text-left">Images used</th>
            </tr>
          </thead>
          <tbody>
            {plan.shots.map((s) => (
              <tr key={s.index} className="border-t border-[#272a3b] align-top">
                <td className="p-1 text-primary font-bold">{s.index}</td>
                <td className="p-1">{s.seconds}</td>
                <td className="p-1 min-w-[200px]">
                  <textarea
                    value={s.narration}
                    rows={2}
                    onChange={(e) => editNarration(s.index, e.target.value)}
                    className="w-full bg-surface-container border border-[#272a3b] rounded px-1 py-0.5 text-on-surface"
                  />
                  {s.onScreenCaption && <div className="text-outline">caption: {s.onScreenCaption}</div>}
                </td>
                <td className="p-1">{s.orangePart}</td>
                <td className="p-1">
                  <span className={`px-1 rounded border ${KIND_STYLE[s.kind] ?? ""}`}>{s.kind}</span>
                </td>
                <td className="p-1 font-bold" data-testid={`pe-images-used-${s.index}`}>{s.imagesUsed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

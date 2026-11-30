"use client";

import React, { useEffect, useState } from "react";
import { MechanicalButton } from "@/components/ui/MechanicalButton";
import { RecessedInput } from "@/components/ui/RecessedInput";

export interface NewReelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    topic: string;
    targetSeconds: number;
    platforms: ("tiktok" | "instagram" | "youtube" | "facebook")[];
    mode: "standard" | "build-up" | "pocket-engineer";
    forceDraftTier?: boolean;
  }) => void;
  /** Pocket Engineer: open the weekly batch flow (pick 7 of 10 machines). */
  onNewWeek?: () => void;
}

interface PreflightData {
  currentMtdPhp: number;
  budgetCapPhp: number;
  remainingPhp: number;
  fxUsdPhp: number;
  perReelSoftCapPhp?: number;
  estimate: {
    totalEstPhp: number;
    totalEstUsd: number;
    breakdown: {
      text: { provider: string; model: string; estUsd: number; estPhp: number };
      images: { provider: string; model: string; estUsd: number; estPhp: number; units: number };
      voice: { provider: string; model: string; estUsd: number; estPhp: number };
      video: { provider: string; model: string; estUsd: number; estPhp: number };
      social: { provider: string; model: string; estUsd: number; estPhp: number };
    };
  };
  projectedMonthSpendPhp: number;
  projectedRatio: number;
  isWarningAt80: boolean;
  isHardStopAt100: boolean;
  isPerReelSoftCapExceeded: boolean;
  recommendation: "proceed" | "warn_80" | "hard_stop" | "soft_cap_exceeded";
}

export function NewReelModal({ isOpen, onClose, onSubmit, onNewWeek }: NewReelModalProps) {
  const [mode, setMode] = useState<"standard" | "build-up" | "pocket-engineer">("pocket-engineer");
  // Legacy modes (standard, build-up and their renderers) stay available, collapsed, until three real Pocket Engineer batches have shipped.
  const [showLegacy, setShowLegacy] = useState(false);
  const [renderer, setRenderer] = useState<"image" | "blender">("image");
  const [topic, setTopic] = useState("");
  const [seconds, setSeconds] = useState(58);
  const [platforms, setPlatforms] = useState<("tiktok" | "instagram" | "youtube" | "facebook")[]>([
    "tiktok",
    "instagram",
    "youtube",
    "facebook",
  ]);
  const [useDraftTier, setUseDraftTier] = useState(false);
  const [preflight, setPreflight] = useState<PreflightData | null>(null);
  const [loadingEstimate, setLoadingEstimate] = useState(false);

  const handleModeChange = (newMode: "standard" | "build-up" | "pocket-engineer") => {
    setMode(newMode);
    if (newMode === "pocket-engineer") {
      setSeconds(58);
    } else if (newMode === "build-up") {
      setSeconds(72);
    } else {
      setSeconds(24);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingEstimate(true);
    fetch(`/api/budget/estimate?duration=${seconds}&draft=${useDraftTier}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.ok) {
          setPreflight(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingEstimate(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, seconds, useDraftTier]);

  if (!isOpen) return null;

  const togglePlatform = (p: "tiktok" | "instagram" | "youtube") => {
    if (platforms.includes(p)) {
      if (platforms.length > 1) setPlatforms(platforms.filter((x) => x !== p));
    } else {
      setPlatforms([...platforms, p]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      topic: topic.trim() || (mode === "build-up" ? "How a storm drain system works" : "Building the perfect off-grid cabin"),
      targetSeconds: Number(seconds),
      platforms,
      mode,
      renderer: mode === "build-up" ? renderer : "image",
      forceDraftTier: useDraftTier,
    });
    onClose();
  };

  const est = preflight?.estimate;
  const bd = est?.breakdown;

  const minSec = mode === "pocket-engineer" ? 45 : 20;
  const maxSec = mode === "build-up" ? 85 : mode === "pocket-engineer" ? 60 : 35;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-surface-container-low border border-[#272a3b] rounded shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-4 py-2.5 bg-surface-container border-b border-[#272a3b] shrink-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[18px]">add_circle</span>
            <span className="font-headline font-bold text-headline-sm uppercase text-on-surface">
              New Reel Job · Pre-Flight Estimate
            </span>
          </div>
          <button onClick={onClose} className="text-on-surface-variant hover:text-on-surface">
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Mode Selector */}
          <div className="space-y-1.5">
            <label className="font-mono text-label-sm text-on-surface-variant">FORMAT / MODE</label>
            <div className={`grid gap-2 ${showLegacy || mode !== "pocket-engineer" ? "grid-cols-3" : "grid-cols-1"}`}>
              <button
                type="button"
                onClick={() => handleModeChange("pocket-engineer")}
                className={`py-2 px-3 rounded border font-mono text-label-xs text-left transition-all ${
                  mode === "pocket-engineer"
                    ? "bg-primary-container/20 border-primary text-primary font-bold shadow-sm"
                    : "bg-surface-container-high border-[#272a3b] text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span>Pocket Engineer</span>
                  {mode === "pocket-engineer" && <span className="text-[10px] text-primary">● ACTIVE</span>}
                </div>
                <div className="text-[10px] text-outline mt-0.5">55–60s · 10 shots · 3D cutaway</div>
              </button>

              {(showLegacy || mode !== "pocket-engineer") && (
              <>
              <button
                type="button"
                onClick={() => handleModeChange("standard")}
                className={`py-2 px-3 rounded border font-mono text-label-xs text-left transition-all ${
                  mode === "standard"
                    ? "bg-primary-container/20 border-primary text-primary font-bold shadow-sm"
                    : "bg-surface-container-high border-[#272a3b] text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span>Standard Reel</span>
                  {mode === "standard" && <span className="text-[10px] text-primary">● ACTIVE</span>}
                </div>
                <div className="text-[10px] text-outline mt-0.5">20–35s · 4–8 beats · Morphing cuts</div>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange("build-up")}
                className={`py-2 px-3 rounded border font-mono text-label-xs text-left transition-all ${
                  mode === "build-up"
                    ? "bg-primary-container/20 border-primary text-primary font-bold shadow-sm"
                    : "bg-surface-container-high border-[#272a3b] text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span>Build-Up Explainer</span>
                  {mode === "build-up" && <span className="text-[10px] text-primary">● ACTIVE</span>}
                </div>
                <div className="text-[10px] text-outline mt-0.5">60–85s · 9–13 beats · Locked 3D cutaway</div>
              </button>
              </>
              )}
            </div>
            <button type="button" onClick={() => setShowLegacy((v) => !v)} className="text-[10px] font-mono text-outline hover:text-on-surface underline" data-testid="legacy-toggle">
              {showLegacy || mode !== "pocket-engineer" ? "Hide legacy modes" : "Legacy modes (Standard, Build-Up)"}
            </button>
          </div>

          {mode === "build-up" && (
            <div className="space-y-1.5 p-2.5 bg-surface-container/60 border border-[#272a3b] rounded">
              <div className="flex items-center justify-between">
                <label className="font-mono text-label-xs text-on-surface-variant flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[14px] text-primary">view_in_ar</span>
                  BUILD-UP 3D RENDERER
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRenderer("image")}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                      renderer === "image"
                        ? "bg-primary-container/30 border-primary text-primary font-bold"
                        : "border-[#272a3b] text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    Gemini Image (~₱25)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenderer("blender")}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                      renderer === "blender"
                        ? "bg-primary-container/30 border-primary text-primary font-bold shadow-sm"
                        : "border-[#272a3b] text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    Blender 3D (30fps · ~₱0)
                  </button>
                </div>
              </div>
              <div className="text-[10px] text-outline font-mono">
                {renderer === "blender"
                  ? "Headless EEVEE 30fps animation · Real 3D camera · Connected pipes · Zero AI morphing"
                  : "Gemini 2.5 Flash image chain · Subtractive reveals · Eve 2.5D compositor"}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="font-mono text-label-sm text-on-surface-variant">
              TOPIC OR SEED IDEA (Leave blank for Producer research)
            </label>
            <RecessedInput
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={mode === "build-up" ? "e.g. How a storm drain system works" : "e.g. Tiny aquaponics greenhouse system"}
              icon="lightbulb"
            />
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-label-sm text-on-surface-variant flex items-center justify-between">
              <span>TARGET LENGTH: <strong className="text-primary">{seconds}s</strong></span>
              <span className="text-[11px] text-outline">
                {mode === "build-up"
                  ? seconds < 45
                    ? `~${Math.round(seconds / 6)} parts/beats (Fast Test Mode)`
                    : `~${Math.round(seconds / 7)} parts/beats (Production 60-85s)`
                  : `~${Math.round(seconds / 5)} keyframe beats`}
              </span>
            </label>
            <input
              type="range"
              min={minSec}
              max={maxSec}
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
              className="w-full accent-primary bg-surface-container-highest h-2 rounded cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-label-sm text-on-surface-variant">TARGET PLATFORMS</label>
            <div className="flex items-center gap-2">
              {(["tiktok", "instagram", "youtube", "facebook"] as const).map((p) => {
                const checked = platforms.includes(p);
                return (
                  <button
                    type="button"
                    key={p}
                    onClick={() => togglePlatform(p)}
                    className={`flex-1 py-1.5 px-2 rounded border font-mono text-label-sm capitalize transition-all ${
                      checked
                        ? "bg-primary-container/20 border-primary text-primary font-bold"
                        : "bg-surface-container-high border-[#272a3b] text-on-surface-variant"
                    }`}
                  >
                    {p === "youtube" ? "Shorts" : p}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pre-Flight Estimate Breakdown Card */}
          <div className="p-3 bg-surface-container border border-[#272a3b] rounded space-y-2.5">
            <div className="flex items-center justify-between text-label-xs">
              <span className="font-bold text-outline uppercase flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[15px] text-primary">analytics</span>
                PRE-FLIGHT STAGE BREAKDOWN
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setUseDraftTier(false)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                    !useDraftTier
                      ? "bg-primary-container/30 border-primary text-primary font-bold"
                      : "border-[#272a3b] text-on-surface-variant"
                  }`}
                >
                  Standard (Vidu)
                </button>
                <button
                  type="button"
                  onClick={() => setUseDraftTier(true)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-all ${
                    useDraftTier
                      ? "bg-secondary/30 border-secondary text-secondary font-bold"
                      : "border-[#272a3b] text-on-surface-variant"
                  }`}
                >
                  Draft Tier
                </button>
              </div>
            </div>

            {loadingEstimate ? (
              <div className="text-center py-3 text-label-sm text-outline font-mono animate-pulse">
                Calculating pre-flight pricing...
              </div>
            ) : bd ? (
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="grid grid-cols-12 text-outline text-[10px] pb-1 border-b border-[#272a3b]">
                  <span className="col-span-3">STAGE</span>
                  <span className="col-span-5">PROVIDER & MODEL</span>
                  <span className="col-span-2 text-right">USD</span>
                  <span className="col-span-2 text-right">PHP</span>
                </div>
                <div className="grid grid-cols-12 py-0.5 text-on-surface">
                  <span className="col-span-3 text-on-surface-variant">Script & Plan</span>
                  <span className="col-span-5 truncate text-outline">{bd.text.provider} ({bd.text.model})</span>
                  <span className="col-span-2 text-right">${bd.text.estUsd.toFixed(4)}</span>
                  <span className="col-span-2 text-right text-primary font-bold">₱{bd.text.estPhp.toFixed(2)}</span>
                </div>
                <div className="grid grid-cols-12 py-0.5 text-on-surface">
                  <span className="col-span-3 text-on-surface-variant">Keyframes ({bd.images.units})</span>
                  <span className="col-span-5 truncate text-outline">{bd.images.provider} ({bd.images.model})</span>
                  <span className="col-span-2 text-right">${bd.images.estUsd.toFixed(4)}</span>
                  <span className="col-span-2 text-right text-primary font-bold">₱{bd.images.estPhp.toFixed(2)}</span>
                </div>
                <div className="grid grid-cols-12 py-0.5 text-on-surface">
                  <span className="col-span-3 text-on-surface-variant">Voiceover</span>
                  <span className="col-span-5 truncate text-outline">{bd.voice.provider} ({bd.voice.model})</span>
                  <span className="col-span-2 text-right">${bd.voice.estUsd.toFixed(4)}</span>
                  <span className="col-span-2 text-right text-primary font-bold">₱{bd.voice.estPhp.toFixed(2)}</span>
                </div>
                <div className="grid grid-cols-12 py-0.5 text-on-surface">
                  <span className="col-span-3 text-on-surface-variant">Video ({Math.max(1, bd.images.units - 1)} shots)</span>
                  <span className="col-span-5 truncate text-outline">{bd.video.provider} ({bd.video.model})</span>
                  <span className="col-span-2 text-right">${bd.video.estUsd.toFixed(4)}</span>
                  <span className="col-span-2 text-right text-primary font-bold">₱{bd.video.estPhp.toFixed(2)}</span>
                </div>
                <div className="grid grid-cols-12 py-0.5 text-on-surface">
                  <span className="col-span-3 text-on-surface-variant">Social Posts</span>
                  <span className="col-span-5 truncate text-outline">{bd.social.provider} ({bd.social.model})</span>
                  <span className="col-span-2 text-right">${bd.social.estUsd.toFixed(4)}</span>
                  <span className="col-span-2 text-right text-primary font-bold">₱{bd.social.estPhp.toFixed(2)}</span>
                </div>

                <div className="pt-2 border-t border-[#272a3b] flex items-center justify-between text-label-sm">
                  <span className="font-bold text-on-surface">ESTIMATED REEL TOTAL:</span>
                  <div className="text-right">
                    <span className="font-bold text-headline-sm text-primary">₱{est.totalEstPhp.toFixed(2)}</span>
                    <span className="text-[10px] text-on-surface-variant ml-1.5">(${est.totalEstUsd.toFixed(3)} USD)</span>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Threshold Warning Banners */}
            {preflight?.isHardStopAt100 && (
              <div className="p-2.5 bg-error-container/25 border border-error rounded text-[11px] text-error font-mono space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">block</span>
                  BUDGET HARD-STOP: Reel estimate exceeds monthly cap!
                </div>
                <div className="text-on-surface text-[10px]">
                  Projected month total would be ₱{preflight.projectedMonthSpendPhp.toLocaleString()} (Cap: ₱{preflight.budgetCapPhp.toLocaleString()}).
                  Switch to <button type="button" onClick={() => setUseDraftTier(true)} className="underline font-bold text-secondary">Draft Tier</button> or raise cap in Settings.
                </div>
              </div>
            )}

            {!preflight?.isHardStopAt100 && preflight?.isWarningAt80 && (
              <div className="p-2.5 bg-tertiary-container/25 border border-tertiary rounded text-[11px] text-tertiary font-mono space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">warning</span>
                  BUDGET WARNING: Spending will reach {Math.round(preflight.projectedRatio * 100)}% of cap
                </div>
                <div className="text-on-surface text-[10px]">
                  Projected month spend: ₱{preflight.projectedMonthSpendPhp.toFixed(2)} / ₱{preflight.budgetCapPhp.toLocaleString()}.
                  Consider using Draft Tier for offline testing.
                </div>
              </div>
            )}

            {!preflight?.isHardStopAt100 && preflight?.isPerReelSoftCapExceeded && (
              <div className="p-2 bg-secondary/15 border border-secondary rounded text-[10px] text-secondary font-mono">
                ℹ️ Note: Reel estimate (₱{est?.totalEstPhp.toFixed(2)}) exceeds soft cap (₱{preflight.perReelSoftCapPhp}). It will flag for approval during run if unapproved.
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#272a3b]">
            {mode === "pocket-engineer" && onNewWeek && (
              <MechanicalButton type="button" variant="secondary" size="md" icon="calendar_month" onClick={onNewWeek}>
                NEW WEEK (7)
              </MechanicalButton>
            )}
            <MechanicalButton type="button" variant="ghost" size="md" onClick={onClose}>
              CANCEL
            </MechanicalButton>
            <MechanicalButton
              type="submit"
              variant="primary"
              size="md"
              icon="play_arrow"
              disabled={Boolean(preflight?.isHardStopAt100 && !useDraftTier)}
            >
              {useDraftTier ? "CREATE DRAFT REEL (₱0 VIDEO)" : "CREATE REEL"}
            </MechanicalButton>
          </div>
        </form>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { SegmentedBar } from "@/components/ui/SegmentedBar";

export interface HeaderProps {
  budgetMtdPhp: number;
  budgetCapPhp: number;
  todaySpendPhp?: number;
  forecastMonthEndPhp?: number;
  inFlightCount: number;
  queuedCount?: number;
  isPaused: boolean;
  onTogglePause: () => void;
  activeStage?: string;
  /** Pocket Engineer: "Ep N · machine" of the job on screen */
  episodeLabel?: string;
  isMockMode?: boolean;
  onResetDemo?: () => void;
  isResetting?: boolean;
  onOpenShortcuts?: () => void;
  /** the queue count, active stage, reset and pause belong to the Reel Office; false while it is hidden */
  showReelControls?: boolean;
}

export function Header({
  budgetMtdPhp,
  budgetCapPhp,
  todaySpendPhp = 0,
  forecastMonthEndPhp = 0,
  inFlightCount,
  queuedCount = 0,
  isPaused,
  onTogglePause,
  activeStage,
  episodeLabel,
  isMockMode = false,
  onResetDemo,
  showReelControls = true,
  isResetting = false,
  onOpenShortcuts,
}: HeaderProps) {
  const [timeStr, setTimeStr] = useState<string>("");

  useEffect(() => {
    function update() {
      const now = new Date();
      setTimeStr(
        now.toLocaleDateString("en-US", { weekday: "short" }) +
          " " +
          now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }),
      );
    }
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  const ratio = budgetMtdPhp / (budgetCapPhp || 1);
  const isAmber = ratio >= 0.6 && ratio <= 0.8;
  const isRed = ratio > 0.8;

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-[#0b0d19] text-on-surface border-b border-[#272a3b] shadow-[0_4px_12px_rgba(0,0,0,0.5)]">
      <div className="h-14 w-full px-4 flex items-center justify-between gap-4">
        {/* Logo and App Title */}
        <div className="flex items-center gap-3 min-w-0">
          <a href="/studio" className="shrink-0 flex items-center gap-1 px-2 py-1 rounded border border-primary/50 bg-surface-container-high text-primary hover:bg-surface-bright font-mono text-label-sm font-bold uppercase" title="Back to Pocket Engineer Studio" data-testid="back-to-studio">
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Studio
          </a>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="material-symbols-outlined text-primary-container text-[22px]">
              videogame_asset
            </span>
            <span className="font-headline font-bold text-headline-sm tracking-wider uppercase text-primary-container truncate">
              Film Console
            </span>
            <span className="hidden xl:inline font-mono text-label-sm text-outline">
              // AI FACELESS REEL STUDIO
            </span>
          </div>

          {/* Local Day & Time */}
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 bg-surface-container-low border border-[#272a3b] rounded">
            <span className="material-symbols-outlined text-secondary text-[14px]">schedule</span>
            <span className="font-mono text-label-sm text-secondary font-bold">
              {timeStr || "LOCAL TIME"}
            </span>
          </div>

          {/* Queue Count */}
          {showReelControls && <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-surface-container-low border border-[#272a3b] rounded">
            <span className="font-mono text-label-sm text-tertiary">
              Queue: {inFlightCount} in flight{queuedCount > 0 ? `, ${queuedCount} queued` : ""}
            </span>
          </div>}

          {/* Active Stage Indicator */}
          {showReelControls && activeStage && (
            <div className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1 bg-surface-container-high border border-primary/30 rounded">
              <span className="w-1.5 h-1.5 rounded-full bg-primary animate-diode" />
              <span className="font-mono text-label-sm text-primary font-bold uppercase">
                {episodeLabel ? `${episodeLabel} · ` : ""}Active: {activeStage}
              </span>
            </div>
          )}
        </div>

        {/* Right HUD: Budget Meter and Controls */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Budget Meter with Tooltip */}
          <div
            title={`Today's Spend: ₱${todaySpendPhp.toLocaleString()} | Month-End Forecast: ₱${forecastMonthEndPhp.toLocaleString()} (Manila reset: 00:00 1st)`}
            className={`group relative flex items-center gap-2 px-3 py-1 bg-surface-container-low rounded border transition-colors cursor-pointer ${
              isRed
                ? "border-error shadow-[0_0_8px_rgba(255,180,171,0.25)]"
                : isAmber
                  ? "border-primary shadow-[0_0_8px_rgba(245,158,11,0.25)]"
                  : "border-secondary/50 shadow-[0_0_8px_rgba(78,222,163,0.15)]"
            }`}
          >
            <div className="flex flex-col text-right">
              <div className="flex items-center gap-1 justify-end">
                <span className="font-mono text-label-xs text-on-surface-variant">est.</span>
                <span
                  className={`font-mono text-headline-sm font-bold ${
                    isRed ? "text-error" : isAmber ? "text-primary" : "text-secondary"
                  }`}
                >
                  ₱{budgetMtdPhp.toLocaleString()}
                </span>
                <span className="font-mono text-label-sm text-on-surface-variant">
                  / ₱{budgetCapPhp.toLocaleString()}
                </span>
              </div>
              <SegmentedBar
                value={budgetMtdPhp}
                max={budgetCapPhp}
                segments={8}
                className="justify-end scale-90 -mr-1"
              />
            </div>

            {/* Hover Tooltip */}
            <div className="absolute right-0 top-full mt-2 hidden group-hover:flex flex-col gap-1 w-64 p-2.5 bg-[#121526] border border-[#3b4058] rounded shadow-xl z-50 text-left pointer-events-none">
              <div className="flex items-center justify-between text-label-xs font-mono border-b border-[#272a3b] pb-1">
                <span className="text-on-surface-variant">MONTHLY BUDGET</span>
                <span className={`font-bold ${isRed ? "text-error" : isAmber ? "text-primary" : "text-secondary"}`}>
                  {Math.round(ratio * 100)}% SPENT
                </span>
              </div>
              <div className="flex justify-between items-center text-label-xs font-mono pt-0.5">
                <span className="text-on-surface-variant">Today's Spend:</span>
                <span className="text-on-surface font-bold">₱{todaySpendPhp.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-center text-label-xs font-mono">
                <span className="text-on-surface-variant">Month-End Forecast:</span>
                <span className={`font-bold ${forecastMonthEndPhp > budgetCapPhp ? "text-error" : "text-secondary"}`}>
                  ₱{forecastMonthEndPhp.toLocaleString()}
                </span>
              </div>
              <div className="text-[10px] text-outline pt-1 font-mono">
                * Resets 00:00 1st of month (Asia/Manila)
              </div>
            </div>
          </div>

          {/* Shortcuts Help Button */}
          {onOpenShortcuts && (
            <button
              type="button"
              aria-label="Keyboard Shortcuts (?)"
              onClick={onOpenShortcuts}
              title="Keyboard Shortcuts (?)"
              className="w-7 h-7 font-mono text-label-sm font-bold rounded border border-[#272a3b] bg-surface-container-high text-on-surface-variant hover:text-primary hover:border-primary/50 flex items-center justify-center select-none transition-all active:translate-y-[1px]"
            >
              ?
            </button>
          )}

          {/* Reset Demo Button (MOCK_MODE only) */}
          {showReelControls && isMockMode && onResetDemo && (
            <button
              type="button"
              onClick={onResetDemo}
              disabled={isResetting}
              title="Clear all mock jobs and reset the office floor"
              className="px-2.5 py-1 font-mono text-label-sm rounded border border-[#272a3b] bg-surface-container-high text-on-surface-variant hover:text-primary hover:border-primary/50 flex items-center gap-1 select-none transition-all active:translate-y-[1px] disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[15px]">restart_alt</span>
              <span className="font-bold">{isResetting ? "RESETTING..." : "RESET DEMO"}</span>
            </button>
          )}

          {/* Pause / Resume Pipeline Toggle */}
          {showReelControls && <button
            type="button"
            onClick={onTogglePause}
            className={`px-3 py-1 font-mono text-label-sm rounded border flex items-center gap-1.5 select-none transition-all active:translate-y-[1px] ${
              isPaused
                ? "bg-error-container text-on-error-container border-error shadow-[0_0_8px_rgba(255,180,171,0.3)]"
                : "bg-surface-container-high text-on-surface border-[#272a3b] hover:bg-surface-bright"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">
              {isPaused ? "play_arrow" : "pause"}
            </span>
            <span className="font-bold">{isPaused ? "RESUME" : "PAUSE"}</span>
          </button>}
        </div>
      </div>
    </header>
  );
}

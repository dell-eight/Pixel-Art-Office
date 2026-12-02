"use client";

import React from "react";
import { SegmentedBar } from "@/components/ui/SegmentedBar";
import { SHOW_REEL_OFFICE, WORLDS, type WorldId } from "@/shared/peStudio";

export type TabId = "pe-studio" | "office-floor" | "pipeline-kanban" | "templates" | "content-calendar" | "staff-roster" | "budget-costs" | "settings";

export interface SidebarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  budgetMtdPhp: number;
  budgetCapPhp: number;
  isMockMode?: boolean;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  budgetMtdPhp,
  budgetCapPhp,
  isMockMode = true,
}: SidebarProps) {
  const world: WorldId = !SHOW_REEL_OFFICE || activeTab === "pe-studio" ? "pe-studio" : "reel-office";
  const selectWorld = (w: WorldId) => {
    if (w === world) return;
    onSelectTab(w === "pe-studio" ? "pe-studio" : "office-floor");
  };
  const tabs: { id: TabId; label: string; icon: string }[] = world === "pe-studio" ? [
    { id: "pe-studio", label: "Studio Floor", icon: "movie_filter" },
    { id: "budget-costs", label: "Budget & Costs", icon: "payments" },
    { id: "settings", label: "Settings", icon: "settings" },
  ] : [
    { id: "office-floor", label: "Office Floor", icon: "apartment" },
    { id: "pipeline-kanban", label: "Pipeline Kanban", icon: "view_kanban" },
    { id: "templates", label: "Hero Templates", icon: "view_in_ar" },
    { id: "content-calendar", label: "Content Calendar", icon: "calendar_month" },
    { id: "staff-roster", label: "Staff Roster", icon: "groups" },
    { id: "budget-costs", label: "Budget & Costs", icon: "payments" },
    { id: "settings", label: "Settings", icon: "settings" },
  ];

  return (
    <aside className="fixed left-0 top-14 bottom-12 w-60 bg-[#0b0d19] z-40 flex flex-col py-3 border-r border-[#272a3b]">
      {/* World switcher: only while more than one world is shown */}
      {WORLDS.length > 1 && <div className="px-2 mb-3" role="group" aria-label="World">
        <div className="grid grid-cols-2 gap-1 p-1 bg-surface-container-low border border-[#272a3b] rounded">
          {WORLDS.map((w) => (
            <button
              key={w.id}
              onClick={() => selectWorld(w.id)}
              aria-pressed={world === w.id}
              data-testid={`world-${w.id}`}
              className={`flex items-center justify-center gap-1 px-1 py-1.5 rounded font-mono text-label-xs uppercase ${
                world === w.id ? "bg-surface-container text-primary font-bold" : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">{w.icon}</span>
              {w.label}
            </button>
          ))}
        </div>
      </div>}

      {/* Channels Label */}
      <div className="px-4 mb-2">
        <span className="font-mono text-label-sm text-outline uppercase tracking-wider">
          STUDIO CHANNELS
        </span>
      </div>

      {/* Nav Items */}
      <nav className="flex-1 px-2 space-y-1 overflow-y-auto min-h-0">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-left transition-all border ${
                isActive
                  ? "bg-surface-container text-primary font-bold border-[#272a3b] shadow-[inset_2px_0_0_0_#f59e0b]"
                  : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface border-transparent"
              }`}
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  isActive ? "text-primary" : "text-outline"
                }`}
              >
                {tab.icon}
              </span>
              <span className="font-headline text-headline-sm">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Mini Meter and Mode Badge */}
      <div className="px-3 pt-3 border-t border-[#272a3b] space-y-2">
        <div className="flex items-center justify-between text-label-sm font-mono">
          <span className="text-on-surface-variant">CAP USAGE (est.)</span>
          <span className="text-primary font-bold">
            {Math.round((budgetMtdPhp / (budgetCapPhp || 1)) * 100)}%
          </span>
        </div>
        <SegmentedBar value={budgetMtdPhp} max={budgetCapPhp} segments={8} className="w-full" />
        <div className="flex items-center justify-between pt-1 gap-2">
          <span className="font-mono text-label-xs text-outline">MODE:</span>
          <span
            className={`font-mono text-label-xs px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${
              isMockMode
                ? "bg-surface-container border-secondary/40 text-secondary"
                : "bg-primary-container/20 border-primary/50 text-primary"
            }`}
          >
            {isMockMode ? "MOCK MODE" : "LIVE PROVIDERS"}
          </span>
        </div>
      </div>
    </aside>
  );
}

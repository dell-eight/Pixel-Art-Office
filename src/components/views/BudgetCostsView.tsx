"use client";

import React, { useMemo, useState } from "react";
import { SegmentedBar } from "@/components/ui/SegmentedBar";
import { SteppedCard } from "@/components/ui/SteppedCard";
import { PeSubscriptionsBand } from "@/components/views/PeSubscriptionsBand";

export interface CostEvent {
  id: string;
  jobId?: string;
  stageRunId?: string;
  provider: string;
  model: string;
  units: number;
  estUsd: number;
  actualUsd?: number;
  status?: string;
  createdAt: string;
  job?: {
    id: string;
    title: string;
    state: string;
  };
}

export interface SpendByStageItem {
  estUsd: number;
  actualUsd: number;
  estPhp: number;
  actualPhp: number;
}

export interface ProviderReconciliationItem {
  provider: string;
  model: string;
  units: number;
  estUsd: number;
  actualUsd: number;
  estPhp: number;
  actualPhp: number;
  driftUsd: number;
  driftPercent: number;
  count: number;
}

export interface DailySpendItem {
  date: string;
  php: number;
  usd: number;
  calls: number;
}

export interface ReelCostItem {
  jobId: string;
  title: string;
  state: string;
  createdAt: string;
  totalUsd: number;
  totalPhp: number;
  stageCount: number;
}

export interface BudgetForecastData {
  dailyAvgPhp: number;
  forecastMonthEndPhp: number;
  daysPassed: number;
  daysRemaining: number;
  projectedRatio: number;
  willExceedCap: boolean;
}

export interface BudgetCostsViewProps {
  budgetCapPhp: number;
  fxUsdPhp: number;
  mtdPhp: number;
  mtdUsd: number;
  todaySpendPhp?: number;
  forecast?: BudgetForecastData;
  costEvents: CostEvent[];
  reelsFinishedMonth: number;
  spendByStage?: Record<string, SpendByStageItem>;
  spendByProvider?: ProviderReconciliationItem[];
  dailySpend?: DailySpendItem[];
  reels?: ReelCostItem[];
  onSelectJob?: (jobId: string) => void;
}

export function BudgetCostsView({
  budgetCapPhp,
  fxUsdPhp,
  mtdPhp,
  mtdUsd,
  todaySpendPhp = 0,
  forecast,
  costEvents,
  reelsFinishedMonth,
  spendByStage = {},
  spendByProvider = [],
  dailySpend = [],
  reels = [],
  onSelectJob,
}: BudgetCostsViewProps) {
  const [providerFilter, setProviderFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [searchJob, setSearchJob] = useState("");
  const [sortField, setSortField] = useState<"date" | "cost" | "job">("date");
  const [sortAsc, setSortAsc] = useState(false);

  const ratio = mtdPhp / (budgetCapPhp || 1);
  const isWarn = ratio >= 0.8 && ratio < 1.0;
  const isStop = ratio >= 1.0;
  const budgetLeftPhp = Math.max(budgetCapPhp - mtdPhp, 0);
  const avgCostPerReelPhp = reelsFinishedMonth > 0 ? Math.round(mtdPhp / reelsFinishedMonth) : 0;

  // Filtered ledger rows
  const filteredEvents = useMemo(() => {
    return costEvents.filter((e) => {
      if (providerFilter !== "all" && e.provider !== providerFilter) return false;
      if (searchJob && !e.jobId?.toLowerCase().includes(searchJob.toLowerCase()) && !e.job?.title?.toLowerCase().includes(searchJob.toLowerCase())) {
        return false;
      }
      if (stageFilter !== "all") {
        const p = e.provider.toLowerCase();
        const m = e.model.toLowerCase();
        let s = "script";
        if (m.includes("image") || p.includes("image")) s = "keyframes";
        else if (p.includes("elevenlabs") || m.includes("tts")) s = "voice";
        else if (p.includes("vidu") || p.includes("veo") || p.includes("ken-burns") || m.includes("video")) s = "video";
        else if (m.includes("social")) s = "social";
        if (s !== stageFilter) return false;
      }
      return true;
    }).sort((a, b) => {
      if (sortField === "cost") {
        const valA = Number(a.actualUsd ?? a.estUsd);
        const valB = Number(b.actualUsd ?? b.estUsd);
        return sortAsc ? valA - valB : valB - valA;
      }
      if (sortField === "job") {
        const valA = a.job?.title || a.jobId || "";
        const valB = b.job?.title || b.jobId || "";
        return sortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();
      return sortAsc ? timeA - timeB : timeB - timeA;
    });
  }, [costEvents, providerFilter, searchJob, stageFilter, sortField, sortAsc]);

  const exportCsv = () => {
    const headers = [
      "id",
      "date",
      "jobId",
      "jobTitle",
      "provider",
      "model",
      "units",
      "estUsd",
      "actualUsd",
      "estPhp",
      "actualPhp",
      "status",
    ].join(",");

    const rows = filteredEvents.map((c) => {
      const estUsd = Number(c.estUsd);
      const actualUsd = Number(c.actualUsd ?? c.estUsd);
      const isCache = c.actualUsd === 0 || c.model.includes("cache");
      return [
        `"${c.id}"`,
        `"${c.createdAt}"`,
        `"${c.jobId || ""}"`,
        `"${(c.job?.title || "").replace(/"/g, '""')}"`,
        `"${c.provider}"`,
        `"${c.model}"`,
        c.units,
        estUsd.toFixed(4),
        actualUsd.toFixed(4),
        (estUsd * fxUsdPhp).toFixed(2),
        isCache ? "0.00" : (actualUsd * fxUsdPhp).toFixed(2),
        `"${isCache ? "CACHE" : c.status || "committed"}"`,
      ].join(",");
    });

    const blob = new Blob([[headers, ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pixel-office-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const maxDailyPhp = Math.max(1, ...dailySpend.map((d) => d.php));

  return (
    <div
      data-testid="budget-costs-view"
      className="flex flex-col gap-4 w-full pr-1 pb-16"
    >
      {/* Pocket Engineer: fixed monthly subscriptions, apart from per-episode spend */}
      <PeSubscriptionsBand />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {/* KPI 1: Month Spend */}
        <SteppedCard title="Month Spend (Manila MTD)" headerClassName="text-label-xs">
          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono text-headline-lg font-bold ${
                isStop ? "text-error" : isWarn ? "text-primary" : "text-secondary"
              }`}
            >
              ₱{Math.round(mtdPhp).toLocaleString()}
            </span>
            <span className="font-mono text-label-xs text-outline">
              (${mtdUsd.toFixed(2)} USD)
            </span>
          </div>
          <div className="flex items-center justify-between text-label-xs font-mono mt-2">
            <span className="text-on-surface-variant">CAP: ₱{budgetCapPhp.toLocaleString()}</span>
            <span className={isStop ? "text-error font-bold" : isWarn ? "text-primary" : "text-secondary"}>
              {Math.round(ratio * 100)}%
            </span>
          </div>
          <SegmentedBar value={mtdPhp} max={budgetCapPhp} segments={10} className="w-full mt-1.5" />
          <div className="text-[10px] text-outline font-mono mt-1">
            Resets 00:00 1st of month (Asia/Manila)
          </div>
        </SteppedCard>

        {/* KPI 2: Month-End Forecast */}
        <SteppedCard title="Month-End Forecast" headerClassName="text-label-xs">
          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono text-headline-lg font-bold ${
                forecast?.willExceedCap ? "text-error" : "text-primary"
              }`}
            >
              ₱{(forecast?.forecastMonthEndPhp || mtdPhp).toLocaleString()}
            </span>
            {forecast?.willExceedCap && (
              <span className="text-[10px] text-error font-mono font-bold uppercase">
                EXCEEDS CAP
              </span>
            )}
          </div>
          <div className="font-mono text-label-xs text-on-surface-variant mt-2">
            Daily average: <span className="text-on-surface font-bold">₱{Math.round(forecast?.dailyAvgPhp || 0).toLocaleString()}/day</span>
          </div>
          <div className="text-[10px] text-outline font-mono mt-1">
            {forecast?.daysRemaining || 0} days remaining in month
          </div>
        </SteppedCard>

        {/* KPI 3: Budget Left */}
        <SteppedCard title="Budget Left" headerClassName="text-label-xs">
          <div className="font-mono text-headline-lg font-bold text-secondary">
            ₱{Math.round(budgetLeftPhp).toLocaleString()}
          </div>
          <div className="flex items-center gap-1.5 mt-2">
            {isStop ? (
              <span className="px-2 py-0.5 rounded bg-error-container text-on-error-container font-mono text-label-xs font-bold animate-pulse">
                HARD STOP ACTIVE (100%)
              </span>
            ) : isWarn ? (
              <span className="px-2 py-0.5 rounded bg-primary-container text-[#0b0d19] font-mono text-label-xs font-bold">
                WARN: ≥80% (DRAFT TIER)
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-surface-container font-mono text-label-xs text-secondary font-bold">
                PACE ON TRACK (&lt;60%)
              </span>
            )}
          </div>
          <div className="text-[10px] text-outline font-mono mt-1">
            Today's spend: ₱{Math.round(todaySpendPhp).toLocaleString()}
          </div>
        </SteppedCard>

        {/* KPI 4: Reels Finished */}
        <SteppedCard title="Finished Reels" headerClassName="text-label-xs">
          <div className="font-mono text-headline-lg font-bold text-on-surface">
            {reelsFinishedMonth}
          </div>
          <div className="font-mono text-label-xs text-on-surface-variant mt-2">
            Avg cost: <span className="text-primary font-bold">₱{avgCostPerReelPhp.toLocaleString()}</span> / finished reel
          </div>
          <div className="text-[10px] text-outline font-mono mt-1">
            Total job count: {reels.length}
          </div>
        </SteppedCard>
      </div>

      {/* Daily Spend Bar Chart */}
      <SteppedCard
        title="Daily Spend Trend (Asia/Manila Month)"
        subtitle="Bar chart of daily spend in Philippine Pesos (₱)"
      >
        <div className="h-32 flex items-end gap-1 px-2 pt-4 pb-2 bg-surface-container-lowest border border-[#272a3b] rounded">
          {dailySpend.length > 0 ? (
            dailySpend.map((d) => {
              const heightPct = Math.max(6, Math.round((d.php / maxDailyPhp) * 100));
              const dayNum = d.date.split("-")[2];
              return (
                <div
                  key={d.date}
                  className="flex-1 flex flex-col items-center gap-1 group relative h-full justify-end"
                >
                  {/* Tooltip */}
                  <div className="absolute bottom-full mb-1 hidden group-hover:flex flex-col items-center z-30 pointer-events-none">
                    <div className="bg-[#121526] border border-[#3b4058] rounded px-2 py-1 text-[10px] font-mono text-on-surface shadow-lg whitespace-nowrap">
                      <div className="font-bold text-primary">{d.date}</div>
                      <div>₱{d.php.toLocaleString()} ({d.calls} calls)</div>
                    </div>
                  </div>
                  {/* Bar */}
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full rounded-t-[2px] transition-all ${
                      d.php > 0
                        ? "bg-primary hover:bg-primary-container shadow-[0_0_4px_rgba(245,158,11,0.4)]"
                        : "bg-[#202436]"
                    }`}
                  />
                  {/* Day Label */}
                  <span className="text-[9px] font-mono text-outline select-none">
                    {parseInt(dayNum, 10) % 3 === 1 ? dayNum : ""}
                  </span>
                </div>
              );
            })
          ) : (
            <div className="w-full flex items-center justify-center text-outline font-mono text-label-sm">
              No daily spend data recorded this month.
            </div>
          )}
        </div>
      </SteppedCard>

      {/* Stage & Provider Breakdown Grids */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Spend by Stage */}
        <SteppedCard
          title="Spend by Production Stage"
          subtitle="Script &rarr; Keyframes &rarr; Voice &rarr; Video &rarr; Social"
        >
          <div className="flex flex-col gap-2 font-mono text-label-sm">
            {Object.entries(spendByStage).map(([stageName, s]) => {
              const stagePct = mtdPhp > 0 ? Math.round((s.actualPhp / mtdPhp) * 100) : 0;
              return (
                <div key={stageName} className="p-2 bg-surface-container-low border border-[#272a3b] rounded">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-on-surface font-bold uppercase">{stageName}</span>
                    <span className="text-primary font-bold">
                      ₱{Math.round(s.actualPhp).toLocaleString()}{" "}
                      <span className="text-outline text-label-xs font-normal">({stagePct}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-surface-container-high rounded overflow-hidden">
                    <div
                      style={{ width: `${Math.min(100, stagePct)}%` }}
                      className="h-full bg-secondary rounded"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </SteppedCard>

        {/* Spend by Provider & Reconciliation Drift */}
        <SteppedCard
          title="Provider Reconciliation & Drift"
          subtitle="Estimate vs Actual usage comparison per provider model"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-label-xs">
              <thead>
                <tr className="border-b border-[#272a3b] text-outline uppercase">
                  <th className="p-1.5">Provider</th>
                  <th className="p-1.5">Est. (USD)</th>
                  <th className="p-1.5">Act. (USD)</th>
                  <th className="p-1.5">Act. (PHP)</th>
                  <th className="p-1.5">Drift</th>
                </tr>
              </thead>
              <tbody>
                {spendByProvider.length > 0 ? (
                  spendByProvider.map((p) => (
                    <tr key={`${p.provider}-${p.model}`} className="border-b border-[#272a3b]/40 hover:bg-surface-container">
                      <td className="p-1.5">
                        <div className="font-bold text-on-surface">{p.provider}</div>
                        <div className="text-[10px] text-outline truncate max-w-[130px]">{p.model}</div>
                      </td>
                      <td className="p-1.5 text-outline">${p.estUsd.toFixed(3)}</td>
                      <td className="p-1.5 text-on-surface">${p.actualUsd.toFixed(3)}</td>
                      <td className="p-1.5 font-bold text-primary">₱{Math.round(p.actualPhp)}</td>
                      <td className="p-1.5">
                        <span
                          className={`font-bold ${
                            p.driftUsd > 0.001
                              ? "text-error"
                              : p.driftUsd < -0.001
                                ? "text-secondary"
                                : "text-outline"
                          }`}
                        >
                          {p.driftPercent > 0 ? `+${p.driftPercent.toFixed(1)}%` : `${p.driftPercent.toFixed(1)}%`}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="p-3 text-center text-outline">
                      No provider ledger entries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </SteppedCard>
      </div>

      {/* Spend Per Reel Table */}
      <SteppedCard
        title="Spend per Reel"
        subtitle="Cumulative spend by job with direct links"
      >
        <div className="overflow-x-auto max-h-56">
          <table className="w-full text-left font-mono text-label-xs">
            <thead>
              <tr className="border-b border-[#272a3b] text-outline uppercase">
                <th className="p-2">Job Title</th>
                <th className="p-2">Status</th>
                <th className="p-2">Stages</th>
                <th className="p-2 text-right">Spend (USD)</th>
                <th className="p-2 text-right">Spend (PHP)</th>
              </tr>
            </thead>
            <tbody>
              {reels.length > 0 ? (
                reels.map((r) => (
                  <tr
                    key={r.jobId}
                    onClick={() => onSelectJob?.(r.jobId)}
                    className="border-b border-[#272a3b]/40 hover:bg-surface-container cursor-pointer transition-colors"
                  >
                    <td className="p-2 font-bold text-on-surface truncate max-w-[240px]">
                      {r.title}
                    </td>
                    <td className="p-2">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        r.state === "DONE"
                          ? "bg-secondary-container text-on-secondary-container"
                          : r.state === "PAUSED_BUDGET"
                            ? "bg-error-container text-on-error-container"
                            : "bg-surface-container-high text-on-surface-variant"
                      }`}>
                        {r.state}
                      </span>
                    </td>
                    <td className="p-2 text-outline">{r.stageCount} runs</td>
                    <td className="p-2 text-right text-outline">${r.totalUsd.toFixed(2)}</td>
                    <td className="p-2 text-right font-bold text-primary">₱{Math.round(r.totalPhp)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="p-3 text-center text-outline">
                    No reels recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SteppedCard>

      {/* Ledger Table with Filters & CSV Export */}
      <SteppedCard
        title="Ledger Table & Audit Trail"
        subtitle="Individual stage call expenditures with cache tracking"
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={exportCsv}
              className="px-2.5 py-1 bg-surface-container-high border border-[#272a3b] rounded font-mono text-label-xs text-on-surface hover:bg-surface-bright flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[14px]">download</span>
              EXPORT CSV
            </button>
          </div>
        }
      >
        {/* Filters */}
        <div className="flex flex-wrap gap-2 mb-3 pb-2 border-b border-[#272a3b] font-mono text-label-xs">
          <input
            type="text"
            placeholder="Search job..."
            value={searchJob}
            onChange={(e) => setSearchJob(e.target.value)}
            className="px-2 py-1 bg-surface-container-lowest border border-[#272a3b] rounded text-on-surface text-label-xs focus:border-primary outline-none"
          />

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="px-2 py-1 bg-surface-container-lowest border border-[#272a3b] rounded text-on-surface text-label-xs"
          >
            <option value="all">All Providers</option>
            <option value="gemini">Gemini</option>
            <option value="elevenlabs">ElevenLabs</option>
            <option value="vidu">Vidu</option>
            <option value="veo">Veo</option>
            <option value="ken-burns">Ken Burns (Free)</option>
            <option value="mock">Mock Fixtures</option>
          </select>

          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="px-2 py-1 bg-surface-container-lowest border border-[#272a3b] rounded text-on-surface text-label-xs"
          >
            <option value="all">All Stages</option>
            <option value="script">Script</option>
            <option value="keyframes">Keyframes</option>
            <option value="voice">Voice</option>
            <option value="video">Video</option>
            <option value="social">Social</option>
          </select>

          <div className="flex items-center gap-1 ml-auto text-outline">
            <span>Sort:</span>
            <button
              onClick={() => {
                if (sortField === "date") setSortAsc(!sortAsc);
                else { setSortField("date"); setSortAsc(false); }
              }}
              className={`px-1.5 py-0.5 rounded ${sortField === "date" ? "text-primary font-bold" : ""}`}
            >
              Date {sortField === "date" ? (sortAsc ? "↑" : "↓") : ""}
            </button>
            <button
              onClick={() => {
                if (sortField === "cost") setSortAsc(!sortAsc);
                else { setSortField("cost"); setSortAsc(false); }
              }}
              className={`px-1.5 py-0.5 rounded ${sortField === "cost" ? "text-primary font-bold" : ""}`}
            >
              Cost {sortField === "cost" ? (sortAsc ? "↑" : "↓") : ""}
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left font-mono text-label-xs">
            <thead>
              <tr className="border-b border-[#272a3b] text-outline uppercase">
                <th className="p-2">Timestamp</th>
                <th className="p-2">Job</th>
                <th className="p-2">Provider</th>
                <th className="p-2">Model</th>
                <th className="p-2">Units</th>
                <th className="p-2">Est. (USD)</th>
                <th className="p-2">Actual (USD)</th>
                <th className="p-2">Spend (PHP)</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length > 0 ? (
                filteredEvents.map((ev) => {
                  const estUsd = Number(ev.estUsd);
                  const actUsd = Number(ev.actualUsd ?? ev.estUsd);
                  const isCache = actUsd === 0 || ev.model.includes("cache") || ev.provider === "mock";
                  return (
                    <tr key={ev.id} className="border-b border-[#272a3b]/40 hover:bg-surface-container">
                      <td className="p-2 text-outline">{ev.createdAt.slice(11, 19)}</td>
                      <td className="p-2 text-on-surface truncate max-w-[160px]">
                        {ev.job?.title || ev.jobId || "—"}
                      </td>
                      <td className="p-2 text-primary font-bold">{ev.provider}</td>
                      <td className="p-2 text-on-surface truncate max-w-[140px]">{ev.model}</td>
                      <td className="p-2 text-on-surface-variant">{ev.units}</td>
                      <td className="p-2 text-outline">${estUsd.toFixed(4)}</td>
                      <td className="p-2 text-on-surface">${actUsd.toFixed(4)}</td>
                      <td className="p-2 font-bold">
                        {isCache ? (
                          <span className="px-1.5 py-0.5 rounded bg-secondary-container/50 text-secondary text-[10px]">
                            ₱0 CACHE
                          </span>
                        ) : (
                          <span className="text-primary">
                            ₱{Math.round(actUsd * fxUsdPhp)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="p-4 text-center text-outline">
                    No matching ledger entries found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SteppedCard>
    </div>
  );
}

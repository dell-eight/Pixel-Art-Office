import { prisma } from "@/server/db";
import {
  getBudgetSettings,
  getManilaMonthBounds,
  calculateBudgetForecast,
} from "@/server/pipeline/budget";
import { PRICING_TABLE } from "@/server/pricing";
import { ensureSubscriptionLedger, getSubscriptionLines } from "@/server/pipeline/budget";
import { PE_CREDITS_MODEL_SUFFIX, PE_SUBSCRIPTION_PROVIDER, subscriptionsTotalPhp } from "@/shared/peBudget";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getBudgetSettings(prisma);
    const bounds = getManilaMonthBounds(new Date());
    await ensureSubscriptionLedger(prisma).catch(() => 0);

    const [prices, allEntries, jobs] = await Promise.all([
      prisma.price.findMany(),
      prisma.ledgerEntry.findMany({
        where: {
          status: { in: ["reserved", "committed"] },
        },
        orderBy: { createdAt: "desc" },
        take: 500,
        include: {
          job: {
            select: { id: true, title: true, state: true, createdAt: true },
          },
        },
      }),
      prisma.job.findMany({
        where: {
          createdAt: { gte: bounds.startUtc },
        },
        select: { id: true, title: true, state: true, createdAt: true },
      }),
    ]);

    // Current Manila month entries
    const mtdEntries = allEntries.filter((l) => {
      const d = new Date(l.createdAt);
      return d >= bounds.startUtc && d < bounds.endUtc;
    });

    // Until actual costs from all providers can be fully trusted, budget meter uses max(estimate, actual)
    const mtdUsd = mtdEntries.reduce(
      (sum, l) => sum + Math.max(Number(l.estUsd ?? 0), Number(l.actualUsd ?? 0)),
      0,
    );
    const mtdPhp = Math.round(mtdUsd * settings.fxUsdPhp * 100) / 100;

    // Today in Manila
    const todayEntries = mtdEntries.filter((l) => {
      const manilaDate = getManilaMonthBounds(new Date(l.createdAt)).manilaDateStr;
      return manilaDate === bounds.manilaDateStr;
    });
    const todayUsd = todayEntries.reduce(
      (sum, l) => sum + Math.max(Number(l.estUsd ?? 0), Number(l.actualUsd ?? 0)),
      0,
    );
    const todaySpendPhp = Math.round(todayUsd * settings.fxUsdPhp * 100) / 100;

    // Forecast to month end
    const forecast = calculateBudgetForecast({
      monthSpendPhp: mtdPhp,
      budgetCapPhp: settings.budgetCapPhp,
    });

    // Spend by provider & Reconciliation (drift)
    const providerMap = new Map<
      string,
      {
        provider: string;
        model: string;
        units: number;
        estUsd: number;
        actualUsd: number;
        count: number;
      }
    >();

    for (const entry of mtdEntries) {
      const key = `${entry.provider}::${entry.model}`;
      const existing = providerMap.get(key) ?? {
        provider: entry.provider,
        model: entry.model,
        units: 0,
        estUsd: 0,
        actualUsd: 0,
        count: 0,
      };
      existing.units += Number(entry.units);
      existing.estUsd += Number(entry.estUsd);
      existing.actualUsd += Number(entry.actualUsd ?? entry.estUsd);
      existing.count += 1;
      providerMap.set(key, existing);
    }

    const providerReconciliation = Array.from(providerMap.values()).map((p) => {
      const driftUsd = p.actualUsd - p.estUsd;
      const driftPercent = p.estUsd > 0 ? (driftUsd / p.estUsd) * 100 : 0;
      return {
        provider: p.provider,
        model: p.model,
        units: Math.round(p.units * 100) / 100,
        estUsd: Number(p.estUsd.toFixed(4)),
        actualUsd: Number(p.actualUsd.toFixed(4)),
        estPhp: Math.round(p.estUsd * settings.fxUsdPhp * 100) / 100,
        actualPhp: Math.round(p.actualUsd * settings.fxUsdPhp * 100) / 100,
        driftUsd: Number(driftUsd.toFixed(4)),
        driftPercent: Number(driftPercent.toFixed(2)),
        count: p.count,
      };
    });

    // Spend by stage (mapping model/provider to stage)
    const stageMap: Record<string, { estUsd: number; actualUsd: number; estPhp: number; actualPhp: number }> = {
      script: { estUsd: 0, actualUsd: 0, estPhp: 0, actualPhp: 0 },
      keyframes: { estUsd: 0, actualUsd: 0, estPhp: 0, actualPhp: 0 },
      voice: { estUsd: 0, actualUsd: 0, estPhp: 0, actualPhp: 0 },
      video: { estUsd: 0, actualUsd: 0, estPhp: 0, actualPhp: 0 },
      social: { estUsd: 0, actualUsd: 0, estPhp: 0, actualPhp: 0 },
    };

    for (const entry of mtdEntries) {
      const p = entry.provider.toLowerCase();
      const m = entry.model.toLowerCase();
      const costUsd = Math.max(Number(entry.estUsd ?? 0), Number(entry.actualUsd ?? 0));
      const estUsd = Number(entry.estUsd);

      let targetStage = "script";
      if (m.includes("image") || p === "gemini-image") targetStage = "keyframes";
      else if (p === "elevenlabs" || m.includes("tts")) targetStage = "voice";
      else if (p === "vidu" || p === "veo" || p === "ken-burns" || m.includes("video")) targetStage = "video";
      else if (m.includes("social")) targetStage = "social";

      if (stageMap[targetStage]) {
        stageMap[targetStage].estUsd += estUsd;
        stageMap[targetStage].actualUsd += costUsd;
      }
    }

    for (const st of Object.keys(stageMap)) {
      stageMap[st].estPhp = Math.round(stageMap[st].estUsd * settings.fxUsdPhp * 100) / 100;
      stageMap[st].actualPhp = Math.round(stageMap[st].actualUsd * settings.fxUsdPhp * 100) / 100;
      stageMap[st].estUsd = Number(stageMap[st].estUsd.toFixed(4));
      stageMap[st].actualUsd = Number(stageMap[st].actualUsd.toFixed(4));
    }

    // Daily Spend bar chart data (Manila dates)
    const dailyMap = new Map<string, { date: string; php: number; usd: number; calls: number }>();
    // Pre-populate with all days passed in current month
    for (let day = 1; day <= bounds.dayOfMonth; day++) {
      const dStr = `${bounds.year}-${String(bounds.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      dailyMap.set(dStr, { date: dStr, php: 0, usd: 0, calls: 0 });
    }

    for (const entry of mtdEntries) {
      const dStr = getManilaMonthBounds(new Date(entry.createdAt)).manilaDateStr;
      const existing = dailyMap.get(dStr) ?? { date: dStr, php: 0, usd: 0, calls: 0 };
      const usd = Math.max(Number(entry.estUsd ?? 0), Number(entry.actualUsd ?? 0));
      existing.usd += usd;
      existing.php += usd * settings.fxUsdPhp;
      existing.calls += 1;
      dailyMap.set(dStr, existing);
    }

    const dailySpend = Array.from(dailyMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        php: Math.round(d.php * 100) / 100,
        usd: Number(d.usd.toFixed(2)),
        calls: d.calls,
      }));

    // Spend per reel
    const jobSpendMap = new Map<
      string,
      {
        jobId: string;
        title: string;
        state: string;
        createdAt: string;
        totalUsd: number;
        totalPhp: number;
        stageCount: number;
      }
    >();

    for (const entry of allEntries) {
      if (!entry.jobId) continue;
      const jTitle = entry.job?.title || "Untitled Reel";
      const jState = entry.job?.state || "UNKNOWN";
      const existing = jobSpendMap.get(entry.jobId) ?? {
        jobId: entry.jobId,
        title: jTitle,
        state: jState,
        createdAt: entry.job?.createdAt ? new Date(entry.job.createdAt).toISOString() : new Date(entry.createdAt).toISOString(),
        totalUsd: 0,
        totalPhp: 0,
        stageCount: 0,
      };
      const usd = Math.max(Number(entry.estUsd ?? 0), Number(entry.actualUsd ?? 0));
      existing.totalUsd += usd;
      existing.totalPhp += usd * settings.fxUsdPhp;
      existing.stageCount += 1;
      jobSpendMap.set(entry.jobId, existing);
    }

    const reels = Array.from(jobSpendMap.values())
      .map((r) => ({
        ...r,
        totalUsd: Number(r.totalUsd.toFixed(2)),
        totalPhp: Math.round(r.totalPhp * 100) / 100,
      }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const finishedReels = reels.filter((r) => r.state === "DONE");

    return Response.json({
      ok: true,
      budgetCapPhp: settings.budgetCapPhp,
      fxUsdPhp: settings.fxUsdPhp,
      fxLastUpdated: settings.fxLastUpdated,
      enforceDraftAt80: settings.enforceDraftAt80,
      perReelSoftCapPhp: settings.perReelSoftCapPhp,
      mtdPhp,
      mtdUsd: Number(mtdUsd.toFixed(2)),
      todaySpendPhp,
      forecast: {
        dailyAvgPhp: forecast.dailyAvgPhp,
        forecastMonthEndPhp: forecast.forecastMonthEndPhp,
        daysPassed: forecast.daysPassed,
        daysRemaining: forecast.daysRemaining,
        projectedRatio: Number(forecast.projectedRatio.toFixed(2)),
        willExceedCap: forecast.willExceedCap,
      },
      spendByStage: stageMap,
      spendByProvider: providerReconciliation,
      dailySpend,
      reels,
      finishedReelsCount: finishedReels.length,
      // Pocket Engineer: fixed monthly lines are shown as their own band; per-episode spend excludes them
      subscriptions: await (async () => {
        const lines = await getSubscriptionLines(prisma);
        const subUsd = mtdEntries.filter((l) => l.provider === PE_SUBSCRIPTION_PROVIDER).reduce((s, l) => s + Math.max(Number(l.estUsd ?? 0), Number(l.actualUsd ?? 0)), 0);
        const subPhp = Math.round(subUsd * settings.fxUsdPhp * 100) / 100;
        return { lines, totalPhp: subscriptionsTotalPhp(lines), bookedPhp: subPhp, episodeSpendPhp: Math.round((mtdPhp - subPhp) * 100) / 100 };
      })(),
      viduCreditsMtd: Math.round(mtdEntries.filter((l) => l.model.endsWith(PE_CREDITS_MODEL_SUFFIX)).reduce((s, l) => s + Number(l.units), 0) * 100) / 100,
      pricingTable: PRICING_TABLE,
      prices,
      recentLedger: allEntries.slice(0, 100),
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: String(err),
        budgetCapPhp: 5000,
        fxUsdPhp: 58,
        mtdPhp: 0,
        mtdUsd: 0,
        todaySpendPhp: 0,
        forecast: {
          dailyAvgPhp: 0,
          forecastMonthEndPhp: 0,
          daysPassed: 1,
          daysRemaining: 29,
          projectedRatio: 0,
          willExceedCap: false,
        },
        spendByStage: {},
        spendByProvider: [],
        dailySpend: [],
        reels: [],
        finishedReelsCount: 0,
        recentLedger: [],
      },
      { status: 500 },
    );
  }
}

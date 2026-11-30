import { prisma } from "@/server/db";
import {
  getBudgetSettings,
  getDbMonthSpendUsd,
} from "@/server/pipeline/budget";
import { calculatePeBatchEstimate, calculatePeEpisodeEstimate, calculatePreflightEstimate } from "@/server/pricing";
import { subscriptionsTotalPhp } from "@/shared/peBudget";
import { getSubscriptionLines } from "@/server/pipeline/budget";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const numKeyframes = Number(url.searchParams.get("keyframes") || 5);
    const videoDurationSec = Number(url.searchParams.get("duration") || 25);
    const forceDraftTier = url.searchParams.get("draft") === "true";

    const settings = await getBudgetSettings(prisma);
    const mtdUsd = await getDbMonthSpendUsd(prisma);
    const mtdPhp = Math.round(mtdUsd * settings.fxUsdPhp * 100) / 100;

    const standardEstimate = calculatePreflightEstimate({
      numKeyframes,
      videoDurationSec,
      fxUsdPhp: settings.fxUsdPhp,
      forceDraftTier: false,
    });

    const draftEstimate = calculatePreflightEstimate({
      numKeyframes,
      videoDurationSec,
      fxUsdPhp: settings.fxUsdPhp,
      forceDraftTier: true,
    });

    const activeEstimate = forceDraftTier ? draftEstimate : standardEstimate;

    const projectedMonthSpendPhp = Math.round((mtdPhp + activeEstimate.totalEstPhp) * 100) / 100;
    const projectedRatio = settings.budgetCapPhp > 0 ? projectedMonthSpendPhp / settings.budgetCapPhp : 0;

    const isWarningAt80 = projectedRatio >= 0.8 && projectedRatio < 1.0;
    const isHardStopAt100 = projectedMonthSpendPhp > settings.budgetCapPhp;
    const isPerReelSoftCapExceeded = activeEstimate.totalEstPhp > settings.perReelSoftCapPhp;

    let recommendation: "proceed" | "warn_80" | "hard_stop" | "soft_cap_exceeded" = "proceed";
    if (isHardStopAt100) recommendation = "hard_stop";
    else if (isWarningAt80 && settings.enforceDraftAt80) recommendation = "warn_80";
    else if (isPerReelSoftCapExceeded) recommendation = "soft_cap_exceeded";

    // Pocket Engineer: ?mode=pocket-engineer[&episodes=7] adds a per-episode and per-batch estimate
    let pe: unknown;
    if (url.searchParams.get("mode") === "pocket-engineer") {
      const episodes = Math.max(1, Math.min(14, Number(url.searchParams.get("episodes") || 7)));
      const perEpisode = calculatePeEpisodeEstimate({ fxUsdPhp: settings.fxUsdPhp, draft: forceDraftTier });
      const batch = calculatePeBatchEstimate({ fxUsdPhp: settings.fxUsdPhp, draft: forceDraftTier, episodes });
      const projected = Math.round((mtdPhp + batch.totalPhp) * 100) / 100;
      pe = {
        perEpisode,
        batch,
        // subscriptions are already inside mtdPhp (booked as fixed monthly lines)
        subscriptionsPhp: subscriptionsTotalPhp(await getSubscriptionLines(prisma)),
        projectedMonthSpendPhp: projected,
        projectedRatio: settings.budgetCapPhp > 0 ? Number((projected / settings.budgetCapPhp).toFixed(3)) : 0,
        isHardStopAt100: projected > settings.budgetCapPhp,
        isWarningAt80: projected / settings.budgetCapPhp >= 0.8 && projected <= settings.budgetCapPhp,
        draftMeans: "no 1080p Vidu and no clip retries",
      };
    }

    return Response.json({
      ok: true,
      ...(pe ? { pe } : {}),
      currentMtdPhp: mtdPhp,
      budgetCapPhp: settings.budgetCapPhp,
      remainingPhp: Math.max(0, settings.budgetCapPhp - mtdPhp),
      fxUsdPhp: settings.fxUsdPhp,
      enforceDraftAt80: settings.enforceDraftAt80,
      perReelSoftCapPhp: settings.perReelSoftCapPhp,
      estimate: activeEstimate,
      standardEstimate,
      draftEstimate,
      projectedMonthSpendPhp,
      projectedRatio: Number(projectedRatio.toFixed(3)),
      isWarningAt80,
      isHardStopAt100,
      isPerReelSoftCapExceeded,
      recommendation,
    });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const numKeyframes = Number(body.numKeyframes || 5);
    const videoDurationSec = Number(body.videoDurationSec || 25);
    const forceDraftTier = Boolean(body.forceDraftTier);

    const settings = await getBudgetSettings(prisma);
    const mtdUsd = await getDbMonthSpendUsd(prisma);
    const mtdPhp = Math.round(mtdUsd * settings.fxUsdPhp * 100) / 100;

    const standardEstimate = calculatePreflightEstimate({
      numKeyframes,
      videoDurationSec,
      fxUsdPhp: settings.fxUsdPhp,
      forceDraftTier: false,
    });

    const draftEstimate = calculatePreflightEstimate({
      numKeyframes,
      videoDurationSec,
      fxUsdPhp: settings.fxUsdPhp,
      forceDraftTier: true,
    });

    const activeEstimate = forceDraftTier ? draftEstimate : standardEstimate;
    const projectedMonthSpendPhp = Math.round((mtdPhp + activeEstimate.totalEstPhp) * 100) / 100;
    const projectedRatio = settings.budgetCapPhp > 0 ? projectedMonthSpendPhp / settings.budgetCapPhp : 0;

    const isWarningAt80 = projectedRatio >= 0.8 && projectedRatio < 1.0;
    const isHardStopAt100 = projectedMonthSpendPhp > settings.budgetCapPhp;
    const isPerReelSoftCapExceeded = activeEstimate.totalEstPhp > settings.perReelSoftCapPhp;

    return Response.json({
      ok: true,
      currentMtdPhp: mtdPhp,
      budgetCapPhp: settings.budgetCapPhp,
      remainingPhp: Math.max(0, settings.budgetCapPhp - mtdPhp),
      estimate: activeEstimate,
      standardEstimate,
      draftEstimate,
      projectedMonthSpendPhp,
      projectedRatio: Number(projectedRatio.toFixed(3)),
      isWarningAt80,
      isHardStopAt100,
      isPerReelSoftCapExceeded,
    });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

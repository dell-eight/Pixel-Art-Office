import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/server/db";
import type { CallMeta } from "@/server/providers/types";
import { env } from "@/server/env";
import { PRICING_TABLE, type PricingEntry } from "@/server/pricing";

export const GEMINI_TEXT_MODEL_DEFAULT = PRICING_TABLE["gemini-text-input"].model;
export const GEMINI_IMAGE_MODEL_DEFAULT = PRICING_TABLE["gemini-image"].model;
export const ELEVENLABS_MODEL_DEFAULT = PRICING_TABLE["elevenlabs-tts"].model;
export const GEMINI_TTS_MODEL_DEFAULT = PRICING_TABLE["gemini-tts"].model;

export const GEMINI_IMAGE_PRICE_USD = PRICING_TABLE["gemini-image"].unitPriceUsd;
export const GEMINI_TEXT_CALL_EST_USD = PRICING_TABLE["gemini-text-call-est"].unitPriceUsd;
export const ELEVENLABS_PRICE_PER_CHAR_USD = PRICING_TABLE["elevenlabs-tts"].unitPriceUsd;
export const GEMINI_TTS_CALL_EST_USD = PRICING_TABLE["gemini-tts"].unitPriceUsd;
export const VIDU_PRICE_PER_SEC_USD = PRICING_TABLE["vidu-video"].unitPriceUsd;
export const VEO_PRICE_PER_SEC_USD = PRICING_TABLE["veo-video"].unitPriceUsd;

export const FIVE_KEYFRAME_EST_USD = Number((5 * GEMINI_IMAGE_PRICE_USD).toFixed(4));
export const FIVE_BEAT_VOICE_CHARS = 500;
export const FIVE_BEAT_ELEVENLABS_EST_USD = Number((FIVE_BEAT_VOICE_CHARS * ELEVENLABS_PRICE_PER_CHAR_USD).toFixed(4));
export const FIVE_BEAT_GEMINI_TTS_EST_USD = Number((5 * GEMINI_TTS_CALL_EST_USD).toFixed(4));
export const FIVE_SHOT_VIDU_EST_USD = Number((25 * VIDU_PRICE_PER_SEC_USD).toFixed(4));
export const FIVE_SHOT_VEO_EST_USD = Number((25 * VEO_PRICE_PER_SEC_USD).toFixed(4));

export class BudgetExceededError extends Error {
  constructor(
    public readonly mtdPhp: number,
    public readonly nextCallPhp: number,
    public readonly capPhp: number,
  ) {
    super(
      `Budget hard-stop reached: MTD ₱${mtdPhp.toFixed(2)} + next call ₱${nextCallPhp.toFixed(2)} exceeds ₱${capPhp.toFixed(2)} monthly cap`,
    );
    this.name = "BudgetExceededError";
  }
}

export class PerReelBudgetExceededError extends Error {
  constructor(
    public readonly reelEstPhp: number,
    public readonly softCapPhp: number,
  ) {
    super(
      `Per-reel soft cap exceeded: Estimated ₱${reelEstPhp.toFixed(2)} exceeds ₱${softCapPhp.toFixed(2)} limit`,
    );
    this.name = "PerReelBudgetExceededError";
  }
}

export interface ManilaMonthBounds {
  startUtc: Date;
  endUtc: Date;
  year: number;
  month: number; // 1-12
  dayOfMonth: number;
  daysInMonth: number;
  manilaDateStr: string;
  manilaMonthStr: string;
}

/**
 * Calculates current month boundaries in Asia/Manila (UTC+8, no DST).
 * Resets at 00:00:00 on the 1st of each calendar month Manila time.
 */
export function getManilaMonthBounds(refDate: Date = new Date()): ManilaMonthBounds {
  const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
  const manilaEpoch = refDate.getTime() + MANILA_OFFSET_MS;
  const manilaDate = new Date(manilaEpoch);

  const year = manilaDate.getUTCFullYear();
  const monthIndex = manilaDate.getUTCMonth(); // 0-11
  const dayOfMonth = manilaDate.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  // 1st day 00:00:00 Manila time converted back to UTC
  const startUtc = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0) - MANILA_OFFSET_MS);
  // 1st day of next month 00:00:00 Manila time converted back to UTC
  const endUtc = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0) - MANILA_OFFSET_MS);

  const yStr = String(year);
  const mStr = String(monthIndex + 1).padStart(2, "0");
  const dStr = String(dayOfMonth).padStart(2, "0");
  const manilaDateStr = `${yStr}-${mStr}-${dStr}`;
  const manilaMonthStr = `${yStr}-${mStr}`;

  return {
    startUtc,
    endUtc,
    year,
    month: monthIndex + 1,
    dayOfMonth,
    daysInMonth,
    manilaDateStr,
    manilaMonthStr,
  };
}

export interface BudgetSettings {
  budgetCapPhp: number;
  fxUsdPhp: number;
  fxLastUpdated: string;
  enforceDraftAt80: boolean;
  perReelSoftCapPhp: number;
}

export interface BudgetCapAuditEntry {
  id: string;
  oldCapPhp: number;
  newCapPhp: number;
  timestamp: string;
  reason?: string;
  updatedBy?: string;
}

/**
 * Retrieves budget settings from database Setting table with env/default fallbacks.
 */
export async function getBudgetSettings(db: PrismaClient): Promise<BudgetSettings> {
  const e = env();
  try {
    const settings = await db.setting.findMany({
      where: {
        key: {
          in: [
            "budget_cap_php",
            "fx_usd_php",
            "fx_last_updated",
            "enforce_draft_tier_at_80",
            "per_reel_soft_cap_php",
          ],
        },
      },
    });

    const map = new Map<string, string>(settings.map((s) => [s.key, s.valueJson]));

    const budgetCapPhp = map.has("budget_cap_php")
      ? Number(JSON.parse(map.get("budget_cap_php")!))
      : e.BUDGET_CAP_PHP || 6000;

    const fxUsdPhp = map.has("fx_usd_php")
      ? Number(JSON.parse(map.get("fx_usd_php")!))
      : e.FX_USD_PHP || 58;

    const fxLastUpdated = map.has("fx_last_updated")
      ? JSON.parse(map.get("fx_last_updated")!)
      : "2026-11-20";

    const enforceDraftAt80 = map.has("enforce_draft_tier_at_80")
      ? Boolean(JSON.parse(map.get("enforce_draft_tier_at_80")!))
      : true;

    const perReelSoftCapPhp = map.has("per_reel_soft_cap_php")
      ? Number(JSON.parse(map.get("per_reel_soft_cap_php")!))
      : 200;

    return {
      budgetCapPhp,
      fxUsdPhp,
      fxLastUpdated,
      enforceDraftAt80,
      perReelSoftCapPhp,
    };
  } catch {
    return {
      budgetCapPhp: e.BUDGET_CAP_PHP || 6000,
      fxUsdPhp: e.FX_USD_PHP || 58,
      fxLastUpdated: "2026-11-20",
      enforceDraftAt80: true,
      perReelSoftCapPhp: 200,
    };
  }
}

/**
 * Reads a single raw or JSON setting value from DB Setting table with error fallback.
 */
export async function getSettingValue(key: string, db?: PrismaClient): Promise<string | null> {
  try {
    const client = db ?? prisma;
    const record = await client.setting.findUnique({ where: { key } });
    if (!record || record.valueJson == null) return null;
    try {
      const parsed = JSON.parse(record.valueJson);
      return typeof parsed === "string" ? parsed : String(parsed);
    } catch {
      return record.valueJson;
    }
  } catch {
    return null;
  }
}

/**
 * Updates budget cap in database and writes an immutable audit record.
 */
export async function updateBudgetCap(
  db: PrismaClient,
  newCapPhp: number,
  reason: string = "Manual settings update",
): Promise<{ oldCapPhp: number; newCapPhp: number; auditEntry: BudgetCapAuditEntry }> {
  const current = await getBudgetSettings(db);
  const oldCapPhp = current.budgetCapPhp;

  const auditEntry: BudgetCapAuditEntry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    oldCapPhp,
    newCapPhp,
    timestamp: new Date().toISOString(),
    reason,
    updatedBy: "settings",
  };

  // 1. Save new cap
  await db.setting.upsert({
    where: { key: "budget_cap_php" },
    update: { valueJson: JSON.stringify(newCapPhp) },
    create: { key: "budget_cap_php", valueJson: JSON.stringify(newCapPhp) },
  });

  // 2. Append to audit log in Setting
  let history: BudgetCapAuditEntry[] = [];
  try {
    const existing = await db.setting.findUnique({ where: { key: "budget_cap_audit_log" } });
    if (existing) {
      history = JSON.parse(existing.valueJson);
    }
  } catch {}
  history.push(auditEntry);
  await db.setting.upsert({
    where: { key: "budget_cap_audit_log" },
    update: { valueJson: JSON.stringify(history) },
    create: { key: "budget_cap_audit_log", valueJson: JSON.stringify(history) },
  });

  // 3. Also write to LogEntry
  await db.logEntry.create({
    data: {
      employeeId: "illustrator",
      level: "audit",
      message: `Budget cap revised: ₱${oldCapPhp.toLocaleString()} → ₱${newCapPhp.toLocaleString()}: ${reason}`,
      dataJson: JSON.stringify(auditEntry),
    },
  }).catch(() => {});

  return { oldCapPhp, newCapPhp, auditEntry };
}

/**
 * Returns audit log of cap changes.
 */
export async function getBudgetCapAuditLog(db: PrismaClient): Promise<BudgetCapAuditEntry[]> {
  try {
    const record = await db.setting.findUnique({ where: { key: "budget_cap_audit_log" } });
    if (!record) return [];
    return JSON.parse(record.valueJson);
  } catch {
    return [];
  }
}

/**
 * Returns sum of LedgerEntry spend in the current Manila calendar month.
 */
export async function getDbMonthSpendUsd(db: PrismaClient, refDate: Date = new Date()): Promise<number> {
  const bounds = getManilaMonthBounds(refDate);

  const entries = await db.ledgerEntry.findMany({
    where: {
      createdAt: {
        gte: bounds.startUtc,
        lt: bounds.endUtc,
      },
      status: { in: ["reserved", "committed"] },
    },
    select: { estUsd: true, actualUsd: true },
  });

  // Until actual costs from all providers can be fully trusted, budget meter uses max(estimate, actual)
  return entries.reduce(
    (sum, item) => sum + Math.max(Number(item.estUsd ?? 0), Number(item.actualUsd ?? 0)),
    0,
  );
}

export function estimateImageCostUsd(_providerName: string, _modelName?: string): number {
  return GEMINI_IMAGE_PRICE_USD;
}

export function estimateTtsCostUsd(providerName: string, textOrChars: string | number): number {
  const chars = typeof textOrChars === "string" ? textOrChars.length : textOrChars;
  if (providerName === "elevenlabs") {
    return Number((chars * ELEVENLABS_PRICE_PER_CHAR_USD).toFixed(6));
  }
  if (providerName === "gemini") {
    return GEMINI_TTS_CALL_EST_USD;
  }
  return 0;
}

export function computeTtsActualUsd(meta: CallMeta, fallbackChars: number = 100): number {
  if (meta.provider === "elevenlabs") {
    const chars = meta.units || fallbackChars;
    return Number((chars * ELEVENLABS_PRICE_PER_CHAR_USD).toFixed(6));
  }
  if (meta.provider === "gemini") {
    return meta.estUsd ?? GEMINI_TTS_CALL_EST_USD;
  }
  return 0;
}

export function estimateVideoCostUsd(providerName: string, durationSec: number): number {
  if (providerName === "vidu") {
    return Number((durationSec * VIDU_PRICE_PER_SEC_USD).toFixed(4));
  }
  if (providerName === "veo" || providerName === "gemini") {
    return Number((durationSec * VEO_PRICE_PER_SEC_USD).toFixed(4));
  }
  return 0;
}

export function computeVideoActualUsd(meta: CallMeta, fallbackSec: number = 5): number {
  const sec = meta.units || fallbackSec;
  if (meta.provider === "vidu") {
    return Number((sec * VIDU_PRICE_PER_SEC_USD).toFixed(4));
  }
  if (meta.provider === "veo" || meta.provider === "gemini") {
    return Number((sec * VEO_PRICE_PER_SEC_USD).toFixed(4));
  }
  return 0;
}

export function computeGeminiImageActualUsd(
  meta: CallMeta,
  fallbackUsd: number = GEMINI_IMAGE_PRICE_USD,
): number {
  if (meta.provider !== "gemini") {
    return fallbackUsd;
  }
  // Gemini image output is billed per image generated (~$0.039)
  const imagesCount = meta.units ?? 1;
  return Number((imagesCount * GEMINI_IMAGE_PRICE_USD).toFixed(4));
}

export function computeGeminiTextActualUsd(
  meta: CallMeta,
  fallbackUsd: number = GEMINI_TEXT_CALL_EST_USD,
): number {
  if (meta.provider !== "gemini") {
    return fallbackUsd;
  }
  const hasTokens =
    (typeof meta.inputTokens === "number" && meta.inputTokens > 0) ||
    (typeof meta.outputTokens === "number" && meta.outputTokens > 0);
  if (!hasTokens) return fallbackUsd;

  const inputUsd = (meta.inputTokens ?? 0) * (0.075 / 1_000_000);
  const outputUsd = (meta.outputTokens ?? 0) * (0.30 / 1_000_000);
  return Number((inputUsd + outputUsd).toFixed(6));
}

export function assertWithinBudget(params: {
  mtdUsd: number;
  nextEstUsd: number;
  fxUsdPhp: number;
  budgetCapPhp: number;
  reelEstPhp?: number;
  perReelSoftCapPhp?: number;
}): void {
  const mtdPhp = params.mtdUsd * params.fxUsdPhp;
  const nextCallPhp = params.nextEstUsd * params.fxUsdPhp;
  if (mtdPhp + nextCallPhp > params.budgetCapPhp + 1e-9) {
    throw new BudgetExceededError(mtdPhp, nextCallPhp, params.budgetCapPhp);
  }
  if (
    typeof params.reelEstPhp === "number" &&
    typeof params.perReelSoftCapPhp === "number" &&
    params.reelEstPhp > params.perReelSoftCapPhp
  ) {
    throw new PerReelBudgetExceededError(params.reelEstPhp, params.perReelSoftCapPhp);
  }
}

/**
 * Calculates end-of-month projection based on daily average in Manila calendar month.
 */
export function calculateBudgetForecast(params: {
  monthSpendPhp: number;
  budgetCapPhp: number;
  refDate?: Date;
  now?: Date;
}): {
  dailyAvgPhp: number;
  dailyAveragePhp: number;
  forecastMonthEndPhp: number;
  daysInMonth: number;
  daysPassed: number;
  daysRemaining: number;
  currentDay: number;
  remainingDays: number;
  projectedRatio: number;
  willExceedCap: boolean;
  burnRateStatus: "normal" | "amber_warning" | "red_critical";
  burnRateRecommendation: string;
} {
  const bounds = getManilaMonthBounds(params.now ?? params.refDate ?? new Date());
  const daysPassed = Math.max(1, bounds.dayOfMonth);
  const daysRemaining = Math.max(0, bounds.daysInMonth - daysPassed);
  const dailyAvgPhp = Math.round((params.monthSpendPhp / daysPassed) * 100) / 100;
  const forecastMonthEndPhp = Math.round(dailyAvgPhp * bounds.daysInMonth);
  const projectedRatio = params.budgetCapPhp > 0 ? forecastMonthEndPhp / params.budgetCapPhp : 0;
  const willExceedCap = forecastMonthEndPhp > params.budgetCapPhp;

  let burnRateStatus: "normal" | "amber_warning" | "red_critical" = "normal";
  if (willExceedCap) burnRateStatus = "red_critical";
  else if (projectedRatio >= 0.8) burnRateStatus = "amber_warning";

  let burnRateRecommendation = "On track with budget";
  if (burnRateStatus === "red_critical") {
    burnRateRecommendation = "Cap exceeded! Draft tiers enforced";
  } else if (burnRateStatus === "amber_warning") {
    burnRateRecommendation = "Draft tier switch recommended";
  }

  return {
    dailyAvgPhp,
    dailyAveragePhp: dailyAvgPhp,
    forecastMonthEndPhp,
    daysInMonth: bounds.daysInMonth,
    daysPassed,
    daysRemaining,
    currentDay: daysPassed,
    remainingDays: daysRemaining,
    projectedRatio: Number(projectedRatio.toFixed(3)),
    willExceedCap,
    burnRateStatus,
    burnRateRecommendation,
  };
}

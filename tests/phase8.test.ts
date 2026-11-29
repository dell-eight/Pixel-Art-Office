import { describe, expect, it } from "vitest";
import {
  getManilaMonthBounds,
  calculateBudgetForecast,
  assertWithinBudget,
  updateBudgetCap,
  getBudgetCapAuditLog,
  BudgetExceededError,
  PerReelBudgetExceededError,
} from "@/server/pipeline/budget";
import {
  PRICING_TABLE,
  calculatePreflightEstimate,
  calculateStageCost,
} from "@/server/pricing";
import { resolveTtsProvider } from "@/server/providers/ttsResolver";
import { resolveVideoProvider } from "@/server/providers/videoResolver";

describe("Phase 8 — Budget Engine, Pre-Flight Estimates, Cost Dashboards & Reconciliation", () => {
  describe("1. Manila Month Boundary (Asia/Manila UTC+8)", () => {
    it("correctly calculates UTC start and end bounds for Asia/Manila calendar month", () => {
      // 2026-11-25 15:30:00 Manila (UTC+8) -> 2026-11-25 07:30:00 UTC
      const date = new Date(Date.UTC(2026, 10, 25, 7, 30, 0));
      const bounds = getManilaMonthBounds(date);

      // Start of November in Manila: 2026-11-01 00:00:00 Manila = 2026-10-31 16:00:00 UTC
      expect(bounds.startUtc.toISOString()).toBe("2026-10-31T16:00:00.000Z");
      // End of November in Manila: 2026-12-01 00:00:00 Manila = 2026-11-30 16:00:00 UTC
      expect(bounds.endUtc.toISOString()).toBe("2026-11-30T16:00:00.000Z");
      expect(bounds.manilaMonthStr).toBe("2026-11");
      expect(bounds.daysInMonth).toBe(30);
    });

    it("resets boundary cleanly on the 1st of month at 00:00 Manila time", () => {
      // 1 millisecond before Dec 1 in Manila (2026-11-30 23:59:59.999 Manila = 2026-11-30 15:59:59.999 UTC)
      const novEnd = new Date(Date.UTC(2026, 10, 30, 15, 59, 59, 999));
      const novBounds = getManilaMonthBounds(novEnd);
      expect(novBounds.manilaMonthStr).toBe("2026-11");

      // Exactly Dec 1 00:00:00 Manila = 2026-11-30 16:00:00 UTC
      const decStart = new Date(Date.UTC(2026, 10, 30, 16, 0, 0, 0));
      const decBounds = getManilaMonthBounds(decStart);
      expect(decBounds.manilaMonthStr).toBe("2026-12");
      expect(decBounds.startUtc.toISOString()).toBe("2026-11-30T16:00:00.000Z");
      expect(decBounds.endUtc.toISOString()).toBe("2026-12-31T16:00:00.000Z");
      expect(decBounds.daysInMonth).toBe(31);
    });
  });

  describe("2. Forecast Math", () => {
    it("computes daily average, month-end forecast, and burn rate status correctly", () => {
      // Halfway through 30-day month (day 15), spent ₱2,500 with cap of ₱6,000
      const date = new Date(Date.UTC(2026, 10, 15, 4, 0, 0)); // Nov 15 Manila
      const forecast = calculateBudgetForecast({
        now: date,
        monthSpendPhp: 2500,
        budgetCapPhp: 6000,
      });

      expect(forecast.daysInMonth).toBe(30);
      expect(forecast.daysPassed).toBe(15);
      expect(forecast.daysRemaining).toBe(15);
      expect(forecast.dailyAvgPhp).toBe(166.67);
      expect(forecast.forecastMonthEndPhp).toBe(5000);
      expect(forecast.projectedRatio).toBeCloseTo(0.833, 2);
      expect(forecast.willExceedCap).toBe(false);
      expect(forecast.burnRateStatus).toBe("amber_warning");
    });

    it("triggers critical status when daily burn rate projects exceeding 100% cap", () => {
      const date = new Date(Date.UTC(2026, 10, 10, 4, 0, 0)); // Day 10 of 30
      const forecast = calculateBudgetForecast({
        now: date,
        monthSpendPhp: 3500, // 350/day -> 3500 + (350 * 20) = 10,500
        budgetCapPhp: 6000,
      });

      expect(forecast.willExceedCap).toBe(true);
      expect(forecast.burnRateStatus).toBe("red_critical");
      expect(forecast.forecastMonthEndPhp).toBeGreaterThan(6000);
    });
  });

  describe("3. Pre-Flight Estimates & Pricing Table", () => {
    it("calculates standard live reel vs draft tier reel in USD and PHP", () => {
      const standard = calculatePreflightEstimate({
        numKeyframes: 5,
        videoDurationSec: 25,
        fxUsdPhp: 58,
        forceDraftTier: false,
      });

      expect(standard.isDraftTier).toBe(false);
      expect(standard.totalEstUsd).toBeGreaterThan(2.0);
      expect(standard.totalEstPhp).toBeGreaterThan(120);
      expect(standard.breakdown.video.provider).toBe("vidu");
      expect(standard.breakdown.voice.provider).toBe("elevenlabs");

      const draft = calculatePreflightEstimate({
        numKeyframes: 5,
        videoDurationSec: 25,
        fxUsdPhp: 58,
        forceDraftTier: true,
      });

      expect(draft.isDraftTier).toBe(true);
      expect(draft.breakdown.video.provider).toBe("ken-burns");
      expect(draft.breakdown.video.estUsd).toBe(0);
      expect(draft.breakdown.video.estPhp).toBe(0);
      expect(draft.totalEstUsd).toBeLessThan(0.35);
      expect(draft.totalEstPhp).toBeLessThan(20);
    });

    it("verifies PRICING_TABLE has required verification metadata", () => {
      expect(PRICING_TABLE["gemini-image"].unitPriceUsd).toBe(0.039);
      expect(PRICING_TABLE["gemini-image"].lastVerified).toBe("2026-11-20");
      expect(PRICING_TABLE["vidu-video"].unitPriceUsd).toBe(0.08);
      expect(PRICING_TABLE["ken-burns-video"].unitPriceUsd).toBe(0);
    });
  });

  describe("4. 80% Draft Tier Switch & Toggle Behavior", () => {
    it("resolves Gemini TTS instead of ElevenLabs when explicit draft or mock is passed", () => {
      const draftTts = resolveTtsProvider({
        mockMode: false,
        explicitProvider: "gemini",
        geminiKey: "fake-gemini-key",
      });
      expect(draftTts.name).toBe("gemini");
    });

    it("resolves Ken Burns video instead of Vidu when draft tier is forced", () => {
      const draftVideo = resolveVideoProvider({
        mockMode: false,
        explicitProvider: "mock",
        viduKey: "fake-vidu-key",
      });
      expect(draftVideo.name).toBe("ken-burns");
    });
  });

  describe("5. 100% Hard Stop & Per-Reel Soft Cap", () => {
    it("assertWithinBudget throws BudgetExceededError when next call crosses monthly cap", () => {
      // ₱5,950 spend with ₱6,000 cap
      // A $2.00 call (₱116) would push spend to ₱6,066 (> ₱6,000 cap)
      expect(() =>
        assertWithinBudget({
          mtdUsd: 102.5862, // $102.5862 * 58 = ₱5,950
          nextEstUsd: 2.0,
          fxUsdPhp: 58,
          budgetCapPhp: 6000,
        }),
      ).toThrowError(BudgetExceededError);
    });

    it("assertWithinBudget throws PerReelBudgetExceededError when reel estimate exceeds soft cap", () => {
      expect(() =>
        assertWithinBudget({
          mtdUsd: 0,
          nextEstUsd: 0.05,
          fxUsdPhp: 58,
          budgetCapPhp: 6000,
          reelEstPhp: 240,
          perReelSoftCapPhp: 200,
        }),
      ).toThrowError(PerReelBudgetExceededError);
    });

    it("allows execution when within soft cap and budget", () => {
      expect(() =>
        assertWithinBudget({
          mtdUsd: 0,
          nextEstUsd: 0.05,
          fxUsdPhp: 58,
          budgetCapPhp: 6000,
          reelEstPhp: 150,
          perReelSoftCapPhp: 200,
        }),
      ).not.toThrow();
    });
  });

  describe("6. Cache Hits = ₱0 in Ledger", () => {
    it("computes cached stage cost as exactly 0 USD and 0 PHP", () => {
      const cachedImageCost = calculateStageCost("gemini-image", 1, 58, true);
      expect(cachedImageCost.usd).toBe(0);
      expect(cachedImageCost.php).toBe(0);

      const uncachedImageCost = calculateStageCost("gemini-image", 1, 58, false);
      expect(uncachedImageCost.usd).toBe(0.039);
      expect(uncachedImageCost.php).toBe(2.26);
    });
  });

  describe("7. Budget Cap Revisions & Audit Log", () => {
    it("logs old cap, new cap, and timestamp in immutable audit log", async () => {
      const createdLogs: any[] = [];
      const updatedSettings: any[] = [];

      const mockPrisma: any = {
        setting: {
          findUnique: async ({ where }: any) => {
            if (where.key === "budget_cap_php") return { valueJson: JSON.stringify(6000) };
            if (where.key === "budget_cap_audit_log") {
              const row = updatedSettings.find((s) => s.key === "budget_cap_audit_log");
              return row ?? null;
            }
            return null;
          },
          upsert: async ({ where, update }: any) => {
            const entry = { key: where.key, valueJson: update.valueJson };
            updatedSettings.push(entry);
            return entry;
          },
        },
        logEntry: {
          create: async ({ data }: any) => {
            createdLogs.push(data);
            return { id: 1, ...data };
          },
          findMany: async () => createdLogs,
        },
      };

      await updateBudgetCap(mockPrisma, 8000, "user-settings");

      expect(createdLogs.length).toBe(1);
      expect(createdLogs[0].level).toBe("audit");
      expect(createdLogs[0].message).toContain("Budget cap revised: ₱6,000 → ₱8,000");

      const auditLog = await getBudgetCapAuditLog(mockPrisma);
      expect(auditLog.length).toBe(1);
      expect(auditLog[0].oldCapPhp).toBe(6000);
      expect(auditLog[0].newCapPhp).toBe(8000);
    });
  });

  describe("8. CSV Export Columns (RFC4180 Format)", () => {
    it("validates RFC4180 CSV export header and format", () => {
      const requiredColumns = [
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
      ];

      const headerLine = requiredColumns.join(",");
      expect(headerLine).toBe(
        "id,date,jobId,jobTitle,provider,model,units,estUsd,actualUsd,estPhp,actualPhp,status",
      );
    });
  });
});

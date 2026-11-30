import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { env } from "../src/server/env";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DbRecorder } from "../src/server/pipeline/dbRecorder";
import { ensureSubscriptionLedger, getBudgetSettings, getManilaMonthBounds, getSubscriptionLines, saveSubscriptionLines } from "../src/server/pipeline/budget";
import { applyArtPlan, PeArtPlanSchema } from "../src/server/pipeline/pocketEngineer/artPlan";
import { generatePeClips, type PeClipsDeps } from "../src/server/pipeline/pocketEngineer/clips";
import { generatePeStills } from "../src/server/pipeline/pocketEngineer/stills";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { calculatePeBatchEstimate, calculatePeEpisodeEstimate, PE_EST_DEFAULTS, PRICING_TABLE } from "../src/server/pricing";
import { MockImageProvider, MockVideoProvider } from "../src/server/providers/mock";
import { PE_MOCK_ART, PE_MOCK_PLAN, PE_MOCK_SHEET } from "../src/server/providers/mock/peFixtures";
import type { VideoRequest } from "../src/server/providers/types";
import { mergeSubscriptionLines, PE_CREDITS_MODEL_SUFFIX, PE_SUBSCRIPTION_DEFAULTS, subscriptionsTotalPhp } from "../src/shared/peBudget";

describe("pricing rows", () => {
  it("adds the Pocket Engineer rows, each marked unverified until checked", () => {
    for (const k of ["gemini-image-2k", "vidu-credit", "vidu-q2-pro-fast-clip"]) {
      expect(PRICING_TABLE[k], k).toBeDefined();
      expect(PRICING_TABLE[k].verified).toBe(false);
    }
    expect(PRICING_TABLE["vidu-credit"]).toMatchObject({ unit: "credits", unitPriceUsd: 0.005 });
    expect(PRICING_TABLE["vidu-q2-pro-fast-clip"].unitPriceUsd).toBeCloseTo(18 * 0.005, 6); // ~18 credits per 720p 5 s clip
  });
});

describe("per-episode and per-batch estimate (hand calculation)", () => {
  it("episode = 20 images + 5 clips x (1 + 0.2 retries) x 18 credits + one voice take + 30 text calls", () => {
    const e = calculatePeEpisodeEstimate({ fxUsdPhp: 58 });
    expect(PE_EST_DEFAULTS).toMatchObject({ images: 20, clips: 5, retryRate: 0.2, creditsPerClip: 18 });
    // images: 20 x $0.039 = $0.78
    expect(e.images).toEqual({ count: 20, usd: 0.78, php: 45.24 });
    // clips: 5 x 1.2 x 18 = 108 credits x $0.005 = $0.54
    expect(e.clips).toMatchObject({ count: 5, retryRate: 0.2, credits: 108, usd: 0.54, php: 31.32 });
    // voice: 900 chars x $0.00018 = $0.162; text: 30 x $0.0015 = $0.045
    expect(e.voice.usd).toBe(0.16);
    expect(e.text.usd).toBe(0.05);
    // total: 0.78 + 0.54 + 0.162 + 0.045 = $1.527 -> PHP 88.57 at 58
    expect(e.totalUsd).toBe(1.53);
    expect(e.totalPhp).toBe(88.57);
    expect(e.draft).toBe(false);
  });

  it("batch = 7 episodes, with the clips step shown on its own", () => {
    const b = calculatePeBatchEstimate({ fxUsdPhp: 58 });
    expect(b.episodes).toBe(7);
    expect(b.totalPhp).toBe(619.99); // 7 x 88.57
    expect(b.clipCredits).toBe(756); // 7 x 108
    expect(b.clipsStepPhp).toBe(219.24); // 7 x 31.32
    expect(calculatePeBatchEstimate({ episodes: 3, fxUsdPhp: 58 }).totalPhp).toBe(265.71);
  });

  it("draft mode (the 80% rule) means no clip retries, so it is cheaper", () => {
    const d = calculatePeEpisodeEstimate({ fxUsdPhp: 58, draft: true });
    expect(d.clips).toMatchObject({ retryRate: 0, credits: 90, usd: 0.45 });
    expect(d.totalPhp).toBe(83.35); // $1.437 x 58
    expect(d.totalPhp).toBeLessThan(calculatePeEpisodeEstimate({ fxUsdPhp: 58 }).totalPhp);
  });

  it("follows the exchange rate and leaves subscriptions out", () => {
    expect(calculatePeEpisodeEstimate({ fxUsdPhp: 60 }).totalPhp).toBe(91.62); // $1.527 x 60
  });
});

describe("subscription lines", () => {
  it("defaults to CapCut, ElevenLabs Starter and an optional Gemini line", () => {
    expect(PE_SUBSCRIPTION_DEFAULTS.map((l) => l.id)).toEqual(["capcut", "elevenlabs", "gemini"]);
    expect(subscriptionsTotalPhp(PE_SUBSCRIPTION_DEFAULTS)).toBe(1250); // CapCut 960 + ElevenLabs 290; Gemini is off
  });

  it("merges edits over the defaults and ignores bad numbers", () => {
    const m = mergeSubscriptionLines([{ id: "capcut", php: 1200 }, { id: "gemini", php: 999, enabled: true }, { id: "elevenlabs", php: -5 }]);
    expect(m.find((l) => l.id === "capcut")?.php).toBe(1200);
    expect(m.find((l) => l.id === "gemini")).toMatchObject({ php: 999, enabled: true });
    expect(m.find((l) => l.id === "elevenlabs")?.php).toBe(290); // negative ignored
    expect(subscriptionsTotalPhp(m)).toBe(1200 + 290 + 999);
    expect(mergeSubscriptionLines(null)).toHaveLength(3);
  });
});

/** Minimal in-memory stand-in for the Setting + LedgerEntry tables. */
function fakeDb() {
  const settings = new Map<string, string>();
  let nextId = 1;
  const ledger: { id: string; provider: string; model: string; units: number; estUsd: number; actualUsd: number; status: string; createdAt: Date }[] = [];
  const db = {
    setting: {
      findUnique: async ({ where: { key } }: { where: { key: string } }) => (settings.has(key) ? { key, valueJson: settings.get(key) as string } : null),
      upsert: async ({ where: { key }, update, create }: { where: { key: string }; update: { valueJson: string }; create: { valueJson: string } }) => {
        settings.set(key, settings.has(key) ? update.valueJson : create.valueJson);
      },
      findMany: async () => {
        throw new Error("no db");
      },
    },
    ledgerEntry: {
      findMany: async ({ where }: { where: { provider?: string; createdAt?: { gte: Date; lt: Date } } }) =>
        ledger.filter((l) => (!where.provider || l.provider === where.provider) && (!where.createdAt || (l.createdAt >= where.createdAt.gte && l.createdAt < where.createdAt.lt))),
      create: async ({ data }: { data: Omit<(typeof ledger)[number], "id" | "createdAt"> & { createdAt?: Date } }) => {
        ledger.push({ ...data, id: `l${nextId++}`, createdAt: data.createdAt ?? new Date() });
      },
      update: async ({ where: { id }, data }: { where: { id: string }; data: { estUsd: number; actualUsd: number } }) => {
        Object.assign(ledger.find((l) => l.id === id) as object, data);
      },
    },
  };
  return { db: db as never, settings, ledger };
}

describe("monthly subscription ledger lines", () => {
  const dec = new Date("2026-12-01T00:30:00Z"); // 08:30 on the 1st, Manila
  const jan = new Date("2027-01-01T03:00:00Z");

  it("books the enabled lines once per Manila month (the 1st), at the saved exchange rate", async () => {
    const { db, settings, ledger } = fakeDb();
    settings.set("fx_usd_php", JSON.stringify(60));
    expect(await ensureSubscriptionLedger(db, dec)).toBe(2); // CapCut + ElevenLabs; Gemini is off
    expect(ledger.map((l) => l.model).sort()).toEqual(["capcut", "elevenlabs"]);
    const capcut = ledger.find((l) => l.model === "capcut")!;
    expect(capcut).toMatchObject({ provider: "subscription", units: 1, status: "committed" });
    expect(capcut.actualUsd).toBeCloseTo(960 / 60, 5);
    // idempotent within the month
    expect(await ensureSubscriptionLedger(db, new Date("2026-12-15T05:00:00Z"))).toBe(0);
    expect(ledger).toHaveLength(2);
    // and booked again when the month turns over
    expect(await ensureSubscriptionLedger(db, jan)).toBe(2);
    expect(ledger).toHaveLength(4);
  });

  it("subscription rows have no job, so they never count as per-episode spend", async () => {
    const { db, ledger } = fakeDb();
    await ensureSubscriptionLedger(db, dec);
    expect(ledger.every((l) => !("jobId" in l))).toBe(true);
  });

  it("editing a line re-prices this month's row, and switching it off zeroes it", async () => {
    const { db, ledger, settings } = fakeDb();
    settings.set("fx_usd_php", JSON.stringify(58));
    await ensureSubscriptionLedger(db, dec);
    await saveSubscriptionLines(db, [{ id: "capcut", php: 1160 }, { id: "elevenlabs", enabled: false }], dec);
    const fx = 58;
    expect(ledger.find((l) => l.model === "capcut")!.actualUsd).toBeCloseTo(1160 / fx, 5);
    expect(ledger.find((l) => l.model === "elevenlabs")!.actualUsd).toBe(0);
    expect((await getSubscriptionLines(db)).find((l) => l.id === "capcut")?.php).toBe(1160);
    // a line switched on mid-month is booked straight away
    await saveSubscriptionLines(db, [{ id: "gemini", php: 580, enabled: true }], dec);
    expect(ledger.some((l) => l.model === "gemini" && Math.abs(l.actualUsd - 10) < 1e-6)).toBe(true);
  });

  it("uses Manila month bounds", () => {
    const b = getManilaMonthBounds(dec);
    expect(b.manilaMonthStr).toBe("2026-12");
    expect(getManilaMonthBounds(new Date("2026-11-30T17:00:00Z")).manilaMonthStr).toBe("2026-12"); // 01:00 on Dec 1 in Manila
  });
});

describe("cap and credits", () => {
  it("defaults the cap to PHP 5,000 (an explicit BUDGET_CAP_PHP in .env still wins)", async () => {
    const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
    expect(read("src/server/env.ts")).toContain("BUDGET_CAP_PHP: z.coerce.number().positive().default(5000)");
    expect(read("src/server/pipeline/budget.ts")).not.toContain("BUDGET_CAP_PHP || 6000");
    expect(read(".env.example")).toContain("BUDGET_CAP_PHP=5000");
    expect(read("prisma/seed.ts")).toContain('key: "budget_cap_php", valueJson: JSON.stringify(5000)');
    // with no saved setting (the fake db throws) the cap is the env value, or 5,000 when it is unset
    const { db } = fakeDb();
    expect((await getBudgetSettings(db)).budgetCapPhp).toBe(env().BUDGET_CAP_PHP || 5000);
  });

  it("records Vidu credits as a unit the monthly credit count can find", async () => {
    const rows: { model: string; units: number }[] = [];
    const db = { ledgerEntry: { create: async ({ data }: { data: { model: string; units: number } }) => void rows.push(data) } };
    const rec = new DbRecorder(db as never, "job-1", false, false, "t");
    await rec.recordCost({ provider: "vidu", model: "vidu-q2-pro-fast", units: 18, unit: "credits", estUsd: 0.09, actualUsd: 0.09 });
    await rec.recordCost({ provider: "gemini", model: "img", units: 1, unit: "images", estUsd: 0.039, actualUsd: 0.039 });
    expect(rows[0]).toMatchObject({ model: `vidu-q2-pro-fast${PE_CREDITS_MODEL_SUFFIX}`, units: 18 });
    expect(rows[1].model).toBe("img");
    const credits = rows.filter((r) => r.model.endsWith(PE_CREDITS_MODEL_SUFFIX)).reduce((a, r) => a + r.units, 0);
    expect(credits).toBe(18);
  });
});

describe("80% mode: no 1080p Vidu and no clip retries", () => {
  const plan = applyArtPlan(PE_MOCK_PLAN, PE_MOCK_SHEET, PeArtPlanSchema.parse(structuredClone(PE_MOCK_ART))).plan;
  let dir: string;
  let stillsManifest: Awaited<ReturnType<typeof generatePeStills>>["manifest"];
  class Spy extends MockVideoProvider {
    submits: { resolution?: string }[] = [];
    async submit(req: VideoRequest) {
      this.submits.push({ resolution: req.resolution });
      return super.submit(req);
    }
  }
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe11-"));
    stillsManifest = (
      await generatePeStills(plan, { provider: new MockImageProvider(), model: "m", cacheDir: path.join(dir, "ic"), jobDir: path.join(dir, "job"), outputRoot: path.join(dir, "out"), imageSize: "2K", retry: { maxAttempts: 1, initialDelayMs: 1 } })
    ).manifest;
  }, 120_000);
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const deps = (video: Spy, over: Partial<PeClipsDeps>): PeClipsDeps => ({
    provider: video, model: "mock", cacheDir: path.join(dir, `vc-${Math.random()}`), jobDir: path.join(dir, "job"), outputRoot: path.join(dir, "out"),
    resolution: "720p", seconds: 1, retry: { maxAttempts: 1, initialDelayMs: 1 }, review: async () => ({ passed: false, issues: ["floats"], vision: "skipped" }), ...over,
  });

  it("normal mode retries once; draft mode goes straight to the hard-cut fallback after one attempt", async () => {
    const normal = new Spy();
    const n = await generatePeClips(plan, stillsManifest, deps(normal, {}), [8]);
    expect(normal.submits).toHaveLength(2);
    expect(n.manifest.shots[8].credits).toBe(36);

    const draft = new Spy();
    const d = await generatePeClips(plan, stillsManifest, deps(draft, { draft: true }), [8]);
    expect(draft.submits).toHaveLength(1);
    expect(d.manifest.shots[8]).toMatchObject({ status: "fallback-hardcut", attempts: 1, credits: 18 });
  }, 120_000);

  it("draft mode never asks for 1080p, even when 1080p was requested and approved", async () => {
    const spy = new Spy();
    await generatePeClips(plan, stillsManifest, deps(spy, { resolution: "1080p", approved1080p: true, draft: true, review: async () => ({ passed: true, issues: [], vision: "skipped" }) }), [5]);
    expect(spy.submits[0].resolution).toBe("720p");
    const spy2 = new Spy();
    await expect(generatePeClips(plan, stillsManifest, deps(spy2, { resolution: "1080p", draft: false }), [5])).rejects.toThrow(/1080p clips need approval/);
  }, 120_000);
});

describe("the meter matches the hand calculation for one mock episode", () => {
  it("stills + clips in the ledger equal 16 x $0.039 and 4 x 18 credits x $0.005", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe11m-"));
    try {
      const rec = new ConsoleRecorder(false);
      const brief = { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok" as const], tone: "curious", mode: "pocket-engineer" as const, episodeNumber: 1 };
      const opts = { autoApproveGates: false, peOutputRoot: path.join(dir, "out"), peClipReview: async () => ({ passed: true, issues: [], vision: "skipped" as const }) };
      await runStateMachinePipeline(brief, path.join(dir, "job"), rec, opts);
      rec.setGateDecision("SCRIPT_REVIEW", "approved");
      await runStateMachinePipeline(brief, path.join(dir, "job"), rec, opts);
      rec.setGateDecision("KEYFRAME_REVIEW", "approved");
      const res = await runStateMachinePipeline(brief, path.join(dir, "job"), rec, opts);
      expect(res.state).toBe("CLIP_REVIEW");

      const meter = (f: (l: (typeof rec.ledger)[number]) => boolean) => rec.ledger.filter(f).reduce((s, l) => s + Math.max(l.estUsd, l.actualUsd), 0);
      const imageUsd = meter((l) => l.unit === "images");
      const clipUsd = meter((l) => l.unit === "credits");
      expect(rec.ledger.filter((l) => l.unit === "images")).toHaveLength(16);
      expect(imageUsd).toBeCloseTo(16 * 0.039, 6); // 0.624
      expect(rec.ledger.filter((l) => l.unit === "credits").reduce((s, l) => s + l.units, 0)).toBe(72); // 4 clips x 18
      expect(clipUsd).toBeCloseTo(72 * 0.005, 6); // 0.36

      // the same numbers come out of the estimate for 16 stills and 4 clips without retries
      const est = calculatePeEpisodeEstimate({ images: 16, clips: 4, retryRate: 0, fxUsdPhp: 58 });
      expect(est.images.usd).toBeCloseTo(imageUsd, 2);
      expect(est.clips.usd).toBeCloseTo(clipUsd, 2);
      expect(est.clips.credits).toBe(72);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 300_000);
});

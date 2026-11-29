import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ConsoleRecorder } from "@/server/pipeline/recorder";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { GeminiImageProvider } from "@/server/providers/gemini";
import { MockImageProvider, pngSize } from "@/server/providers/mock";
import { providers } from "@/server/providers/registry";
import { ProviderHttpError, redactSecret } from "@/server/providers/retry";
import type { ImageProvider } from "@/server/providers/types";
import { ArtPlanSchema, REEL } from "@/shared/schemas";

describe("Phase 4 image chain: style bible, retry/timeout, budget cap, cache & reroll", () => {
  let dir: string;
  let samplePngBase64: string;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-p4-"));
    const samplePath = path.join(dir, "sample-916.png");
    await new MockImageProvider().textToImage({
      prompt: "sample base",
      size: { width: REEL.width, height: REEL.height },
      outPath: samplePath,
    });
    samplePngBase64 = (await readFile(samplePath)).toString("base64");
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("hard-stops before exceeding the ₱6,000 monthly budget cap and sets PAUSED_BUDGET", async () => {
    const jobDir = path.join(dir, "budget-stop");
    // ₱5,995.00 spent so far; leaves ₱5.00 (< 3 frames @ ₱2.262/frame + text)
    const rec = new ConsoleRecorder(false, {
      budgetCapPhp: 6000,
      fxUsdPhp: 58,
      initialMtdUsd: 5995 / 58,
    });
    const brief = {
      topic: "off-grid rainwater filter",
      audience: "general",
      platforms: ["tiktok" as const],
      tone: "curious",
    };

    let imageCalls = 0;
    const baseImg = new MockImageProvider();
    const spyImg = vi.spyOn(providers, "image").mockReturnValue({
      name: "gemini",
      textToImage: async (req) => {
        imageCalls++;
        return baseImg.textToImage(req);
      },
      editImage: async (req) => {
        imageCalls++;
        return baseImg.editImage(req);
      },
    });

    try {
      const r1 = await runStateMachinePipeline(brief, jobDir, rec, { autoApproveGates: false });
      expect(r1.state).toBe("SCRIPT_REVIEW");

      rec.setGateDecision("SCRIPT_REVIEW", "approved");
      const r2 = await runStateMachinePipeline(brief, jobDir, rec, { autoApproveGates: false });

      expect(r2.state).toBe("PAUSED_BUDGET");
      expect(r2.error).toMatch(/Budget hard-stop/i);
      // K0 + K1 fit under ₱6,000 (₱5,999.78); K2 pushes over and is blocked before running
      expect(imageCalls).toBe(2);
      const totalPhp = 5995 + rec.ledger.reduce((s, e) => s + e.actualUsd, 0) * 58;
      expect(totalPhp).toBeLessThanOrEqual(6000);
      expect(rec.events.some((e) => e.stage === "ANIMATING")).toBe(false);
    } finally {
      spyImg.mockRestore();
    }
  });

  it("retries 429/503 with backoff, keeps API key out of URL/errors, and times out stalled frames", async () => {
    const secretKey = "AIzaTestSecretKey987654";
    const seenUrls: string[] = [];
    const seenHeaders: Array<Record<string, string>> = [];
    let attempt = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      seenUrls.push(String(input));
      seenHeaders.push((init?.headers as Record<string, string>) ?? {});
      attempt++;
      if (attempt === 1) {
        return new Response(`rate limit using ${secretKey}`, {
          status: 429,
          headers: { "Retry-After": "0" },
        });
      }
      if (attempt === 2) {
        return new Response(JSON.stringify({ error: { message: "backend unavailable" } }), {
          status: 503,
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: "image/png", data: samplePngBase64 } }],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 258, candidatesTokenCount: 1290 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const geminiImg = new GeminiImageProvider({
      apiKey: secretKey,
      model: "gemini-2.5-flash-image",
      fetchFn: mockFetch,
      timeoutMs: 2000,
      retry: { maxAttempts: 3, initialDelayMs: 5, backoffFactor: 2 },
    });

    const outPath = path.join(dir, "retry-k0.png");
    const res = await geminiImg.textToImage({
      prompt: "Isometric 3D cutaway cabin",
      size: { width: REEL.width, height: REEL.height },
      seed: 42016,
      negativePrompt: "text, faces",
      outPath,
    });

    expect(attempt).toBe(3);
    expect(await pngSize(res.path)).toEqual({ width: REEL.width, height: REEL.height });
    for (const u of seenUrls) expect(u).not.toContain(secretKey);
    for (const h of seenHeaders) expect(h["x-goog-api-key"]).toBe(secretKey);
    expect(redactSecret(`Error leaking ${secretKey}`, secretKey)).not.toContain(secretKey);

    // Non-retryable 400 fails immediately without retrying 400 non-seed errors
    const err400 = new ProviderHttpError("gemini", 400, "bad request");
    expect(err400.retryable).toBe(false);

    // Per-frame timeout test inside state machine
    const timeoutDir = path.join(dir, "frame-timeout");
    const rec = new ConsoleRecorder(true);
    let slowCalls = 0;
    const slowProvider: ImageProvider = {
      name: "slow-mock",
      textToImage: async () => {
        slowCalls++;
        return new Promise(() => {
          // intentionally hangs until AbortSignal triggers timeout
        });
      },
      editImage: async () => {
        throw new Error("should not reach editImage");
      },
    };
    const spyImg = vi.spyOn(providers, "image").mockReturnValue(slowProvider);
    try {
      await expect(
        runStateMachinePipeline(
          { topic: "hanging frame test", audience: "general", platforms: ["tiktok"], tone: "curious" },
          timeoutDir,
          rec,
          {
            autoApproveGates: true,
            imageTimeoutMs: 25,
            imageRetry: { maxAttempts: 2, initialDelayMs: 5, backoffFactor: 1 },
          },
        ),
      ).rejects.toThrow(/timed out/i);
      expect(slowCalls).toBe(2);
      expect(rec.events.some((e) => e.kind === "state" && e.stage === "ERROR")).toBe(true);
    } finally {
      spyImg.mockRestore();
    }
  });

  it("single-frame reroll reuses the style bible, seed, and neighboring frames", async () => {
    const jobDir = path.join(dir, "reroll-style-bible");
    const rec = new ConsoleRecorder(false);
    const brief = {
      topic: "modular kitchen island",
      audience: "general",
      platforms: ["tiktok" as const],
      tone: "friendly",
    };

    const recordedEdits: Array<{
      inputPath: string;
      neighborAfterPath?: string;
      seed?: number;
      styleBibleSummary?: string;
      instruction: string;
    }> = [];
    let artCalls = 0;

    const baseText = providers.text();
    const spyText = vi.spyOn(providers, "text").mockReturnValue({
      name: "mock-text-spy",
      generate: async (req) => {
        if (req.role === "artDirector") artCalls++;
        return baseText.generate(req);
      },
    });

    const baseImg = new MockImageProvider();
    const spyImg = vi.spyOn(providers, "image").mockReturnValue({
      name: "mock-img-reroll",
      textToImage: async (req) => baseImg.textToImage(req),
      editImage: async (req) => {
        recordedEdits.push({
          inputPath: req.inputPath,
          neighborAfterPath: req.neighborAfterPath,
          seed: req.seed,
          styleBibleSummary: req.styleBibleSummary,
          instruction: req.instruction,
        });
        return baseImg.editImage(req);
      },
    });

    try {
      await runStateMachinePipeline(brief, jobDir, rec, { autoApproveGates: false });
      rec.setGateDecision("SCRIPT_REVIEW", "approved");
      const r2 = await runStateMachinePipeline(brief, jobDir, rec, { autoApproveGates: false });
      expect(r2.state).toBe("KEYFRAME_REVIEW");
      expect(artCalls).toBe(1);
      expect(recordedEdits).toHaveLength(4);

      // Verify saved art-plan passes ArtPlanSchema with valid styleBible
      const artJson = JSON.parse(await readFile(path.join(jobDir, "art-plan.json"), "utf-8"));
      const parsedArt = ArtPlanSchema.parse(artJson);
      expect(parsedArt.styleBible.palette.length).toBeGreaterThanOrEqual(4);

      // Reroll only K2 (needs K1 before and K3 after)
      rec.setGateDecision("KEYFRAME_REVIEW", "request_changes", "Make lamp warm brass glow", 2);
      const r3 = await runStateMachinePipeline(brief, jobDir, rec, { autoApproveGates: false });
      expect(r3.state).toBe("KEYFRAME_REVIEW");
      expect(artCalls).toBe(1); // Style bible & Art Director cached and reused
      expect(recordedEdits).toHaveLength(5);

      const rerollCall = recordedEdits[4];
      expect(path.basename(rerollCall.inputPath)).toBe("k01.png");
      expect(rerollCall.neighborAfterPath && path.basename(rerollCall.neighborAfterPath)).toBe("k03.png");
      expect(rerollCall.seed).toBe(parsedArt.seed);
      expect(rerollCall.styleBibleSummary).toContain("#F2E8CF");
      expect(rerollCall.instruction).toContain("Make lamp warm brass glow");
    } finally {
      spyText.mockRestore();
      spyImg.mockRestore();
    }
  });

  it("content-addressed image cache skips provider calls and avoids repeat charges", async () => {
    const sharedCacheDir = path.join(dir, "shared-kf-cache");
    const brief = {
      topic: "same cached scene",
      audience: "general",
      platforms: ["tiktok" as const],
      tone: "friendly",
    };

    let t2iCount = 0;
    let editCount = 0;
    const baseImg = new MockImageProvider();
    const spyImg = vi.spyOn(providers, "image").mockReturnValue({
      name: "gemini-cache-spy",
      textToImage: async (req) => {
        t2iCount++;
        return baseImg.textToImage(req);
      },
      editImage: async (req) => {
        editCount++;
        return baseImg.editImage(req);
      },
    });

    try {
      // Job A populates cache (5 frames = 1 t2i + 4 edits)
      const recA = new ConsoleRecorder(false);
      await runStateMachinePipeline(brief, path.join(dir, "cache-job-a"), recA, {
        autoApproveGates: false,
        imageCacheDir: sharedCacheDir,
      });
      recA.setGateDecision("SCRIPT_REVIEW", "approved");
      const resA = await runStateMachinePipeline(brief, path.join(dir, "cache-job-a"), recA, {
        autoApproveGates: false,
        imageCacheDir: sharedCacheDir,
      });
      expect(resA.state).toBe("KEYFRAME_REVIEW");
      expect(t2iCount).toBe(1);
      expect(editCount).toBe(4);
      const imageEntriesA = recA.ledger.filter((l) => l.unit === "images");
      expect(imageEntriesA).toHaveLength(5);
      expect(imageEntriesA.reduce((s, e) => s + e.actualUsd, 0)).toBeCloseTo(5 * 0.039, 4);

      // Reset call counters; run Job B with identical prompts/refs sharing cacheDir
      t2iCount = 0;
      editCount = 0;
      const recB = new ConsoleRecorder(false);
      await runStateMachinePipeline(brief, path.join(dir, "cache-job-b"), recB, {
        autoApproveGates: false,
        imageCacheDir: sharedCacheDir,
      });
      recB.setGateDecision("SCRIPT_REVIEW", "approved");
      const resB = await runStateMachinePipeline(brief, path.join(dir, "cache-job-b"), recB, {
        autoApproveGates: false,
        imageCacheDir: sharedCacheDir,
      });

      expect(resB.state).toBe("KEYFRAME_REVIEW");
      expect(resB.keyframes).toHaveLength(5);
      for (const kf of resB.keyframes ?? []) {
        expect(await pngSize(kf)).toEqual({ width: REEL.width, height: REEL.height });
      }
      // Zero image API calls and zero image charges on cache hit!
      expect(t2iCount).toBe(0);
      expect(editCount).toBe(0);
      expect(recB.ledger.filter((l) => l.unit === "images")).toHaveLength(0);
    } finally {
      spyImg.mockRestore();
    }
  });
});

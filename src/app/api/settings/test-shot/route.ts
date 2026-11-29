import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import {
  assertWithinBudget,
  estimateVideoCostUsd,
  FIVE_SHOT_VIDU_EST_USD,
  getDbMonthSpendUsd,
  VIDU_PRICE_PER_SEC_USD,
} from "@/server/pipeline/budget";
import { runCachedVideoStep } from "@/server/pipeline/videoCache";
import { resolveVideoProvider } from "@/server/providers/videoResolver";
import { ProviderHttpError, redactSecret } from "@/server/providers/retry";
import { REEL } from "@/shared/schemas";

export const dynamic = "force-dynamic";

const DEFAULT_MOTION_PROMPT =
  "Smooth cinematic push-in shot, pixel art studio interior, volumetric lighting, subtle atmospheric dust particles";

async function ensureSampleFrames(testDir: string): Promise<{ frame1: string; frame2: string }> {
  await mkdir(testDir, { recursive: true });
  const f1 = path.join(testDir, "sample_f1.png");
  const f2 = path.join(testDir, "sample_f2.png");

  // Create two quick 1080x1920 test frames with ffmpeg if they don't exist
  try {
    await readFile(f1);
    await readFile(f2);
  } catch {
    await runFfmpeg([
      "-f", "lavfi",
      "-i", `color=c=#1e1b4b:s=${REEL.width}x${REEL.height}:d=0.1`,
      "-frames:v", "1",
      "-y",
      f1,
    ]);
    await runFfmpeg([
      "-f", "lavfi",
      "-i", `color=c=#047857:s=${REEL.width}x${REEL.height}:d=0.1`,
      "-frames:v", "1",
      "-y",
      f2,
    ]);
  }
  return { frame1: f1, frame2: f2 };
}

export async function POST(req: Request) {
  const e = env();
  try {
    const body = await req.json().catch(() => ({}));
    const rawPrompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const motionPrompt = rawPrompt.length >= 5 ? rawPrompt : DEFAULT_MOTION_PROMPT;
    const cameraMove = typeof body?.cameraMove === "string" ? body.cameraMove : "push-in";
    const seconds = 5; // standard test shot length

    const id = randomUUID();
    const testDir = path.join(dataDir(), "test-shots");
    await mkdir(testDir, { recursive: true });
    const outPath = path.join(testDir, `${id}.mp4`);
    const cacheDir = path.join(dataDir(), "jobs", ".video-cache");

    if (!e.MOCK_MODE && !e.VIDU_API_KEY && !e.GEMINI_API_KEY) {
      return Response.json(
        {
          error:
            "Neither VIDU_API_KEY nor GEMINI_API_KEY is set in .env (required when MOCK_MODE=false)",
        },
        { status: 400 },
      );
    }

    const { frame1, frame2 } = await ensureSampleFrames(testDir);
    // Explicit provider routing: when testing shot in live mode, test Vidu first (do NOT fall back silently)
    let videoProvider;
    let model: string;
    if (e.MOCK_MODE) {
      videoProvider = resolveVideoProvider({ mockMode: true });
      model = "mock-v1";
    } else if (body?.provider === "veo" || (!e.VIDU_API_KEY && e.GEMINI_API_KEY)) {
      videoProvider = resolveVideoProvider({ explicitProvider: "veo" });
      model = e.VEO_MODEL || e.GEMINI_VIDEO_MODEL || "veo-3.0-fast-generate-001";
    } else {
      // Vidu first, no automatic fallback
      videoProvider = resolveVideoProvider({ explicitProvider: "vidu" });
      model = e.VIDU_MODEL || "viduq1";
    }

    const result = await runCachedVideoStep({
      provider: videoProvider,
      model,
      cacheDir,
      outPath,
      firstFramePath: frame1,
      lastFramePath: frame2,
      prompt: motionPrompt,
      cameraMove,
      seconds,
      timeoutMs: e.VIDEO_TIMEOUT_MS,
      checkBudget: async (estUsd) => {
        if (e.MOCK_MODE) return;
        const mtdUsd = await getDbMonthSpendUsd(prisma);
        assertWithinBudget({
          mtdUsd,
          nextEstUsd: estUsd,
          fxUsdPhp: e.FX_USD_PHP,
          budgetCapPhp: e.BUDGET_CAP_PHP,
        });
      },
      recordCost: async (entry) => {
        if (e.MOCK_MODE) return;
        await prisma.ledgerEntry.create({
          data: {
            jobId: null,
            stageRunId: null,
            provider: entry.provider,
            model: entry.model,
            units: entry.units,
            estUsd: entry.estUsd,
            actualUsd: entry.actualUsd,
            status: "committed",
          },
        });
      },
    });

    const costUsd = e.MOCK_MODE ? 0 : result.actualUsd;
    const costPhp = Math.round(costUsd * e.FX_USD_PHP * 100) / 100;
    const estLiveUsd = estimateVideoCostUsd("vidu", seconds);
    const estLivePhp = Math.round(estLiveUsd * e.FX_USD_PHP * 100) / 100;

    return Response.json({
      ok: true,
      id,
      videoUrl: `/api/settings/test-shot?id=${id}`,
      mockMode: e.MOCK_MODE,
      provider: result.provider,
      model: result.model,
      durationSec: result.durationSec,
      cached: result.cached,
      costUsd,
      costPhp,
      estLiveUsd,
      estLivePhp,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecret(rawMsg);
    const status =
      err instanceof ProviderHttpError && err.status >= 400 && err.status < 600
        ? err.status
        : 500;
    return Response.json(
      {
        error: safeMsg,
        provider: err instanceof ProviderHttpError ? err.provider : undefined,
        status,
      },
      { status },
    );
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id || !/^[0-9a-fA-F-]+$/.test(id)) {
    return new Response("Invalid id", { status: 400 });
  }
  const filePath = path.join(dataDir(), "test-shots", `${id}.mp4`);
  try {
    const buf = await readFile(filePath);
    return new Response(buf, {
      headers: {
        "Content-Type": "video/mp4",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import {
  assertWithinBudget,
  BudgetExceededError,
  GEMINI_IMAGE_MODEL_DEFAULT,
  GEMINI_IMAGE_PRICE_USD,
  getDbMonthSpendUsd,
} from "@/server/pipeline/budget";
import { runCachedImageStep } from "@/server/pipeline/imageCache";
import { MockImageProvider } from "@/server/providers/mock";
import { realProviders } from "@/server/providers/real";
import { redactSecret } from "@/server/providers/retry";
import { REEL } from "@/shared/schemas";
import { FLAT_CUTAWAY_STYLE, STYLE_REF_IMAGE_PATH } from "@/shared/styleLock";

export const dynamic = "force-dynamic";

const DEFAULT_TEST_PROMPT = FLAT_CUTAWAY_STYLE;

export async function POST(req: Request) {
  const e = env();
  try {
    const body = await req.json().catch(() => ({}));
    const rawPrompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const prompt = rawPrompt.length >= 5 ? rawPrompt : DEFAULT_TEST_PROMPT;

    const id = randomUUID();
    const outPath = path.join(dataDir(), "test-keyframes", `${id}.png`);
    const cacheDir = path.join(dataDir(), "jobs", ".keyframe-cache");

    if (!e.MOCK_MODE && !e.GEMINI_API_KEY) {
      return Response.json(
        { error: "GEMINI_API_KEY is not set in .env (required when MOCK_MODE=false)" },
        { status: 400 },
      );
    }

    const imageProvider = e.MOCK_MODE ? new MockImageProvider() : realProviders.image.gemini;
    const model = e.MOCK_MODE
      ? "mock-v1"
      : e.GEMINI_IMAGE_MODEL || GEMINI_IMAGE_MODEL_DEFAULT;

    const result = await runCachedImageStep({
      provider: imageProvider,
      model,
      cacheDir,
      outPath,
      size: { width: REEL.width, height: REEL.height },
      mode: "t2i",
      promptOrInstruction: prompt,
      seed: 42016,
      negativePrompt: "text, letters, watermark, logo, people, faces, blurry",
      styleReferencePath: STYLE_REF_IMAGE_PATH,
      timeoutMs: e.IMAGE_TIMEOUT_MS,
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
    const estLivePhp = Math.round(GEMINI_IMAGE_PRICE_USD * e.FX_USD_PHP * 100) / 100;

    return Response.json({
      ok: true,
      id,
      imageUrl: `/api/settings/test-keyframe?id=${id}`,
      mockMode: e.MOCK_MODE,
      provider: result.provider,
      model: result.model,
      width: result.size.width,
      height: result.size.height,
      cached: result.cached,
      attempts: result.attempts,
      costUsd: Number(costUsd.toFixed(4)),
      costPhp,
      estLiveUsd: GEMINI_IMAGE_PRICE_USD,
      estLivePhp,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    const safeMsg = redactSecret(
      err instanceof Error ? err.message : String(err),
      e.GEMINI_API_KEY,
    );
    const status = err instanceof BudgetExceededError ? 402 : 500;
    return Response.json({ error: safeMsg }, { status });
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id") ?? "";
  if (!z.uuid().safeParse(id).success) {
    return new Response("Invalid id", { status: 400 });
  }

  const root = dataDir();
  const file = path.resolve(/*turbopackIgnore: true*/ path.join(root, "test-keyframes", `${id}.png`));
  if (!file.toLowerCase().startsWith(root.toLowerCase() + path.sep)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const bytes = await readFile(file);
    return new Response(bytes, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

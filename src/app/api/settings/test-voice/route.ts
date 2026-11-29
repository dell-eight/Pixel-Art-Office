import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir, env } from "@/server/env";
import {
  assertWithinBudget,
  ELEVENLABS_MODEL_DEFAULT,
  estimateTtsCostUsd,
  FIVE_BEAT_ELEVENLABS_EST_USD,
  getDbMonthSpendUsd,
} from "@/server/pipeline/budget";
import { runCachedTtsStep } from "@/server/pipeline/ttsCache";
import { resolveTtsProvider } from "@/server/providers/ttsResolver";
import { getConfiguredVoiceSettings } from "@/server/pipeline/voiceSettings";

export const dynamic = "force-dynamic";

const DEFAULT_TEST_TEXT =
  "Antigravity builds pixel-perfect short-form reels with autonomous AI agents.";

export async function POST(req: Request) {
  const e = env();
  try {
    const body = await req.json().catch(() => ({}));
    const rawText = typeof body?.text === "string" ? body.text.trim() : "";
    const text = rawText.length >= 3 ? rawText : DEFAULT_TEST_TEXT;

    const id = randomUUID();
    const outPath = path.join(dataDir(), "test-voice", `${id}.mp3`);
    const cacheDir = path.join(dataDir(), "jobs", ".tts-cache");

    if (!e.MOCK_MODE && !e.ELEVENLABS_API_KEY && !e.GEMINI_API_KEY) {
      return Response.json(
        { error: "Neither ELEVENLABS_API_KEY nor GEMINI_API_KEY is set in .env (required when MOCK_MODE=false)" },
        { status: 400 },
      );
    }

    const ttsProvider = resolveTtsProvider();
    const model = e.MOCK_MODE
      ? "mock-v1"
      : ttsProvider.name === "elevenlabs"
        ? e.ELEVENLABS_MODEL || ELEVENLABS_MODEL_DEFAULT
        : "gemini-2.5-flash-preview-tts";

    const configuredVoice = await getConfiguredVoiceSettings();
    const result = await runCachedTtsStep({
      provider: ttsProvider,
      model,
      cacheDir,
      outPath,
      text,
      voiceSpec: {
        stability: configuredVoice.stability,
        similarity: configuredVoice.similarity,
        style: configuredVoice.style,
        speakingRate: configuredVoice.speed,
        speed: configuredVoice.speed,
      },
      timeoutMs: e.AUDIO_TIMEOUT_MS,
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
    const estLiveUsd = estimateTtsCostUsd("elevenlabs", text.length);
    const estLivePhp = Math.round(estLiveUsd * e.FX_USD_PHP * 100) / 100;

    return Response.json({
      ok: true,
      id,
      audioUrl: `/api/settings/test-voice?id=${id}`,
      mockMode: e.MOCK_MODE,
      provider: result.provider,
      model: result.model,
      durationSec: result.durationSec,
      words: result.words,
      cached: result.cached,
      costUsd,
      costPhp,
      estLiveUsd,
      estLivePhp,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id || !/^[0-9a-fA-F-]{16,64}$/.test(id)) {
    return new Response("Invalid or missing id parameter", { status: 400 });
  }

  const audioPathMp3 = path.join(dataDir(), "test-voice", `${id}.mp3`);
  const audioPathWav = path.join(dataDir(), "test-voice", `${id}.wav`);

  try {
    const bytes = await readFile(audioPathMp3).catch(() => readFile(audioPathWav));
    const mime = (await readFile(audioPathMp3).catch(() => null)) ? "audio/mpeg" : "audio/wav";
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Cache-Control": "public, max-age=3600, immutable",
      },
    });
  } catch {
    return new Response("Test voice audio file not found", { status: 404 });
  }
}

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { runFfmpeg } from "@/server/ffmpeg";
import { REEL } from "@/shared/schemas";
import { pngSize } from "./mock";
import {
  ProviderHttpError,
  redactSecret,
  withProviderRetry,
  type ProviderRetryOptions,
} from "./retry";
import type { ImageProvider, ImageResult, ImageSize, TextProvider, TextRequest, TextResult } from "./types";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiClientOptions {
  apiKey?: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider">;
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
  inline_data?: { mime_type?: string; data?: string };
}

interface GeminiResponseJson {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: { code?: number; message?: string; status?: string };
}

function resolveApiKey(explicit?: string): string {
  const key = explicit ?? env().GEMINI_API_KEY;
  if (!key) {
    throw new Error("GEMINI_API_KEY is not set in .env (required when MOCK_MODE=false)");
  }
  return key;
}

function parseRetryAfterMs(headers: Headers): number | undefined {
  const ra = headers.get("retry-after");
  if (!ra) return undefined;
  const secs = Number(ra);
  if (Number.isFinite(secs) && secs >= 0) return Math.round(secs * 1000);
  const dt = Date.parse(ra);
  if (Number.isFinite(dt)) return Math.max(0, dt - Date.now());
  return undefined;
}

async function callGeminiOnce(
  model: string,
  apiKey: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  fetchFn: typeof fetch,
): Promise<GeminiResponseJson> {
  const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchFn(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const rawText = await res.text().catch(() => "");
    let errMsg = rawText.slice(0, 400) || res.statusText || "Request failed";
    try {
      const parsed = JSON.parse(rawText);
      if (parsed?.error?.message) errMsg = parsed.error.message;
    } catch {
      // use raw text snippet
    }
    throw new ProviderHttpError("gemini", res.status, redactSecret(errMsg, apiKey), parseRetryAfterMs(res.headers));
  }

  return (await res.json()) as GeminiResponseJson;
}

function isSeedUnsupportedError(err: unknown): boolean {
  return err instanceof ProviderHttpError && err.status === 400 && /seed/i.test(err.message);
}

/** Real Gemini text LLM adapter using REST generateContent + x-goog-api-key header + retry/timeout. */
export class GeminiTextProvider implements TextProvider {
  readonly name = "gemini";

  constructor(private readonly opts: GeminiClientOptions = {}) {}

  async generate(req: TextRequest): Promise<TextResult> {
    const t0 = Date.now();
    const e = env();
    const apiKey = resolveApiKey(this.opts.apiKey);
    const model = this.opts.model || e.GEMINI_TEXT_MODEL || "gemini-3.8-flash";
    const fetchFn = this.opts.fetchFn ?? fetch;

    const generationConfig: Record<string, unknown> = {
      responseMimeType: req.json ? "application/json" : "text/plain",
      thinkingConfig: { thinkingBudget: 0 },
    };
    if (typeof req.params?.temperature === "number") {
      generationConfig.temperature = req.params.temperature;
    }
    if (typeof req.params?.top_p === "number") {
      generationConfig.topP = req.params.top_p;
    }

    // Opt-in search grounding (Pocket Engineer anatomy research). The Gemini API cannot combine the search tool
    // with JSON mime mode, so the caller must ask for JSON in the prompt and parse the plain-text reply.
    const searchGrounding = req.params?.search_grounding === true;
    if (searchGrounding) generationConfig.responseMimeType = "text/plain";

    const userParts: Record<string, unknown>[] = [{ text: req.user }];
    if (req.inlineImages && req.inlineImages.length > 0) {
      for (const img of req.inlineImages) {
        userParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
    }

    const body: Record<string, unknown> = {
      ...(req.system.trim()
        ? { systemInstruction: { parts: [{ text: req.system }] } }
        : {}),
      contents: [{ role: "user", parts: userParts }],
      generationConfig,
      ...(searchGrounding ? { tools: [{ google_search: {} }] } : {}),
    };

    const { result } = await withProviderRetry(
      (signal) => callGeminiOnce(model, apiKey, body, signal, fetchFn),
      {
        provider: "gemini",
        maxAttempts: this.opts.retry?.maxAttempts ?? 3,
        initialDelayMs: this.opts.retry?.initialDelayMs ?? 1000,
        backoffFactor: this.opts.retry?.backoffFactor ?? 2,
        timeoutMs: this.opts.timeoutMs ?? e.TEXT_TIMEOUT_MS ?? 120_000,
      },
    );

    const parts = result.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((p) => p.text ?? "")
      .join("")
      .trim();
    if (!text) {
      throw new Error(`Gemini text response was empty (${result.candidates?.[0]?.finishReason ?? "unknown"})`);
    }

    const sources = searchGrounding
      ? [
          ...new Set(
            ((result.candidates?.[0] as { groundingMetadata?: { groundingChunks?: { web?: { uri?: string } }[] } } | undefined)
              ?.groundingMetadata?.groundingChunks ?? [])
              .map((c) => c.web?.uri)
              .filter((u): u is string => Boolean(u)),
          ),
        ]
      : undefined;
    const inputTokens = result.usageMetadata?.promptTokenCount ?? Math.ceil((req.system.length + req.user.length) / 4);
    const outputTokens = result.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4);
    const totalTokens = result.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens;

    return {
      text,
      meta: {
        provider: "gemini",
        model,
        unit: "tokens",
        units: totalTokens,
        inputTokens,
        outputTokens,
        latencyMs: Date.now() - t0,
        ...(sources ? { sources } : {}),
      },
    };
  }

  async generateText(req: { prompt: string; inlineImages?: { mimeType: string; data: string }[]; model?: string; temperature?: number }): Promise<{ text: string }> {
    const res = await this.generate({
      role: "visionAuditor",
      system: "",
      user: req.prompt,
      inlineImages: req.inlineImages,
      params: { temperature: req.temperature },
    });
    return { text: res.text };
  }
}

/** Real Gemini native image generation + chained editing adapter (1080x1920 9:16 PNG). */
export class GeminiImageProvider implements ImageProvider {
  readonly name = "gemini";

  constructor(private readonly opts: GeminiClientOptions = {}) {}

  private buildBody(parts: GeminiPart[], seed?: number, aspectRatio: string = "9:16", imageSize?: string): Record<string, unknown> {
    return {
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio, ...(imageSize ? { imageSize } : {}) },
        ...(seed !== undefined ? { seed } : {}),
      },
    };
  }

  private async runImageCall(
    parts: GeminiPart[],
    targetSize: ImageSize,
    outPath: string,
    seed?: number,
    externalSignal?: AbortSignal,
    pe: { imageSize?: string; keepNativeSize?: boolean } = {},
  ): Promise<ImageResult> {
    const t0 = Date.now();
    const e = env();
    const apiKey = resolveApiKey(this.opts.apiKey);
    const model = this.opts.model || e.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
    const fetchFn = this.opts.fetchFn ?? fetch;
    const aspectRatio =
      targetSize.width === targetSize.height
        ? "1:1"
        : targetSize.width > targetSize.height
          ? "16:9"
          : "9:16";

    const executeSingleAttempt = async (signal: AbortSignal): Promise<GeminiResponseJson> => {
      try {
        return await callGeminiOnce(model, apiKey, this.buildBody(parts, seed, aspectRatio, pe.imageSize), signal, fetchFn);
      } catch (err) {
        if (seed !== undefined && isSeedUnsupportedError(err)) {
          return callGeminiOnce(model, apiKey, this.buildBody(parts, undefined, aspectRatio, pe.imageSize), signal, fetchFn);
        }
        throw err;
      }
    };

    const json = externalSignal
      ? await executeSingleAttempt(externalSignal)
      : (
          await withProviderRetry((signal) => executeSingleAttempt(signal), {
            provider: "gemini",
            maxAttempts: this.opts.retry?.maxAttempts ?? 3,
            initialDelayMs: this.opts.retry?.initialDelayMs ?? 1000,
            backoffFactor: this.opts.retry?.backoffFactor ?? 2,
            timeoutMs: this.opts.timeoutMs ?? e.IMAGE_TIMEOUT_MS,
          })
        ).result;

    const respParts = json.candidates?.[0]?.content?.parts ?? [];
    let imageData: string | undefined;
    let imageMime = "image/png";
    for (const p of respParts) {
      const inl = p.inlineData;
      const inlSnake = p.inline_data;
      if (inl?.data) {
        imageData = inl.data;
        imageMime = inl.mimeType || "image/png";
        break;
      }
      if (inlSnake?.data) {
        imageData = inlSnake.data;
        imageMime = inlSnake.mime_type || "image/png";
        break;
      }
    }

    if (!imageData) {
      throw new Error(
        `Gemini image response missing image bytes (finishReason: ${json.candidates?.[0]?.finishReason ?? "unknown"})`,
      );
    }

    await mkdir(path.dirname(outPath), { recursive: true });
    const rawPath = `${outPath}.raw-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await writeFile(rawPath, Buffer.from(imageData, "base64"));

    try {
      let alreadyExact = false;
      if (imageMime.toLowerCase() === "image/png") {
        try {
          const actual = await pngSize(rawPath);
          if (pe.keepNativeSize) {
            // Pocket Engineer: keep the native size so the real resolution ceiling stays visible.
            targetSize = actual;
            alreadyExact = true;
          } else alreadyExact = actual.width === targetSize.width && actual.height === targetSize.height;
        } catch {
          alreadyExact = false;
        }
      }

      if (alreadyExact) {
        await rm(outPath, { force: true }).catch(() => {});
        await rename(rawPath, outPath);
      } else {
        await runFfmpeg([
          "-i",
          rawPath,
          "-vf",
          `scale=${targetSize.width}:${targetSize.height}:force_original_aspect_ratio=increase,crop=${targetSize.width}:${targetSize.height}`,
          "-frames:v",
          "1",
          outPath,
        ]);
      }
    } finally {
      await rm(rawPath, { force: true }).catch(() => {});
    }

    const inputTokens = json.usageMetadata?.promptTokenCount ?? 258;
    const outputTokens = json.usageMetadata?.candidatesTokenCount ?? 1290;

    return {
      path: outPath,
      size: targetSize,
      meta: {
        provider: "gemini",
        model,
        unit: "images",
        units: 1,
        inputTokens,
        outputTokens,
        latencyMs: Date.now() - t0,
      },
    };
  }

  async textToImage(req: {
    prompt: string;
    size: ImageSize;
    outPath: string;
    seed?: number;
    negativePrompt?: string;
    styleBibleSummary?: string;
    styleReferencePath?: string;
    referencePaths?: string[];
    imageSize?: string;
    keepNativeSize?: boolean;
    signal?: AbortSignal;
  }): Promise<ImageResult> {
    const parts: GeminiPart[] = [];

    for (const refPath of req.referencePaths ?? []) {
      const bytes = await readFile(refPath);
      parts.push({ inlineData: { mimeType: "image/png", data: bytes.toString("base64") } });
    }

    if (req.styleReferencePath) {
      try {
        const refBytes = await readFile(req.styleReferencePath);
        parts.push({
          inlineData: { mimeType: "image/png", data: refBytes.toString("base64") },
        });
      } catch {
        // style reference file not found or unreadable, continue with text prompt
      }
    }

    const sections = [
      req.referencePaths?.length
        ? "The attached image(s) are approved references for this episode: match the same machine, style, background and lighting."
        : "",
      req.styleReferencePath
        ? "STYLE REFERENCE: Match the art style of the reference image exactly; do not copy its objects."
        : "",
      req.styleBibleSummary ? req.styleBibleSummary : "",
      req.prompt,
      `Frame size ${req.size.width}x${req.size.height}${req.size.width === req.size.height ? " square 1:1" : req.size.width > req.size.height ? " horizontal 16:9" : " vertical 9:16"}.`,
      req.negativePrompt ? `Strictly avoid: ${req.negativePrompt}.` : "",
    ].filter(Boolean);

    parts.push({ text: sections.join("\n") });

    return this.runImageCall(
      parts,
      req.size,
      req.outPath,
      req.seed,
      req.signal,
      { imageSize: req.imageSize, keepNativeSize: req.keepNativeSize },
    );
  }

  async editImage(req: {
    inputPath: string;
    instruction: string;
    outPath: string;
    neighborAfterPath?: string;
    size?: ImageSize;
    seed?: number;
    negativePrompt?: string;
    styleBibleSummary?: string;
    styleReferencePath?: string;
    referencePaths?: string[];
    imageSize?: string;
    keepNativeSize?: boolean;
    signal?: AbortSignal;
  }): Promise<ImageResult> {
    const targetSize = req.size ?? { width: REEL.width, height: REEL.height };
    const prevBytes = await readFile(req.inputPath);
    const parts: GeminiPart[] = [];

    // Image 1 is the primary frame to be edited
    parts.push({
      inlineData: { mimeType: "image/png", data: prevBytes.toString("base64") },
    });

    if (req.styleReferencePath) {
      try {
        const refBytes = await readFile(req.styleReferencePath);
        parts.push({
          inlineData: { mimeType: "image/png", data: refBytes.toString("base64") },
        });
      } catch {
        // optional style reference file missing
      }
    }

    if (req.neighborAfterPath) {
      const nextBytes = await readFile(req.neighborAfterPath);
      parts.push({
        inlineData: { mimeType: "image/png", data: nextBytes.toString("base64") },
      });
    }

    for (const refPath of req.referencePaths ?? []) {
      const bytes = await readFile(refPath);
      parts.push({ inlineData: { mimeType: "image/png", data: bytes.toString("base64") } });
    }

    const instructions = [
      "Edit Image 1 (the immediately preceding keyframe).",
      "Keep the exact camera angle, framing, color palette, lighting, structural shell, and every existing object of Image 1 identical.",
      req.styleReferencePath
        ? "The second attached image is ONLY for rendering style: do not copy its objects or composition into Image 1."
        : "",
      req.neighborAfterPath
        ? "Another reference image (the immediately following keyframe) is also attached: ensure this frame bridges cleanly from Image 1 without losing or drifting shared geometry."
        : "",
      req.styleBibleSummary ? req.styleBibleSummary : "",
      `Apply ONLY this change: ${req.instruction}`,
      req.negativePrompt ? `Strictly avoid: ${req.negativePrompt}.` : "",
      "Do not add text, letters, watermarks, or extra unrelated items.",
    ].filter(Boolean);

    parts.push({ text: instructions.join("\n") });
    return this.runImageCall(parts, targetSize, req.outPath, req.seed, req.signal, {
      imageSize: req.imageSize,
      keepNativeSize: req.keepNativeSize,
    });
  }
}

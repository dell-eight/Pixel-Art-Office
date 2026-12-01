import { env } from "@/server/env";
import { createOpenAiClient } from "@/server/providers/openai";

/**
 * The one thing the studio's AI desks need from a language model. OpenAI implements it today; another provider
 * can be dropped in without touching the desks, and tests pass a fake.
 */
export interface ModelImage {
  mime: "image/png" | "image/jpeg";
  base64: string;
}

export interface ModelRequest {
  /** which desk is calling (recorded with the usage) */
  desk: string;
  system: string;
  user: string;
  images?: ModelImage[];
  /** ask for one JSON object back */
  json?: boolean;
  /** pick the model: "draw" uses PE_STUDIO_MODEL_DRAW, everything else PE_STUDIO_MODEL_TEXT */
  tier?: "text" | "draw";
  maxOutputTokens?: number;
}

export interface ModelUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** estimated US$ at the configured per-million-token prices */
  estUsd: number;
}

export interface ModelResult {
  text: string;
  usage: ModelUsage;
}

export interface PeModel {
  complete(req: ModelRequest): Promise<ModelResult>;
}

export function estimateUsd(inputTokens: number, outputTokens: number): number {
  const e = env();
  return (inputTokens * e.PE_STUDIO_USD_PER_MTOK_IN + outputTokens * e.PE_STUDIO_USD_PER_MTOK_OUT) / 1_000_000;
}

/** OpenAI chat completions. Throws a clear error when OPENAI_API_KEY is not set. */
export function openAiModel(): PeModel {
  return {
    async complete(req) {
      const e = env();
      const client = createOpenAiClient();
      const model = req.tier === "draw" ? e.PE_STUDIO_MODEL_DRAW : e.PE_STUDIO_MODEL_TEXT;
      const userContent: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = [
        { type: "text", text: req.user },
        ...(req.images ?? []).map((i) => ({ type: "image_url" as const, image_url: { url: `data:${i.mime};base64,${i.base64}` } })),
      ];
      const res = await client.chat.completions.create(
        {
          model,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: userContent },
          ],
          ...(req.json ? { response_format: { type: "json_object" as const } } : {}),
          ...(req.maxOutputTokens ? { max_completion_tokens: req.maxOutputTokens } : {}),
        },
        { timeout: e.TEXT_TIMEOUT_MS * (req.tier === "draw" ? 3 : 1) },
      );
      const choice = res.choices[0];
      if (choice?.finish_reason === "length") throw new Error(`${model} stopped at the output limit before finishing (${req.desk}).`);
      const text = choice?.message?.content ?? "";
      if (!text.trim()) throw new Error(`${model} returned no text (${req.desk}).`);
      const inputTokens = res.usage?.prompt_tokens ?? 0;
      const outputTokens = res.usage?.completion_tokens ?? 0;
      return { text, usage: { model, inputTokens, outputTokens, estUsd: estimateUsd(inputTokens, outputTokens) } };
    },
  };
}

/** Parse a model's JSON answer, tolerating a ```json fence around it. */
export function parseJsonAnswer(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(t);
}

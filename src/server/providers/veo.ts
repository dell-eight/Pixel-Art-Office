import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { estimateVideoCostUsd } from "@/server/pipeline/budget";
import {
  ProviderHttpError,
  redactSecret,
  type ProviderRetryOptions,
} from "./retry";
import type {
  CallMeta,
  VideoCapabilities,
  VideoJobStatus,
  VideoProvider,
  VideoRequest,
} from "./types";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export interface VeoClientOptions {
  apiKey?: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider">;
}

function resolveApiKey(explicit?: string): string {
  const key = explicit ?? env().GEMINI_API_KEY;
  if (!key) {
    throw new Error("GEMINI_API_KEY is not set in .env (required for Veo video fallback)");
  }
  return key;
}

export class VeoVideoProvider implements VideoProvider {
  readonly name = "veo";
  private jobMetadata = new Map<string, { req: VideoRequest; t0: number }>();

  constructor(private readonly opts: VeoClientOptions = {}) {}

  capabilities(): VideoCapabilities {
    return {
      firstLastFrame: false,
      minSeconds: 2,
      maxSeconds: 8,
      aspectRatios: ["9:16"],
      maxResolution: { width: 1080, height: 1920 },
    };
  }

  async submit(req: VideoRequest): Promise<string> {
    const e = env();
    const apiKey = resolveApiKey(this.opts.apiKey);
    const model = this.opts.model || e.VEO_MODEL || e.GEMINI_VIDEO_MODEL || "veo-3.0-fast-generate-001";
    const fetchFn = this.opts.fetchFn ?? fetch;

    const firstBytes = await readFile(req.firstFramePath);
    const firstB64 = firstBytes.toString("base64");

    const body = {
      prompt: req.prompt,
      image: {
        bytesBase64Encoded: firstB64,
        mimeType: "image/png",
      },
      parameters: {
        aspectRatio: "9:16",
        durationSeconds: Math.round(req.seconds),
      },
    };

    let res: Response;
    try {
      res = await fetchFn(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:predictLongRunning`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (networkErr) {
      throw new Error(redactSecret(networkErr instanceof Error ? networkErr.message : String(networkErr), apiKey));
    }

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let errMsg = raw.slice(0, 500) || res.statusText || "Veo submit failed";
      try {
        const json = JSON.parse(raw);
        if (json?.error?.message) errMsg = json.error.message;
      } catch {
        // use raw snippet
      }
      throw new ProviderHttpError("veo", res.status, redactSecret(errMsg, apiKey));
    }

    const data = await res.json();
    const operationName = data.name || `veo-op-${Date.now()}`;
    this.jobMetadata.set(operationName, { req, t0: Date.now() });
    return operationName;
  }

  async poll(jobId: string): Promise<VideoJobStatus> {
    const meta = this.jobMetadata.get(jobId);
    if (!meta) {
      return { state: "failed", error: `unknown job ${jobId}` };
    }

    const apiKey = resolveApiKey(this.opts.apiKey);
    const fetchFn = this.opts.fetchFn ?? fetch;

    let res: Response;
    try {
      res = await fetchFn(`${GEMINI_API_BASE}/${encodeURIComponent(jobId)}`, {
        headers: { "x-goog-api-key": apiKey },
      });
    } catch (err) {
      return { state: "failed", error: redactSecret(err instanceof Error ? err.message : String(err), apiKey) };
    }

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      return { state: "failed", error: redactSecret(raw.slice(0, 300) || res.statusText, apiKey) };
    }

    const data = await res.json();
    if (data.done) {
      if (data.error) {
        return {
          state: "failed",
          error: redactSecret(data.error.message || "Veo operation failed", apiKey),
        };
      }

      const videoUri =
        data.response?.generatedVideos?.[0]?.video?.uri ||
        data.response?.videos?.[0]?.uri;

      if (videoUri) {
        const dlRes = await fetchFn(`${videoUri}&key=${apiKey}`);
        const arrayBuf = await dlRes.arrayBuffer();
        await mkdir(path.dirname(meta.req.outPath), { recursive: true });
        await writeFile(meta.req.outPath, Buffer.from(arrayBuf));
      }

      const callMeta: CallMeta = {
        provider: "veo",
        model: this.opts.model || env().VEO_MODEL || env().GEMINI_VIDEO_MODEL || "veo-3.0-fast-generate-001",
        units: meta.req.seconds,
        unit: "seconds",
        latencyMs: Date.now() - meta.t0,
        estUsd: estimateVideoCostUsd("veo", meta.req.seconds),
      };

      return { state: "succeeded", path: meta.req.outPath, meta: callMeta };
    }

    return { state: "running", progress: 50 };
  }
}

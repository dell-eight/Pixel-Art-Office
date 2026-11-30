import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { estimateVideoCostUsd } from "@/server/pipeline/budget";
import { getViduResolution, snapViduDuration } from "@/server/pricing";
import {
  ProviderHttpError,
  redactSecret,
  withProviderRetry,
  type ProviderRetryOptions,
} from "./retry";
import type {
  CallMeta,
  VideoCapabilities,
  VideoJobStatus,
  VideoProvider,
  VideoRequest,
} from "./types";

const VIDU_API_BASE = (process.env.VIDU_API_BASE || "https://api.vidu.com").replace(/\/v1\/?$/, "");

export interface ViduClientOptions {
  apiKey?: string;
  model?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  retry?: Omit<ProviderRetryOptions, "provider">;
}

function resolveApiKey(explicit?: string): string {
  const key = explicit ?? env().VIDU_API_KEY;
  if (!key) {
    throw new Error("VIDU_API_KEY is not set in .env (required for real Vidu video generation)");
  }
  return key;
}

export class ViduStartEndVideoProvider implements VideoProvider {
  readonly name = "vidu";
  private jobMetadata = new Map<string, { req: VideoRequest; requestedDuration: number; t0: number }>();

  constructor(private readonly opts: ViduClientOptions = {}) {}

  capabilities(): VideoCapabilities {
    return {
      firstLastFrame: true,
      minSeconds: 2,
      maxSeconds: 10,
      aspectRatios: ["9:16"],
      maxResolution: { width: 1080, height: 1920 },
    };
  }

  async submit(req: VideoRequest): Promise<string> {
    const e = env();
    const apiKey = resolveApiKey(this.opts.apiKey);
    const model = this.opts.model || e.VIDU_MODEL || "viduq1";
    let requestedDuration = snapViduDuration(model, req.seconds);
    const normModel = model.toLowerCase();
    if (normModel.includes("viduq1") || normModel.includes("vidu-v1")) {
      requestedDuration = 5;
    } else if (normModel.includes("vidu2") || normModel.includes("viduq2")) {
      requestedDuration = 4;
    }
    const resolution = getViduResolution(model, req.resolution ?? "1080p");
    const fetchFn = this.opts.fetchFn ?? fetch;

    const [firstBytes, lastBytes] = await Promise.all([
      readFile(req.firstFramePath),
      readFile(req.lastFramePath),
    ]);

    const firstB64 = `data:image/png;base64,${firstBytes.toString("base64")}`;
    const lastB64 = `data:image/png;base64,${lastBytes.toString("base64")}`;

    const body = {
      model,
      images: [firstB64, lastB64],
      prompt: req.prompt,
      duration: requestedDuration,
      resolution,
      movement_amplitude: "auto",
    };

    const authHeader =
      apiKey.startsWith("Token ") || apiKey.startsWith("Bearer ")
        ? apiKey
        : `Token ${apiKey}`;

    let res: Response;
    try {
      res = await fetchFn(`${VIDU_API_BASE}/ent/v2/start-end2video`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
        },
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (networkErr) {
      throw new Error(redactSecret(networkErr instanceof Error ? networkErr.message : String(networkErr), apiKey));
    }

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let errMsg = raw.slice(0, 1000) || res.statusText || "Vidu submit failed";
      try {
        const json = JSON.parse(raw);
        if (json?.message) errMsg = `${json.message}${json.reason ? ` (${json.reason})` : ""}`;
        else if (json?.error) errMsg = typeof json.error === "string" ? json.error : JSON.stringify(json.error);
        if (json?.valid_models || json?.models) {
          errMsg += ` (Available models: ${JSON.stringify(json.valid_models || json.models)})`;
        }
      } catch {
        // use raw snippet
      }

      // If duration is invalid on first attempt, retry once with duration 5
      if (res.status === 400 && errMsg.includes("duration is invalid") && requestedDuration !== 5) {
        try {
          body.duration = 5;
          const retryRes = await fetchFn(`${VIDU_API_BASE}/ent/v2/start-end2video`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: authHeader,
            },
            body: JSON.stringify(body),
            signal: req.signal,
          });
          if (retryRes.ok) {
            const retryData = await retryRes.json();
            const taskId =
              retryData.task_id ||
              retryData.id ||
              retryData.output?.task_id ||
              retryData.data?.task_id ||
              `vidu-${Date.now()}`;
            this.jobMetadata.set(taskId, { req, requestedDuration: 5, t0: Date.now() });
            return taskId;
          }
        } catch {
          // ignore retry failure and throw original error
        }
      }

      throw new ProviderHttpError("vidu", res.status, redactSecret(errMsg, apiKey));
    }

    const data = await res.json();
    const taskId =
      data.task_id ||
      data.id ||
      data.output?.task_id ||
      data.data?.task_id ||
      `vidu-${Date.now()}`;
    this.jobMetadata.set(taskId, { req, requestedDuration, t0: Date.now() });
    return taskId;
  }

  async poll(jobId: string): Promise<VideoJobStatus> {
    const meta = this.jobMetadata.get(jobId);
    if (!meta) {
      return { state: "failed", error: `unknown job ${jobId}` };
    }

    const apiKey = resolveApiKey(this.opts.apiKey);
    const fetchFn = this.opts.fetchFn ?? fetch;

    const authHeader =
      apiKey.startsWith("Token ") || apiKey.startsWith("Bearer ")
        ? apiKey
        : `Token ${apiKey}`;

    let res: Response;
    try {
      res = await fetchFn(`${VIDU_API_BASE}/ent/v2/tasks/${encodeURIComponent(jobId)}/creations`, {
        headers: { Authorization: authHeader },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      // Network hiccup / intermittent connect timeout on dual-IP DNS: keep polling!
      return { state: "running", progress: 50 };
    }

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      return { state: "failed", error: redactSecret(raw.slice(0, 500) || res.statusText, apiKey) };
    }

    const data = await res.json();
    const status = (data.state || data.status || "").toLowerCase();

    if (status === "succeeded" || status === "success") {
      const downloadUrl =
        data.creations?.[0]?.url ||
        data.video_url ||
        data.output?.url ||
        data.url;
      if (downloadUrl) {
        const dlRes = await fetchFn(downloadUrl);
        const arrayBuf = await dlRes.arrayBuffer();
        await mkdir(path.dirname(meta.req.outPath), { recursive: true });
        await writeFile(meta.req.outPath, Buffer.from(arrayBuf));
      }

      const callMeta: CallMeta = {
        provider: "vidu",
        model: this.opts.model || env().VIDU_MODEL || "viduq1",
        units: meta.requestedDuration,
        unit: "seconds",
        latencyMs: Date.now() - meta.t0,
        estUsd: estimateVideoCostUsd("vidu", meta.requestedDuration),
      };

      return { state: "succeeded", path: meta.req.outPath, meta: callMeta };
    }

    if (status === "failed") {
      return {
        state: "failed",
        error: redactSecret(data.err_code || data.error || data.message || "Vidu task generation failed", apiKey),
      };
    }

    return { state: "running", progress: data.progress ?? 50 };
  }
}

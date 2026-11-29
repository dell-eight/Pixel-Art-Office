/** Redacts any accidental API key echo from provider error messages before logging/displaying. */
export function redactSecret(message: string, secret?: string): string {
  let clean = message;
  if (secret && secret.length >= 6) {
    clean = clean.split(secret).join("[REDACTED]");
  }
  return clean
    .replace(/(key=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/vidu_[A-Za-z0-9_-]{8,}/gi, "[REDACTED]")
    .replace(/AIzaSy[A-Za-z0-9_-]{10,}/g, "[REDACTED]");
}

export class ProviderHttpError extends Error {
  public readonly retryable: boolean;

  constructor(
    public readonly provider: string,
    public readonly status: number,
    message: string,
    public readonly retryAfterMs?: number,
  ) {
    super(`${provider} HTTP ${status}: ${message}`);
    this.name = "ProviderHttpError";
    this.retryable = status === 429 || (status >= 500 && status <= 599);
  }
}

export class ProviderTimeoutError extends Error {
  constructor(
    public readonly provider: string,
    public readonly timeoutMs: number,
  ) {
    super(`${provider} request timed out after ${timeoutMs}ms`);
    this.name = "ProviderTimeoutError";
  }
}

export function isRetryableProviderError(err: unknown): boolean {
  if (err instanceof ProviderHttpError) return err.retryable;
  if (err instanceof ProviderTimeoutError) return true;
  if (err instanceof TypeError) return true;
  if (err && typeof err === "object" && "name" in err && (err as { name?: string }).name === "AbortError") {
    return true;
  }
  return false;
}

export interface ProviderRetryOptions {
  provider: string;
  maxAttempts?: number;
  initialDelayMs?: number;
  backoffFactor?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  onRetry?: (attempt: number, error: unknown, waitMs: number) => void | Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Executes an async provider call with a per-attempt AbortSignal timeout
 * and exponential backoff retries on 429, 5xx, network errors, and timeouts.
 */
export async function withProviderRetry<T>(
  op: (signal: AbortSignal, attempt: number) => Promise<T>,
  opts: ProviderRetryOptions,
): Promise<{ result: T; attempts: number }> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const initialDelayMs = Math.max(0, opts.initialDelayMs ?? 1000);
  const backoffFactor = Math.max(1, opts.backoffFactor ?? 2);
  const maxDelayMs = opts.maxDelayMs ?? 15_000;
  const timeoutMs = Math.max(1, opts.timeoutMs ?? 45_000);

  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new ProviderTimeoutError(opts.provider, timeoutMs));
    }, timeoutMs);

    try {
      const opPromise = op(controller.signal, attempt);
      const timeoutRace = new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(new ProviderTimeoutError(opts.provider, timeoutMs)),
          { once: true },
        );
      });
      const result = await Promise.race([opPromise, timeoutRace]);
      clearTimeout(timer);
      return { result, attempts: attempt };
    } catch (rawErr) {
      clearTimeout(timer);
      const err =
        timedOut || (controller.signal.aborted && !(rawErr instanceof ProviderHttpError))
          ? new ProviderTimeoutError(opts.provider, timeoutMs)
          : rawErr;
      lastErr = err;

      if (!isRetryableProviderError(err) || attempt >= maxAttempts) {
        throw err;
      }

      const expDelay = Math.round(initialDelayMs * backoffFactor ** (attempt - 1));
      const retryAfter = err instanceof ProviderHttpError ? err.retryAfterMs ?? 0 : 0;
      const waitMs = Math.min(maxDelayMs, Math.max(expDelay, retryAfter));
      await opts.onRetry?.(attempt, err, waitMs);
      if (waitMs > 0) await sleep(waitMs);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { ffmpegPath } from "@/server/ffmpeg";

export interface ExecOptions {
  cwd: string;
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** called for every output line (stdout and stderr), already trimmed */
  onLine?: (line: string) => void;
}

export interface ExecResult {
  code: number | null;
  /** last output lines, for error messages */
  tail: string[];
  timedOut: boolean;
  cancelled: boolean;
}

/** PATH with the bundled ffmpeg first: the film scripts call a bare `ffmpeg`. */
export function envWithFfmpeg(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  let ffDir = "";
  try {
    ffDir = path.dirname(ffmpegPath());
  } catch {
    /* fall back to whatever is on PATH */
  }
  return { ...process.env, ...extra, [pathKey]: [ffDir, process.env[pathKey]].filter(Boolean).join(path.delimiter) };
}

/** Kill a process and everything it started (the renderer starts browsers and ffmpeg workers). */
export function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-pid, "SIGKILL");
  } catch {
    /* already gone */
  }
}

/** Run a program without a shell, streaming its lines. Never throws for a non-zero exit: read `code`. */
export function run(file: string, args: string[], opts: ExecOptions): Promise<ExecResult> {
  return new Promise((resolve) => {
    const tail: string[] = [];
    let timedOut = false;
    let cancelled = false;
    const child = spawn(file, args, {
      cwd: opts.cwd,
      env: opts.env as NodeJS.ProcessEnv,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const feed = (buf: Buffer, carry: { s: string }) => {
      carry.s += buf.toString("utf8");
      const parts = carry.s.split(/\r?\n|\r/);
      carry.s = parts.pop() ?? "";
      for (const raw of parts) {
        const line = raw.trim();
        if (!line) continue;
        tail.push(line);
        if (tail.length > 40) tail.shift();
        opts.onLine?.(line);
      }
    };
    const out = { s: "" };
    const err = { s: "" };
    child.stdout.on("data", (b: Buffer) => feed(b, out));
    child.stderr.on("data", (b: Buffer) => feed(b, err));

    const stop = () => killTree(child.pid);
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          stop();
        }, opts.timeoutMs)
      : null;
    const onAbort = () => {
      cancelled = true;
      stop();
    };
    if (opts.signal?.aborted) onAbort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    const done = (code: number | null) => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      for (const c of [out, err]) if (c.s.trim()) tail.push(c.s.trim());
      resolve({ code, tail, timedOut, cancelled });
    };
    child.on("error", (e) => {
      tail.push(String(e.message));
      done(null);
    });
    child.on("close", (code) => done(code));
  });
}

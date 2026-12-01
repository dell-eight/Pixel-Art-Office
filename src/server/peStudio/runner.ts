import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { env } from "@/server/env";
import { ffmpegPath, runFfprobe } from "@/server/ffmpeg";
import { RUN_STAGES, RUN_STAGE_INFO, type RunStageId, type RunState, type StageState } from "@/shared/peStudio";
import { activeRuns, anyRunning, emitRunEvent } from "./activity";
import { envWithFfmpeg, run } from "./exec";
import { syncPostFiles } from "./filmFiles";
import { findFinalVideo, readStudioState, writeStudioState } from "./films";
import { runQc } from "./qc";
import { finalName, lemoLibDir, nextStage, parseBuildSh, readScript, RENDER_SCRIPT, stageBlockers, VOICE_SKILL_DIR, voiceChars } from "./stagePlan";

/**
 * Runs a film folder's own scripts as stages: voice (paid) -> sound -> render -> checks. No AI model is involved.
 * It runs inside the server process, like the weekly batch steps; only one film runs at a time (a render uses every core).
 * Progress goes to the studio event bus and to `.pe-studio.json` in the film folder, so a reload shows where it is.
 */

export class RunError extends Error {
  constructor(
    message: string,
    readonly status: 409 | 422 = 422,
  ) {
    super(message);
  }
}

export interface StartOptions {
  from?: RunStageId;
  /** the caller confirmed spending ElevenLabs credits */
  allowPaid?: boolean;
}

const STAGE_TIMEOUT_MS: Record<RunStageId, number> = {
  voice: 5 * 60_000,
  sound: 5 * 60_000,
  render: 30 * 60_000,
  qc: 5 * 60_000,
};

// Series voice settings (see .claude/skills/pocket-engineer-reel-editor/voice/VOICE.md): lower stability = more expressive.
const VOICE_ENV = { EL_STABILITY: "0.25", EL_STYLE: "0.35" };

/** Validate and start a run. Returns at once; the stages run in the background. */
export function startRun(name: string, dir: string, opts: StartOptions = {}): RunState {
  const gate = readStudioState(dir).gate1;
  if (gate && gate.status !== "approved") throw new RunError("Approve the script at Gate 1 before running anything.");
  const busy = anyRunning();
  if (busy) throw new RunError(`"${busy}" is already running. One film at a time.`, 409);

  const from = opts.from ?? nextStage(dir);
  if (!from) throw new RunError("Everything is up to date. Pick a stage to run it again.", 409);
  const wanted = RUN_STAGES.slice(RUN_STAGES.indexOf(from));
  // run the stages whose files are there and stop at the first that is missing something (a new film has no page yet)
  const blocked = wanted.find((s) => stageBlockers(dir, s).length > 0);
  const stages = blocked ? wanted.slice(0, wanted.indexOf(blocked)) : wanted;
  if (stages.length === 0 && blocked) {
    throw new RunError(
      `${RUN_STAGE_INFO[blocked].label} cannot run yet (missing: ${stageBlockers(dir, blocked).join(", ")}). Older folders use a different layout; new films get these files from the Animator desk.`,
    );
  }

  if (stages.includes("voice")) {
    if (!opts.allowPaid) throw new RunError("The voice stage uses ElevenLabs credits. Confirm to run it.");
    if (!env().ELEVENLABS_API_KEY) throw new RunError("ELEVENLABS_API_KEY is not set in .env.");
    if (voiceChars(dir) === 0) throw new RunError("script.json has no lines to speak.");
    if (!readScript(dir)?.voiceId) throw new RunError('script.json has no "voiceId".');
  }
  if (stages.includes("render") && !fs.existsSync(RENDER_SCRIPT())) {
    throw new RunError(`The Lemo render script was not found at ${RENDER_SCRIPT()}. Set LEMO_LIB_DIR in .env.`);
  }

  const state: RunState = {
    id: randomUUID(),
    status: "running",
    startedAt: new Date().toISOString(),
    stages: RUN_STAGES.map((id) => ({
      id,
      status: stages.includes(id) ? "pending" : "skipped",
      ...(id === blocked || (blocked && wanted.indexOf(id) > wanted.indexOf(blocked))
        ? { message: `Needs ${stageBlockers(dir, id).join(", ") || "the stage before it"}` }
        : {}),
    })),
    log: [],
  };
  const abort = new AbortController();
  activeRuns().set(name, { runId: state.id, abort });
  save(dir, state);
  emitRunEvent({ type: "run:start", film: name, status: "running", message: `Run started from ${RUN_STAGE_INFO[from].label}` });
  void execute(name, dir, state, stages, abort.signal).catch((e) => console.error(`PE Studio run for ${name} crashed:`, e));
  return state;
}

export function cancelRun(name: string): boolean {
  const a = activeRuns().get(name);
  if (!a) return false;
  a.abort.abort();
  return true;
}

function save(dir: string, run: RunState): void {
  writeStudioState(dir, { ...readStudioState(dir), run });
}

async function execute(name: string, dir: string, state: RunState, stages: readonly RunStageId[], signal: AbortSignal): Promise<void> {
  const secrets = [env().ELEVENLABS_API_KEY].filter((s): s is string => !!s && s.length >= 6);
  const clean = (line: string) => secrets.reduce((l, s) => l.split(s).join("[REDACTED]"), line);
  const stageOf = (id: RunStageId): StageState => state.stages.find((s) => s.id === id)!;

  const pushLog = (line: string) => {
    state.log.push(clean(line));
    if (state.log.length > 120) state.log.splice(0, state.log.length - 120);
  };

  let lastEmit = 0;
  const ctx = {
    dir,
    signal,
    progress: (stage: RunStageId, pct: number | undefined, message: string) => {
      const st = stageOf(stage);
      if (pct !== undefined) st.progress = pct;
      const now = Date.now();
      if (now - lastEmit < 500) return;
      lastEmit = now;
      emitRunEvent({ type: "stage:progress", film: name, stage, progress: st.progress, message: clean(message) });
    },
    line: (stage: RunStageId, line: string) => {
      pushLog(line);
      ctx.progress(stage, undefined, line);
    },
  };

  try {
    for (const id of stages) {
      const st = stageOf(id);
      st.status = "running";
      st.startedAt = new Date().toISOString();
      save(dir, state);
      emitRunEvent({ type: "stage:start", film: name, stage: id, status: "running", message: `${RUN_STAGE_INFO[id].label}: ${RUN_STAGE_INFO[id].what}` });

      let message: string;
      try {
        message = await STAGE_RUNNERS[id](ctx);
      } catch (e) {
        st.status = "failed";
        st.finishedAt = new Date().toISOString();
        const cancelled = signal.aborted;
        st.message = cancelled ? "Cancelled" : clean(e instanceof Error ? e.message : String(e));
        state.status = cancelled ? "cancelled" : "failed";
        state.error = cancelled ? undefined : st.message;
        emitRunEvent({ type: "stage:end", film: name, stage: id, status: "failed", message: st.message, level: cancelled ? "warn" : "error" });
        return;
      }
      st.status = "done";
      st.progress = 1;
      st.finishedAt = new Date().toISOString();
      st.message = clean(message);
      save(dir, state);
      emitRunEvent({ type: "stage:end", film: name, stage: id, status: "done", message: st.message });
    }
    state.status = "done";
  } finally {
    state.finishedAt = new Date().toISOString();
    activeRuns().delete(name);
    save(dir, state);
    emitRunEvent({
      type: "run:end",
      film: name,
      status: state.status,
      message: state.status === "done" ? "All stages finished" : state.status === "cancelled" ? "Run cancelled" : `Run failed: ${state.error ?? "see the log"}`,
      level: state.status === "done" ? "info" : state.status === "cancelled" ? "warn" : "error",
    });
  }
}

interface Ctx {
  dir: string;
  signal: AbortSignal;
  progress: (stage: RunStageId, pct: number | undefined, message: string) => void;
  line: (stage: RunStageId, line: string) => void;
}

/** Run `node <script>` in the film folder; throws with the output tail on failure. */
async function node(ctx: Ctx, stage: RunStageId, script: string, extraEnv: Record<string, string | undefined> = {}): Promise<void> {
  const r = await run(process.execPath, [script], {
    cwd: ctx.dir,
    env: envWithFfmpeg(extraEnv),
    signal: ctx.signal,
    timeoutMs: STAGE_TIMEOUT_MS[stage],
    onLine: (l) => ctx.line(stage, l),
  });
  if (r.cancelled) throw new Error("Cancelled");
  if (r.timedOut) throw new Error(`${script} timed out`);
  if (r.code !== 0) throw new Error(`${script} failed (exit ${r.code}): ${r.tail.slice(-4).join(" | ")}`);
}

const STAGE_RUNNERS: Record<RunStageId, (ctx: Ctx) => Promise<string>> = {
  async voice(ctx) {
    const { dir } = ctx;
    fs.mkdirSync(path.join(dir, "voice"), { recursive: true });
    // films made before the reel editor skill have no gen-voice.mjs: use the series one
    if (!fs.existsSync(path.join(dir, "gen-voice.mjs"))) fs.copyFileSync(path.join(VOICE_SKILL_DIR, "gen-voice.mjs"), path.join(dir, "gen-voice.mjs"));
    // keep the previous take: a re-run costs credits and may sound worse
    const mp3 = path.join(dir, "voice", "voice.mp3");
    if (fs.existsSync(mp3)) fs.copyFileSync(mp3, path.join(dir, "voice", "voice_prev.mp3"));
    await node(ctx, "voice", "gen-voice.mjs", { ELEVENLABS_API_KEY: env().ELEVENLABS_API_KEY, ...VOICE_ENV });
    if (!fs.existsSync(mp3) || !fs.existsSync(path.join(dir, "voice", "words.json"))) throw new Error("gen-voice.mjs finished but wrote no voice files");
    return `Voiced ${voiceChars(dir)} characters`;
  },

  async sound(ctx) {
    const { dir } = ctx;
    fs.mkdirSync(path.join(dir, "out"), { recursive: true });
    fs.mkdirSync(path.join(dir, "sfx"), { recursive: true });
    if (!fs.existsSync(path.join(dir, "voice", "voice.mp3")) || !fs.existsSync(path.join(dir, "voice", "words.json"))) {
      throw new Error("No voice yet: run the voice stage first.");
    }
    ctx.progress("sound", 0.2, "Synthesizing sound effects");
    await node(ctx, "sound", "sfx.mjs");
    ctx.progress("sound", 0.7, "Mixing under the voice");
    await node(ctx, "sound", "mix.mjs");
    if (!fs.existsSync(path.join(dir, "out", "mix.wav"))) throw new Error("mix.mjs finished but wrote no out/mix.wav");
    return "Mixed out/mix.wav";
  },

  async render(ctx) {
    const { dir } = ctx;
    const out = path.join(dir, "out");
    const mix = path.join(out, "mix.wav");
    if (!fs.existsSync(mix)) throw new Error("No out/mix.wav yet: run the sound stage first.");
    const name = finalName(dir);

    // 1. draw every frame (headless browser workers -> ffmpeg), 0-85 %
    const workers = env().PE_STUDIO_RENDER_WORKERS;
    const per = new Map<string, [number, number]>();
    let best = 0; // workers report one after another, so the total grows at first: never let the bar go back
    const draw = await run(
      process.execPath,
      [RENDER_SCRIPT(), dir, "--fps", "30", "--workers", String(workers), "--size", "1080x1920", "--out", path.join(out, "video.mp4")],
      {
        cwd: lemoLibDir(),
        env: envWithFfmpeg(),
        signal: ctx.signal,
        timeoutMs: STAGE_TIMEOUT_MS.render,
        onLine: (l) => {
          const m = /^w(\d+)\s+(\d+)\/(\d+)/.exec(l);
          if (m) {
            per.set(m[1], [Number(m[2]), Number(m[3])]);
            let f = 0;
            let t = 0;
            for (const [a, b] of per.values()) {
              f += a;
              t += b;
            }
            best = Math.max(best, t ? (f / t) * 0.85 : 0);
            ctx.progress("render", best, `Drawing frames ${f}/${t}`);
          } else ctx.line("render", l);
        },
      },
    );
    if (draw.cancelled) throw new Error("Cancelled");
    if (draw.timedOut) throw new Error("The render timed out");
    if (draw.code !== 0) throw new Error(`video.mjs failed (exit ${draw.code}): ${draw.tail.slice(-4).join(" | ")}`);

    // 2. encode with the mix (same settings the films' build.sh used), written aside so a failure never replaces a good file
    ctx.progress("render", 0.88, "Encoding the MP4");
    const tmp = path.join(out, "final.tmp.mp4");
    const enc = await run(
      ffmpegPath(),
      [
        "-y", "-loglevel", "error", "-i", path.join(out, "video.mp4"), "-i", mix,
        "-vf", "eq=contrast=1.06:saturation=1.12,unsharp=5:5:0.9",
        "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-b:v", "17M", "-maxrate", "20M", "-bufsize", "34M", "-r", "30", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", "-shortest", tmp,
      ],
      { cwd: dir, env: envWithFfmpeg(), signal: ctx.signal, timeoutMs: STAGE_TIMEOUT_MS.render, onLine: (l) => ctx.line("render", l) },
    );
    if (enc.cancelled) throw new Error("Cancelled");
    if (enc.code !== 0) throw new Error(`ffmpeg encode failed (exit ${enc.code}): ${enc.tail.slice(-3).join(" | ")}`);
    const finalPath = path.join(dir, `${name}.mp4`);
    fs.renameSync(tmp, finalPath);

    // 3. poster (the frame the old build.sh picked, else 55 % in) and 4. subtitles
    ctx.progress("render", 0.95, "Poster and subtitles");
    const dur = (await runFfprobe(finalPath)).durationSec;
    const at = parseBuildSh(dir).posterAt ?? dur * 0.55;
    const poster = await run(ffmpegPath(), ["-y", "-loglevel", "error", "-ss", String(at), "-i", finalPath, "-frames:v", "1", path.join(dir, "poster.jpg")], {
      cwd: dir,
      signal: ctx.signal,
      timeoutMs: 60_000,
    });
    if (poster.code !== 0) throw new Error(`poster failed: ${poster.tail.slice(-2).join(" | ")}`);
    await node(ctx, "render", "srt.mjs");
    syncPostFiles(dir, `${name}.mp4`);
    return `Rendered ${name}.mp4 (${dur.toFixed(1)} s)`;
  },

  async qc(ctx) {
    const { dir } = ctx;
    const video = findFinalVideo(dir);
    if (!video) throw new Error("No final .mp4 yet: run the render stage first.");
    ctx.progress("qc", 0.3, "Measuring size, fps and loudness");
    const report = await runQc(dir, video);
    fs.mkdirSync(path.join(dir, "qc"), { recursive: true });
    fs.writeFileSync(path.join(dir, "qc", "report.json"), JSON.stringify(report, null, 2), "utf8");
    writeStudioState(dir, { ...readStudioState(dir), qc: report });
    const bad = report.checks.filter((c) => c.status !== "pass");
    if (report.verdict === "fail") throw new Error(`Checks failed: ${bad.filter((c) => c.status === "fail").map((c) => c.detail).join("; ")}`);
    return report.verdict === "pass" ? "All checks passed" : `Passed with notes: ${bad.map((c) => c.label).join(", ")}`;
  },
};

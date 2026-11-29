import { runFfmpeg } from "@/server/ffmpeg";
import type {
  CallMeta,
  VideoCapabilities,
  VideoJobStatus,
  VideoProvider,
  VideoRequest,
} from "./types";

/**
 * KenBurnsProvider (Mock & offline fallback):
 * Generates 1080×1920 30fps MP4 video locally with ffmpeg-static using
 * zoompan push-in and crossfade between the two keyframes at ₱0.
 */
export class KenBurnsProvider implements VideoProvider {
  readonly name = "ken-burns";
  private jobs = new Map<string, VideoJobStatus>();
  private seq = 0;

  capabilities(): VideoCapabilities {
    return {
      firstLastFrame: true,
      minSeconds: 2,
      maxSeconds: 15,
      aspectRatios: ["9:16"],
      maxResolution: { width: 1080, height: 1920 },
    };
  }

  async submit(req: VideoRequest): Promise<string> {
    const id = `kb-video-${++this.seq}`;
    this.jobs.set(id, { state: "running", progress: 0 });
    const t0 = Date.now();
    const d = Math.max(1, req.seconds);
    const fade = Math.min(0.8, Math.max(0.2, d * 0.25)).toFixed(3);
    const offset = Math.max(0, d - parseFloat(fade)).toFixed(3);

    try {
      // Create smooth Ken Burns push-in / panning on K0 and crossfade into K1
      await runFfmpeg([
        "-loop", "1", "-framerate", "30", "-t", String(d), "-i", req.firstFramePath,
        "-loop", "1", "-framerate", "30", "-t", String(d), "-i", req.lastFramePath,
        "-filter_complex",
        `[0:v]scale=1120:1990:flags=bicubic,crop=1080:1920:x='(in_w-1080)*(t/${d})':y='(in_h-1920)*(t/${d})',format=yuv420p[v0];` +
        `[1:v]scale=1120:1990:flags=bicubic,crop=1080:1920:x='(in_w-1080)*(1-t/${d})':y='(in_h-1920)*(1-t/${d})',format=yuv420p[v1];` +
        `[v0][v1]xfade=transition=fade:duration=${fade}:offset=${offset},format=yuv420p[out]`,
        "-map", "[out]",
        "-t", String(d),
        "-r", "30",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-pix_fmt", "yuv420p",
        req.outPath,
      ]);

      const meta: CallMeta = {
        provider: "mock",
        model: "ken-burns-v1",
        units: d,
        unit: "seconds",
        latencyMs: Date.now() - t0,
        estUsd: 0,
      };

      this.jobs.set(id, { state: "succeeded", path: req.outPath, meta });
    } catch (e) {
      this.jobs.set(id, { state: "failed", error: e instanceof Error ? e.message : String(e) });
    }

    return id;
  }

  async poll(jobId: string): Promise<VideoJobStatus> {
    return this.jobs.get(jobId) ?? { state: "failed", error: `unknown job ${jobId}` };
  }
}

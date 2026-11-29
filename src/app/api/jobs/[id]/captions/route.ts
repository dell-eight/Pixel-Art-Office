import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "@/server/env";
import { updateJobCaptions } from "@/server/pipeline/voiceReroll";
import type { CaptionChunk } from "@/server/pipeline/captions";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const audioDir = path.join(dataDir(), "jobs", id, "audio");
  const manifestPath = path.join(audioDir, "voiceManifest.json");
  const srtPath = path.join(audioDir, "captions.srt");
  const assPath = path.join(audioDir, "captions.ass");

  try {
    const [manifestRaw, srt, ass] = await Promise.all([
      readFile(manifestPath, "utf-8").catch(() => null),
      readFile(srtPath, "utf-8").catch(() => null),
      readFile(assPath, "utf-8").catch(() => null),
    ]);

    let chunks: CaptionChunk[] = [];
    let voiceId: string | null = null;
    if (manifestRaw) {
      try {
        const parsed = JSON.parse(manifestRaw);
        if (Array.isArray(parsed.chunks)) chunks = parsed.chunks;
        if (typeof parsed.voiceId === "string") voiceId = parsed.voiceId;
      } catch {
        // ignore parse error
      }
    }

    return Response.json({ ok: true, voiceId, chunks, srt, ass });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await req.json();
    if (!Array.isArray(body?.chunks)) {
      return Response.json({ ok: false, error: "Missing or invalid 'chunks' array" }, { status: 400 });
    }

    const result = await updateJobCaptions({
      jobId: id,
      chunks: body.chunks as CaptionChunk[],
    });

    return Response.json({ ok: true, ...result });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

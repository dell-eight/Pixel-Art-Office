import { readFile } from "node:fs/promises";
import { z } from "zod";
import { addEpisodeRespelling, generatePeVoice, loadEpisodeRespellings, loadPeVoice } from "@/server/pipeline/pocketEngineer/voice";
import { resumePeJob } from "@/server/pipeline/pocketEngineer/resume";
import { loadPeVoiceContext } from "@/server/pipeline/pocketEngineer/stillsApi";
import { redactSecret } from "@/server/providers/retry";
import { mergeRespellings } from "@/shared/peVoice";

export const dynamic = "force-dynamic";

/** GET: the one-take voiceover info (timings, words, respellings). GET ?audio=1 streams voiceover.mp3. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { plan, jobDir } = await loadPeVoiceContext(id);
    const voice = await loadPeVoice(jobDir);
    if (!voice) return Response.json({ error: "No voiceover yet" }, { status: 404 });
    if (new URL(req.url).searchParams.has("audio")) {
      return new Response(new Uint8Array(await readFile(voice.voicePath)), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
    }
    return Response.json({
      ok: true,
      machine: plan.machine,
      voiceId: voice.voiceId,
      durationSec: voice.durationSec,
      characters: voice.characters,
      words: voice.words,
      shotTimings: voice.shotTimings,
      respellings: mergeRespellings(await loadEpisodeRespellings(jobDir)),
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

/**
 * POST { action: "respell", word, respelling }: the per-word "sounds wrong" button. Adds the respelling and
 * regenerates the WHOLE take (one pass is the rule), then rebuilds the kit if the job is already past the voice.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const body = await req.json();
    if (body?.action !== "respell") return Response.json({ error: "action must be respell" }, { status: 400 });
    const { plan, jobDir, deps, jobState } = await loadPeVoiceContext(id);
    await addEpisodeRespelling(jobDir, String(body.word ?? ""), String(body.respelling ?? ""));
    const voice = await generatePeVoice(plan, deps);
    if (["AWAITING_EDIT", "FINAL_REVIEW"].includes(jobState)) await resumePeJob(id);
    return Response.json({ ok: true, durationSec: voice.durationSec, characters: voice.characters, respellings: voice.respellings });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }
}

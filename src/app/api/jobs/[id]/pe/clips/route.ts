import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { clipsDir, loadClipsManifest, makeClipStrip, quoteClips, rerollPeClip } from "@/server/pipeline/pocketEngineer/clips";
import { loadPeClipContext } from "@/server/pipeline/pocketEngineer/stillsApi";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";

/**
 * GET: the clips manifest (status, attempts, review issues, credits) for the CLIP_REVIEW gate.
 * GET ?clip=5 streams shot-05.mp4; GET ?strip=5 returns a frame strip PNG.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { plan, jobDir, deps } = await loadPeClipContext(id);
    const manifest = await loadClipsManifest(jobDir, plan);
    const url = new URL(req.url);
    const clipShot = url.searchParams.get("clip") ?? url.searchParams.get("strip");
    if (clipShot) {
      const entry = manifest.shots[Number(clipShot)];
      if (!entry?.clipPath) return new Response("no clip for this shot", { status: 404 });
      if (url.searchParams.has("strip")) {
        const out = path.join(clipsDir(jobDir), ".review", `strip-shot-${clipShot}.png`);
        await makeClipStrip(entry.clipPath, out);
        return new Response(new Uint8Array(await readFile(out)), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
      }
      return new Response(new Uint8Array(await readFile(entry.clipPath)), { headers: { "Content-Type": "video/mp4", "Cache-Control": "no-store" } });
    }
    return Response.json({
      ok: true,
      machine: plan.machine,
      episodeNumber: plan.episodeNumber,
      quote: quoteClips(plan, deps.resolution),
      shots: plan.shots.map((s) => ({ index: s.index, kind: s.kind, orangePart: s.orangePart, entry: manifest.shots[s.index] ?? null })),
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

/** POST { action: "reroll", shot } re-runs one hero shot (new attempt, review, one stricter retry, then the hard-cut fallback). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const body = await req.json();
    if (body?.action !== "reroll") return Response.json({ error: "action must be reroll" }, { status: 400 });
    const { plan, stills, deps } = await loadPeClipContext(id);
    const result = await rerollPeClip(plan, stills, deps, Number(body.shot));
    return Response.json({ ok: true, shot: Number(body.shot), fallbacks: result.fallbacks, credits: result.credits });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 500 });
  }
}

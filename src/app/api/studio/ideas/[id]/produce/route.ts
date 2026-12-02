import { ModuleError, produceIdea } from "@/server/studio/modules";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST { write?: boolean, force?: boolean }
 * Moves the idea into production as a new video. With write: true the Writer (OpenAI, a few cents) also makes the film
 * folder and script, and the video follows it.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  let body: { write?: unknown; force?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* defaults */
  }
  try {
    return Response.json({ ok: true, video: await produceIdea(id, { write: body.write === true, force: body.force === true }) }, { status: 201 });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("produce idea failed:", err);
    return Response.json({ ok: false, error: "Could not start the video" }, { status: 500 });
  }
}

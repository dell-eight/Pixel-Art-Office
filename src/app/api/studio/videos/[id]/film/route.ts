import { filmFor } from "@/server/studio/modules";
import { syncFilms } from "@/server/studio/core";

export const dynamic = "force-dynamic";

/** GET: the film runner's state for this video's folder (gates, run, checks, spend), and keep the video's stage in step with it. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  await syncFilms().catch(() => undefined);
  return Response.json({ ok: true, film: await filmFor(id) });
}

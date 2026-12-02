import path from "node:path";
import { prisma } from "@/server/db";
import { filmsRoot } from "@/server/peStudio/films";
import { LogError, logFilm } from "@/server/peStudio/logToSheet";
import { logActivity } from "@/server/studio/core";

export const dynamic = "force-dynamic";

/** POST { dryRun? }: the existing hand-off to the content sheet and Drive (the posting step today), for this video's film. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  const v = await prisma.video.findUnique({ where: { id }, select: { folderName: true, title: true } });
  if (!v?.folderName) return Response.json({ ok: false, error: "This video has no film folder" }, { status: 422 });
  const body = (await req.json().catch(() => ({}))) as { dryRun?: unknown };
  try {
    const r = await logFilm(path.join(filmsRoot(), v.folderName), { dryRun: body.dryRun === true });
    if (!r.dryRun) await logActivity("publishing.sheet", `${v.title}: sent to the content sheet (${r.slot ?? "slot pending"})`, { videoId: id });
    return Response.json({ ok: true, result: r });
  } catch (err) {
    return Response.json({ ok: false, error: err instanceof Error ? err.message : "Could not send" }, { status: err instanceof LogError ? 422 : 500 });
  }
}

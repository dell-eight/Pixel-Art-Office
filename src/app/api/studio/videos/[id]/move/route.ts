import { z } from "zod";
import { prisma } from "@/server/db";
import { logActivity, syncFilms } from "@/server/studio/core";
import { STAGE_INFO, STAGES } from "@/shared/studio/model";

export const dynamic = "force-dynamic";

const body = z.object({ stage: z.enum(STAGES).optional(), auto: z.boolean().optional() });

/**
 * POST { stage } moves the video to that stage by hand (it then stops following its film folder);
 * POST { auto: true } hands it back to the folder, which moves it forward as the film progresses.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success || (!parsed.data.stage && parsed.data.auto === undefined)) return Response.json({ ok: false, error: "Send { stage } or { auto: true }" }, { status: 400 });
  const v = await prisma.video.findUnique({ where: { id } });
  if (!v) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  if (parsed.data.stage) {
    await prisma.video.update({ where: { id }, data: { stage: parsed.data.stage, stageAuto: false } });
    await logActivity("video.stage", `${v.title}: moved to ${STAGE_INFO[parsed.data.stage].label}`, { videoId: id });
  } else if (parsed.data.auto) {
    await prisma.video.update({ where: { id }, data: { stageAuto: true } });
    await syncFilms();
  } else {
    await prisma.video.update({ where: { id }, data: { stageAuto: false } });
  }
  return Response.json({ ok: true, item: await prisma.video.findUnique({ where: { id }, select: { id: true, stage: true, stageAuto: true } }) });
}

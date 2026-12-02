import { prisma } from "@/server/db";
import { logActivity } from "@/server/studio/core";
import { RESOURCES, viewRow } from "@/server/studio/resources";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function target(ctx: { params: Promise<{ resource: string; id: string }> }) {
  const { resource, id } = await ctx.params;
  const res = RESOURCES[resource];
  if (!res || !UUID.test(id)) return null;
  return { resource, id, res };
}

/** GET /api/studio/<resource>/<id> */
export async function GET(_req: Request, ctx: { params: Promise<{ resource: string; id: string }> }) {
  const t = await target(ctx);
  if (!t) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  const row = await t.res.delegate(prisma).findUnique({ where: { id: t.id }, include: t.res.include });
  return row ? Response.json({ ok: true, item: viewRow(t.res, row) }) : Response.json({ ok: false, error: "Not found" }, { status: 404 });
}

/** PATCH: any subset of the fields, validated with the same rules as create. */
export async function PATCH(req: Request, ctx: { params: Promise<{ resource: string; id: string }> }) {
  const t = await target(ctx);
  if (!t) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Send JSON" }, { status: 400 });
  }
  // partial: only the keys that were sent are validated and written (defaults are not applied to missing keys)
  const parsed = t.res.input.partial().safeParse(body);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Some fields are not valid", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  }
  const sent = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in body));
  if (t.res.guard) {
    const cur = await t.res.delegate(prisma).findUnique({ where: { id: t.id } });
    if (!cur) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
    const why = t.res.guard(cur as Record<string, unknown>, sent);
    if (why) return Response.json({ ok: false, error: why }, { status: 422 });
  }
  try {
    const row = await t.res.delegate(prisma).update({ where: { id: t.id }, data: t.res.toData(sent), include: t.res.include });
    return Response.json({ ok: true, item: viewRow(t.res, row) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/Record to update not found|No record was found/i.test(msg)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
    if (/Unique constraint/i.test(msg)) return Response.json({ ok: false, error: `That ${t.res.label} already exists` }, { status: 409 });
    console.error(`studio update ${t.resource} failed:`, err);
    return Response.json({ ok: false, error: "Could not save" }, { status: 500 });
  }
}

/** DELETE: removes the record (and, for a video, its publishing, analytics and asset records). Never deletes files. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ resource: string; id: string }> }) {
  const t = await target(ctx);
  if (!t) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  try {
    if (t.resource === "ideas") await prisma.video.updateMany({ where: { ideaId: t.id }, data: { ideaId: null } });
    if (t.resource === "platforms") {
      const used = (await prisma.publishingRecord.count({ where: { platformId: t.id } })) + (await prisma.analyticsSnapshot.count({ where: { platformId: t.id } }));
      if (used) return Response.json({ ok: false, error: "This platform has publishing or analytics records: switch it off instead" }, { status: 409 });
    }
    if (t.resource === "sponsorships") await prisma.revenueEntry.updateMany({ where: { sponsorshipId: t.id }, data: { sponsorshipId: null } });
    await t.res.delegate(prisma).delete({ where: { id: t.id } });
    await logActivity(`${t.resource}.delete`, `Deleted a ${t.res.label}`);
    return Response.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/Record to delete does not exist|No record was found/i.test(msg)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
    console.error(`studio delete ${t.resource} failed:`, err);
    return Response.json({ ok: false, error: "Could not delete" }, { status: 500 });
  }
}

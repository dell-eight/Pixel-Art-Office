import { prisma } from "@/server/db";
import { logActivity } from "@/server/studio/core";
import { RESOURCES, viewRow, whereFrom } from "@/server/studio/resources";

export const dynamic = "force-dynamic";

/** GET /api/studio/<resource>?q=&<filter>=&take=  list. POST /api/studio/<resource>  create (validated). */
export async function GET(req: Request, ctx: { params: Promise<{ resource: string }> }) {
  const { resource } = await ctx.params;
  const res = RESOURCES[resource];
  if (!res) return Response.json({ ok: false, error: "Unknown resource" }, { status: 404 });
  const url = new URL(req.url);
  const take = Math.min(1000, Math.max(1, Number(url.searchParams.get("take") ?? 500) || 500));
  try {
    const rows = await res.delegate(prisma).findMany({ where: whereFrom(res, url.searchParams), orderBy: res.orderBy, include: res.include, take });
    return Response.json({ ok: true, items: rows.map((r) => viewRow(res, r)) });
  } catch (err) {
    console.error(`studio list ${resource} failed:`, err);
    return Response.json({ ok: false, error: "Could not read the database" }, { status: 500 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ resource: string }> }) {
  const { resource } = await ctx.params;
  const res = RESOURCES[resource];
  if (!res) return Response.json({ ok: false, error: "Unknown resource" }, { status: 404 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Send JSON" }, { status: 400 });
  }
  const parsed = res.input.safeParse(body);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Some fields are not valid", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  }
  try {
    const row = await res.delegate(prisma).create({ data: res.toData(parsed.data as Record<string, unknown>), include: res.include });
    const r = row as { id?: string; title?: string; name?: string; brand?: string };
    await logActivity(`${resource}.create`, `Added ${res.label}: ${r.title ?? r.name ?? r.brand ?? ""}`.trim(), resource === "videos" ? { videoId: r.id } : resource === "ideas" ? { ideaId: r.id } : {});
    return Response.json({ ok: true, item: viewRow(res, row) }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/Unique constraint/i.test(msg)) return Response.json({ ok: false, error: `That ${res.label} already exists` }, { status: 409 });
    if (/Foreign key constraint/i.test(msg)) return Response.json({ ok: false, error: "A linked record does not exist" }, { status: 422 });
    console.error(`studio create ${resource} failed:`, err);
    return Response.json({ ok: false, error: "Could not save" }, { status: 500 });
  }
}

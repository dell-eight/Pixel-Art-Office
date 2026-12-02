import { ZodError } from "zod";
import { deletePrompt, getPrompt, updatePrompt } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = UUID.test(id) ? await getPrompt(id) : null;
  return p ? Response.json({ ok: true, item: p }) : Response.json({ ok: false, error: "Not found" }, { status: 404 });
}

/** PATCH: new content makes a new version; name, category, description and tags do not. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  try {
    const p = await updatePrompt(id, await req.json());
    return p ? Response.json({ ok: true, item: p }) : Response.json({ ok: false, error: "Not found" }, { status: 404 });
  } catch (err) {
    if (err instanceof ZodError) return Response.json({ ok: false, error: "Some fields are not valid", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
    return Response.json({ ok: false, error: "Could not save" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return UUID.test(id) && (await deletePrompt(id)) ? Response.json({ ok: true }) : Response.json({ ok: false, error: "Not found" }, { status: 404 });
}

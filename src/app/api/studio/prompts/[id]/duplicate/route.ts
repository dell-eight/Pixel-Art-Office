import { duplicatePrompt } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  const p = await duplicatePrompt(id);
  return p ? Response.json({ ok: true, item: p }, { status: 201 }) : Response.json({ ok: false, error: "Not found" }, { status: 404 });
}

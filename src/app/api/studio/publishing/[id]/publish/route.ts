import { markPublished, ModuleError } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/** POST { url?, publishedAt? }: you posted it yourself; record where, and move the video to Published. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  let body: { url?: string | null; publishedAt?: string | null } = {};
  try {
    body = await req.json();
  } catch {
    /* defaults */
  }
  try {
    return Response.json({ ok: true, item: await markPublished(id, body) });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("mark published failed:", err);
    return Response.json({ ok: false, error: "Could not save" }, { status: 500 });
  }
}

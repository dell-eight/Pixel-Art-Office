import { ModuleError, scheduleRecord } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/** POST: put the record into the next free slot of its platform (a plan; nothing is posted). */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  try {
    return Response.json({ ok: true, item: await scheduleRecord(id) });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("schedule failed:", err);
    return Response.json({ ok: false, error: "Could not schedule" }, { status: 500 });
  }
}

import { analyticsSummary, financeSummary, homeSummary } from "@/server/studio/summaries";
import { bootstrap } from "@/server/studio/core";

export const dynamic = "force-dynamic";

/** GET /api/studio/summary/<home|analytics|finance> */
export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const platform = new URL(req.url).searchParams.get("platform");
  try {
    if (kind === "home") {
      await bootstrap(); // first visit: platforms, slots, backlog ideas and the film folders (cheap when nothing changed)
      return Response.json({ ok: true, ...(await homeSummary()) });
    }
    if (kind === "analytics") return Response.json({ ok: true, ...(await analyticsSummary(undefined, platform)) });
    if (kind === "finance") return Response.json({ ok: true, ...(await financeSummary()) });
    return Response.json({ ok: false, error: "Unknown summary" }, { status: 404 });
  } catch (err) {
    console.error(`studio summary ${kind} failed:`, err);
    return Response.json({ ok: false, error: "Could not read the database" }, { status: 500 });
  }
}

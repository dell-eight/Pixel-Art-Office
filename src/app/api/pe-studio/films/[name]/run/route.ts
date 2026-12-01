import { resolveFilmDir } from "@/server/peStudio/films";
import { cancelRun, RunError, startRun } from "@/server/peStudio/runner";
import { RUN_STAGES, type RunStageId } from "@/shared/peStudio";

export const dynamic = "force-dynamic";

/**
 * POST { action: "start", from?: "voice" | "sound" | "render" | "qc", allowPaid?: boolean }
 *   Starts the stages from `from` (default: the first one that is missing or out of date) and returns at once.
 *   The voice stage uses ElevenLabs credits, so it is refused unless allowPaid is true.
 * POST { action: "cancel" }
 *   Stops the running stage and everything it started.
 * Progress arrives on /api/pe-studio/events and in GET /api/pe-studio/films.
 */
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const film = decodeURIComponent(name);
  const dir = resolveFilmDir(film);
  if (!dir) return Response.json({ ok: false, error: "Film folder not found" }, { status: 404 });

  let body: { action?: unknown; from?: unknown; allowPaid?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }

  if (body.action === "cancel") {
    return cancelRun(film) ? Response.json({ ok: true }) : Response.json({ ok: false, error: "Nothing is running for this film" }, { status: 409 });
  }
  if (body.action !== "start") return Response.json({ ok: false, error: 'action must be "start" or "cancel"' }, { status: 400 });

  let from: RunStageId | undefined;
  if (body.from !== undefined) {
    if (!RUN_STAGES.includes(body.from as RunStageId)) return Response.json({ ok: false, error: "unknown stage" }, { status: 400 });
    from = body.from as RunStageId;
  }
  try {
    const run = startRun(film, dir, { from, allowPaid: body.allowPaid === true });
    return Response.json({ ok: true, run }, { status: 202 });
  } catch (err) {
    if (err instanceof RunError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("PE Studio start failed:", err);
    return Response.json({ ok: false, error: "Could not start the run" }, { status: 500 });
  }
}

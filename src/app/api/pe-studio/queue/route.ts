import { cancelQueue, planQueue, readQueue, startQueue, studioSpend, usdToPhp } from "@/server/peStudio/batch";
import { RunError } from "@/server/peStudio/runner";

export const dynamic = "force-dynamic";

/** GET: the queue state, what a new queue would run (with a rough cost), and this month's spend. */
export async function GET() {
  const spend = await studioSpend();
  return Response.json({ ok: true, queue: readQueue(), plan: planQueue(), spend: { ...spend, openaiPhp: usdToPhp(spend.openaiUsd) } });
}

/**
 * POST { action: "start", confirmed: true, names? }  run every approved film through its stages, one at a time.
 *   It spends ElevenLabs and OpenAI credits, so it is refused unless confirmed is true.
 * POST { action: "cancel" }  stop after cancelling the film that is running.
 */
export async function POST(req: Request) {
  let body: { action?: unknown; confirmed?: unknown; names?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }
  if (body.action === "cancel") {
    return cancelQueue() ? Response.json({ ok: true }) : Response.json({ ok: false, error: "The queue is not running" }, { status: 409 });
  }
  if (body.action !== "start") return Response.json({ ok: false, error: 'action must be "start" or "cancel"' }, { status: 400 });
  if (body.confirmed !== true) return Response.json({ ok: false, error: "The queue spends ElevenLabs and OpenAI credits. Confirm to run it." }, { status: 422 });
  const names = Array.isArray(body.names) && body.names.every((n) => typeof n === "string") ? (body.names as string[]) : undefined;
  try {
    return Response.json({ ok: true, queue: startQueue(names) }, { status: 202 });
  } catch (err) {
    if (err instanceof RunError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("PE Studio queue failed:", err);
    return Response.json({ ok: false, error: "Could not start the queue" }, { status: 500 });
  }
}

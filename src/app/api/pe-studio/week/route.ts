import { env } from "@/server/env";
import { StudioAiError } from "@/server/peStudio/ai/service";
import { proposeWeek, readWeek, startWeek } from "@/server/peStudio/batch";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** GET: the current (or last) weekly batch. */
export async function GET() {
  return Response.json({ ok: true, week: readWeek() });
}

/**
 * POST { action: "propose", count? }  the Scout (OpenAI) proposes scored topics; nothing is made yet
 * POST { action: "start", topics: [...] }  the Writer makes one film per topic, one after another, in the background;
 *   each stops at Gate 1. Poll GET for progress.
 */
export async function POST(req: Request) {
  let body: { action?: unknown; count?: unknown; topics?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }
  try {
    if (body.action === "propose") {
      const count = typeof body.count === "number" ? Math.min(12, Math.max(1, Math.round(body.count))) : 10;
      return Response.json({ ok: true, ...(await proposeWeek(count)) });
    }
    if (body.action === "start" && Array.isArray(body.topics) && body.topics.every((t) => typeof t === "string")) {
      return Response.json({ ok: true, week: startWeek(body.topics as string[]) }, { status: 202 });
    }
    return Response.json({ ok: false, error: 'send { "action": "propose" } or { "action": "start", "topics": [...] }' }, { status: 400 });
  } catch (err) {
    if (err instanceof StudioAiError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    const message = redactSecret(err instanceof Error ? err.message : String(err), env().OPENAI_API_KEY);
    console.error("PE Studio week failed:", message);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}

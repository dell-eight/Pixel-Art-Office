import { env } from "@/server/env";
import { createFromTopic, StudioAiError } from "@/server/peStudio/ai/service";
import { listFilms } from "@/server/peStudio/films";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** GET: every film folder under PE_OUTPUT_ROOT with its stage, plus whether the sheet hand-off and the Writer are configured. */
export async function GET() {
  const e = env();
  return Response.json({
    ok: true,
    films: listFilms(),
    sheetConfigured: !!(e.PE_SHEET_WEBHOOK_URL && e.PE_SHEET_SECRET && e.PE_DRIVE_DIR),
    writerReady: !!(e.OPENAI_API_KEY || process.env.OPENAI_API_KEY),
  });
}

/**
 * POST { action: "create", topic, force? }
 * The Writer (OpenAI) turns the topic into a treatment, script.json and caption in a new film folder, and Gate 1 waits
 * for the producer. Takes up to a minute. A topic that is already a film is refused (409) unless force is true.
 */
export async function POST(req: Request) {
  let body: { action?: unknown; topic?: unknown; force?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }
  if (body.action !== "create" || typeof body.topic !== "string") {
    return Response.json({ ok: false, error: 'send { "action": "create", "topic": "..." }' }, { status: 400 });
  }
  try {
    const made = await createFromTopic(body.topic, { force: body.force === true });
    return Response.json({ ok: true, name: made.name, costUsd: made.costUsd }, { status: 201 });
  } catch (err) {
    if (err instanceof StudioAiError) {
      return Response.json({ ok: false, error: redactSecret(err.message, env().OPENAI_API_KEY), ...err.extra }, { status: err.status });
    }
    console.error("PE Studio create failed:", err);
    return Response.json({ ok: false, error: "Could not create the film" }, { status: 500 });
  }
}

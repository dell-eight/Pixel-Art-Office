import { env } from "@/server/env";
import { reviseFilm, StudioAiError } from "@/server/peStudio/ai/service";
import { setGate, type GateDecision, type GateName } from "@/server/peStudio/filmFiles";
import { readStudioState, resolveFilmDir } from "@/server/peStudio/films";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST { gate: "script" | "final", decision: "approve" | "changes" | "reject", note? }
 *  script / approve   Gate 1 passes: the voice stage may run
 *  script / changes   the Writer rewrites from the note (OpenAI), then Gate 1 waits again
 *  script / reject    the film is parked (nothing runs)
 *  final  / approve   Gate 2 passes: the film may be logged to the sheet
 *  final  / changes   the note is kept (the Animator desk acts on it in a later phase)
 *  final  / reject    the film is parked
 */
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const film = decodeURIComponent(name);
  const dir = resolveFilmDir(film);
  if (!dir) return Response.json({ ok: false, error: "Film folder not found" }, { status: 404 });

  let body: { gate?: unknown; decision?: unknown; note?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }
  const gate = body.gate as GateName;
  const decision = body.decision as GateDecision;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : undefined;
  if (!["script", "final"].includes(gate) || !["approve", "changes", "reject"].includes(decision)) {
    return Response.json({ ok: false, error: "gate must be script or final; decision approve, changes or reject" }, { status: 400 });
  }

  const st = readStudioState(dir);
  if (gate === "final" && st.gate1 && st.gate1.status !== "approved") {
    return Response.json({ ok: false, error: "Gate 1 (the script) is not approved yet." }, { status: 409 });
  }
  if (decision === "changes" && !note) return Response.json({ ok: false, error: "Say what to change." }, { status: 400 });

  try {
    if (gate === "script" && decision === "changes") {
      const r = await reviseFilm(film, dir, note!);
      return Response.json({ ok: true, revised: true, costUsd: r.costUsd });
    }
    return Response.json({ ok: true, state: setGate(dir, gate, decision, note) });
  } catch (err) {
    if (err instanceof StudioAiError) {
      return Response.json({ ok: false, error: redactSecret(err.message, env().OPENAI_API_KEY) }, { status: err.status });
    }
    console.error("PE Studio gate failed:", err);
    return Response.json({ ok: false, error: "Could not record the decision" }, { status: 500 });
  }
}

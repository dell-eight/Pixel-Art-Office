import { resolveFilmDir } from "@/server/peStudio/films";
import { fillLink, logFilm, LogError } from "@/server/peStudio/logToSheet";
import { env } from "@/server/env";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";

/** One log per film at a time, so a double click can't add the row twice. */
const inFlight = new Set<string>();

/**
 * POST { action: "dry-run" | "log" | "link" }
 *  dry-run  shows the row that would be sent, changes nothing
 *  log      copies the video and thumbnail to the Drive folder and adds or updates the sheet row
 *  link     reads the Drive link of an already logged film once Drive has uploaded it
 */
export async function POST(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const dir = resolveFilmDir(decodeURIComponent(name));
  if (!dir) return Response.json({ ok: false, error: "Film folder not found" }, { status: 404 });

  let action = "";
  try {
    action = String((await req.json())?.action ?? "");
  } catch {
    /* handled below */
  }
  if (!["dry-run", "log", "link"].includes(action)) {
    return Response.json({ ok: false, error: 'action must be "dry-run", "log" or "link"' }, { status: 400 });
  }
  if (inFlight.has(dir)) return Response.json({ ok: false, error: "This film is already being logged" }, { status: 409 });

  inFlight.add(dir);
  try {
    const result = action === "link" ? await fillLink(dir) : await logFilm(dir, { dryRun: action === "dry-run" });
    return Response.json(result);
  } catch (err) {
    const message = redactSecret(err instanceof Error ? err.message : String(err), env().PE_SHEET_SECRET);
    return Response.json({ ok: false, error: message }, { status: err instanceof LogError ? 422 : 500 });
  } finally {
    inFlight.delete(dir);
  }
}

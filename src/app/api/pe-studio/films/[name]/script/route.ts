import { editScript, readFilmText } from "@/server/peStudio/filmFiles";
import { resolveFilmDir } from "@/server/peStudio/films";

export const dynamic = "force-dynamic";

/** GET: the script, treatment and post record (what Gate 1 shows). */
export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const dir = resolveFilmDir(decodeURIComponent(name));
  if (!dir) return Response.json({ ok: false, error: "Film folder not found" }, { status: 404 });
  return Response.json({ ok: true, ...readFilmText(dir) });
}

/**
 * PUT { lines?, hook?: { line1?, line2? }, keywords? }
 * The producer edits the script at Gate 1. It is checked with the same rules as the Writer's answer; an edit sends
 * Gate 1 back to waiting.
 */
export async function PUT(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const dir = resolveFilmDir(decodeURIComponent(name));
  if (!dir) return Response.json({ ok: false, error: "Film folder not found" }, { status: 404 });
  let body: { lines?: unknown; hook?: { line1?: unknown; line2?: unknown }; keywords?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Send JSON" }, { status: 400 });
  }
  const strs = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined);
  const lines = strs(body.lines);
  const keywords = strs(body.keywords);
  if ((body.lines !== undefined && !lines) || (body.keywords !== undefined && !keywords)) {
    return Response.json({ ok: false, error: "lines and keywords must be lists of text" }, { status: 400 });
  }
  const r = editScript(dir, {
    lines,
    keywords,
    hook: body.hook
      ? {
          line1: typeof body.hook.line1 === "string" ? body.hook.line1 : undefined,
          line2: typeof body.hook.line2 === "string" ? body.hook.line2 : undefined,
        }
      : undefined,
  });
  return r.ok ? Response.json({ ok: true, script: r.script }) : Response.json({ ok: false, error: r.errors.join(" "), errors: r.errors }, { status: 422 });
}

import { commitImport, importCommitInput, ModuleError, previewImport } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/**
 * POST { csv, date? }                  preview: parse the file, match videos by title, return rows and problems (nothing saved)
 * POST { platformId, rows }            commit the previewed rows as "imported" snapshots (same video + platform + date updates)
 * Exports from Meta Business Suite or TikTok work when they have a title column and Views / Likes columns.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Send JSON" }, { status: 400 });
  }
  try {
    if (typeof body.csv === "string") {
      if (body.csv.length > 5_000_000) return Response.json({ ok: false, error: "The file is too large (5 MB limit)" }, { status: 413 });
      const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
      return Response.json({ ok: true, ...(await previewImport(body.csv, date)) });
    }
    const parsed = importCommitInput.safeParse(body);
    if (!parsed.success) return Response.json({ ok: false, error: "Send { csv } to preview or { platformId, rows } to save" }, { status: 400 });
    return Response.json({ ok: true, ...(await commitImport(parsed.data.platformId, parsed.data.rows)) });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("analytics import failed:", err);
    return Response.json({ ok: false, error: "Import failed" }, { status: 500 });
  }
}

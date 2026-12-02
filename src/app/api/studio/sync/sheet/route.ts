import { callSheet, LogError } from "@/server/peStudio/logToSheet";
import { importSheetRows, type SheetRow } from "@/server/studio/modules";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST (no body): read the content sheet through the Apps Script web app (`rows` action) and bring its calendar into the studio.
 * POST { rows }: the same import from rows you already have (the sheet's columns, see SheetRow).
 */
export async function POST(req: Request) {
  let body: { rows?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* no body: read the sheet */
  }
  try {
    let rows: SheetRow[];
    if (Array.isArray(body.rows)) rows = body.rows as SheetRow[];
    else {
      const res = await callSheet("rows").catch((e) => {
        if (e instanceof LogError && /unknown action/i.test(e.message)) throw new LogError("The sheet's web app has no `rows` action yet. Add it from docs/apps-script-rows-action.md and deploy a new version, then sync again.");
        throw e;
      });
      if (!Array.isArray(res.rows)) throw new LogError("The sheet's web app did not return rows. Add the `rows` action from docs/apps-script-rows-action.md and deploy a new version.");
      rows = res.rows as SheetRow[];
    }
    return Response.json({ ok: true, ...(await importSheetRows(rows)) });
  } catch (err) {
    if (err instanceof LogError) return Response.json({ ok: false, error: err.message }, { status: 400 });
    console.error("sheet sync failed:", err);
    return Response.json({ ok: false, error: err instanceof Error ? err.message : "Sync failed" }, { status: 500 });
  }
}

import { callSheet, LogError } from "@/server/peStudio/logToSheet";
import { bootstrap } from "@/server/studio/core";
import { syncAnalytics } from "@/server/studio/analyticsSync";
import { importSheetRows, scanAssets, type SheetRow } from "@/server/studio/modules";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/**
 * POST: one sync for the whole studio, in order: the film folders become videos (and the playbook backlog becomes ideas), the files
 * those folders hold become assets, and the content sheet's calendar becomes each video's posts. A step that cannot run (for example
 * the sheet's web app has no `rows` action yet) is reported and the others still run.
 */
let running = false;

export async function POST() {
  // two tabs (or the timer and a click) must not run the sync twice at once
  if (running) return Response.json({ ok: true, skipped: true, sheet: { ok: false, error: "a sync is already running" }, errors: [] });
  running = true;
  try {
    return await syncAll();
  } finally {
    running = false;
  }
}

async function syncAll() {
  const out: { ok: true; films?: unknown; assets?: unknown; analytics?: unknown; sheet: { ok: boolean; error?: string; [k: string]: unknown }; errors: string[] } = { ok: true, sheet: { ok: false }, errors: [] };
  try {
    out.films = await bootstrap();
  } catch (err) {
    out.errors.push(`Film folders: ${err instanceof Error ? err.message : "failed"}`);
  }
  try {
    out.assets = await scanAssets();
  } catch (err) {
    out.errors.push(`Assets: ${err instanceof Error ? err.message : "failed"}`);
  }
  try {
    const res = await callSheet("rows").catch((e) => {
      if (e instanceof LogError && /unknown action/i.test(e.message)) throw new LogError("the sheet's web app has no `rows` action yet (see docs/apps-script-rows-action.md)");
      throw e;
    });
    if (!Array.isArray(res.rows)) throw new LogError("the sheet's web app did not return rows");
    out.sheet = { ok: true, ...(await importSheetRows(res.rows as SheetRow[])) };
  } catch (err) {
    out.sheet = { ok: false, error: err instanceof Error ? err.message : "failed" };
  }
  try {
    const platforms = await syncAnalytics();
    out.analytics = platforms;
    for (const p of platforms) if (p.status === "failed") out.errors.push(`Analytics (${p.platform}): ${p.error}`);
  } catch (err) {
    out.errors.push(`Analytics: ${err instanceof Error ? err.message : "failed"}`);
  }
  if (out.errors.length >= 2 && !out.films && !out.assets && !out.sheet.ok) return Response.json({ ...out, ok: false, error: out.errors.join("; ") }, { status: 500 });
  return Response.json(out);
}

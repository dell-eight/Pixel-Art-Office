import { bootstrap } from "@/server/studio/core";
import { scanAssets } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/** POST: seed platforms and slots, import the playbook backlog as ideas, bring the film folders in as videos, and record their files as assets. Safe to repeat. */
export async function POST() {
  try {
    const boot = await bootstrap();
    // one sync keeps the three pages in step: videos from the film folders, then the files those folders hold
    const assets = await scanAssets();
    return Response.json({ ok: true, ...boot, assets });
  } catch (err) {
    console.error("studio sync failed:", err);
    return Response.json({ ok: false, error: err instanceof Error ? err.message : "Sync failed" }, { status: 500 });
  }
}

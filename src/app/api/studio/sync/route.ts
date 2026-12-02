import { bootstrap } from "@/server/studio/core";

export const dynamic = "force-dynamic";

/** POST: seed platforms and slots, import the playbook backlog as ideas, and bring the film folders in as videos. Safe to repeat. */
export async function POST() {
  try {
    return Response.json({ ok: true, ...(await bootstrap()) });
  } catch (err) {
    console.error("studio sync failed:", err);
    return Response.json({ ok: false, error: err instanceof Error ? err.message : "Sync failed" }, { status: 500 });
  }
}

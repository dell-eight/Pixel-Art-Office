import { syncAnalytics } from "@/server/studio/analyticsSync";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST: pull analytics from every platform whose keys are in .env (Facebook, Instagram). */
export async function POST() {
  try {
    return Response.json({ ok: true, platforms: await syncAnalytics() });
  } catch (err) {
    console.error("analytics sync failed:", err);
    return Response.json({ ok: false, error: "Analytics sync failed" }, { status: 500 });
  }
}

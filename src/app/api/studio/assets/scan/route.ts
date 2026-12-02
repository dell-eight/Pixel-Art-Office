import { scanAssets } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/** POST: record the files that really exist in each film folder (final video, thumbnail, voice, sound, page, uploads). Safe to repeat. */
export async function POST() {
  try {
    return Response.json({ ok: true, ...(await scanAssets()) });
  } catch (err) {
    console.error("asset scan failed:", err);
    return Response.json({ ok: false, error: "Scan failed" }, { status: 500 });
  }
}

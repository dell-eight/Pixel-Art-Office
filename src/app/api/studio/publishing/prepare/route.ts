import { ModuleError, preparePublishing } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/** POST { videoId, platformId? }: a draft record for every active platform (or just the named one), filled from the video's caption, hashtags and cover. */
export async function POST(req: Request) {
  let body: { videoId?: unknown; platformId?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }
  if (typeof body.videoId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.videoId)) return Response.json({ ok: false, error: "videoId is required" }, { status: 400 });
  const platformId = typeof body.platformId === "string" && /^[0-9a-f-]{36}$/i.test(body.platformId) ? body.platformId : undefined;
  try {
    return Response.json({ ok: true, ...(await preparePublishing(body.videoId, undefined, platformId)) });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("prepare publishing failed:", err);
    return Response.json({ ok: false, error: "Could not prepare" }, { status: 500 });
  }
}

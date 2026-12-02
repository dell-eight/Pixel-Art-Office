import { ModuleError, preparePublishing } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

/** POST { videoId }: a draft record for every active platform, filled from the video's caption, hashtags and cover. */
export async function POST(req: Request) {
  let body: { videoId?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* handled below */
  }
  if (typeof body.videoId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.videoId)) return Response.json({ ok: false, error: "videoId is required" }, { status: 400 });
  try {
    return Response.json({ ok: true, ...(await preparePublishing(body.videoId)) });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("prepare publishing failed:", err);
    return Response.json({ ok: false, error: "Could not prepare" }, { status: 500 });
  }
}

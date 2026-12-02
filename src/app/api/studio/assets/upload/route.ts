import { ASSET_KINDS } from "@/shared/studio/model";
import { ModuleError, saveUpload } from "@/server/studio/modules";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST multipart: file, kind, videoId? (a video with a film folder), note?. The file is really written to disk. */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ ok: false, error: "Send a multipart form with a file" }, { status: 400 });
  }
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "other");
  const videoId = (form.get("videoId") as string | null) || null;
  if (!(file instanceof File) || file.size === 0) return Response.json({ ok: false, error: "Choose a file" }, { status: 422 });
  if (!(ASSET_KINDS as readonly string[]).includes(kind)) return Response.json({ ok: false, error: "Unknown asset kind" }, { status: 422 });
  if (videoId && !/^[0-9a-f-]{36}$/i.test(videoId)) return Response.json({ ok: false, error: "Bad video id" }, { status: 422 });
  try {
    const item = await saveUpload({ name: file.name, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) }, { kind, videoId, note: (form.get("note") as string | null) || null });
    return Response.json({ ok: true, item }, { status: 201 });
  } catch (err) {
    if (err instanceof ModuleError) return Response.json({ ok: false, error: err.message }, { status: err.status });
    console.error("upload failed:", err);
    return Response.json({ ok: false, error: "Could not store the file" }, { status: 500 });
  }
}

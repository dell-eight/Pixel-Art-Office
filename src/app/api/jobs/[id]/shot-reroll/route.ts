import { redactSecret } from "@/server/providers/retry";
import { rerollVideoShot } from "@/server/pipeline/shotReroll";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const body = await req.json();
    const shotIndex = Number(body?.shotIndex);
    if (isNaN(shotIndex) || shotIndex < 0) {
      return Response.json({ error: "Invalid shotIndex" }, { status: 400 });
    }

    const result = await rerollVideoShot({
      jobId: id,
      shotIndex,
      motionPrompt: typeof body?.motionPrompt === "string" ? body.motionPrompt : undefined,
      cameraMove: typeof body?.cameraMove === "string" ? body.cameraMove : undefined,
    });

    return Response.json({
      ok: true,
      shotIndex,
      durationSec: result.durationSec,
      clipPath: result.clipPath,
      finalMp4Path: result.finalMp4Path,
      draftMp4Path: result.draftMp4Path,
      posterJpgPath: result.posterJpgPath,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecret(rawMsg);
    return Response.json({ error: safeMsg }, { status: 500 });
  }
}

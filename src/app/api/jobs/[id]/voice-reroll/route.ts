import { rerollVoiceLine } from "@/server/pipeline/voiceReroll";
import type { VoiceSpec } from "@/shared/schemas";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await req.json();
    const beatIndex = Number(body?.beatIndex);
    if (!Number.isInteger(beatIndex) || beatIndex < 0) {
      return Response.json({ ok: false, error: "Missing or invalid 'beatIndex'" }, { status: 400 });
    }

    const result = await rerollVoiceLine({
      jobId: id,
      beatIndex,
      newText: typeof body?.newText === "string" ? body.newText : undefined,
      voiceSpec: body?.voiceSpec as VoiceSpec | undefined,
    });

    return Response.json({ ok: true, ...result });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

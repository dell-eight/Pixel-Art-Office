import { prisma } from "@/server/db";
import { getSubscriptionLines, saveSubscriptionLines, ensureSubscriptionLedger } from "@/server/pipeline/budget";
import { subscriptionsTotalPhp } from "@/shared/peBudget";

export const dynamic = "force-dynamic";

/** GET: the fixed monthly lines (CapCut, ElevenLabs Starter, Gemini), booked into this month's ledger on first read. */
export async function GET() {
  try {
    await ensureSubscriptionLedger(prisma);
    const lines = await getSubscriptionLines(prisma);
    return Response.json({ ok: true, lines, totalPhp: subscriptionsTotalPhp(lines) });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}

/** POST { lines: [{ id, php?, enabled? }] }: edit prices / switch lines on or off (this month's rows are re-priced too). */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!Array.isArray(body?.lines)) return Response.json({ error: "lines must be an array" }, { status: 400 });
    const current = await getSubscriptionLines(prisma);
    const next = current.map((l) => ({ ...l, ...(body.lines.find((x: { id?: string }) => x.id === l.id) ?? {}) }));
    const lines = await saveSubscriptionLines(prisma, next);
    return Response.json({ ok: true, lines, totalPhp: subscriptionsTotalPhp(lines) });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 400 });
  }
}

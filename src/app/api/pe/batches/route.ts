import { prisma } from "@/server/db";
import { batchStore, prismaBatchDeps, proposeWeek } from "@/server/pipeline/pocketEngineer/batchDeps";
import { createBatchFromPicks } from "@/server/pipeline/pocketEngineer/batch";
import { redactSecret } from "@/server/providers/retry";
import { batchColumnOf, PE_BATCH_STEPS, readyForStep } from "@/shared/peBatch";

export const dynamic = "force-dynamic";

/** GET: every batch, newest first, with each episode's current job state and which step buttons have work to do. */
export async function GET() {
  try {
    const batches = (await batchStore().list()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const ids = batches.flatMap((b) => b.episodes.map((e) => e.jobId));
    const rows = ids.length ? await prisma.job.findMany({ where: { id: { in: ids } }, select: { id: true, state: true, error: true } }) : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return Response.json({
      ok: true,
      steps: PE_BATCH_STEPS,
      batches: batches.map((b) => ({
        ...b,
        episodes: b.episodes.map((e) => {
          const j = byId.get(e.jobId);
          return { ...e, state: j?.state ?? "?", error: j?.error ?? null, column: batchColumnOf(j?.state ?? "") };
        }),
        ready: Object.fromEntries(PE_BATCH_STEPS.map((s) => [s.id, b.episodes.filter((e) => readyForStep(s, byId.get(e.jobId)?.state ?? "")).length])),
      })),
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)), batches: [] }, { status: 500 });
  }
}

/**
 * POST { action: "propose" }: Pip proposes 10 machines (60-day rule, none twice)
 * POST { action: "create", batchId, picks: number[7] }: create the seven jobs with consecutive episode numbers
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (body?.action === "propose") return Response.json({ ok: true, batch: await proposeWeek() });
    if (body?.action === "create") {
      const picks = Array.isArray(body.picks) ? body.picks.map(Number) : [];
      const batch = await createBatchFromPicks({ store: batchStore(), deps: prismaBatchDeps, batchId: String(body.batchId ?? ""), picks });
      return Response.json({ ok: true, batch });
    }
    return Response.json({ error: "action must be propose or create" }, { status: 400 });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }
}

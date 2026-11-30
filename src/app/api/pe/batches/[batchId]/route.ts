import { batchStore, runWeekStep } from "@/server/pipeline/pocketEngineer/batchDeps";
import { redactSecret } from "@/server/providers/retry";
import { stepById } from "@/shared/peBatch";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await ctx.params;
  const batch = await batchStore().get(batchId);
  return batch ? Response.json({ ok: true, batch }) : Response.json({ error: "Batch not found" }, { status: 404 });
}

/**
 * POST { action: "run-step", step: "plans" | "stills" | "clips" | "edit" | "schedule" }
 * Starts the step for every job that is ready for it and returns at once; the jobs run in the background with the
 * step's concurrency (Vidu clips one at a time). Poll GET /api/pe/batches for progress.
 */
export async function POST(req: Request, ctx: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await ctx.params;
  try {
    const body = await req.json();
    if (body?.action !== "run-step") return Response.json({ error: "action must be run-step" }, { status: 400 });
    const step = stepById(String(body.step));
    if (!step) return Response.json({ error: "unknown step" }, { status: 400 });
    const batch = await batchStore().get(batchId);
    if (!batch) return Response.json({ error: "Batch not found" }, { status: 404 });
    if (batch.activeStep) return Response.json({ error: `The "${batch.activeStep}" step is still running` }, { status: 409 });

    void runWeekStep(batchId, step.id).catch((err) => console.error(`Batch ${batchId} step ${step.id} failed:`, err));
    return Response.json({ ok: true, started: step.id });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }
}

import { prisma } from "@/server/db";
import type { ModelResult } from "./model";

/** Total tokens and estimated cost per desk, kept in the film's .pe-studio.json. */
export interface FilmUsage {
  [desk: string]: { calls: number; inputTokens: number; outputTokens: number; estUsd: number };
}

export function addUsage(into: FilmUsage | undefined, desk: string, u: ModelResult["usage"]): FilmUsage {
  const out: FilmUsage = { ...(into ?? {}) };
  const cur = out[desk] ?? { calls: 0, inputTokens: 0, outputTokens: 0, estUsd: 0 };
  out[desk] = {
    calls: cur.calls + 1,
    inputTokens: cur.inputTokens + u.inputTokens,
    outputTokens: cur.outputTokens + u.outputTokens,
    estUsd: cur.estUsd + u.estUsd,
  };
  return out;
}

export const totalUsd = (u: FilmUsage | undefined): number => Object.values(u ?? {}).reduce((a, b) => a + b.estUsd, 0);

type Sink = (u: ModelResult["usage"]) => Promise<void>;
let sinkOverride: Sink | null = null;
/** Tests replace the ledger so they never write to the real database. */
export function setLedgerSinkForTests(s: Sink | null): void {
  sinkOverride = s;
}

/** Put a call on the budget ledger, like every other provider call. Never lets a database problem fail the desk. */
export async function recordLedger(u: ModelResult["usage"]): Promise<void> {
  if (sinkOverride) return sinkOverride(u);
  try {
    await prisma.ledgerEntry.create({
      data: {
        jobId: null,
        stageRunId: null,
        provider: "openai",
        model: u.model,
        units: u.inputTokens + u.outputTokens,
        estUsd: u.estUsd,
        actualUsd: u.estUsd,
        status: "committed",
      },
    });
  } catch (e) {
    console.warn("PE Studio: could not write the OpenAI ledger entry:", e instanceof Error ? e.message : e);
  }
}

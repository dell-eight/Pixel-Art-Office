import { z } from "zod";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { loadPeResearch, peResearchDir, peResearchPrompt, savePeResearch, writePeResearchPrompt, PE_RESEARCH_MIN_CHARS } from "@/server/pipeline/pocketEngineer/research";
import { resumePeJob } from "@/server/pipeline/pocketEngineer/resume";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";

/** The machine and episode number of a job: from the brief, else from Pip's finished idea. */
async function researchTarget(id: string): Promise<{ machine: string; episodeNumber: number; state: string }> {
  const job = await prisma.job.findUnique({ where: { id }, include: { stageRuns: true } });
  if (!job) throw new Error("Job not found");
  const brief = JSON.parse(job.briefJson) as { machine?: string; episodeNumber?: number };
  const idea = job.stageRuns
    .filter((r) => r.stage === "BRIEFED" && r.status === "done" && r.outputJson)
    .sort((a, b) => +(b.finishedAt ?? 0) - +(a.finishedAt ?? 0))[0];
  const out = idea?.outputJson ? (JSON.parse(idea.outputJson) as { machine?: string; episodeNumber?: number }) : {};
  const machine = brief.machine ?? out.machine;
  if (!machine) throw new Error("The machine is not chosen yet");
  return { machine, episodeNumber: brief.episodeNumber ?? out.episodeNumber ?? 1, state: job.state };
}

/** GET: the research prompt, where the research file goes, and whether it is there yet. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { machine, episodeNumber, state } = await researchTarget(id);
    const root = env().PE_OUTPUT_ROOT;
    const dir = await writePeResearchPrompt(root, episodeNumber, machine);
    const research = await loadPeResearch(root, episodeNumber, machine);
    return Response.json({
      ok: true,
      state,
      machine,
      episodeNumber,
      folder: peResearchDir(root, episodeNumber, machine),
      researchFile: "research.md",
      hasResearch: Boolean(research),
      researchChars: research?.text.length ?? 0,
      minChars: PE_RESEARCH_MIN_CHARS,
      prompt: peResearchPrompt(machine),
      promptFolder: dir,
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

/**
 * POST { text? }: saves pasted research as planning\research.md (when text is given) and resumes the job.
 * Without text it just resumes, for when the file was saved by hand.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const body = await req.json().catch(() => ({}));
    const { machine, episodeNumber, state } = await researchTarget(id);
    if (state !== "AWAITING_RESEARCH") return Response.json({ error: `Job is not waiting for research (state: ${state})` }, { status: 400 });
    const root = env().PE_OUTPUT_ROOT;
    if (typeof body?.text === "string" && body.text.trim()) await savePeResearch(root, episodeNumber, machine, body.text);
    const research = await loadPeResearch(root, episodeNumber, machine);
    if (!research) {
      return Response.json(
        { error: `No research yet: save the report as ${peResearchDir(root, episodeNumber, machine)}\\research.md (at least ${PE_RESEARCH_MIN_CHARS} characters) or send it as { text }.` },
        { status: 400 },
      );
    }
    await resumePeJob(id);
    return Response.json({ ok: true, researchChars: research.text.length, resumed: true });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }
}

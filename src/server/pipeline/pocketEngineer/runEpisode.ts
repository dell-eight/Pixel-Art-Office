/**
 * Pocket Engineer episode planning (Phase 2): Pip (episode idea) -> Sam (10-shot plan + narration sync check)
 * -> Gate 1. Called from stateMachine.ts so that file does not grow. After Gate 1 is approved this returns
 * `{ proceed: true }` and the state machine carries on with the standard pipeline until later phases land.
 */
import { z } from "zod";
import { computeGeminiTextActualUsd, GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { generateValidated } from "@/server/pipeline/llm";
import type { Recorder } from "@/server/pipeline/recorder";
import type { LoadedSkill } from "@/server/pipeline/skills";
import type { PipelineResult } from "@/server/pipeline/stateMachine";
import type { TextProvider } from "@/server/providers/types";
import { normalizePeEpisodePlan } from "@/shared/peEpisode";
import type { Role } from "@/shared/roster";
import {
  PeEpisodeIdeaSchema,
  PeEpisodePlanSchema,
  PE_REEL,
  type Brief,
  type PeEpisodeIdea,
  type PeEpisodePlan,
} from "@/shared/schemas";
import { mirrorPlanToPlanning, writeEpisodePlanFiles } from "./episodePlan";
import { checkNarrationSync } from "./narrationSync";
import path from "node:path";
import {
  AWAITING_RESEARCH_MESSAGE,
  loadPeResearch,
  PE_RESEARCH_PROMPT_FILE,
  peResearchDir,
  researchPromptBlock,
  writePeResearchPrompt,
} from "./research";

export const PE_REPEAT_WINDOW_DAYS = 60;

type ExecuteStage = <T>(
  stageName: string,
  employee: Role,
  input: unknown,
  action: (runId: string) => Promise<T>,
  opts?: { setState?: boolean },
) => Promise<{ value: T; cached: boolean; inputHash: string }>;

export interface PeEpisodeContext {
  brief: Brief;
  jobDir: string;
  rec: Recorder;
  text: TextProvider;
  loadSkill: (role: Role) => Promise<LoadedSkill>;
  executeStage: ExecuteStage;
  handoff: (fromDesk: string, toDesk: string, message: string) => Promise<void>;
  autoApprove: boolean;
  /** PE_OUTPUT_ROOT: when set, the plan is also saved to "<root>\Episode N — <machine>\planning". */
  outputRoot?: string;
  /** Pause in AWAITING_RESEARCH until planning\research.md exists (set by the state machine for live runs). */
  requireResearch?: boolean;
  /** The verified research text, once loaded; it rules the script and the anatomy. */
  research?: string;
}

export type PeEpisodeOutcome = { proceed: true; plan: PeEpisodePlan } | { proceed: false; result: PipelineResult };

const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** True when `machine` matches (equal, or one contains the other) any recently used machine/topic. */
export function isRecentlyUsedMachine(machine: string, recent: readonly string[]): string | null {
  const m = normName(machine);
  if (m.length < 3) return null;
  for (const r of recent) {
    const n = normName(r);
    if (n.length < 3) continue;
    if (n === m || n.includes(m) || m.includes(n)) return r;
  }
  return null;
}

export function usageCost(rec: Recorder, runId: string, res: { meta: Parameters<typeof computeGeminiTextActualUsd>[0] & { provider: string; model: string; units: number; unit: string } }) {
  return rec.recordCost?.({
    stageRunId: runId,
    provider: res.meta.provider,
    model: res.meta.model,
    units: res.meta.units || 1,
    unit: res.meta.unit || "tokens",
    estUsd: GEMINI_TEXT_CALL_EST_USD,
    actualUsd: computeGeminiTextActualUsd(res.meta),
  });
}

export async function runPeEpisodePlanning(ctx: PeEpisodeContext): Promise<PeEpisodeOutcome> {
  const { brief, jobDir, rec, text, loadSkill, executeStage, handoff } = ctx;

  /* ---------------- BRIEFED: Pip ---------------- */
  const pipSkill = await loadSkill("producer");
  const userChoseMachine = Boolean(brief.machine);
  const ideaRes = await executeStage<PeEpisodeIdea>(
    "BRIEFED",
    "producer",
    // The repeat list is deliberately NOT part of the cache key: re-running after Gate 1 must not re-pick the machine.
    { pe: true, brief, skillVersion: pipSkill.version },
    async (runId) => {
      await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const recent = userChoseMachine ? [] : ((await rec.getRecentTopics?.(PE_REPEAT_WINDOW_DAYS)) ?? []);
      const schema = PeEpisodeIdeaSchema.superRefine((idea, c) => {
        const hit = isRecentlyUsedMachine(idea.machine, recent);
        if (hit) c.addIssue({ code: "custom", message: `machine "${idea.machine}" repeats "${hit}", used in the last ${PE_REPEAT_WINDOW_DAYS} days; pick a different machine`, path: ["machine"] });
      });
      const user = [
        "PE_MODE: pocket-engineer",
        "Return JSON matching: {\"episodeNumber\": integer (optional), \"machine\": string, \"oneIdea\": string, \"thingToFollow\": \"water\"|\"heat\"|\"electricity\"|\"force\", \"hook\": string, \"factsToVerify\": string[], \"safetyNote\": string (optional)}.",
        brief.machine ? `Machine (fixed by the user): ${brief.machine}` : `Brief topic / seed idea: ${brief.topic}`,
        brief.episodeNumber ? `Episode number: ${brief.episodeNumber}` : "",
        `Audience: ${brief.audience}. Tone: ${brief.tone}.`,
        recent.length ? `Machines used in the last ${PE_REPEAT_WINDOW_DAYS} days (do NOT repeat): ${recent.join("; ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const res = await generateValidated(text, { role: "producer", system: pipSkill.prompt, user, params: pipSkill.params }, schema, {
        maxAttempts: 3,
        initialDelayMs: 200,
      });
      await usageCost(rec, runId, res);
      return res.value;
    },
  );
  const idea = ideaRes.value;
  const episodeNumber = brief.episodeNumber ?? idea.episodeNumber ?? 1;
  const machine = brief.machine ?? idea.machine;
  if (!ideaRes.cached) await handoff("producer", "scriptwriter", "Episode idea ready → Scriptwriter");

  /* ---------------- RESEARCH (before any script, anatomy or image prompt) ---------------- */
  if (ctx.outputRoot && ctx.requireResearch) {
    await writePeResearchPrompt(ctx.outputRoot, episodeNumber, machine);
    const research = await loadPeResearch(ctx.outputRoot, episodeNumber, machine);
    if (!research) {
      const dir = peResearchDir(ctx.outputRoot, episodeNumber, machine);
      await rec.setState("AWAITING_RESEARCH");
      await rec.log("info", "producer", `[PE RESEARCH] ${AWAITING_RESEARCH_MESSAGE} Prompt: ${path.join(dir, PE_RESEARCH_PROMPT_FILE)}`);
      return { proceed: false, result: { state: "AWAITING_RESEARCH" } };
    }
    ctx.research = research.text;
    await rec.log("info", "producer", `[PE RESEARCH] using ${research.path} (${research.text.length} chars) as ground truth`);
  }

  /* ---------------- SCRIPTING: Sam ---------------- */
  const samSkill = await loadSkill("scriptwriter");
  const scriptRev = await rec.getLatestRevision?.("SCRIPT_REVIEW");
  const planRes = await executeStage<PeEpisodePlan>(
    "SCRIPTING",
    "scriptwriter",
    { pe: true, idea, episodeNumber, machine, skillVersion: samSkill.version, revisionId: scriptRev?.id ?? null, revisionNote: scriptRev?.comment ?? null },
    async (runId) => {
      await rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      // Recompute word count / script / "Images used" from the shot lines before validating: LLMs miscount.
      const schema = z.preprocess(
        (raw) => normalizePeEpisodePlan(raw, { episodeNumber, machine, thingToFollow: idea.thingToFollow }),
        PeEpisodePlanSchema,
      ) as unknown as z.ZodType<PeEpisodePlan>;
      const user = [
        "PE_MODE: pocket-engineer",
        `Return a PeEpisodePlan JSON for episode ${episodeNumber}: ${machine}. Exactly ${PE_REEL.shotCount} shots, ${PE_REEL.minSeconds}-${PE_REEL.maxSeconds} s total, about ${PE_REEL.targetWords} words, 3-5 shots of kind "vidu", last line = the CTA.`,
        `Required keys: episodeNumber, machine, oneIdea, thingToFollow, hook, script, wordCount, estSeconds, shots[], accuracyChecklist[], simplifications[], postCaption.`,
        `Idea: ${JSON.stringify(idea)}`,
        scriptRev?.comment ? `Human reviewer requested changes:\n${scriptRev.comment}` : "",
        researchPromptBlock(ctx.research),
      ]
        .filter(Boolean)
        .join("\n");

      let res;
      try {
        res = await generateValidated(text, { role: "scriptwriter", system: samSkill.prompt, user, params: samSkill.params }, schema, {
          maxAttempts: 1,
          initialDelayMs: 100,
        });
      } catch (firstErr) {
        // Timing / word-count / shot-rule audit failed: one repair pass at temperature 0.4 with the audit errors.
        const why = firstErr instanceof Error ? firstErr.message : String(firstErr);
        await rec.log("warn", "scriptwriter", `[PE PLAN AUDIT] first draft failed, running repair pass at temperature 0.4: ${why.slice(0, 400)}`);
        res = await generateValidated(
          text,
          {
            role: "scriptwriter",
            system: samSkill.prompt,
            user: `${user}\n\nYour previous draft failed the audit. Fix every issue and keep everything else:\n${why}`,
            params: { ...samSkill.params, temperature: 0.4 },
          },
          schema,
          { maxAttempts: 2, initialDelayMs: 200 },
        );
      }
      await usageCost(rec, runId, res);

      // Line-by-line narration/picture sync check (advisory; never fails the stage).
      const sync = await checkNarrationSync(text, res.value, samSkill.prompt);
      if (sync.error) await rec.log("warn", "scriptwriter", `[PE SYNC CHECK] skipped: ${sync.error.slice(0, 200)}`);
      if (sync.meta) await usageCost(rec, runId, { meta: sync.meta });
      return { ...res.value, syncCheck: sync.sync };
    },
  );
  const plan = planRes.value;
  const { mdPath, jsonPath } = await writeEpisodePlanFiles(jobDir, plan);
  if (ctx.outputRoot) await mirrorPlanToPlanning(ctx.outputRoot, plan);
  await rec.artifact("episode-plan", mdPath, "text/markdown", { episodeNumber, machine });
  await rec.artifact("episode-plan-json", jsonPath, "application/json", { episodeNumber, machine });
  if (!planRes.cached) {
    await rec.log("info", "scriptwriter", `[PE PLAN] ${plan.shots.length} shots, ${plan.wordCount} words, ~${plan.estSeconds}s, ${plan.syncCheck?.suggestions.length ?? 0} sync suggestion(s)`);
    await handoff("scriptwriter", "SCRIPT_REVIEW", "Episode plan ready → Gate 1 (Script Review)");
  }

  /* ---------------- Gate 1 ---------------- */
  let decision = rec.getGateDecision ? await rec.getGateDecision("SCRIPT_REVIEW") : null;
  if (!decision && ctx.autoApprove) decision = { decision: "approved", comment: "Auto-approved episode plan" };

  if (decision?.decision === "rejected") {
    const reason = `Episode plan rejected at gate: ${decision.comment ?? "No feedback given"}`;
    await rec.log("warn", "scriptwriter", reason);
    await rec.setState("REJECTED", reason);
    return { proceed: false, result: { state: "REJECTED", error: reason } };
  }
  if (!decision || decision.decision === "waiting" || decision.decision === "request_changes") {
    await rec.setState("SCRIPT_REVIEW");
    await rec.gateWaiting?.(
      "SCRIPT_REVIEW",
      decision?.decision === "request_changes" ? "Revised episode plan ready for Gate 1 review" : "Waiting for human approval at SCRIPT_REVIEW",
    );
    await rec.log("info", "scriptwriter", "Pipeline paused at SCRIPT_REVIEW human gate (Pocket Engineer episode plan)");
    return { proceed: false, result: { state: "SCRIPT_REVIEW", waitingGate: "SCRIPT_REVIEW" } };
  }
  await rec.log("info", null, `Gate SCRIPT_REVIEW passed: ${decision.comment ?? "Approved"}`);
  return { proceed: true, plan };
}

/**
 * Phase 3a - ANATOMY (Dan): research how the real machine is built BEFORE any image prompt exists,
 * and keep that parts sheet in front of every later check.
 */
import { GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { generateValidated, sha256 } from "@/server/pipeline/llm";
import { PePartsSheetSchema, type PeEpisodePlan, type PePartsSheet } from "@/shared/schemas";
import { type PeEpisodeContext, usageCost } from "./runEpisode";
import { researchPromptBlock } from "./research";

export function buildAnatomyPrompt(plan: PeEpisodePlan, research?: string): string {
  const shots = plan.shots
    .map((s) => `Shot ${s.index} [${s.section}] ${s.seconds}s, orange part "${s.orangePart}": ${s.narration}`)
    .join("\n");
  return [
    "PE_MODE: pocket-engineer",
    "PE_ANATOMY",
    `Machine: ${plan.machine}. Thing to follow: ${plan.thingToFollow}. One idea: ${plan.oneIdea}`,
    "Research how a typical version of this machine is really built (use search). Keep it general across brands.",
    'Return JSON only: {"machine": string, "parts": [{"id": snake_case string, "name": string, "whereItSits": string, "connectsTo": [part ids], "material": "metal" | "white plastic" | ..., "movesInShot": [shot numbers 1-10]}], "mustNotDraw": [string], "simplifications": [string]}.',
    "Include every part the shots below show or move, and nothing the real machine lacks. List things that must NEVER be drawn (parts that are not really there) in mustNotDraw.",
    research ? "Build the parts sheet from the VERIFIED RESEARCH below: its parts, positions and orientations are authoritative. Do not move, rotate or add parts it does not support." : "",
    researchPromptBlock(research),
    "",
    shots,
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
}

export async function runAnatomy(ctx: PeEpisodeContext, plan: PeEpisodePlan): Promise<{ sheet: PePartsSheet; cached: boolean }> {
  const skill = await ctx.loadSkill("artDirector");
  const res = await ctx.executeStage<PePartsSheet>(
    "ANATOMY",
    "artDirector",
    {
      pe: true,
      skillVersion: skill.version,
      plan: sha256({ machine: plan.machine, oneIdea: plan.oneIdea, shots: plan.shots.map((s) => [s.index, s.narration, s.orangePart, s.kind, s.images]) }),
      // new research re-runs the anatomy (and so the art prompts after it); no research keeps the old key
      ...(ctx.research ? { research: sha256(ctx.research) } : {}),
    },
    async (runId) => {
      await ctx.rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const out = await generateValidated(
        ctx.text,
        {
          role: "artDirector",
          system: skill.prompt,
          user: buildAnatomyPrompt(plan, ctx.research),
          // Gemini cannot mix the search tool with JSON mime mode; the prompt demands JSON and generateValidated parses it.
          params: { ...skill.params, search_grounding: true },
        },
        PePartsSheetSchema,
        { maxAttempts: 3, initialDelayMs: 200 },
      );
      await usageCost(ctx.rec, runId, out);
      const sources = [...new Set([...(out.value.sources ?? []), ...(out.meta.sources ?? [])])];
      return { ...out.value, machine: plan.machine, sources };
    },
  );
  return { sheet: res.value, cached: res.cached };
}

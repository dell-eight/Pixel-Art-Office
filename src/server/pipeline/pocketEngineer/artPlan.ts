/**
 * Phase 3b - ART_PLANNING (Dan): one Gemini prompt per image stem (master style + shot + avoid line, or an
 * edit instruction for -end images) and a short physical Vidu prompt per hero shot, all tied to the parts sheet.
 * The LLM only writes the shot descriptions; code assembles the final prompts so the verbatim strings are always right.
 */
import { z } from "zod";
import { GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { generateValidated, sha256 } from "@/server/pipeline/llm";
import { PE_IMAGE_STEM_RE, PeEpisodePlanSchema, type PeEpisodePlan, type PePartsSheet } from "@/shared/schemas";
import { assemblePocketEngineerImagePrompt } from "@/shared/styleLock";
import { generateAccuracyChecklist, lintPePlanPrompts, type PeLintIssue } from "./promptLint";
import { type PeEpisodeContext, usageCost } from "./runEpisode";

export const PeArtPlanSchema = z.object({
  images: z.array(
    z.object({
      stem: z.string().regex(PE_IMAGE_STEM_RE),
      /** what the image shows, naming the one orange part; no style words (code adds master + avoid lines) */
      shot: z.string().min(10),
      /** -end images only: the single change relative to the -start image */
      editInstruction: z.string().optional(),
      /** parts-sheet ids; the first is the orange part */
      partIds: z.array(z.string()).min(1),
    }),
  ),
  vidu: z.array(z.object({ shot: z.number().int().min(1).max(10), prompt: z.string().min(5) })).default([]),
});
export type PeArtPlan = z.infer<typeof PeArtPlanSchema>;

export function buildArtPlanPrompt(plan: PeEpisodePlan, sheet: PePartsSheet): string {
  const stems = plan.shots
    .filter((s) => s.kind !== "reverse")
    .map((s) => `Shot ${s.index} (${s.kind}, orange part "${s.orangePart}"): images ${s.images.join(", ")}. Narration: ${s.narration}`)
    .join("\n");
  return [
    "PE_MODE: pocket-engineer",
    "PE_ART_PLAN",
    `Machine: ${plan.machine}.`,
    `Parts sheet: ${JSON.stringify(sheet.parts.map((p) => ({ id: p.id, name: p.name, whereItSits: p.whereItSits, material: p.material })))}`,
    `Must never be drawn: ${sheet.mustNotDraw.join("; ") || "(none)"}`,
    'Return JSON only: {"images": [{"stem": string, "shot": string, "editInstruction": string (-end images only), "partIds": [ids]}], "vidu": [{"shot": number, "prompt": string}]}.',
    "Write one entry per image stem listed below. `shot` describes only what the image shows: it names exactly ONE orange part (the first partId) and uses each referenced part's exact name. Do NOT include style words, 'Avoid' lines or the master style: code adds them.",
    `Close-ups must say "inside the cut-open ${plan.machine}". Parts stay where the parts sheet says they sit.`,
    "A -end image is an edit of its -start image: give editInstruction naming the one change (do not mention orange in it); everything else is identical.",
    "Vidu prompts: name the one moving part; everything else stays still, nothing falls or floats, camera static, no zoom.",
    "",
    stems,
  ].join("\n");
}

/** Builds the stored prompt entries from the LLM's shot descriptions. */
export function assemblePePrompts(plan: PeEpisodePlan, art: PeArtPlan): NonNullable<PeEpisodePlan["prompts"]> {
  const gemini = art.images.map((img) => {
    const isEnd = img.stem.endsWith("-end");
    const prompt = isEnd
      ? assemblePocketEngineerImagePrompt({ shot: img.shot, mode: "edit", editInstruction: img.editInstruction ?? "" })
      : assemblePocketEngineerImagePrompt({ shot: img.shot, mode: "t2i" });
    return {
      stem: img.stem,
      prompt,
      shot: img.shot,
      editInstruction: isEnd ? img.editInstruction : undefined,
      editOf: isEnd ? img.stem.replace(/-end$/, "-start") : undefined,
      partIds: img.partIds,
    };
  });
  // Plan order, not LLM order.
  const order = plan.shots.flatMap((s) => s.images);
  gemini.sort((a, b) => order.indexOf(a.stem) - order.indexOf(b.stem));
  return { gemini, vidu: art.vidu, elevenlabs: undefined };
}

function viduIssues(plan: PeEpisodePlan, art: PeArtPlan): PeLintIssue[] {
  const issues: PeLintIssue[] = [];
  for (const s of plan.shots.filter((x) => x.kind === "vidu")) {
    const p = art.vidu.find((v) => v.shot === s.index);
    const stem = `shot-${String(s.index).padStart(2, "0")}`;
    if (!p) issues.push({ stem, rule: "vidu", message: `shot ${s.index} has no Vidu prompt` });
    else if (!/camera static/i.test(p.prompt) || !/no zoom/i.test(p.prompt)) {
      issues.push({ stem, rule: "vidu", message: `Vidu prompt for shot ${s.index} must say "camera static" and "no zoom"` });
    }
  }
  return issues;
}

/** Applies the prompts to the plan, regenerates the accuracy checklist, and returns lint issues (empty = clean). */
export function applyArtPlan(plan: PeEpisodePlan, sheet: PePartsSheet, art: PeArtPlan): { plan: PeEpisodePlan; issues: PeLintIssue[] } {
  const next: PeEpisodePlan = {
    ...plan,
    partsSheet: sheet,
    prompts: assemblePePrompts(plan, art),
    accuracyChecklist: generateAccuracyChecklist(sheet),
    simplifications: [...new Set([...plan.simplifications, ...sheet.simplifications])],
  };
  return { plan: next, issues: [...lintPePlanPrompts(next, sheet), ...viduIssues(plan, art)] };
}

export async function runPeArtPlanning(
  ctx: PeEpisodeContext,
  plan: PeEpisodePlan,
  sheet: PePartsSheet,
): Promise<{ plan: PeEpisodePlan; cached: boolean }> {
  const skill = await ctx.loadSkill("artDirector");
  const rev = await ctx.rec.getLatestRevision?.("KEYFRAME_REVIEW");
  const res = await ctx.executeStage<PeEpisodePlan>(
    "ART_PLANNING",
    "artDirector",
    { pe: true, skillVersion: skill.version, plan: sha256({ s: plan.shots, m: plan.machine }), sheet: sha256(sheet), revisionId: rev?.id ?? null },
    async (runId) => {
      await ctx.rec.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const user = buildArtPlanPrompt(plan, sheet) + (rev?.comment ? `\n\nHuman reviewer requested changes:\n${rev.comment}` : "");
      const ask = async (extra: string, temperature?: number) => {
        const out = await generateValidated(
          ctx.text,
          { role: "artDirector", system: skill.prompt, user: user + extra, params: temperature === undefined ? skill.params : { ...skill.params, temperature } },
          PeArtPlanSchema,
          { maxAttempts: 3, initialDelayMs: 200 },
        );
        await usageCost(ctx.rec, runId, out);
        return applyArtPlan(plan, sheet, out.value);
      };
      let result = await ask("");
      if (result.issues.length > 0) {
        const list = result.issues.map((i) => `${i.stem}: ${i.message}`).join("\n");
        await ctx.rec.log("warn", "artDirector", `[PE PROMPT LINT] ${result.issues.length} issue(s), running one repair pass:\n${list.slice(0, 800)}`);
        result = await ask(`\n\nYour previous prompts failed the lint. Fix every issue and keep the rest:\n${list}`, 0.2);
      }
      if (result.issues.length > 0) {
        throw new Error(`Prompt lint failed after repair: ${result.issues.map((i) => `${i.stem}: ${i.message}`).join("; ")}`);
      }
      const parsed = PeEpisodePlanSchema.safeParse(result.plan);
      if (!parsed.success) throw new Error(`Art plan invalid: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
      return parsed.data;
    },
  );
  return { plan: res.value, cached: res.cached };
}

/**
 * Gate 2 "Edit prompt": replaces the shot description (or, for a -end image, the edit instruction) of one image and
 * re-assembles its stored prompt. Returns the lint issues for the new prompt (warnings; the reviewer decides).
 */
export function editPePrompt(plan: PeEpisodePlan, stem: string, text: string): { plan: PeEpisodePlan; issues: PeLintIssue[] } {
  const clean = text.trim();
  if (clean.length < 10) throw new Error("The new prompt text is too short");
  const gemini = plan.prompts?.gemini ?? [];
  const cur = gemini.find((p) => p.stem === stem);
  if (!cur) throw new Error(`No prompt for ${stem}`);
  const isEnd = stem.endsWith("-end");
  const next = isEnd
    ? { ...cur, editInstruction: clean, prompt: assemblePocketEngineerImagePrompt({ shot: cur.shot ?? "", mode: "edit", editInstruction: clean }) }
    : { ...cur, shot: clean, prompt: assemblePocketEngineerImagePrompt({ shot: clean, mode: "t2i" }) };
  const updated: PeEpisodePlan = { ...plan, prompts: { ...(plan.prompts as NonNullable<PeEpisodePlan["prompts"]>), gemini: gemini.map((p) => (p.stem === stem ? next : p)) } };
  const sheet = plan.partsSheet;
  const issues = sheet
    ? lintPePlanPrompts(updated, sheet).filter((i) => i.stem === stem)
    : [];
  return { plan: updated, issues };
}

/**
 * Verify-and-revise loop for the stills (runs before Gate 2 and before any clip credits are spent).
 *
 *   review (code + vision) -> blocking flags? -> rewrite the prompts of the flagged images with the review's
 *   corrections + the parts sheet's positions -> regenerate (dependents follow through the cache keys) -> review again
 *
 * At most PE_IMAGE_MAX_REVISIONS revision rounds. Whatever is still flagged afterwards is reported, never hidden.
 * Resolution and "one orange region" are not blocking: the first is a provider ceiling, the second is a colour-cluster
 * heuristic that the vision accuracy checks supersede.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { PeEpisodePlan } from "@/shared/schemas";
import { z } from "zod";
import { GEMINI_TEXT_CALL_EST_USD } from "@/server/pipeline/budget";
import { generateValidated } from "@/server/pipeline/llm";
import { editPePrompt } from "./artPlan";
import { mirrorPlanToPlanning, writeEpisodePlanFiles } from "./episodePlan";
import { reviewPeImages, type PeFlagCheck, type PeImageFlag, type PeImageReview, type VisionOptions } from "./imageReview";
import { generatePeStills, loadStillsManifest, planPeStills, stillsManifestPath, type PeStillsDeps } from "./stills";

export const PE_IMAGE_MAX_REVISIONS = 3;

export const BLOCKING_CHECKS: ReadonlySet<PeFlagCheck> = new Set<PeFlagCheck>([
  "accuracy",
  "close-up",
  "text",
  "pair-differs",
  "pair-single-change",
  "pair-matches-plan",
  "framing-drift",
  "parts-stay-put",
]);

export const blockingFlags = (flags: readonly PeImageFlag[]) => flags.filter((f) => BLOCKING_CHECKS.has(f.check) && f.stem);

const CORRECTION_RE = /s*CORRECTION (review round d+):[sS]*$/;

/** Undoes earlier corrections: back to the originally planned prompt. */
function stripCorrection<T extends { stem: string; shot?: string; editInstruction?: string; prompt: string }>(p: T): T {
  const shot = p.shot?.replace(CORRECTION_RE, "");
  const editInstruction = p.editInstruction?.replace(CORRECTION_RE, "");
  const prompt = p.prompt.replace(/s*CORRECTION (review round d+):[sS]*?(?= Avoid:)/, "");
  return { ...p, shot, editInstruction, prompt };
}

export interface PeStemRevision {
  stem: string;
  notes: string[];
}

/** One revision per flagged stem; the notes are the review's own sentences. */
export function planRevisions(flags: readonly PeImageFlag[], referenceStem?: string): PeStemRevision[] {
  const all = planRevisionsAll(flags);
  // Every later image is generated from the reference (shot 1): while it is wrong, fixing it fixes the rest, and
  // piling corrections onto the other prompts only makes the model add parts.
  const ref = referenceStem ? all.find((r) => r.stem === referenceStem) : undefined;
  return ref ? [ref] : all;
}

function planRevisionsAll(flags: readonly PeImageFlag[]): PeStemRevision[] {
  const byStem = new Map<string, Set<string>>();
  for (const f of blockingFlags(flags)) {
    const stem = f.stem as string;
    const msg = f.message.replace(new RegExp(`^${stem}:\\s*`), "").replace(/^shot-[\w-]+ -> shot-[\w-]+:\s*/, "");
    byStem.set(stem, (byStem.get(stem) ?? new Set()).add(msg));
  }
  return [...byStem].map(([stem, notes]) => ({ stem, notes: [...notes].slice(0, 5) }));
}

/** Rewrites the prompts of the flagged images. Returns the new plan and the stems that actually changed. */
export function applyRevisions(
  plan: PeEpisodePlan,
  revisions: readonly PeStemRevision[],
  round: number,
  refined?: ReadonlyMap<string, string>,
): { plan: PeEpisodePlan; changed: string[] } {
  let next = plan;
  const changed: string[] = [];
  const sheet = plan.partsSheet;
  const isRefOf = (stem: string) => planPeStills(plan)[0]?.stem === stem;
  for (const r of revisions) {
    const isRef = isRefOf(r.stem);
    const cur = next.prompts?.gemini.find((p) => p.stem === r.stem);
    if (!cur) continue;
    const mentioned = (sheet?.parts ?? []).filter((p) => r.notes.some((n) => n.includes(p.id)) || (isRef && /pump_chamber|piston|spring|trigger/.test(p.id)));
    const anchors = mentioned.map((p) => `${p.name} (${p.id}): ${p.whereItSits}`).join("; ");
    const isEnd = r.stem.endsWith("-end");
    const fix = [
      `CORRECTION (review round ${round}): keep it simple and exactly as the real machine.`,
      anchors ? `Real positions, follow exactly: ${anchors}.` : "",
      isEnd ? "Make the planned change large and clearly visible; change nothing else." : "Exactly one trigger lever, one nozzle, one pump cylinder; draw no other parts, no duplicates.",
    ]
      .filter(Boolean)
      .join(" ");
    const base = isEnd ? (cur.editInstruction ?? "") : (cur.shot ?? "");
    const stripped = base.replace(/\s*CORRECTION \(review round \d+\):[\s\S]*$/, "");
    const text = refined?.get(r.stem) ?? `${stripped} ${fix}`.slice(0, 1200);
    try {
      next = editPePrompt(next, r.stem, text).plan;
      changed.push(r.stem);
    } catch {
      // too short / missing prompt: leave this image as it is
    }
  }
  return { plan: next, changed };
}

const RefinedSchema = z.object({ scene: z.string().min(40).max(900) });

const REFINER_SYSTEM = [
  "You rewrite one image-generation prompt for a cut-open 3D product render after an image review found problems.",
  "Return JSON {\"scene\": string}: only the scene sentence(s) that replace the old scene text. The style prefix and the Avoid list are added elsewhere.",
  "Rules:",
  "- Describe what IS there, with concrete positions relative to other parts (behind, in front of, above, left or right of). Use the parts sheet positions exactly.",
  "- Do not name parts that must not appear, and do not write negatives such as 'no extra parts': image models draw what is named.",
  "- Name each part once. Say the count for single parts (one trigger, one nozzle, one pump cylinder).",
  "- Keep the camera and framing of the original scene. Keep it under 600 characters and in plain language.",
  "- For an end image (change instruction), describe only the single change, large and clearly visible, and say everything else stays identical.",
].join("\n");

/** Asks the text model to rewrite the scene text of each flagged image from the review notes. Falls back silently. */
export async function refineRevisions(
  plan: PeEpisodePlan,
  revisions: readonly PeStemRevision[],
  vision: VisionOptions,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const parts = JSON.stringify((plan.partsSheet?.parts ?? []).map((p) => ({ id: p.id, name: p.name, whereItSits: p.whereItSits })));
  for (const r of revisions) {
    const cur = plan.prompts?.gemini.find((p) => p.stem === r.stem);
    if (!cur) continue;
    const isEnd = r.stem.endsWith("-end");
    const old = (isEnd ? cur.editInstruction : cur.shot) ?? "";
    try {
      await vision.rec?.checkBudget?.(GEMINI_TEXT_CALL_EST_USD);
      const res = await generateValidated(
        vision.text,
        {
          role: "artDirector",
          system: REFINER_SYSTEM,
          user: [
            `Image ${r.stem} (${isEnd ? "end image: edit instruction" : "scene"}) of a cut-open ${plan.machine}.`,
            `Parts sheet: ${parts}`,
            `Old text: ${stripCorrectionText(old)}`,
            `Review problems to fix:\n${r.notes.map((n) => `- ${n}`).join("\n")}`,
          ].join("\n"),
          params: { temperature: 0.3, json: true },
        },
        RefinedSchema,
        { maxAttempts: 2, initialDelayMs: 100 },
      );
      await vision.rec?.recordCost?.({ provider: res.meta.provider, model: res.meta.model, units: res.meta.units || 1, unit: res.meta.unit || "tokens", estUsd: GEMINI_TEXT_CALL_EST_USD, actualUsd: GEMINI_TEXT_CALL_EST_USD });
      out.set(r.stem, res.value.scene.trim());
    } catch {
      // keep the deterministic correction for this image
    }
  }
  return out;
}

const stripCorrectionText = (s: string) => s.replace(/\s*CORRECTION \(review round \d+\):[\s\S]*$/, "");

export interface PeVerifyRound {
  round: number;
  flags: string[];
  revised: string[];
  regenerated: string[];
}

export interface PeVerifyResult {
  plan: PeEpisodePlan;
  review: PeImageReview;
  revisionsUsed: number;
  passed: boolean;
  rounds: PeVerifyRound[];
  remaining: string[];
}

export const verifyLogPath = (jobDir: string) => path.join(jobDir, "image-verification.json");

interface PersistedVerify {
  revisionsUsed: number;
  prompts: NonNullable<PeEpisodePlan["prompts"]>["gemini"];
  rounds: PeVerifyRound[];
}

async function loadPersisted(jobDir: string): Promise<PersistedVerify | null> {
  try {
    return JSON.parse(await readFile(verifyLogPath(jobDir), "utf8")) as PersistedVerify;
  } catch {
    return null;
  }
}

/** Drops manifest entries that are not part of the plan (left behind by an earlier plan version). */
async function pruneManifest(plan: PeEpisodePlan, deps: PeStillsDeps): Promise<void> {
  const keep = new Set(planPeStills(plan).map((s) => s.stem));
  const m = await loadStillsManifest(deps.jobDir, plan);
  let dirty = false;
  for (const stem of Object.keys(m.entries)) {
    if (!keep.has(stem)) {
      delete m.entries[stem];
      dirty = true;
    }
  }
  if (dirty) await writeFile(stillsManifestPath(deps.jobDir), JSON.stringify(m, null, 2));
}

export async function verifyAndReviseStills(
  plan0: PeEpisodePlan,
  deps: PeStillsDeps,
  vision: VisionOptions,
  opts: { reset?: boolean; maxRevisions?: number; log?: (msg: string) => Promise<void> | void } = {},
): Promise<PeVerifyResult> {
  const max = opts.maxRevisions ?? PE_IMAGE_MAX_REVISIONS;
  const log = opts.log ?? (() => {});
  let plan = plan0;
  const persisted = opts.reset ? null : await loadPersisted(deps.jobDir);
  if (opts.reset && plan.prompts) plan = { ...plan, prompts: { ...plan.prompts, gemini: plan.prompts.gemini.map(stripCorrection) } };
  let used = persisted?.revisionsUsed ?? 0;
  const rounds: PeVerifyRound[] = persisted?.rounds ?? [];
  // A resumed run keeps the revised prompts instead of starting again from the originals.
  if (persisted && plan.prompts) plan = { ...plan, prompts: { ...plan.prompts, gemini: persisted.prompts } };

  await pruneManifest(plan, deps);
  await generatePeStills(plan, deps); // makes sure every slot exists (cache hits are free)
  let review = await reviewPeImages(plan, await loadStillsManifest(deps.jobDir, plan), deps.jobDir, { vision, force: false });

  while (true) {
    const blocking = blockingFlags(review.flags);
    if (blocking.length === 0 || used >= max) break;
    used++;
    const revisions = planRevisions(review.flags, planPeStills(plan)[0]?.stem);
    const refined = await refineRevisions(plan, revisions, vision);
    const applied = applyRevisions(plan, revisions, used, refined);
    if (applied.changed.length === 0) break;
    plan = applied.plan;
    await log(`[PE IMAGE VERIFY] revision ${used}/${max}: ${blocking.length} blocking flag(s) on ${applied.changed.join(", ")}; regenerating`);
    const gen = await generatePeStills(plan, deps);
    rounds.push({ round: used, flags: blocking.map((f) => f.message), revised: applied.changed, regenerated: gen.generated });
    await pruneManifest(plan, deps);
    review = await reviewPeImages(plan, await loadStillsManifest(deps.jobDir, plan), deps.jobDir, { vision, force: true });
  }

  const remaining = blockingFlags(review.flags).map((f) => f.message);
  await writeEpisodePlanFiles(deps.jobDir, plan);
  await mkdir(deps.jobDir, { recursive: true });
  const persist: PersistedVerify & { passed: boolean; remaining: string[]; at: string } = {
    revisionsUsed: used,
    prompts: plan.prompts?.gemini ?? [],
    rounds,
    passed: remaining.length === 0,
    remaining,
    at: new Date().toISOString(),
  };
  await writeFile(verifyLogPath(deps.jobDir), JSON.stringify(persist, null, 2));
  try {
    const dir = await mirrorPlanToPlanning(deps.outputRoot, plan);
    await writeFile(path.join(dir, "image-verification.json"), JSON.stringify(persist, null, 2));
  } catch {
    // the planning mirror is a convenience copy
  }
  return { plan, review, revisionsUsed: used, passed: remaining.length === 0, rounds, remaining };
}

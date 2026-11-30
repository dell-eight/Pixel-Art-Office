/**
 * Cheap, deterministic lint for Pocket Engineer image prompts (no network, no LLM).
 * Rules: starts with the master style, ends with the avoid line, names exactly one orange part,
 * never mentions a must-not-draw item, every close-up is "inside the cut-open <machine>",
 * every -end image is an edit of an existing -start image, and every referenced part exists.
 */
import { PE_ACCENT_HEX, PE_AVOID_LINE, PE_MASTER_STYLE_PROMPT } from "@/shared/pocketEngineer";
import { findBannedWordsInPePrompt } from "@/shared/styleLock";
import { PE_IMAGE_STEM_RE, type PeEpisodePlan, type PePartsSheet } from "@/shared/schemas";

export interface PeLintIssue {
  stem: string;
  rule: string;
  message: string;
}

export const EDIT_PHRASE = "Same image, camera angle and framing, change only this:";
const CLOSE_UP_RE = /\b(close-?up|macro|extreme close|zoomed in)\b/i;

type GeminiPrompt = NonNullable<PeEpisodePlan["prompts"]>["gemini"][number];

/** The part between the master style and the avoid line. */
export function shotSegment(prompt: string): string {
  let s = prompt;
  if (s.startsWith(PE_MASTER_STYLE_PROMPT)) s = s.slice(PE_MASTER_STYLE_PROMPT.length);
  if (s.trimEnd().endsWith(PE_AVOID_LINE)) s = s.trimEnd().slice(0, -PE_AVOID_LINE.length);
  return s.trim();
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export function lintPePrompt(
  entry: GeminiPrompt,
  ctx: { machine: string; sheet: PePartsSheet; allStems: ReadonlySet<string> },
): PeLintIssue[] {
  const issues: PeLintIssue[] = [];
  const add = (rule: string, message: string) => issues.push({ stem: entry.stem, rule, message });
  const { prompt, stem } = entry;

  if (!PE_IMAGE_STEM_RE.test(stem)) add("stem", `"${stem}" is not a valid image stem`);
  if (!prompt.startsWith(PE_MASTER_STYLE_PROMPT)) add("master-style", "prompt must start with the master style prompt, verbatim");
  if (!prompt.trimEnd().endsWith(PE_AVOID_LINE)) add("avoid-line", "prompt must end with the avoid line, verbatim");

  const seg = shotSegment(prompt);
  if (seg.length < 10) add("shot", "prompt has no shot description between the master style and the avoid line");

  // Exactly one orange part: the shot text must mention orange exactly once.
  const orangeMentions = (seg.match(new RegExp(`\\borange\\b|${PE_ACCENT_HEX}`, "gi")) ?? []).length;
  if (orangeMentions !== 1) add("one-orange", `the shot description must name exactly one orange part, found ${orangeMentions} mention(s)`);

  // Parts: referenced ids must exist, at least one (the orange part), and their names must appear in the shot text.
  const byId = new Map(ctx.sheet.parts.map((p) => [p.id, p]));
  if (entry.partIds.length === 0) add("parts", "prompt must reference at least one parts-sheet id (the first is the orange part)");
  for (const id of entry.partIds) {
    const part = byId.get(id);
    if (!part) add("parts", `unknown parts-sheet id "${id}"`);
    else if (!norm(seg).includes(norm(part.name))) add("parts", `shot text does not mention part "${part.name}" (${id})`);
  }

  // Must-not-draw items must not appear in the positive text.
  for (const banned of ctx.sheet.mustNotDraw) {
    if (norm(seg).includes(norm(banned))) add("must-not-draw", `shot text mentions a must-not-draw item: "${banned}"`);
  }

  const bannedStyle = findBannedWordsInPePrompt(prompt);
  if (bannedStyle.length) add("banned-style", `banned style words in positive text: ${bannedStyle.join(", ")}`);

  // Close-ups stay inside the machine.
  if (CLOSE_UP_RE.test(seg) && !norm(seg).includes(norm(`inside the cut-open ${ctx.machine}`))) {
    add("close-up", `close-ups must say "inside the cut-open ${ctx.machine}"`);
  }

  // -end images are edits of an existing -start image.
  if (stem.endsWith("-end")) {
    const start = stem.replace(/-end$/, "-start");
    if (entry.editOf !== start) add("edit-of", `${stem} must be an edit of ${start} (editOf)`);
    if (!ctx.allStems.has(start)) add("edit-of", `${stem} has no ${start} image in the plan`);
    if (!prompt.includes(EDIT_PHRASE)) add("edit-phrase", `${stem} must contain "${EDIT_PHRASE}"`);
    if (!entry.editInstruction) add("edit-phrase", `${stem} needs an editInstruction`);
  } else if (entry.editOf) {
    add("edit-of", `${stem} is not an -end image but has editOf`);
  }

  return issues;
}

/** Lints every image prompt of a plan and checks every non-reverse image stem has one. */
export function lintPePlanPrompts(plan: PeEpisodePlan, sheet: PePartsSheet): PeLintIssue[] {
  const prompts = plan.prompts?.gemini ?? [];
  const allStems = new Set(plan.shots.filter((s) => s.kind !== "reverse").flatMap((s) => s.images));
  const issues: PeLintIssue[] = [];
  const have = new Set(prompts.map((p) => p.stem));
  for (const stem of allStems) if (!have.has(stem)) issues.push({ stem, rule: "missing", message: `no Gemini prompt for ${stem}` });
  for (const p of prompts) {
    if (!allStems.has(p.stem)) issues.push({ stem: p.stem, rule: "stem", message: `${p.stem} is not an image of any shot` });
    issues.push(...lintPePrompt(p, { machine: plan.machine, sheet, allStems }));
  }
  return issues;
}

/** Accuracy checklist generated from the parts sheet: where each part sits, and what must never be drawn. */
export function generateAccuracyChecklist(sheet: PePartsSheet): string[] {
  return [
    ...sheet.parts.map((p) => `${p.name} ${p.whereItSits}${p.connectsTo.length ? `, connected to ${p.connectsTo.join(", ")}` : ""} (${p.material})`),
    ...sheet.mustNotDraw.map((m) => `Nothing like: ${m}`),
    "Exactly one orange part in every image",
    "Close-ups stay inside the cut-open machine",
  ];
}

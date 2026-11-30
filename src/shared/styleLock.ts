import type { ImageSize } from "@/server/providers/types";
import { PE_AVOID_LINE, PE_MASTER_STYLE_PROMPT } from "./pocketEngineer";

/**
 * Flat Cutaway Art Style Lock (verbatim spec for Build-Up mode).
 * Simple 3D render like an educational explainer animation (One More Part style).
 */
export const FLAT_CUTAWAY_STYLE =
  "Simple 3D render like an educational explainer animation. Exact side-on orthographic cross-section, camera perfectly level, no perspective, no isometric. Ground cut open showing flat brown soil layer with subtle texture. Low-poly flat-shaded simple 3D side-elevation cutaway diorama, subtle 3D orthographic-like depth showing the top surface and exposed underground cross-section, matte pastel/neutral colors, soft ambient occlusion, clean crisp edges, studio daylight, no clay texture, no 2D flat vector look. Clean flat shading, smooth plain materials, crisp straight edges, bright saturated colors, minimal detail, light even lighting, no soft shadows, no depth of field. Smooth rigid materials (concrete, metal, plastic pipes) — NOT clay, NOT plasticine, NOT handmade, NOT toy, NOT miniature, NOT tilt-shift.";

export const FLAT_CUTAWAY_NEGATIVE =
  "clay, claymation, plasticine, felt, toy, miniature, diorama, isometric, 3/4 view, perspective, bokeh, photorealistic, grainy";

export const FLAT_CUTAWAY_WORKER_STYLE =
  "simple low-poly cartoon worker (blue overalls, white shirt, cap), same style";

export const STYLE_REF_PROMPT =
  "Match the art style of the reference image exactly; do not copy its objects.";

export const STYLE_REF_IMAGE_PATH = "assets/style/flat-cutaway-ref.png";

export const BANNED_STYLE_WORDS = [
  "clay",
  "claymation",
  "diorama",
  "plasticine",
  "soft",
  "isometric",
  "miniature",
] as const;

export interface AssembleFinalImagePromptParams {
  mode: "t2i" | "edit";
  promptOrInstruction: string;
  styleBibleSummary?: string;
  negativePrompt?: string;
  styleReferencePath?: string;
  size?: ImageSize;
}

/**
 * Assembles the full image prompt for text-to-image (K0) or image-editing (Kn),
 * enforcing the style reference prompt, clean framing, and negative prompt block.
 */
export function assembleFinalImagePrompt(params: AssembleFinalImagePromptParams): string {
  const refPath = params.styleReferencePath || null;
  const negative = params.negativePrompt ?? FLAT_CUTAWAY_NEGATIVE;
  const size = params.size ?? { width: 1080, height: 1920 };

  const sections: string[] = [];

  // 1. Style reference instruction (only when an explicit reference path is provided)
  if (refPath) {
    sections.push(
      `STYLE REFERENCE: ${STYLE_REF_PROMPT} (Reference image path: ${refPath})`,
    );
  }

  // 2. Mode-specific framing instruction
  if (params.mode === "edit") {
    sections.push(
      "Edit the reference image (the immediately preceding keyframe). Keep the exact camera angle, framing, color palette, lighting, structural shell, and every existing object identical.",
    );
  }

  // 3. Style bible block (camera, lighting, palette, props)
  if (params.styleBibleSummary) {
    sections.push(params.styleBibleSummary);
  }

  // 4. Specific prompt or edit instruction
  if (params.mode === "edit") {
    sections.push(`Apply ONLY this change: ${params.promptOrInstruction}`);
  } else {
    sections.push(params.promptOrInstruction);
    sections.push(`Frame size ${size.width}x${size.height} vertical 9:16.`);
  }

  // 5. Negative prompt block
  if (negative) {
    sections.push(`Strictly avoid: ${negative}.`);
  }

  return sections.filter(Boolean).join("\n");
}

/**
 * Validates that positive descriptive text (outside explicit negations like "NOT clay" or "avoid: clay")
 * contains none of the banned style words.
 */
export function findBannedWordsInPositiveText(text: string): string[] {
  // Strip known negation clauses, verbatim permitted phrases, and negative prompt sections
  const stripped = text
    .replace(/(NOT|no)\s+(clay|plasticine|handmade|toy|miniature|tilt-shift|clay\s+texture)/gi, "")
    .replace(/no\s+(perspective|isometric|soft\s+shadows|depth\s+of\s+field)/gi, "")
    .replace(/soft\s+(white\s+clouds|ambient\s+occlusion)/gi, "")
    .replace(/cutaway\s+diorama/gi, "")
    .replace(/Strictly\s+avoid:?[^\n.]*/gi, "")
    .replace(/NEGATIVE:?[^\n.]*/gi, "")
    .replace(/Negative:?[^\n.]*/gi, "");

  const found: string[] = [];
  for (const word of BANNED_STYLE_WORDS) {
    const regex = new RegExp(`\\b${word}\\b`, "i");
    if (regex.test(stripped)) {
      found.push(word);
    }
  }
  return found;
}

/* ---------------- Pocket Engineer (playbook) style ---------------- */

/** Verbatim playbook strings; the single copy lives in pocketEngineer.ts. */
export const PE_MASTER_STYLE = PE_MASTER_STYLE_PROMPT;
export { PE_AVOID_LINE };

/** Words that must not appear in positive PE prompt text (the master prompt's own "soft overhead light" is fine). */
export const PE_BANNED_WORDS = ["clay", "claymation", "plasticine", "toy", "miniature", "diorama", "isometric", "cartoon"] as const;

export interface AssemblePeImagePromptParams {
  /** One-line shot description, e.g. "the whole kettle, closed, the base plate in orange". */
  shot: string;
  mode: "t2i" | "edit";
  /** Required for mode "edit": the single change relative to the approved start image. */
  editInstruction?: string;
}

/** Always produces: master style + shot (+ edit instruction) + avoid line. */
export function assemblePocketEngineerImagePrompt(params: AssemblePeImagePromptParams): string {
  const shot = params.shot.trim();
  if (!shot) throw new Error("assemblePocketEngineerImagePrompt: shot is empty");
  const parts = [PE_MASTER_STYLE_PROMPT, shot];
  if (params.mode === "edit") {
    const edit = params.editInstruction?.trim();
    if (!edit) throw new Error("assemblePocketEngineerImagePrompt: editInstruction is required for mode 'edit'");
    parts.push(`Same image, camera angle and framing, change only this: ${edit}`);
  }
  parts.push(PE_AVOID_LINE);
  return parts.join(" ");
}

/** Banned style words found in the positive part of a PE prompt (the avoid line is ignored). */
export function findBannedWordsInPePrompt(text: string): string[] {
  const positive = text.replace(/Avoid:[^\n]*/gi, "");
  return PE_BANNED_WORDS.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(positive));
}

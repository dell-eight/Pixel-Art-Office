import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { QcLook } from "@/shared/peStudio";
import { stylesDir, styleText } from "./context";
import { parseJsonAnswer, type ModelImage, type ModelUsage, type PeModel } from "./model";

/** Checker desk (Quinn): looks at the contact sheet of the finished film and says what is wrong with the picture. It cannot hear. */

const answerSchema = z.object({
  verdict: z.enum(["pass", "problems"]),
  problems: z.array(z.object({ severity: z.enum(["major", "minor"]), what: z.string().min(3) })).max(12),
});

const SYSTEM = (frames: number) => `You are Quinn, the checker for "Pocket Engineer" films. You look at one contact sheet of a vertical film (${frames} frames spread over it, left to right, top to bottom; empty cells after the last frame are just the grid, not missing frames) and say whether the picture follows the series style and tells the treatment's story. You cannot hear the film and you judge only what you can see. Things that are correct and must not be reported: the thin orange progress line near the top edge of every frame (it grows over time), one caption word at a time near the bottom, the orange label pills at the top, the dark end card with FOLLOW / POCKET ENGINEER on the last frame. Answer with ONE JSON object: {"verdict":"pass"|"problems","problems":[{"severity":"major"|"minor","what":""}]}. Report only real problems you can point at in a frame (what, and in roughly which frame); "major" means a viewer would notice it at once (cut-off or overlapping parts, an unreadable caption, a missing or wrong label, two accent colours, a part that is not drawn). If the film looks right, answer {"verdict":"pass","problems":[]}.`;

const styleFrame = (): ModelImage | null => {
  try {
    return { mime: "image/jpeg", base64: fs.readFileSync(path.join(stylesDir(), "pocket-engineer-reel", "styleframe.jpg")).toString("base64") };
  } catch {
    return null;
  }
};

export interface CheckerInput {
  contact: ModelImage;
  /** how many frames the contact sheet holds */
  frames?: number;
  treatment: string;
  labels: Record<string, string>;
}

export async function runChecker(model: PeModel, input: CheckerInput): Promise<{ look: QcLook; usage: ModelUsage[] }> {
  const ref = styleFrame();
  const images = ref ? [input.contact, ref] : [input.contact];
  const user = `# The series style
${styleText()}

# The treatment this film should follow
${input.treatment}

# Labels that should appear as orange pills
${Object.entries(input.labels)
  .map(([k, v]) => `line ${k}: ${v}`)
  .join("\n")}

Image 1 is the contact sheet of the film to check.${ref ? " Image 2 is the style reference frame (what a good frame looks like)." : ""}`;
  const res = await model.complete({ desk: "checker", system: SYSTEM(input.frames ?? 12), user, images, json: true, tier: "text", maxOutputTokens: 1200 });
  const parsed = answerSchema.safeParse(parseJsonAnswer(res.text));
  if (!parsed.success) throw new Error("The Checker's answer was not in the expected format.");
  return {
    look: {
      at: new Date().toISOString(),
      verdict: parsed.data.problems.length === 0 && parsed.data.verdict === "pass" ? "pass" : "problems",
      problems: parsed.data.problems,
    },
    usage: [res.usage],
  };
}

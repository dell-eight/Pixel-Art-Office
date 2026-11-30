/**
 * Phase 0 - RESEARCH: before any script, anatomy or image prompt exists, the real machine is researched (for now by
 * hand, with Gemini Deep Research). The app writes the research prompt into the episode's planning folder and pauses
 * the job in AWAITING_RESEARCH until planning\research.md exists. That text then rules the script, the parts sheet
 * (anatomy) and every image check: it is the ground truth, the models do not get to invent the machine.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PE_PLANNING_FOLDER, pePlanningDir, peEpisodeFolderName } from "@/shared/pocketEngineer";
import { sha256 } from "@/server/pipeline/llm";

export const PE_RESEARCH_FILE = "research.md";
export const PE_RESEARCH_PROMPT_FILE = "deep-research-prompt.md";
/** Shorter than this is a stub, not research. */
export const PE_RESEARCH_MIN_CHARS = 400;
/** How much of the research goes into a model prompt. */
export const PE_RESEARCH_PROMPT_CHARS = 24000;

export const AWAITING_RESEARCH_MESSAGE = "Research needed — run the research prompt (Gemini Deep Research), save the report as planning\\research.md, then resume.";

export function peResearchDir(outputRoot: string, episodeNumber: number, machine: string): string {
  return process.platform === "win32"
    ? pePlanningDir(outputRoot, episodeNumber, machine)
    : path.join(outputRoot, peEpisodeFolderName(episodeNumber, machine), PE_PLANNING_FOLDER);
}

/** The paste-ready Deep Research prompt for a machine. */
export function peResearchPrompt(machine: string): string {
  return `Research how a ${machine} works internally. I need this to draw an accurate cutaway illustration of the real machine, so spatial accuracy matters more than general explanation.

Scope: the most common household / consumer version of a ${machine}. If designs differ, say which one is the most common and list the variants separately. Do not mix in industrial, commercial or look-alike machines.

Please answer in this exact structure:

1. Part list (table): part name | what it does | exactly where it sits relative to the other parts (use words like in front of, behind, above, below, left/right, and say which way the front/nozzle/output points) | its shape | material | how many there are.
   Include every moving part, valve, seal, spring and housing piece that matters to how it works.

2. Orientation: for every moving part, is it horizontal, vertical or angled in the standard design, and which direction does it move? Give a plain-language side-view layout from left to right and top to bottom.

3. Working cycle in numbered steps. For each step: what the user does, which parts move and in which direction, which valves are open or closed, which way the fluid / air / energy flows, what the springs are doing. Separate the active stroke from the return stroke, and include any first-time priming.

4. How the output works (the nozzle, outlet or end effect) mechanically.

5. Common mistakes in illustrations and explanations: what do people usually draw wrongly (wrong orientation, parts that are not there, duplicated parts, parts in the wrong place)?

6. Sources: for every claim in sections 1-3 give the source. Prefer patents (Google Patents drawings, with patent numbers), manufacturer technical drawings and engineering teardown articles. For the 3 best sources give the link and describe the figure that shows the cross-section, so it can be opened and used as an image reference.

Rules: do not guess; mark anything uncertain as uncertain; no marketing pages.
`;
}

export async function writePeResearchPrompt(outputRoot: string, episodeNumber: number, machine: string): Promise<string> {
  const dir = peResearchDir(outputRoot, episodeNumber, machine);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, PE_RESEARCH_PROMPT_FILE);
  // Never overwrite a prompt the user has edited.
  try {
    await readFile(file, "utf8");
  } catch {
    await writeFile(file, peResearchPrompt(machine));
  }
  return dir;
}

export interface PeResearch {
  text: string;
  sha: string;
  path: string;
}

/** The saved research for an episode, or null when it is missing or just a stub. */
export async function loadPeResearch(outputRoot: string, episodeNumber: number, machine: string): Promise<PeResearch | null> {
  const dir = peResearchDir(outputRoot, episodeNumber, machine);
  for (const name of [PE_RESEARCH_FILE, "research.txt"]) {
    const file = path.join(dir, name);
    try {
      const text = (await readFile(file, "utf8")).trim();
      if (text.length >= PE_RESEARCH_MIN_CHARS) return { text, sha: sha256(text), path: file };
    } catch {
      // try the next name
    }
  }
  return null;
}

/** Saves pasted research (the API route) so the user does not have to find the folder. */
export async function savePeResearch(outputRoot: string, episodeNumber: number, machine: string, text: string): Promise<string> {
  const dir = peResearchDir(outputRoot, episodeNumber, machine);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, PE_RESEARCH_FILE);
  await writeFile(file, text.trim() + "\n");
  return file;
}

/** The block that goes into the script, anatomy and review prompts. */
export function researchPromptBlock(research: string | undefined | null): string {
  if (!research) return "";
  return [
    "VERIFIED RESEARCH (authoritative ground truth about the real machine; follow it exactly; if your own knowledge or a search result disagrees with it, the research wins):",
    // The Sources section (citation list) is for people; the models need sections 1-5.
    research.split(/\n\s*6\.\s*Sources/i)[0].slice(0, PE_RESEARCH_PROMPT_CHARS),
    "END OF VERIFIED RESEARCH",
  ].join("\n");
}

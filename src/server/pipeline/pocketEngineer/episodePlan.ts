import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PE_CTA_LINE, PE_HASHTAGS, PE_PLANNING_FOLDER, pePlanningDir } from "@/shared/pocketEngineer";
import { peEpisodeFolderName } from "@/shared/pocketEngineer";
import type { PeEpisodePlan } from "@/shared/schemas";

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/** The human-readable copy of the plan: script, shot table with the "Images used" column, prompts, checklist, caption. */
export function renderEpisodePlanMd(plan: PeEpisodePlan): string {
  const total = plan.shots.reduce((a, s) => a + s.seconds, 0);
  const lines: string[] = [
    `# Episode ${plan.episodeNumber}: ${plan.machine}`,
    "",
    `- **One idea:** ${plan.oneIdea}`,
    `- **Thing to follow:** ${plan.thingToFollow}`,
    `- **Hook:** ${plan.hook}`,
    `- **Length:** ${plan.wordCount} words, about ${plan.estSeconds} s spoken, ${Math.round(total * 10) / 10} s of shots`,
    "",
    "## Script",
    "",
    plan.script,
    "",
    "## Shot list",
    "",
    "| # | Section | Sec | Narration | On-screen caption | Orange part | Kind | Images used | CapCut edits | SFX |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...plan.shots.map((s) =>
      [
        s.index,
        s.section,
        s.seconds,
        cell(s.narration),
        cell(s.onScreenCaption ?? ""),
        cell(s.orangePart),
        s.kind,
        cell(s.imagesUsed),
        cell(s.capcutEdits.join("; ")),
        cell(s.sfx.join(", ")),
      ].join(" | ").replace(/^/, "| ").replace(/$/, " |"),
    ),
    "",
  ];

  if (plan.syncCheck && plan.syncCheck.suggestions.length > 0) {
    lines.push("## Narration sync suggestions", "");
    for (const s of plan.syncCheck.suggestions) {
      lines.push(`- Move "${s.sentence}" from shot ${s.fromShot} to shot ${s.toShot}: ${s.reason}`);
    }
    lines.push("");
  }

  if (plan.partsSheet) {
    const sheet = plan.partsSheet;
    lines.push("## Parts sheet", "", "| Id | Part | Where it sits | Connects to | Material | Moves in shot |", "| --- | --- | --- | --- | --- | --- |");
    for (const p of sheet.parts) {
      lines.push(`| ${p.id} | ${cell(p.name)} | ${cell(p.whereItSits)} | ${cell(p.connectsTo.join(", "))} | ${cell(p.material)} | ${p.movesInShot.join(", ")} |`);
    }
    lines.push("", "**Must never be drawn:**", ...(sheet.mustNotDraw.length ? sheet.mustNotDraw.map((m) => `- ${m}`) : ["- _none listed_"]), "");
    if (sheet.sources.length) lines.push("**Sources:**", ...sheet.sources.map((u) => `- ${u}`), "");
  }

  lines.push("## Prompts", "");
  if (plan.prompts && (plan.prompts.gemini.length || plan.prompts.vidu.length || plan.prompts.elevenlabs)) {
    if (plan.prompts.gemini.length) {
      lines.push("### Gemini (images)", "");
      for (const p of plan.prompts.gemini) lines.push(`**${p.stem}**`, "", "```", p.prompt, "```", "");
    }
    if (plan.prompts.vidu.length) {
      lines.push("### Vidu (clips)", "");
      for (const p of plan.prompts.vidu) lines.push(`**shot ${p.shot}**`, "", "```", p.prompt, "```", "");
    }
    if (plan.prompts.elevenlabs) lines.push("### ElevenLabs", "", "```", plan.prompts.elevenlabs, "```", "");
  } else {
    lines.push("_Gemini, Vidu and ElevenLabs prompts are written after the anatomy check._", "");
  }

  lines.push("## Accuracy checklist", "");
  lines.push(...(plan.accuracyChecklist.length ? plan.accuracyChecklist.map((c) => `- [ ] ${c}`) : ["_none yet_"]), "");
  lines.push("## Simplifications", "");
  lines.push(...(plan.simplifications.length ? plan.simplifications.map((c) => `- ${c}`) : ["_none_"]), "");
  lines.push("## Post caption", "", plan.postCaption, "", PE_HASHTAGS.join(" "), "", `CTA: ${PE_CTA_LINE}`, "");
  return lines.join("\n");
}

/** Writes episode-plan.json and episode-plan.md into the job folder. Returns the md path. */
export async function writeEpisodePlanFiles(jobDir: string, plan: PeEpisodePlan): Promise<{ mdPath: string; jsonPath: string }> {
  await mkdir(jobDir, { recursive: true });
  const mdPath = path.join(jobDir, "episode-plan.md");
  const jsonPath = path.join(jobDir, "episode-plan.json");
  await writeFile(jsonPath, JSON.stringify(plan, null, 2));
  await writeFile(mdPath, renderEpisodePlanMd(plan));
  return { mdPath, jsonPath };
}

/** Mirrors episode-plan.md / .json into "<outputRoot>\Episode N — <machine>\planning", creating the folders if needed. */
export async function mirrorPlanToPlanning(outputRoot: string, plan: PeEpisodePlan): Promise<string> {
  const dir =
    process.platform === "win32"
      ? pePlanningDir(outputRoot, plan.episodeNumber, plan.machine)
      : path.join(outputRoot, peEpisodeFolderName(plan.episodeNumber, plan.machine), PE_PLANNING_FOLDER);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "episode-plan.json"), JSON.stringify(plan, null, 2));
  await writeFile(path.join(dir, "episode-plan.md"), renderEpisodePlanMd(plan));
  return dir;
}

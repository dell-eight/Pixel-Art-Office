import { z } from "zod";
import type { ScoutCandidate } from "@/shared/peStudio";
import { callSheet } from "../logToSheet";
import { existingTopics, findDuplicate, playbookText } from "./context";
import { parseJsonAnswer, type ModelUsage, type PeModel } from "./model";

/** Scout desk (Tess): the playbook's topic selection (steps 0 to 4) as a list of scored candidates to pick from. */

export const MIN_SCORE = 7;
const CRITERIA = ["familiar", "curiosityGap", "visualReveal", "mechanismDepth", "accuracy"] as const;

const scoreN = z.number().int().min(0).max(2);
const answerSchema = z.object({
  candidates: z
    .array(
      z.object({
        topic: z.string().min(3).max(120),
        pillar: z.string().min(2).max(60),
        slot: z.string().min(2).max(20),
        hook: z.string().min(5).max(200),
        reason: z.string().min(3).max(300),
        scores: z.object({ familiar: scoreN, curiosityGap: scoreN, visualReveal: scoreN, mechanismDepth: scoreN, accuracy: scoreN }),
      }),
    )
    .min(1),
});

/** The playbook's backlog table, as "pillar | topic | slot | hook" lines the model can pick from (rows not yet marked done). */
export function backlogRows(playbook = playbookText()): { pillar: string; topic: string; slot: string; hook: string; done: boolean }[] {
  const rows: { pillar: string; topic: string; slot: string; hook: string; done: boolean }[] = [];
  for (const line of playbook.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 7 || !["Everyday", "Hidden", "Secrets", "Knows", "Magic"].includes(cells[1])) continue;
    rows.push({ pillar: cells[1], topic: cells[2], slot: cells[3], hook: cells[4].replace(/^"|"$/g, ""), done: /done|sequel only/i.test(cells[5]) });
  }
  return rows;
}

/** The topics the playbook says are already in the sheet ("Already in the sheet on ...: a, b, c."). */
export function playbookKnownTopics(playbook = playbookText()): string[] {
  const m = /Already in the sheet on[^:]*:\s*([\s\S]*?)\.\s*The sheet is the source of truth/i.exec(playbook);
  return m ? m[1].split(",").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean) : [];
}

/**
 * Topics in the content sheet, when the Apps Script has a "rows" action (see docs/apps-script-rows-action.md).
 * Returns null when it does not: the Scout then relies on the output folders and the playbook's own list.
 */
export async function sheetTopics(): Promise<string[] | null> {
  try {
    const out = await callSheet("rows");
    if (!Array.isArray(out.rows)) return null;
    return out.rows.map((r: { topic?: string; title?: string }) => r.topic || r.title || "").filter(Boolean);
  } catch {
    return null;
  }
}

export interface ScoutInput {
  count: number;
  /** only candidates for this slot ("9 AM" | "2 PM" | "7 PM") */
  slot?: string;
  /** topics to exclude on top of the folders and the playbook list */
  also?: string[];
  fromSheet?: string[] | null;
}

export interface ScoutResult {
  candidates: ScoutCandidate[];
  usage: ModelUsage[];
  /** where the "already made" list came from, for the UI to be honest about it */
  checked: { folders: number; playbookList: number; sheet: number | null };
}

const SYSTEM = `You are Tess, the topic scout for "Pocket Engineer". You apply the content playbook's topic selection: familiar everyday machines with a visual reveal and a surprising answer. You never propose a topic that is already made. You answer with ONE JSON object.`;

export async function runScout(model: PeModel, input: ScoutInput): Promise<ScoutResult> {
  const folders = existingTopics();
  const known = [...playbookKnownTopics(), ...(input.also ?? []), ...(input.fromSheet ?? [])];
  const made = [...folders.flatMap((f) => [f.name.replace(/^Lemo - /, ""), f.title, f.topic]), ...known].filter(Boolean);
  const backlog = backlogRows().filter((r) => !r.done);

  const res = await model.complete({
    desk: "scout",
    system: SYSTEM,
    user: `# The playbook
${playbookText().split("\n## 2.")[0]}

# Backlog (pick from here, or propose better ones in the same spirit)
${backlog.map((r) => `${r.pillar} | ${r.topic} | best slot ${r.slot} | ${r.hook}`).join("\n")}

# Already made: never propose these, or the same machine under another name
${[...new Set(made)].join("\n")}

# The job
Propose ${input.count} different topics${input.slot ? ` for the ${input.slot} slot` : ""}. Spread them over the five pillars (no pillar more than twice). Score each 0, 1 or 2 on: familiar (the viewer used it today), curiosityGap (the answer is surprising), visualReveal (a cutaway shows something moving you cannot normally see), mechanismDepth (3 or more cause-and-effect steps), accuracy (the mechanism is standard and well documented). Be strict: give a 2 only when it is clearly earned. Most topics lose a point somewhere (a machine many viewers never touch is not "familiar"; a mechanism with fewer than three steps is not deep), and a list where every topic scores 10 is not credible. Prefer topics from the backlog when they score well. Give a one-line hook as a question or a myth flip, and a one-sentence reason.
JSON: {"candidates":[{"topic":"","pillar":"","slot":"9 AM","hook":"","reason":"","scores":{"familiar":2,"curiosityGap":2,"visualReveal":2,"mechanismDepth":2,"accuracy":2}}]}`,
    json: true,
    tier: "text",
    maxOutputTokens: 4000,
  });
  const parsed = answerSchema.safeParse(parseJsonAnswer(res.text));
  if (!parsed.success) throw new Error("The Scout's answer was not in the expected format.");

  const existing = [...folders, ...known.map((k) => ({ name: k, title: k, topic: k }))];
  const seen: string[] = [];
  const candidates: ScoutCandidate[] = [];
  for (const c of parsed.data.candidates) {
    const score = CRITERIA.reduce((n, k) => n + c.scores[k], 0);
    if (score < MIN_SCORE) continue;
    if (findDuplicate(c.topic, existing)) continue;
    if (seen.some((s) => findDuplicate(c.topic, [{ name: s, title: s, topic: s }]))) continue;
    seen.push(c.topic);
    candidates.push({ ...c, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return {
    candidates: candidates.slice(0, input.count),
    usage: [res.usage],
    checked: { folders: folders.length, playbookList: playbookKnownTopics().length, sheet: input.fromSheet ? input.fromSheet.length : null },
  };
}


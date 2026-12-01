import { checkWriterScript, labelsToItems, MAX_WORDS, MIN_WORDS, writerAnswerSchema, type FilmScript, type WriterAnswer } from "./scriptRules";
import { filmExamples, playbookText, styleText, voiceNotes } from "./context";
import { parseJsonAnswer, type ModelUsage, type PeModel } from "./model";

/** Writer desk (Ren): a topic in, a treatment, a script.json and a caption out. */

export interface WriterInput {
  topic: string;
  /** what the user asked to change at Gate 1, with the script that was rejected */
  revision?: { note: string; previous: WriterOutput };
}

export interface WriterOutput {
  title: string;
  topic: string;
  pillar: string;
  slot: string;
  hookType: string;
  oneIdea: string;
  aha: string;
  sequelIdea: string;
  treatment: string;
  script: FilmScript;
  caption: string;
  hashtags: string;
}

const SYSTEM = `You are Ren, the writer for "Pocket Engineer": short vertical films where one everyday machine is sliced open and one part at a time turns orange while a narrator explains it. You write the treatment, the narration script and the post caption. Accuracy always beats drama: use the most common household design, say which, and leave a part out rather than guess.

You answer with ONE JSON object and nothing else.`;

function userPrompt(input: WriterInput): string {
  const examples = filmExamples(2)
    .map((e) => `### Finished film: ${e.name}\nscript.json:\n${e.script}\n\nTREATMENT.md:\n${e.treatment}`)
    .join("\n\n");
  return `# The series rules

## Content playbook (follow section 2 for the script; the engagement gate must pass)
${playbookText()}

## Reel style
${styleText()}

## Voice and script style
${voiceNotes()}

# Examples of finished films (match their script.json shape and their treatment's level of detail)
${examples}

# The job
Topic: ${input.topic}

Write the film for this topic. Requirements:
- ${MIN_WORDS}-${MAX_WORDS} spoken words in "lines" (aim for 75-110: the playbook wants 30-45 seconds), 6 to 12 lines. Line 0 is the hook line, spoken first. The last line ends with the follow prompt: "Follow Pocket Engineer for more machines, sliced open."
- Narration only. Short spoken sentences. Emphasis words in CAPS inside the lines are what the keywords list picks up.
- "script.hook": line1 is a short white line (max 40 characters), line2 is one to three words that will be shown big and orange.
- "script.keywords": 6 to 16 UPPER-CASE words that appear in the lines (the words shown in orange in the captions).
- "script.labels": 4 to 8 part labels, as a list in the order the parts are explained. Each is {"label": "STEAM TUBE", "word": "STEAM"}: the label (upper case, max 24 characters) and the one word of the narration where the pill should appear. The word MUST be spoken in the lines, a different line for each label, and not in the hook line (line 0). The pill appears at the FIRST time that word is spoken after the previous label, so pick a word that is first spoken on the line where the part is explained, not one used earlier (for example not "TAPE" if the tape is already mentioned in line 1). Do not number the lines.
- "treatment": markdown like the examples: slot, candidate approaches, the chosen one, the order in which parts turn orange, the break moment, the transitions (at most five, all soft), what is simplified.
- "pillar" is one of the five pillars, "slot" is "9 AM", "2 PM" or "7 PM", "hookType" one of the six hook formulas, "oneIdea" and "aha" and "sequelIdea" one sentence each.
- "caption" follows the series formula: the hook as a question, a blank line, a one-line answer, a blank line, "What machine should we slice open next? 👇", a blank line, then "hashtags". "hashtags" is exactly: #PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM
- "title" is a plain sentence like "How a thermos works".

JSON shape:
{"title":"","topic":"","pillar":"","slot":"","hookType":"","oneIdea":"","aha":"","sequelIdea":"","treatment":"","script":{"hook":{"line1":"","line2":""},"keywords":[],"labels":[{"label":"","word":""}],"lines":[]},"caption":"","hashtags":""}
${
  input.revision
    ? `
# Changes requested at the script gate
The previous version is below. Keep what worked, fix what the note asks, and keep every rule above.
Note from the producer: ${input.revision.note}
Previous version:
${JSON.stringify({ ...input.revision.previous, script: { ...input.revision.previous.script, labels: labelsToItems(input.revision.previous.script), labelAt: undefined } }, null, 1)}`
    : ""
}`;
}

/** The Writer gave up. Carries what the failed calls cost, because that money was spent. */
export class WriterError extends Error {
  constructor(
    message: string,
    readonly usage: ModelUsage[],
  ) {
    super(message);
  }
}

export interface WriterResult {
  output: WriterOutput;
  usage: ModelUsage[];
}

/** Ask for the film, check it against the script rules, and give the model one chance to fix what failed. */
export async function runWriter(model: PeModel, input: WriterInput): Promise<WriterResult> {
  const usage: ModelUsage[] = [];
  let prompt = userPrompt(input);
  let lastProblems: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await model.complete({ desk: "writer", system: SYSTEM, user: prompt, json: true, tier: "text", maxOutputTokens: 6000 });
    usage.push(res.usage);

    let answer: WriterAnswer;
    try {
      const parsed = writerAnswerSchema.safeParse(parseJsonAnswer(res.text));
      if (!parsed.success) {
        lastProblems = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "answer"}: ${i.message}`);
        prompt = `${userPrompt(input)}\n\n# Your previous answer was rejected\n${lastProblems.map((p) => `- ${p}`).join("\n")}\nAnswer again with the full JSON, fixing these.`;
        continue;
      }
      answer = parsed.data;
    } catch {
      lastProblems = ["The answer was not valid JSON."];
      prompt = `${userPrompt(input)}\n\n# Your previous answer was rejected\n- It was not valid JSON. Answer with one JSON object only.`;
      continue;
    }

    const check = checkWriterScript(answer.script);
    if (check.ok && check.script) {
      return { output: { ...answer, script: check.script }, usage };
    }
    lastProblems = check.errors;
    prompt = `${userPrompt(input)}\n\n# Your previous answer was rejected\n${check.errors.map((p) => `- ${p}`).join("\n")}\nAnswer again with the full JSON, fixing these.`;
  }
  throw new WriterError(`The writer could not produce a valid script after two tries: ${lastProblems.slice(0, 4).join(" | ")}`, usage);
}

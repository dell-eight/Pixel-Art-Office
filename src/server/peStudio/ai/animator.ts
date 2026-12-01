import fs from "node:fs";
import path from "node:path";
import { filmsRoot } from "../films";
import { styleText } from "./context";
import { describeWords, checkSfx, SFX_KINDS, type SfxFile } from "./sfxCues";
import { lintPage } from "./pageLint";
import { composePage, EXAMPLE_MACHINE, lintMachine, SHELL_API_DOC } from "./pageShell";
import type { ModelImage, ModelUsage, PeModel } from "./model";
import type { WordTime } from "./estimate";
import { contactSheet, probeTimes, type RenderStills } from "./stills";
import type { FilmScript } from "./scriptRules";

/**
 * Animator desk (Lemo): draws the machine for a script and writes the sound cue list.
 *
 * The model writes only the machine (`machine.js`: closed(t), cutaway(t), cam(t)); the shared shell (pageShell.ts) turns it
 * into the film page with the hook, labels, captions, progress bar and end card. The first live run showed why: asked for a
 * whole page, the model invented a timing API that does not exist and the page crashed three times in a row.
 */

const MAX_ROUNDS = 3;
const EXAMPLE_FILMS = ["Lemo - How a Hydraulic Jack Works", "Lemo - How a Ratchet Wrench Works"];

export interface AnimatorInput {
  dir: string;
  title?: string;
  script: FilmScript;
  treatment: string;
  words: WordTime[];
  endStart: number;
  /** what to change, from Gate 2 or the Checker, with the machine code and cues it applies to */
  revision?: { note: string; machine: string; sfx: unknown };
}

export interface AnimatorDeps {
  model: PeModel;
  stills: RenderStills;
  /** tiles frames into one image; injectable so tests need no ffmpeg */
  contact?: (files: string[], out: string, opts?: { cols?: number; width?: number }) => Promise<void>;
  readImage?: (file: string) => ModelImage;
}

export interface AnimatorResult {
  /** the machine code the model wrote (kept so a redraw can start from it) */
  machine: string;
  /** the finished page: shell + machine */
  html: string;
  sfx: SfxFile;
  notes: string;
  rounds: number;
  /** true when the last review still asked for changes but the page renders cleanly, so it was kept */
  reviewOpen: boolean;
  usage: ModelUsage[];
  contactFile: string | null;
}

export class AnimatorError extends Error {
  constructor(
    message: string,
    readonly usage: ModelUsage[],
  ) {
    super(message);
  }
}

const SYSTEM = `You are Lemo, the animator for "Pocket Engineer": short vertical films drawn entirely in code on a 2D canvas. A machine is sliced open on a dark slate ground and one part at a time turns orange while a narrator explains it. You draw the machine: the outside, the inside, and the moving parts that show cause and effect. A shared shell already draws everything else (hook, label pills, captions, progress bar, end card), so you write only the machine code and the sound cues, exactly in the API you are given.`;

const STYLE_RULES = `# What to draw
- The real thing: the most common household design of this machine, drawn as the treatment describes. Leave a part out rather than invent one. Every part named in the labels must be drawn, and the part that a label names is the part that turns orange when its label appears.
- Look: flat matte shapes, no outlines, no reflections, no grain. Ground and shell colours are fixed by the shell. Parts neutral #98A2AA, body #CFC8BB, glass or water pale blue #96CDDA, ink #1E252B. ONE accent only: ORANGE #FF5A1F, for the part being explained. Everything already explained falls back to neutral (use win(...) windows per part and mix(NEUTRAL, ORANGE, level)).
- Motion: the cutaway must show the mechanism WORKING (parts move, fluids flow, a spring compresses), not a static diagram. At least three visible cause-and-effect steps. Something should change on screen at least every 4 seconds.
- Composition: the machine is centred, large, and sits above y = 1540 (captions are drawn at y = 1600 and the hook and labels in the top 330 px). Keep the important parts between y 450 and 1500.
- The slice-open wipe reveals cutaway(t) over closed(t) from left to right between CUT0 and CUT1: draw the inside as the same machine, opened.
- A break moment (the part that "clicks" or "snaps") is a hard cut with a small brightness pop: return its second from breakAt().`;

const SFX_DOC = `# The sound cue list (sfx.json)
No music. The effects are synthesized by a shared sfx.mjs from your list. Write 12 to 40 cues that land on the narration: an effect on the first spoken word of each explained part, the slice-open sweep and burst, a hit on the break moment, small ticks and blips for motion, a ding on the end card. Format:
{"cues":[
 {"at":{"line":4,"word":"VACUUM","offset":-0.1},"kind":"thump","f0":50,"d":0.8,"dec":0.3,"gain":-7},
 {"at":{"shot":1,"offset":0.1},"kind":"sweep","d":0.7,"f0":400,"f1":6000,"gain":-14},
 {"at":{"line":2,"word":"CONDUCTS"},"until":{"line":2,"word":"RIDES","offset":-0.2},"kind":"burst","lo":1500,"hi":5000,"dec":0.01,"gain":-28,"repeat":{"count":8,"every":0.14}},
 {"at":{"end":true},"kind":"ding","f":1568,"d":1.2,"gain":-16}]}
Anchors: {"line":N,"word":"UPPERCASE WORD SPOKEN ON LINE N","offset":seconds} | {"shot":N} (start of line N) | {"start":true} | {"end":true} | {"t":seconds}. Kinds and their parameters: ${SFX_KINDS.join(", ")} (thump f0 d dec; burst d lo hi att dec; sweep d f0 f1 g; ding f d; blip f0 f1 d g; hiss d lo hi g; shimmer d f g; pump d g; drone d g). "gain" is in dB, between -40 and -6 for most effects (the voice sits above them). Every {"line","word"} anchor MUST be a word spoken on that line. Include exactly one cue at the end card.`;

const FORMAT = `# How to answer
Answer with these sections and nothing else, each starting on its own line with its marker:
=====MACHINE.JS=====
(only the machine code: plain JavaScript, no <script> tags, no HTML)
=====SFX.JSON=====
(the cue list, one JSON object)
=====NOTES=====
(two or three short sentences: the design you drew, and anything you simplified)`;

/** The finished films' pages, as drawing-style references only: their structure differs from the shell you are given. */
function readExamples(): string {
  const root = filmsRoot();
  const out: string[] = [];
  for (const name of EXAMPLE_FILMS) {
    try {
      const html = fs.readFileSync(path.join(root, name, "index.html"), "utf8");
      const script = fs.readFileSync(path.join(root, name, "script.json"), "utf8");
      out.push(`## Finished film: ${name}\nscript.json:\n${script}\n\nindex.html (its own page, for how the machine is drawn and animated; you write only the machine part, in the shell API above):\n${html}`);
    } catch {
      /* example missing: carry on with fewer */
    }
  }
  return out.join("\n\n");
}

function basePrompt(input: AnimatorInput): string {
  return `# Style
${styleText()}

${SHELL_API_DOC}

# A worked example of machine code (a toy plunger; it follows the API exactly)
${EXAMPLE_MACHINE}

${STYLE_RULES}

${SFX_DOC}

# Finished films, for technique (how real machines were drawn: geometry, fluids, springs, highlight windows)
${readExamples()}

# This film
script.json:
${JSON.stringify(input.script, null, 1)}

Treatment (what to draw and in which order the parts turn orange):
${input.treatment}

Spoken word timings (rough until the voice exists; use word() lookups, never these numbers):
${describeWords(input.words, input.script.lines.length)}
Film length about ${(input.endStart + 2.3).toFixed(0)} s; the end card starts at about ${input.endStart.toFixed(1)} s.

${FORMAT}`;
}

export interface Sections {
  machine: string;
  sfx: string;
  notes: string;
}

export function parseSections(text: string): Sections | null {
  const m = /=====MACHINE\.JS=====\s*([\s\S]*?)\s*=====SFX\.JSON=====\s*([\s\S]*?)\s*(?:=====NOTES=====\s*([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const strip = (s: string) => s.replace(/^```(?:javascript|json|js)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
  return { machine: strip(m[1]), sfx: strip(m[2]), notes: (m[3] ?? "").trim() };
}

/** Copy what a page needs to run into a staging folder, so a bad candidate never replaces a good page. */
function stage(dir: string, html: string): string {
  const s = path.join(dir, "draw", "stage");
  fs.rmSync(s, { recursive: true, force: true });
  fs.mkdirSync(path.join(s, "voice"), { recursive: true });
  fs.mkdirSync(path.join(s, "fonts"), { recursive: true });
  for (const f of ["script.json", "timing.js"]) fs.copyFileSync(path.join(dir, f), path.join(s, f));
  fs.copyFileSync(path.join(dir, "voice", "words.json"), path.join(s, "voice", "words.json"));
  for (const f of fs.readdirSync(path.join(dir, "fonts"))) fs.copyFileSync(path.join(dir, "fonts", f), path.join(s, "fonts", f));
  fs.writeFileSync(path.join(s, "index.html"), html, "utf8");
  return s;
}

const defaultReadImage = (file: string): ModelImage => ({ mime: "image/jpeg", base64: fs.readFileSync(file).toString("base64") });

/**
 * Generate, check, render probe frames, look at them, and fix: at most three model rounds. Lint and page errors are fixed
 * before anything is judged by eye. The pictures are judged by the model itself, from one contact sheet of the film.
 */
export async function runAnimator(input: AnimatorInput, deps: AnimatorDeps): Promise<AnimatorResult> {
  const usage: ModelUsage[] = [];
  const contact = deps.contact ?? contactSheet;
  const readImage = deps.readImage ?? defaultReadImage;
  const base = basePrompt(input);
  const title = input.title ?? "Film";
  const times = probeTimes(input.words, input.script.labelAt, input.endStart);
  const contactFile = path.join(input.dir, "draw", "contact.jpg");

  let prompt = input.revision
    ? `${base}\n\n# Changes requested\nThe current machine code and cue list are below. Keep what works, change only what the note asks, and keep every rule above.\nNote: ${input.revision.note}\n\nCurrent machine code:\n${input.revision.machine}\n\nCurrent sfx.json:\n${JSON.stringify(input.revision.sfx)}`
    : base;
  let images: ModelImage[] | undefined;
  // the newest candidate (maybe broken) and the newest one that passed lint and rendered cleanly
  let last: { machine: string } | null = null;
  let good: { machine: string; html: string; sfx: SfxFile; notes: string } | null = null;
  let problems: string[] = [];
  let reviewOpen = false;
  let rounds = 0;
  const done = (): AnimatorResult => ({ ...good!, rounds, reviewOpen, usage, contactFile: fs.existsSync(contactFile) ? contactFile : null });

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    rounds = round;
    const res = await deps.model.complete({ desk: "animator", system: SYSTEM, user: prompt, images, tier: "draw", maxOutputTokens: 24000 });
    usage.push(res.usage);
    images = undefined;
    const retry = (why: string[]) => {
      problems = why;
      prompt = `${base}\n\n# Your previous answer needs fixing\n${why.map((p) => `- ${p}`).join("\n")}\nAnswer again with the COMPLETE machine code and cue list (all three sections).\n\nYour previous machine code:\n${last?.machine ?? ""}`;
    };

    const sec = parseSections(res.text);
    if (!sec) {
      retry(["The answer did not use the three section markers (=====MACHINE.JS=====, =====SFX.JSON=====, =====NOTES=====)."]);
      continue;
    }
    // the model looked at its frames and found nothing to change: keep the page already rendered
    if (/^OK\b/i.test(sec.machine) && good) {
      reviewOpen = false;
      return done();
    }

    let sfxRaw: unknown = null;
    try {
      sfxRaw = JSON.parse(sec.sfx);
    } catch {
      /* reported below */
    }
    const html = composePage(sec.machine, title);
    const errors = [...lintMachine(sec.machine).errors, ...lintPage(html).errors];
    const sfx = checkSfx(sfxRaw, input.script);
    last = { machine: sec.machine };
    if (errors.length || !sfx.sfx) {
      retry([...errors, ...(sfx.sfx ? [] : sfx.errors.length ? sfx.errors : ["sfx.json is not valid JSON."])]);
      continue;
    }

    // does it render? draw the probe frames from a staging copy
    const staged = stage(input.dir, html);
    const shot = await deps.stills(staged, times, path.join(input.dir, "draw", "probe"));
    if (shot.errors.length) {
      retry(shot.errors.map((e) => `The page failed to render: ${e}`));
      continue;
    }

    await contact(shot.files, contactFile, { cols: 4, width: 270 });
    problems = [];
    good = { machine: sec.machine, html, sfx: sfx.sfx, notes: sec.notes };
    if (round === MAX_ROUNDS) {
      // out of rounds right after a clean render: it has not been reviewed by eye again
      reviewOpen = round > 1;
      break;
    }

    // ask the model to look at its own frames
    images = [readImage(contactFile)];
    reviewOpen = true;
    prompt = `${base}\n\n# Review your film\nThe image is a contact sheet of ${shot.files.length} frames of your film at these moments: ${times.map((t) => t.toFixed(1) + " s").join(", ")} (left to right, top to bottom). Check, against the style and the treatment:\n- the machine is clearly the real thing and every labelled part is drawn;\n- the right part is orange at each label, and only one accent colour is used;\n- nothing important is cut off, overlapping, or hidden behind the caption (y 1600) or the hook;\n- the cutaway shows a mechanism that moves, not a static diagram;\n- the end card reads FOLLOW / POCKET ENGINEER.\nIf all of that holds, answer with the marker line =====MACHINE.JS===== followed by the single word OK, then =====SFX.JSON===== and =====NOTES===== with one line. If something is wrong, answer with the complete corrected machine code and cue list.\n\nYour machine code:\n${sec.machine}\n\nYour sfx.json:\n${sec.sfx}`;
  }

  // a later fix attempt that broke is dropped: the last page that rendered cleanly is the result
  if (good) return done();
  throw new AnimatorError(`The Animator could not produce a page that renders: ${problems.slice(0, 3).join(" | ") || "no usable answer"}`, usage);
}

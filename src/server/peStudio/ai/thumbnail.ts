import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { envWithFfmpeg, run } from "../exec";
import { lemoLibDir } from "../stagePlan";
import { parseJsonAnswer, type ModelImage, type ModelUsage, type PeModel } from "./model";
import { contactSheet } from "./stills";

/** Thumbnail desk (Pia): picks the frame and the 2-5 word title; reel-thumb.mjs renders it from the film's own drawing code. */

export const THUMB_SCRIPT = path.join(process.cwd(), ".claude", "skills", "lemo-thumbnail", "scripts", "reel-thumb.mjs");
const GUIDE_FILE = path.join(process.cwd(), ".claude", "skills", "lemo-thumbnail", "SKILL.md");

export const optsSchema = z.object({
  t: z.number().min(0).max(120),
  zoom: z.number().min(0.6).max(2.2).default(1.3),
  dx: z.number().min(-700).max(700).default(0),
  dy: z.number().min(-700).max(700).default(0),
  glow: z.tuple([z.number().min(0).max(1080), z.number().min(0).max(1920)]).optional(),
  words: z.array(z.string().min(1).max(14)).min(2).max(5),
  orange: z.number().int().min(0).max(4),
});
export type ThumbOpts = z.infer<typeof optsSchema>;

const reviewSchema = z.object({
  pass: z.boolean(),
  reason: z.string().default(""),
  /** only the fields to change */
  fix: optsSchema.partial().optional(),
});

/** Normalize what the model chose: upper-case words, the orange word index inside the title. */
export function cleanOpts(o: ThumbOpts): ThumbOpts {
  const words = o.words.map((w) => w.toUpperCase().trim()).filter(Boolean);
  return { ...o, words, orange: Math.min(o.orange, words.length - 1) };
}

export interface ThumbTools {
  probe: (dir: string, times: number[], outDir: string) => Promise<string[]>;
  render: (dir: string, opts: ThumbOpts, out: string) => Promise<void>;
  /** a small JPEG of the thumbnail for the model to look at */
  shrink: (png: string, jpg: string) => Promise<ModelImage>;
  contact: (files: string[], out: string, o?: { cols?: number; width?: number }) => Promise<void>;
  readImage: (file: string) => ModelImage;
}

const env = () => envWithFfmpeg({ LEMO_LIB: lemoLibDir() });

export const realThumbTools: ThumbTools = {
  async probe(dir, times, outDir) {
    fs.rmSync(outDir, { recursive: true, force: true });
    const r = await run(process.execPath, [THUMB_SCRIPT, dir, "--probe", outDir, ...times.map((t) => t.toFixed(2))], { cwd: dir, env: env(), timeoutMs: 180_000 });
    const files = times.map((t) => path.join(outDir, `t${Number(t.toFixed(2))}.png`)).filter((f) => fs.existsSync(f));
    if (r.code !== 0 || files.length !== times.length) throw new Error(`Could not draw the probe frames: ${r.tail.slice(-3).join(" | ")}`);
    return files;
  },
  async render(dir, opts, out) {
    const optsFile = path.join(dir, "thumb", "opts.json");
    fs.mkdirSync(path.dirname(optsFile), { recursive: true });
    fs.writeFileSync(optsFile, JSON.stringify(opts, null, 2), "utf8");
    const r = await run(process.execPath, [THUMB_SCRIPT, dir, optsFile, out], { cwd: dir, env: env(), timeoutMs: 120_000 });
    if (r.code !== 0 || !fs.existsSync(out)) throw new Error(`The thumbnail did not render: ${r.tail.slice(-3).join(" | ")}`);
  },
  async shrink(png, jpg) {
    await contactSheet([png], jpg, { cols: 1, width: 360 });
    return { mime: "image/jpeg", base64: fs.readFileSync(jpg).toString("base64") };
  },
  contact: contactSheet,
  readImage: (f) => ({ mime: "image/jpeg", base64: fs.readFileSync(f).toString("base64") }),
};

const SYSTEM = `You are Pia, the thumbnail designer for "Pocket Engineer". The thumbnail is rendered from the film's own drawing code at one chosen moment, re-framed and given a short title. You choose the moment, the framing and the title. Answer with ONE JSON object only.`;

function guideText(): string {
  let t = "";
  try {
    t = fs.readFileSync(GUIDE_FILE, "utf8").replace(/^---[\s\S]*?---\s*/, "");
  } catch {
    /* guide missing */
  }
  const cut = t.indexOf("6. **Hand off.**");
  return cut > 0 ? t.slice(0, cut) : t;
}

export interface ThumbInput {
  dir: string;
  title: string;
  hook: string;
  /** seconds between the first explained part and the end card */
  from: number;
  endStart: number;
}

export async function runThumbnail(model: PeModel, input: ThumbInput, tools: ThumbTools = realThumbTools): Promise<{ opts: ThumbOpts; usage: ModelUsage[] }> {
  const usage: ModelUsage[] = [];
  const probeDir = path.join(input.dir, "thumb", "probe");
  const n = 12;
  const span = Math.max(1, input.endStart - 0.5 - input.from);
  const times = Array.from({ length: n }, (_, i) => +(input.from + (span * i) / (n - 1)).toFixed(2));
  const frames = await tools.probe(input.dir, times, probeDir);
  const sheet = path.join(input.dir, "thumb", "probe.jpg");
  await tools.contact(frames, sheet, { cols: 4, width: 270 });

  const ask = await model.complete({
    desk: "thumbnail",
    system: SYSTEM,
    user: `# The thumbnail guide\n${guideText()}\n\n# This film\nTitle: ${input.title}\nHook: ${input.hook}\n\nThe image is a contact sheet of ${n} frames drawn WITHOUT captions at these times (left to right, top to bottom): ${times.join(", ")} seconds. Each frame is 1080x1920; frame coordinates for "glow" are in those pixels.\n\nChoose: "t" (one of those times, or between them, at a moment where the cutaway and the key part show clearly and no orange label pill is on screen), "zoom" (0.6 to 2.2; below 1 fits tall or wide machines), "dx" and "dy" (shift in pixels; dy above 0 pushes the subject down below the title; the title sits at the top), "glow" [x,y] on the key part (optional), "words" (a 2 to 5 word title that raises a question, upper case, never the long hook) and "orange" (index of the one orange word).\nJSON: {"t":0,"zoom":1.3,"dx":0,"dy":0,"glow":[540,900],"words":["",""],"orange":0}`,
    images: [tools.readImage(sheet)],
    json: true,
    tier: "text",
    maxOutputTokens: 800,
  });
  usage.push(ask.usage);
  const first = optsSchema.safeParse(parseJsonAnswer(ask.text));
  if (!first.success) throw new Error(`The Thumbnail desk's choice was not valid: ${first.error.issues[0]?.message ?? "bad format"}`);
  let opts = cleanOpts(first.data);

  const out = path.join(input.dir, "thumbnail.png");
  await tools.render(input.dir, opts, out);

  // one look at the result against the guide's checklist, and one chance to adjust
  const small = await tools.shrink(out, path.join(input.dir, "thumb", "check.jpg"));
  const review = await model.complete({
    desk: "thumbnail",
    system: SYSTEM,
    user: `# The thumbnail guide\n${guideText()}\n\nThe image is the thumbnail you just made (title: ${opts.words.join(" ")}). Check the guide's quality list: object recognizable, cutaway clear, key part easy to find, one focal point, short readable text, calm background, nothing in the bottom 20 %. Answer with JSON: {"pass":true|false,"reason":"","fix":{only the opts fields to change}}. Pass unless something is clearly wrong.`,
    images: [small],
    json: true,
    tier: "text",
    maxOutputTokens: 600,
  });
  usage.push(review.usage);
  const r = reviewSchema.safeParse(parseJsonAnswer(review.text));
  if (r.success && !r.data.pass && r.data.fix && Object.keys(r.data.fix).length) {
    const merged = optsSchema.safeParse({ ...opts, ...r.data.fix });
    if (merged.success) {
      const next = cleanOpts(merged.data);
      const backup = path.join(input.dir, "thumb", "first.png");
      fs.copyFileSync(out, backup);
      try {
        await tools.render(input.dir, next, out);
        opts = next;
      } catch {
        fs.copyFileSync(backup, out); // the adjustment failed to render: keep the first one
      }
    }
  }
  return { opts, usage };
}

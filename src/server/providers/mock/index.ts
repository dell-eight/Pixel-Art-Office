import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { runFfmpeg } from "@/server/ffmpeg";
import type { Role } from "@/shared/roster";
import { PE_MOCK_BATCH_PROPOSAL, PE_MOCK_SOCIAL, PE_MOCK_ART, PE_MOCK_IDEA, PE_MOCK_PLAN, PE_MOCK_SHEET, PE_MOCK_SYNC, PE_MOCK_VISION_CAPTIONS, PE_MOCK_VISION_CLIP, PE_MOCK_VISION_IMAGE, PE_MOCK_VISION_PAIR, PE_MOCK_VISION_PARTS } from "./peFixtures";
import { BUILD_UP_TEXT_FIXTURES, TEST_BUILD_UP_TEXT_FIXTURES, TEXT_FIXTURES } from "./fixtures";
import type {
  CallMeta,
  ImageProvider,
  ImageResult,
  ImageSize,
  TextProvider,
  TextRequest,
  TextResult,
  TtsProvider,
  TtsResult,
  TtsSynthesizeRequest,
  VideoCapabilities,
  VideoJobStatus,
  VideoProvider,
  VideoRequest,
  WordTimestamp,
} from "../types";

const meta = (unit: string, units: number, t0: number): CallMeta => ({
  provider: "mock",
  model: "mock-v1",
  unit,
  units,
  latencyMs: Date.now() - t0,
});

function hashInt(s: string): number {
  return createHash("sha1").update(s).digest().readUInt32BE(0);
}

/** Parses `PLACE "name" x=A-B% y=C-D%` / `REMOVE "name" ...` hints that the subtractive build puts in its prompts. */
function parseRegions(text: string, verb: "PLACE" | "REMOVE") {
  const re = new RegExp(`${verb} "([^"]+)" x=([\\d.]+)-([\\d.]+)% y=([\\d.]+)-([\\d.]+)%`, "g");
  const out: { name: string; x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const m of text.matchAll(re)) {
    out.push({ name: m[1], x0: Number(m[2]), x1: Number(m[3]), y0: Number(m[4]), y1: Number(m[5]) });
  }
  return out;
}

/* ----------------------------------------------------------------- text */

export class MockTextProvider implements TextProvider {
  readonly name = "mock";
  async generate(req: TextRequest): Promise<TextResult> {
    const t0 = Date.now();
    if (req.user.includes("PE_MODE: pocket-engineer")) {
      const pe =
        req.user.includes("PE_BATCH_PROPOSAL")
          ? PE_MOCK_BATCH_PROPOSAL
          : req.user.includes("PE_SOCIAL")
          ? PE_MOCK_SOCIAL
          : req.user.includes("PE_EXPORT_CAPTIONS")
          ? PE_MOCK_VISION_CAPTIONS
          : req.user.includes("PE_CLIP_REVIEW")
          ? PE_MOCK_VISION_CLIP
          : req.role === "artDirector"
          ? req.user.includes("PE_ANATOMY")
            ? PE_MOCK_SHEET
            : req.user.includes("PE_ART_PLAN")
              ? PE_MOCK_ART
              : req.user.includes("PE_IMAGE_REVIEW_IMAGE")
                ? PE_MOCK_VISION_IMAGE
                : req.user.includes("PE_IMAGE_REVIEW_PAIR")
                  ? PE_MOCK_VISION_PAIR
                  : req.user.includes("PE_IMAGE_REVIEW_PARTS")
                    ? PE_MOCK_VISION_PARTS
                    : req.user.includes("PE_CLIP_REVIEW")
                      ? PE_MOCK_VISION_CLIP
                      : undefined
          : req.role === "producer"
          ? PE_MOCK_IDEA
          : req.role === "scriptwriter" && req.user.includes("NARRATION_SYNC_CHECK")
            ? PE_MOCK_SYNC
            : req.role === "scriptwriter"
              ? PE_MOCK_PLAN
              : undefined;
      if (pe !== undefined) {
        let peText = JSON.stringify(pe, null, 2);
        if (pe === PE_MOCK_ART) {
          // the lint wants close-ups "inside the cut-open <machine>": use the machine this episode is about
          const machine = /Machine: ([^\n]+?)\.\n/.exec(req.user)?.[1];
          if (machine) peText = peText.replace(/Electric Kettle/g, machine);
        }
        return { text: peText, meta: meta("tokens", Math.ceil((req.system.length + req.user.length + peText.length) / 4), t0) };
      }
    }
    const isBuildUp =
      /build-up/i.test(req.user) ||
      /build-up/i.test(req.system) ||
      req.user.includes("baseScene") ||
      req.user.includes("beatActors") ||
      /60.*85/i.test(req.user) ||
      /60.*80/i.test(req.user) ||
      /8.*10/i.test(req.user) ||
      /9.*13/i.test(req.user);

    const isTestMode =
      req.user.includes("test mode: 20-30s") ||
      req.user.includes("test mode") ||
      req.user.includes("(20..30)") ||
      req.user.includes("4-5 beats") ||
      req.user.includes("4 beats") ||
      req.user.includes("4 edits total");

    const dict = isBuildUp
      ? isTestMode
        ? TEST_BUILD_UP_TEXT_FIXTURES
        : BUILD_UP_TEXT_FIXTURES
      : TEXT_FIXTURES;
    const fixture = dict[req.role as Role] ?? TEXT_FIXTURES[req.role as Role];
    if (fixture === undefined) throw new Error(`mock text: no fixture for role "${req.role}"`);
    const text = JSON.stringify(fixture, null, 2);
    return { text, meta: meta("tokens", Math.ceil((req.system.length + req.user.length + text.length) / 4), t0) };
  }

  async generateText(_req: any): Promise<{ text: string }> {
    return {
      text: JSON.stringify({
        passed: true,
        verdict: "PASS",
        beatByBeatProgress: true,
        physicallyConnected: true,
        styleConsistent3D: true,
        noVisualGlitches: true,
        brokenBeats: [],
        details: "Mock Vision QA passed: all beats show progressive cutaway additions without copying reference composition.",
      }),
    };
  }
}

/* ---------------------------------------------------------------- image */

const PALETTE = ["0xe4572e", "0xf3a712", "0x2a9d8f", "0x669bbc", "0xb56576", "0xa8c686", "0x6d597a"];

/**
 * Mock images are drawn with ffmpeg: K0 = a flat side-on cutaway placeholder
 * (sky, green grass/grey concrete surface, brown soil cross-section layer),
 * each edit adds exactly one coloured rigid block/pipe, keeping dimensions.
 */
export class MockImageProvider implements ImageProvider {
  readonly name = "mock";
  public lastAssembledPrompt?: string;
  public lastStyleReferencePath?: string;

  async textToImage(req: {
    prompt: string;
    size: ImageSize;
    outPath: string;
    seed?: number;
    negativePrompt?: string;
    styleBibleSummary?: string;
    styleReferencePath?: string;
    signal?: AbortSignal;
  }): Promise<ImageResult> {
    const t0 = Date.now();
    this.lastAssembledPrompt = [
      req.styleReferencePath
        ? `STYLE REFERENCE: Match the art style of the reference image exactly; do not copy its objects. (Reference path: ${req.styleReferencePath})`
        : "",
      req.styleBibleSummary ?? "",
      req.prompt,
      `Frame size ${req.size.width}x${req.size.height} vertical 9:16.`,
      req.negativePrompt ? `Strictly avoid: ${req.negativePrompt}.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    this.lastStyleReferencePath = req.styleReferencePath;

    const { width: w, height: h } = req.size;
    const cutawayY = Math.round(h * 0.5);
    const placeBoxes = parseRegions(req.prompt, "PLACE").map((r, i) => {
      const x = Math.round((r.x0 / 100) * w);
      const y = Math.round((r.y0 / 100) * h);
      const bw = Math.max(2, Math.round(((r.x1 - r.x0) / 100) * w));
      const bh = Math.max(2, Math.round(((r.y1 - r.y0) / 100) * h));
      const color = PALETTE[hashInt(r.name) % PALETTE.length];
      return `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=${color}:t=fill,drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=0x222222:t=3`;
    });
    const vf = [
      `drawbox=x=0:y=${cutawayY}:w=${w}:h=${h - cutawayY}:color=0x78350f:t=fill`, // flat brown soil layer
      `drawbox=x=0:y=${cutawayY - 20}:w=${w}:h=20:color=0x22c55e:t=fill`, // green grass
      `drawbox=x=0:y=${cutawayY - 40}:w=${Math.round(w * 0.4)}:h=20:color=0x94a3b8:t=fill`, // grey concrete
      `drawbox=x=${Math.round(w * 0.45)}:y=${cutawayY - 180}:w=${Math.round(w * 0.3)}:h=140:color=0xffedd5:t=fill`, // house body
      `drawbox=x=${Math.round(w * 0.42)}:y=${cutawayY - 220}:w=${Math.round(w * 0.36)}:h=40:color=0xea580c:t=fill`, // orange roof
      ...placeBoxes, // Build-Up subtractive build: every part of the finished system, in Dan's regions
    ].join(",");
    if (req.prompt.includes("Clean 3D cutaway illustration")) {
      // Pocket Engineer still: slate-gray studio background, white "machine" block, one orange (#FF5A1F) part placed by prompt hash.
      const hp = hashInt(req.prompt + String(req.seed ?? ""));
      const mw = Math.round(w * 0.6);
      const mh = Math.round(h * 0.4);
      const ox = Math.round(w * 0.2 + (mw - w * 0.16) * ((hp % 100) / 100));
      const oy = Math.round(h * 0.3 + (mh - h * 0.08) * (((hp >>> 8) % 100) / 100));
      const peVf = [
        `drawbox=x=${Math.round(w * 0.2)}:y=${Math.round(h * 0.3)}:w=${mw}:h=${mh}:color=0xf1f5f9:t=fill`,
        `drawbox=x=${ox}:y=${oy}:w=${Math.round(w * 0.16)}:h=${Math.round(h * 0.08)}:color=0xff5a1f:t=fill`,
      ].join(",");
      await runFfmpeg(["-f", "lavfi", "-i", `color=c=0x475569:s=${w}x${h}`, "-vf", peVf, "-frames:v", "1", req.outPath]);
      return { path: req.outPath, size: req.size, meta: meta("images", 1, t0) };
    }
    await runFfmpeg(["-f", "lavfi", "-i", `color=c=0x38bdf8:s=${w}x${h}`, "-vf", vf, "-frames:v", "1", req.outPath]);
    return { path: req.outPath, size: req.size, meta: meta("images", 1, t0) };
  }

  async editImage(req: {
    inputPath: string;
    instruction: string;
    outPath: string;
    neighborAfterPath?: string;
    size?: ImageSize;
    seed?: number;
    negativePrompt?: string;
    styleBibleSummary?: string;
    styleReferencePath?: string;
    signal?: AbortSignal;
  }): Promise<ImageResult> {
    const t0 = Date.now();
    this.lastAssembledPrompt = [
      req.styleReferencePath
        ? `STYLE REFERENCE: Match the art style of the reference image exactly; do not copy its objects. (Reference path: ${req.styleReferencePath})`
        : "",
      "Keep the exact camera angle, framing, color palette, lighting, structural shell, and every existing object identical.",
      req.styleBibleSummary ?? "",
      `Apply ONLY this change: ${req.instruction}`,
      req.negativePrompt ? `Strictly avoid: ${req.negativePrompt}.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    this.lastStyleReferencePath = req.styleReferencePath;

    const size = await pngSize(req.inputPath);
    const removes = parseRegions(req.instruction, "REMOVE");
    if (removes.length > 0) {
      // Subtractive build: erase the named part by painting the background that was behind it.
      const cutawayY = Math.round(size.height * 0.5);
      const filters: string[] = [];
      for (const r of removes) {
        const x = Math.round((r.x0 / 100) * size.width) - 4;
        const y0 = Math.round((r.y0 / 100) * size.height) - 4;
        const y1 = Math.round((r.y1 / 100) * size.height) + 4;
        const bw = Math.round(((r.x1 - r.x0) / 100) * size.width) + 8;
        const paint = (ya: number, yb: number, color: string) => {
          if (yb - ya > 0) filters.push(`drawbox=x=${Math.max(0, x)}:y=${Math.max(0, ya)}:w=${bw}:h=${yb - ya}:color=${color}:t=fill`);
        };
        paint(y0, Math.min(y1, cutawayY - 20), "0x38bdf8"); // sky above the grass
        paint(Math.max(y0, cutawayY - 20), Math.min(y1, cutawayY), "0x22c55e"); // grass strip
        paint(Math.max(y0, cutawayY), y1, "0x78350f"); // soil
      }
      await runFfmpeg(["-i", req.inputPath, "-vf", filters.join(","), "-frames:v", "1", req.outPath]);
      return { path: req.outPath, size, meta: meta("images", 1, t0) };
    }
    const hsh = hashInt(req.instruction);
    const bw = Math.round(size.width * (0.12 + (hsh % 7) / 100));
    const bh = Math.round(size.height * (0.06 + ((hsh >>> 3) % 5) / 100));
    const x = Math.round((size.width - bw) * (((hsh >>> 6) % 100) / 100));
    const y = Math.round(size.height * 0.5 + (size.height * 0.45 - bh) * (((hsh >>> 13) % 100) / 100));
    const color = PALETTE[(hsh >>> 20) % PALETTE.length];
    const vf = `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=${color}:t=fill,drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=0x222222:t=6`;
    await runFfmpeg(["-i", req.inputPath, "-vf", vf, "-frames:v", "1", req.outPath]);
    return { path: req.outPath, size, meta: meta("images", 1, t0) };
  }
}

/** Read width/height from a PNG IHDR chunk. */
export async function pngSize(file: string): Promise<ImageSize> {
  const { open } = await import("node:fs/promises");
  const fh = await open(file, "r");
  try {
    const buf = Buffer.alloc(24);
    await fh.read(buf, 0, 24, 0);
    if (buf.toString("ascii", 1, 4) !== "PNG") throw new Error(`${file} is not a PNG`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  } finally {
    await fh.close();
  }
}

/* ---------------------------------------------------------------- video */

/** First/last-frame "video": a crossfade from kf[n] to kf[n+1] with a slow push-in. Completes synchronously, polled like a real async API. */
export class MockVideoProvider implements VideoProvider {
  readonly name = "mock";
  private jobs = new Map<string, VideoJobStatus>();
  private seq = 0;

  capabilities(): VideoCapabilities {
    return {
      firstLastFrame: true,
      minSeconds: 2,
      maxSeconds: 10,
      aspectRatios: ["9:16"],
      maxResolution: { width: 1080, height: 1920 },
    };
  }

  async submit(req: VideoRequest): Promise<string> {
    const id = `mock-video-${++this.seq}`;
    this.jobs.set(id, { state: "running", progress: 0 });
    const t0 = Date.now();
    const d = req.seconds;
    const fade = (d * 0.5).toFixed(3);
    const offset = (d * 0.25).toFixed(3);
    try {
      await runFfmpeg([
        "-loop", "1", "-framerate", "30", "-t", String(d), "-i", req.firstFramePath,
        "-loop", "1", "-framerate", "30", "-t", String(d), "-i", req.lastFramePath,
        "-filter_complex",
        `[0:v][1:v]xfade=transition=fade:duration=${fade}:offset=${offset},format=yuv420p[v]`,
        "-map", "[v]", "-t", String(d), "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        req.outPath,
      ]);
      this.jobs.set(id, { state: "succeeded", path: req.outPath, meta: meta("seconds", d, t0) });
    } catch (e) {
      this.jobs.set(id, { state: "failed", error: e instanceof Error ? e.message : String(e) });
    }
    return id;
  }

  async poll(jobId: string): Promise<VideoJobStatus> {
    return this.jobs.get(jobId) ?? { state: "failed", error: `unknown job ${jobId}` };
  }
}

/* ------------------------------------------------------------------ tts */

export const MOCK_WORD_SECONDS = 0.26;
export const MOCK_GAP_SECONDS = 0.04;

/** Deterministic word timings: fixed word length plus a pause after punctuation. */
export function mockWordTimestamps(text: string): WordTimestamp[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: WordTimestamp[] = [];
  let t = 0.1;
  for (const word of words) {
    const start = t;
    const end = start + MOCK_WORD_SECONDS;
    out.push({ word, start: round3(start), end: round3(end) });
    t = end + MOCK_GAP_SECONDS + (/[.,!?;:]$/.test(word) ? 0.25 : 0);
  }
  return out;
}
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Mock voice = soft tone "syllables" matching the word timestamps (real WAV via ffmpeg). */
export class MockTtsProvider implements TtsProvider {
  readonly name = "mock";
  public lastSynthesizeRequest?: TtsSynthesizeRequest;
  async synthesize(req: TtsSynthesizeRequest): Promise<TtsResult> {
    this.lastSynthesizeRequest = req;
    const t0 = Date.now();
    const words = mockWordTimestamps(req.text);
    const durationSec = round3((words.at(-1)?.end ?? 0) + 0.3);
    // volume gate: tone audible only inside word windows
    const gate = words.map((w) => `between(t,${w.start},${w.end})`).join("+") || "0";
    await runFfmpeg([
      "-f", "lavfi", "-i", `sine=frequency=196:sample_rate=48000:duration=${durationSec}`,
      "-af", `volume='0.25*gt(${gate},0)':eval=frame`,
      "-ac", "1", req.outPath,
    ]);
    await stat(req.outPath);
    return { path: req.outPath, durationSec, words, meta: meta("characters", req.text.length, t0) };
  }
}

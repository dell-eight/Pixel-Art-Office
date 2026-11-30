/**
 * CapCut auto-edit: turns the edit kit into a real CapCut draft through the capcut-mcp server
 * (https://github.com/JmsLdrn/capcut-mcp), so the human only reviews and exports in CapCut.
 *
 * buildCapcutOps() is pure (testable); runCapcutAutoEdit() spawns the MCP server over stdio and plays the ops.
 * Everything here is best-effort: any failure leaves the manual edit kit as the fallback.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import { PE_END_CARD_TEXT, PE_VOICEOVER_FOLDER, peClipFileName } from "@/shared/pocketEngineer";
import type { PeEpisodePlan } from "@/shared/schemas";
import type { PeClipsManifest } from "./clips";
import type { PeEditRow } from "./editKit";
import { peMirrorDirs } from "./stills";

export const ORANGE = "#FF5A1F";
const WHITE = "#FFFFFF";
const CAPTION_Y = -0.62; // ~10% clear of the bottom edge
const CAPTION_SIZE = 18;
const SCREEN_CAPTION_Y = 0.55;
const END_CARD_SEC = 2;

export interface CapcutOp {
  tool: string;
  args: Record<string, unknown>;
}

export interface CapcutOpsInput {
  plan: PeEpisodePlan;
  rows: PeEditRow[];
  episodeDir: string;
  outputRoot: string;
  clips: PeClipsManifest | null;
  /** probed durations (s) of the generated clips, by shot */
  clipDurations?: Record<number, number>;
  /** pre-rendered reversed clips, by shot */
  reversedClips?: Record<number, string>;
  /** parsed captions.srt */
  captions: SrtCue[];
  onScreenTrack: number;
  draft: string;
}

export interface SrtCue {
  startSec: number;
  endSec: number;
  text: string;
}

const tc = (h: string, m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;

export function parseSrt(srt: string): SrtCue[] {
  const cues: SrtCue[] = [];
  const re = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)\s*\n([\s\S]*?)(?=\n\s*\n|\s*$)/g;
  for (const m of srt.replace(/\r/g, "").matchAll(re)) {
    const text = m[9].replace(/\n/g, " ").trim();
    if (text) cues.push({ startSec: tc(m[1], m[2], m[3], m[4]), endSec: tc(m[5], m[6], m[7], m[8]), text });
  }
  return cues;
}

const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Which orange keywords belong to which shot, matched by the cue's time. */
function keywordSet(rows: PeEditRow[], at: number): Set<string> {
  const row = rows.find((r) => at >= r.startSec && at < r.endSec) ?? rows[rows.length - 1];
  return new Set(row.orangeKeywords.split(/[,\s]+/).map(norm).filter(Boolean));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function buildCapcutOps(i: CapcutOpsInput): CapcutOp[] {
  const { draft } = i;
  const dirs = peMirrorDirs(i.outputRoot, i.plan.episodeNumber, i.plan.machine);
  const img = (stem: string) => path.join(dirs.images, `${stem}.png`);
  const ops: CapcutOp[] = [];

  ops.push({ tool: "capcut_add_audio", args: { draft, file: path.join(i.episodeDir, PE_VOICEOVER_FOLDER, "voiceover.mp3"), atSec: 0 } });

  for (const shot of i.plan.shots) {
    const row = i.rows.find((r) => r.n === shot.index);
    if (!row) continue;
    const at = row.startSec;
    const dur = round(Math.max(0.2, row.endSec - row.startSec));
    const clip = i.clips?.shots[shot.index];
    const start = shot.images.find((s) => s.endsWith("-start")) ?? shot.images[0];
    const end = shot.images.find((s) => s.endsWith("-end")) ?? shot.images[1] ?? shot.images[0];
    const hardCut = () => {
      const half = round(dur / 2);
      ops.push({ tool: "capcut_add_image", args: { draft, file: img(start), atSec: at, durSec: half } });
      // 10% zoom bounce on the cut
      ops.push({ tool: "capcut_add_image", args: { draft, file: img(end), atSec: round(at + half), durSec: round(dur - half), scale: 1.1 } });
    };

    if (shot.kind === "vidu" && clip?.status === "ok" && clip.clipPath) {
      const clipDur = i.clipDurations?.[shot.index];
      ops.push({ tool: "capcut_add_video", args: { draft, file: path.join(dirs.clips, peClipFileName(shot.index)), atSec: at, durSec: clipDur ? round(Math.min(dur, clipDur)) : dur } });
    } else if (shot.kind === "reverse" && i.reversedClips?.[shot.index]) {
      const clipDur = i.clipDurations?.[shot.index];
      ops.push({ tool: "capcut_add_video", args: { draft, file: i.reversedClips[shot.index], atSec: at, durSec: clipDur ? round(Math.min(dur, clipDur)) : dur } });
    } else if (shot.kind === "still") {
      ops.push({ tool: "capcut_add_image", args: { draft, file: img(shot.images[0]), atSec: at, durSec: dur } });
    } else {
      hardCut();
    }

    if (shot.onScreenCaption) {
      ops.push({ tool: "capcut_add_text", args: { draft, text: shot.onScreenCaption, atSec: at, durSec: dur, fontSize: CAPTION_SIZE, color: WHITE, posY: SCREEN_CAPTION_Y, trackIndex: i.onScreenTrack } });
    }
  }

  // word captions, orange on the keywords
  for (const cue of i.captions) {
    const orange = keywordSet(i.rows, cue.startSec).has(norm(cue.text));
    ops.push({ tool: "capcut_add_text", args: { draft, text: cue.text, atSec: round(cue.startSec), durSec: round(Math.max(0.1, cue.endSec - cue.startSec)), fontSize: CAPTION_SIZE, color: orange ? ORANGE : WHITE, posY: CAPTION_Y } });
  }

  const endAt = i.rows[i.rows.length - 1]?.endSec ?? 0;
  ops.push({ tool: "capcut_add_text", args: { draft, text: PE_END_CARD_TEXT, atSec: round(endAt), durSec: END_CARD_SEC, fontSize: 22, color: WHITE, posY: 0, trackIndex: i.onScreenTrack } });
  return ops;
}

/* ---------------- MCP execution ---------------- */

export interface CapcutAutoEditDeps {
  serverPath: string;
  templateDraft: string;
  draftsDir?: string;
}

export interface CapcutAutoEditResult {
  status: "done" | "failed";
  draft?: string;
  ops?: number;
  message: string;
}

const draftSafe = (s: string) => s.replace(/[^\w .-]+/g, "").trim();

function textOf(res: unknown): string {
  const content = (res as { content?: { type: string; text?: string }[] }).content ?? [];
  return content.map((c) => c.text ?? "").join("\n");
}

async function call(client: Client, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await client.callTool({ name: tool, arguments: args });
  const text = textOf(res);
  if ((res as { isError?: boolean }).isError) throw new Error(`${tool}: ${text}`);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { text };
  }
}

export async function runCapcutAutoEdit(
  input: Omit<CapcutOpsInput, "draft" | "onScreenTrack" | "clipDurations" | "reversedClips"> & { srt: string },
  deps: CapcutAutoEditDeps,
): Promise<CapcutAutoEditResult> {
  const transport = new StdioClientTransport({
    command: "node",
    args: [deps.serverPath],
    env: {
      ...getDefaultEnvironment(),
      CAPCUT_TEMPLATE_DRAFT: deps.templateDraft,
      ...(deps.draftsDir ? { CAPCUT_DRAFTS_DIR: deps.draftsDir } : {}),
    },
    stderr: "ignore",
  });
  const client = new Client({ name: "pixel-art-office", version: "1.0.0" });
  try {
    await client.connect(transport);

    // free draft name
    const listed = (await call(client, "capcut_list_drafts", {})) as { drafts?: { name: string }[] };
    const taken = new Set((listed.drafts ?? []).map((d) => d.name));
    const base = draftSafe(`PE Episode ${input.plan.episodeNumber} - ${input.plan.machine}`);
    let draft = base;
    for (let n = 2; taken.has(draft); n++) draft = `${base} v${n}`;
    await call(client, "capcut_clone_draft", { base: deps.templateDraft, newName: draft, empty: true });

    // media prep: durations of the generated clips + reversed copies for "reverse" shots
    const clipDurations: Record<number, number> = {};
    const reversedClips: Record<number, string> = {};
    const dirs = peMirrorDirs(input.outputRoot, input.plan.episodeNumber, input.plan.machine);
    const tmpDir = path.join(input.episodeDir, ".capcut");
    await mkdir(tmpDir, { recursive: true });
    for (const shot of input.plan.shots) {
      const clip = input.clips?.shots[shot.index];
      try {
        if (shot.kind === "vidu" && clip?.status === "ok" && clip.clipPath) {
          clipDurations[shot.index] = (await runFfprobe(path.join(dirs.clips, peClipFileName(shot.index)))).durationSec;
        } else if (shot.kind === "reverse") {
          const srcShot = Number(/^shot-(\d{2})/.exec(shot.images[0])?.[1] ?? 0);
          const src = input.clips?.shots[srcShot];
          if (src?.status === "ok" && src.clipPath) {
            const out = path.join(tmpDir, `reverse-${String(shot.index).padStart(2, "0")}.mp4`);
            await runFfmpeg(["-y", "-i", src.clipPath, "-vf", "reverse", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", out]);
            reversedClips[shot.index] = out;
            clipDurations[shot.index] = (await runFfprobe(out)).durationSec;
          }
        }
      } catch {
        // falls back to the hard-cut / still version of the shot
      }
    }

    const track = (await call(client, "capcut_add_track", { draft, type: "text", name: "on-screen" })) as { trackIndex?: number };
    const ops = buildCapcutOps({
      ...input,
      captions: parseSrt(input.srt),
      draft,
      onScreenTrack: track.trackIndex ?? 0,
      clipDurations,
      reversedClips,
    });
    for (const op of ops) await call(client, op.tool, op.args);

    const v = (await call(client, "capcut_validate", { draft })) as { ok?: boolean; issues?: string[] };
    if (v.ok === false) throw new Error(`draft failed validation: ${(v.issues ?? []).join("; ")}`);
    await call(client, "capcut_save", { draft });
    return { status: "done", draft, ops: ops.length, message: `CapCut draft "${draft}" built with ${ops.length} edits. Open it in CapCut, review, and export.` };
  } catch (e) {
    return { status: "failed", message: `CapCut auto-edit skipped: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    await client.close().catch(() => {});
  }
}

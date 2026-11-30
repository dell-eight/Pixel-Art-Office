/**
 * Pocket Engineer edit + export check (Phase 8), run after the voice:
 *   EDITING (Eve builds the CapCut edit kit) -> AWAITING_EDIT (waits for the CapCut export)
 *   -> automated export QC -> FINAL_REVIEW (Gate 3, human) -> approved
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { sha256 } from "@/server/pipeline/llm";
import { PE_VOICEOVER_FOLDER } from "@/shared/pocketEngineer";
import type { PeEpisodePlan } from "@/shared/schemas";
import { runCapcutAutoEdit } from "./capcutDraft";
import { loadClipsManifest, type PeClipsManifest } from "./clips";
import { buildEditKit, buildEditSheetRows, findPeExport, type EditKitResult } from "./editKit";
import { fileKeyOf, runPeExportQc, type PeExportQc } from "./exportQc";
import type { PeEpisodeContext, PeEpisodeOutcome } from "./runEpisode";
import { loadStillsManifest } from "./stills";
import { loadPeVoice, type PeVoiceResult } from "./voice";

export const AWAITING_EDIT_MESSAGE = "Edit kit ready — drop your CapCut export here.";

export interface PeEditContext extends PeEpisodeContext {
  /** PE_OUTPUT_ROOT */
  outputRoot: string;
  /** render animatic.mp4 (default true) */
  animatic?: boolean;
  /** run the vision part of the export QC (default true) */
  exportVisionQc?: boolean;
  targetLufs?: number;
  floorLufs?: number;
}

export const exportQcPath = (jobDir: string) => path.join(jobDir, "export-qc.json");

export async function loadExportQc(jobDir: string): Promise<PeExportQc | null> {
  try {
    return JSON.parse(await readFile(exportQcPath(jobDir), "utf8")) as PeExportQc;
  } catch {
    return null;
  }
}

/** Runs (or re-uses, while the file is unchanged) the export QC and stores it as export-qc.json. */
export async function checkPeExport(
  ctx: Pick<PeEditContext, "jobDir" | "rec" | "text" | "loadSkill" | "exportVisionQc" | "targetLufs" | "floorLufs">,
  file: string,
  force = false,
): Promise<PeExportQc> {
  const existing = await loadExportQc(ctx.jobDir);
  if (!force && existing && existing.file === file && existing.fileKey === (await fileKeyOf(file))) return existing;
  const skill = await ctx.loadSkill("editor");
  const qc = await runPeExportQc(file, {
    text: ctx.exportVisionQc === false ? undefined : ctx.text,
    visionSystem: skill.prompt,
    rec: ctx.rec,
    targetLufs: ctx.targetLufs,
    floorLufs: ctx.floorLufs,
  });
  await mkdir(ctx.jobDir, { recursive: true });
  await writeFile(exportQcPath(ctx.jobDir), JSON.stringify(qc, null, 2));
  return qc;
}

const capcutMarkerPath = (episodeDir: string) => path.join(episodeDir, "capcut-draft.json");

/** Builds the CapCut draft once per edit kit. Never throws: on failure the manual edit kit is the fallback. */
async function autoEditInCapcut(
  ctx: PeEditContext,
  plan: PeEpisodePlan,
  episodeDir: string,
  d: { voice: PeVoiceResult; clips: PeClipsManifest; forceRebuild: boolean },
): Promise<void> {
  const { rec } = ctx;
  let cfg: { on: boolean; server: string; template: string; drafts?: string };
  try {
    const e = env();
    cfg = { on: e.CAPCUT_AUTOEDIT.toLowerCase() !== "false", server: e.CAPCUT_MCP_SERVER, template: e.CAPCUT_TEMPLATE_DRAFT, drafts: e.CAPCUT_DRAFTS_DIR };
  } catch {
    return;
  }
  if (!cfg.on || !existsSync(cfg.server)) return;
  if (!d.forceRebuild && existsSync(capcutMarkerPath(episodeDir))) return;
  try {
    const rows = buildEditSheetRows(plan, d.voice.shotTimings, d.clips);
    const srt = await readFile(path.join(episodeDir, PE_VOICEOVER_FOLDER, "captions.srt"), "utf8");
    const r = await runCapcutAutoEdit(
      { plan, rows, episodeDir, outputRoot: ctx.outputRoot, clips: d.clips, captions: [], srt },
      { serverPath: cfg.server, templateDraft: cfg.template, draftsDir: cfg.drafts },
    );
    await rec.log(r.status === "done" ? "info" : "warn", "editor", `[CAPCUT] ${r.message}`);
    if (r.status === "done") await writeFile(capcutMarkerPath(episodeDir), JSON.stringify({ draft: r.draft, ops: r.ops, at: new Date().toISOString() }, null, 2));
  } catch (e) {
    await rec.log("warn", "editor", `[CAPCUT] CapCut auto-edit skipped: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export async function runPeEpisodeEdit(ctx: PeEditContext, plan: PeEpisodePlan): Promise<PeEpisodeOutcome> {
  const { rec, jobDir } = ctx;
  const voice = await loadPeVoice(jobDir);
  if (!voice) throw new Error("The voiceover has not been generated yet");
  const stills = await loadStillsManifest(jobDir, plan);
  const clips = await loadClipsManifest(jobDir, plan);

  /* ---------------- EDITING (Eve): the edit kit ---------------- */
  const kit = await ctx.executeStage<Pick<EditKitResult, "episodeDir" | "files" | "animatic"> & { rows: number }>(
    "EDITING",
    "editor",
    {
      pe: true,
      plan: sha256(plan.shots.map((s) => [s.index, s.narration, s.imagesUsed, s.kind, s.capcutEdits, s.sfx])),
      voice: sha256([voice.durationSec, voice.shotTimings]),
      clips: sha256(Object.values(clips.shots).map((c) => [c.shot, c.status, c.editNote ?? ""])),
      stills: sha256(Object.values(stills.entries).map((e) => [e.stem, e.updatedAt])),
      animatic: ctx.animatic !== false,
    },
    async () => {
      const r = await buildEditKit(plan, { jobDir, outputRoot: ctx.outputRoot, stills, clips, voice, animatic: ctx.animatic });
      return { episodeDir: r.episodeDir, files: r.files, animatic: r.animatic, rows: r.rows.length };
    },
  );
  if (!kit.cached) {
    for (const f of kit.value.files) {
      const mime = f.endsWith(".mp4") ? "video/mp4" : f.endsWith(".csv") ? "text/csv" : "text/markdown";
      await rec.artifact(f.endsWith("animatic.mp4") ? "pe-animatic" : "pe-edit-kit", f, mime, { name: path.basename(f) });
    }
    await rec.log("info", "editor", `[PE EDIT KIT] ${kit.value.files.length} files in ${kit.value.episodeDir}; animatic ${kit.value.animatic}`);
    await ctx.handoff("voiceActor", "editor", "Voiceover ready → Edit kit");
  }

  /* ---------------- CapCut auto-edit (capcut-mcp) ---------------- */
  await autoEditInCapcut(ctx, plan, kit.value.episodeDir, { voice, clips, forceRebuild: !kit.cached });

  /* ---------------- AWAITING_EDIT ---------------- */
  const exportFile = await findPeExport(kit.value.episodeDir);
  if (!exportFile) {
    await rec.setState("AWAITING_EDIT");
    await rec.log("info", "editor", AWAITING_EDIT_MESSAGE);
    return { proceed: false, result: { state: "AWAITING_EDIT" } };
  }

  /* ---------------- export QC + Gate 3 ---------------- */
  const qc = await checkPeExport(ctx, exportFile);
  const fails = qc.checks.filter((c) => c.status === "fail");
  const warns = qc.checks.filter((c) => c.status === "warn");
  await rec.log(
    fails.length ? "warn" : "info",
    "editor",
    `[PE EXPORT QC] ${path.basename(exportFile)}: ${fails.length} failed, ${warns.length} warning(s)${fails.length ? ` (${fails.map((f) => f.id).join(", ")})` : ""}`,
  );

  let decision = rec.getGateDecision ? await rec.getGateDecision("FINAL_REVIEW") : null;
  if (!decision && ctx.autoApprove) decision = { decision: "approved", comment: "Auto-approved export" };
  if (decision?.decision === "rejected") {
    const reason = `Export rejected at gate: ${decision.comment ?? "No feedback given"}`;
    await rec.log("warn", "editor", reason);
    await rec.setState("REJECTED", reason);
    return { proceed: false, result: { state: "REJECTED", error: reason } };
  }
  if (!decision || decision.decision === "waiting" || decision.decision === "request_changes") {
    await rec.setState("FINAL_REVIEW");
    await rec.gateWaiting?.("FINAL_REVIEW", fails.length ? `Export has ${fails.length} failed check(s)` : "Waiting for human approval of the export");
    return { proceed: false, result: { state: "FINAL_REVIEW", waitingGate: "FINAL_REVIEW" } };
  }
  await rec.log("info", null, `Gate FINAL_REVIEW passed: ${decision.comment ?? "Approved"}`);
  return { proceed: true, plan };
}

/** Resolves the PE edit settings from pipeline options + env. */
export function peEditSettings(options: { peOutputRoot?: string; peAnimatic?: boolean; peExportVisionQc?: boolean }): Pick<PeEditContext, "outputRoot" | "animatic" | "exportVisionQc" | "targetLufs" | "floorLufs"> {
  let outputRoot = "C:\\PocketEngineer_Outputs";
  let target = -14;
  let floor = -16;
  try {
    const e = env();
    outputRoot = e.PE_OUTPUT_ROOT;
    target = e.PE_LOUDNESS_TARGET_LUFS;
    floor = e.PE_LOUDNESS_FLOOR_LUFS;
  } catch {
    // defaults above
  }
  return { outputRoot: options.peOutputRoot ?? outputRoot, animatic: options.peAnimatic, exportVisionQc: options.peExportVisionQc, targetLufs: target, floorLufs: floor };
}

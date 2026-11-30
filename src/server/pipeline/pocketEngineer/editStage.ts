/**
 * Pocket Engineer edit + export check (Phase 8), run after the voice:
 *   EDITING (Eve builds the CapCut edit kit) -> AWAITING_EDIT (waits for the CapCut export)
 *   -> automated export QC -> FINAL_REVIEW (Gate 3, human) -> approved
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";
import { sha256 } from "@/server/pipeline/llm";
import type { PeEpisodePlan } from "@/shared/schemas";
import { loadClipsManifest } from "./clips";
import { buildEditKit, findPeExport, type EditKitResult } from "./editKit";
import { fileKeyOf, runPeExportQc, type PeExportQc } from "./exportQc";
import type { PeEpisodeContext, PeEpisodeOutcome } from "./runEpisode";
import { loadStillsManifest } from "./stills";
import { loadPeVoice } from "./voice";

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

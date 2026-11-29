/**
 * Phase-0 linear mock pipeline. Runs every role once, in order, using whatever
 * providers the registry returns (mocks when MOCK_MODE=true) and assembles a
 * real 1080x1920 30fps MP4 with ffmpeg.
 *
 * Phase 1 replaces this with the full state machine (gates, parallel
 * branches, idempotent stage cache, retries, reroll caps).
 */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ffPath, runFfmpeg } from "@/server/ffmpeg";
import { providers } from "@/server/providers/registry";
import { waitForVideo, type WordTimestamp } from "@/server/providers/types";
import type { Role } from "@/shared/roster";
import {
  ArtPlanSchema,
  buildDefaultShotPlan,
  ProducerPlanSchema,
  REEL,
  ScriptSchema,
  SocialSchema,
  type Brief,
} from "@/shared/schemas";
import { generateValidated, sha256 } from "./llm";
import { assembleVoiceAndCaptions, type VoiceTakeInput } from "./audioAssembly";
import { assembleVideoReel } from "./videoAssembly";
import { runAutomatedQcCheck } from "./qcEngine";
import { buildExportBundle } from "./exportBundle";
import type { Recorder } from "./recorder";
import { logStyleReferenceStatus } from "./styleRef";

export interface MockRunResult {
  reelPath: string;
  thumbnailPath: string;
  durationSec: number;
  keyframes: string[];
  clips: string[];
}

/** Phase-0 placeholder prompts; replaced by versioned skills from the DB in phase 1. */
const SYSTEM = (role: Role) => `You are the ${role} of a faceless explainer-reel studio. Reply with JSON only.`;

export async function runMockPipeline(brief: Brief, jobDir: string, rec: Recorder): Promise<MockRunResult> {
  await mkdir(jobDir, { recursive: true });
  const dirs = {
    kf: path.join(jobDir, "keyframes"),
    clips: path.join(jobDir, "clips"),
    voice: path.join(jobDir, "voice"),
    audio: path.join(jobDir, "audio"),
    video: path.join(jobDir, "video"),
    out: path.join(jobDir, "out"),
  };
  await Promise.all(Object.values(dirs).map((d) => mkdir(d, { recursive: true })));

  async function stage<T>(name: string, employee: Role, input: unknown, fn: () => Promise<T>): Promise<T> {
    const runId = await rec.stageStart(name, employee, sha256({ name, input }));
    try {
      const out = await fn();
      await rec.stageEnd(runId, "done", out);
      return out;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await rec.stageEnd(runId, "error", undefined, msg);
      await rec.setState("ERROR", `${name}: ${msg}`);
      throw e;
    }
  }

  const text = providers.text();

  // 1. Producer
  await rec.setState("BRIEFED");
  const plan = await stage("BRIEFED", "producer", brief, async () =>
    (await generateValidated(text, { role: "producer", system: SYSTEM("producer"), user: JSON.stringify(brief) }, ProducerPlanSchema)).value,
  );

  // 2. Scriptwriter
  await rec.setState("SCRIPTING");
  const script = await stage("SCRIPTING", "scriptwriter", plan, async () =>
    (await generateValidated(text, { role: "scriptwriter", system: SYSTEM("scriptwriter"), user: JSON.stringify(plan) }, ScriptSchema)).value,
  );
  await writeFile(path.join(jobDir, "script.json"), JSON.stringify(script, null, 2));
  await rec.log("info", null, "SCRIPT_REVIEW gate auto-approved (phase 0 has no human gates yet)");

  // 3. Art director -> keyframe plan (N beats -> N edits -> N+1 keyframes)
  await logStyleReferenceStatus(rec);
  await rec.setState("ART_PLANNING");
  const art = await stage("ART_PLANNING", "artDirector", script, async () => {
    const v = (await generateValidated(text, { role: "artDirector", system: SYSTEM("artDirector"), user: JSON.stringify(script) }, ArtPlanSchema)).value;
    if (v.edits.length !== script.beats.length) {
      throw new Error(`art plan has ${v.edits.length} edits for ${script.beats.length} beats`);
    }
    return v;
  });

  // 4. Illustrator: K0 text-to-image, Kn = edit(K(n-1)) adding exactly one object
  await rec.setState("ILLUSTRATING");
  const image = providers.image();
  const keyframes = await stage("ILLUSTRATING", "illustrator", art, async () => {
    const size = { width: REEL.width, height: REEL.height };
    const k0 = path.join(dirs.kf, "k00.png");
    const first = await image.textToImage({
      prompt: `${art.style}. ${art.k0Prompt}`,
      size,
      outPath: k0,
      styleReferencePath: "assets/style/flat-cutaway-ref.png",
      negativePrompt: art.styleBible.negativePrompt,
    });
    await rec.artifact("keyframe", k0, "image/png", { index: 0 });
    const out = [first.path];
    for (const [i, edit] of art.edits.entries()) {
      const kp = path.join(dirs.kf, `k${String(i + 1).padStart(2, "0")}.png`);
      const r = await image.editImage({
        inputPath: out[i],
        instruction: edit.instruction,
        outPath: kp,
        styleReferencePath: "assets/style/flat-cutaway-ref.png",
        negativePrompt: art.styleBible.negativePrompt,
      });
      if (r.size.width !== size.width || r.size.height !== size.height) {
        throw new Error(`keyframe ${i + 1} is ${r.size.width}x${r.size.height}, expected ${size.width}x${size.height}`);
      }
      await rec.artifact("keyframe", kp, "image/png", { index: i + 1, addObject: edit.addObject });
      out.push(r.path);
    }
    return out;
  });
  await rec.log("info", null, "KEYFRAME_REVIEW gate auto-approved (phase 0 has no human gates yet)");

  // 5. Voice actor: one take per beat (keeps beat timing simple)
  await rec.setState("VOICING");
  const tts = providers.tts();
  const voice = await stage("VOICING", "voiceActor", script.beats.map((b) => b.narration), async () => {
    const takes: VoiceTakeInput[] = [];
    for (const b of script.beats) {
      const p = path.join(dirs.voice, `beat${b.index}.wav`);
      const r = await tts.synthesize({ text: b.narration, outPath: p });
      if (r.durationSec > b.seconds) {
        await rec.log("warn", "voiceActor", `beat ${b.index} voice ${r.durationSec}s exceeds beat ${b.seconds}s; will be trimmed`);
      }
      await rec.artifact("voice", p, "audio/wav", { beat: b.index, durationSec: r.durationSec, words: r.words });
      takes.push({ beat: b.index, path: r.path, durationSec: r.durationSec, words: r.words });
    }
    const assembly = await assembleVoiceAndCaptions({
      jobAudioDir: dirs.audio,
      takes,
    });
    await rec.artifact("voiceover", assembly.voiceoverMp3Path, "audio/mp3", {
      durationSec: assembly.totalDurationSec,
    });
    await rec.artifact("captions_srt", assembly.srtPath, "text/plain", {
      chunks: assembly.chunks.length,
    });
    await rec.artifact("captions_ass", assembly.assPath, "text/plain", {
      chunks: assembly.chunks.length,
    });
    return takes;
  });

  // 6. Animator: ShotPlan built from voice durations, clip n uses first = kf[n], last = kf[n+1]
  await rec.setState("ANIMATING");
  const shotPlan = buildDefaultShotPlan({
    script,
    voiceManifestTakes: voice.map((v, i) => ({ beat: v.beat ?? i, durationSec: v.durationSec })),
    artPlan: art,
  });
  await writeFile(path.join(jobDir, "shotPlan.json"), JSON.stringify(shotPlan, null, 2));
  await rec.artifact("shot_plan", path.join(jobDir, "shotPlan.json"), "application/json", {
    shots: shotPlan.shots.length,
    totalDurationSec: shotPlan.totalDurationSec,
  });

  const video = providers.video();
  const clips = await stage("ANIMATING", "animator", keyframes, async () => {
    const out: string[] = [];
    for (const shot of shotPlan.shots) {
      const cp = path.join(dirs.clips, `shot${shot.index}.mp4`);
      const id = await video.submit({
        prompt: shot.motionPrompt,
        firstFramePath: keyframes[shot.firstKeyframeIndex],
        lastFramePath: keyframes[shot.lastKeyframeIndex],
        seconds: shot.durationSec,
        cameraMove: shot.cameraMove,
        outPath: cp,
      });
      const done = await waitForVideo(video, id, { intervalMs: 50 });
      await rec.artifact("clip", done.path, "video/mp4", {
        beat: shot.beatIndex,
        index: shot.index,
        seconds: shot.durationSec,
      });
      out.push(done.path);
    }
    return out;
  });

  // 7. Editor: assemble clips, mix in voiceover, burn captions.ass & AI disclosure badge
  await rec.setState("EDITING");
  const editResult = await stage("EDITING", "editor", { clips, voice: voice.map((v) => v.path) }, async () => {
    const assembly = await assembleVideoReel({
      jobVideoDir: dirs.video,
      shots: shotPlan.shots,
      clipPaths: clips,
      voiceoverPath: path.join(dirs.audio, "voiceover.mp3"),
      captionsAssPath: path.join(dirs.audio, "captions.ass"),
      totalDurationSec: shotPlan.totalDurationSec,
      aiDisclosure: options?.burnAiBadge ?? false,
    });

    const draftOut = path.join(dirs.out, "draft.mp4");
    const finalOut = path.join(dirs.out, "final.mp4");
    const posterOut = path.join(dirs.out, "poster.jpg");
    await copyFile(assembly.draftMp4Path, draftOut);
    await copyFile(assembly.finalMp4Path, finalOut);
    await copyFile(assembly.posterJpgPath, posterOut);

    await rec.artifact("draft_video", assembly.draftMp4Path, "video/mp4", {
      durationSec: assembly.totalDurationSec,
    });
    await rec.artifact("final_video", assembly.finalMp4Path, "video/mp4", {
      durationSec: assembly.totalDurationSec,
    });
    await rec.artifact("poster", assembly.posterJpgPath, "image/jpeg");

    // Legacy artifacts
    await rec.artifact("reel", assembly.finalMp4Path, "video/mp4", {
      durationSec: assembly.totalDurationSec,
      width: REEL.width,
      height: REEL.height,
      fps: REEL.fps,
    });
    await rec.artifact("thumbnail", assembly.posterJpgPath, "image/jpeg");

    return {
      reelPath: assembly.finalMp4Path,
      thumbnailPath: assembly.posterJpgPath,
      durationSec: assembly.totalDurationSec,
    };
  });
  const { reelPath, thumbnailPath, durationSec } = editResult;

  // Run automated QC checklist
  const qcReportPath = path.join(dirs.out, "qc-report.json");
  const qc = await runAutomatedQcCheck({
    jobId: path.basename(jobDir),
    filePath: reelPath,
    captionsAssPath: path.join(dirs.audio, "captions.ass"),
    aiDisclosureExpected: options?.burnAiBadge ?? false,
  });
  await writeFile(qcReportPath, JSON.stringify(qc, null, 2), "utf-8");
  await copyFile(qcReportPath, path.join(jobDir, "qc-report.json")).catch(() => {});
  const failedQc = qc.checks.filter((c) => !c.passed);
  await rec.artifact("qc_report", qcReportPath, "application/json", {
    passed: qc.passed,
    issues: failedQc.length,
    score: `${qc.checks.length - failedQc.length}/${qc.checks.length}`,
  });
  await rec.log("info", null, "FINAL_REVIEW gate auto-approved (phase 0/mock mode)");

  // 8. Social manager (disclosure is mandatory; never auto-posts)
  await rec.setState("SOCIAL");
  const social = await stage("SOCIAL", "socialManager", { script: script.title, platforms: brief.platforms }, async () =>
    (await generateValidated(text, { role: "socialManager", system: SYSTEM("socialManager"), user: JSON.stringify({ title: script.title, platforms: brief.platforms }) }, SocialSchema)).value,
  );
  await writeFile(path.join(dirs.out, "social.json"), JSON.stringify(social, null, 2));
  await writeFile(path.join(jobDir, "social.json"), JSON.stringify(social, null, 2));
  await rec.artifact("social", path.join(dirs.out, "social.json"), "application/json");

  // Build export bundle under <DATA_DIR>/jobs/<jobId>/export/
  const exportBundle = await buildExportBundle({
    jobId: path.basename(jobDir),
    jobDir,
    social,
  });
  await rec.artifact("export_zip", exportBundle.exportZipPath, "application/zip", {
    fileCount: exportBundle.fileCount,
  });
  await rec.artifact("cover", exportBundle.coverJpgPath, "image/jpeg");

  await rec.setState("READY_TO_POST");
  return { reelPath, thumbnailPath, durationSec, keyframes, clips };
}

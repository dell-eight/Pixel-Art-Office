import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFfmpeg } from "../src/server/ffmpeg";
import { buildEditSheetRows, buildEditKit, defaultSfx, findPeExport, fmtTime, renderCapcutChecklist, renderEditSheetCsv, renderEditSheetMd } from "../src/server/pipeline/pocketEngineer/editKit";
import { checkPeExport, loadExportQc } from "../src/server/pipeline/pocketEngineer/editStage";
import { evaluateChecks, fixLoudness, measureLoudness, probeExport, runPeExportQc, type PeExportProbe } from "../src/server/pipeline/pocketEngineer/exportQc";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { MockTextProvider } from "../src/server/providers/mock";
import { PE_MOCK_PLAN } from "../src/server/providers/mock/peFixtures";
import { splitShotTimings } from "../src/shared/peVoice";
import { PE_CTA_LINE, PE_END_CARD_TEXT } from "../src/shared/pocketEngineer";
import type { PeClipsManifest } from "../src/server/pipeline/pocketEngineer/clips";
import type { PeVoiceResult } from "../src/server/pipeline/pocketEngineer/voice";
import { mockWordTimestamps } from "../src/server/providers/mock";
import type { PeStillsManifest } from "../src/server/pipeline/pocketEngineer/stills";

interface FixtureSpec {
  width: number;
  height: number;
  fps: number;
  codec: "libx264" | "libx265";
  seconds: number;
  /** integrated loudness to land on (LUFS) */
  lufs: number;
  videoBitrate?: string;
}

/** Builds an export-like MP4 with a moving test pattern and noise audio set to an exact loudness. */
async function makeExport(file: string, spec: FixtureSpec) {
  const wav = `${file}.wav`;
  const raw = `${file}.raw.wav`;
  await runFfmpeg(["-y", "-f", "lavfi", "-i", `anoisesrc=color=pink:seed=7:amplitude=0.5:sample_rate=48000:duration=${spec.seconds}`, "-ac", "2", raw]);
  const measured = await measureLoudness(raw);
  await runFfmpeg(["-y", "-i", raw, "-af", `volume=${(spec.lufs - measured.integratedLufs).toFixed(2)}dB,alimiter=limit=0.95`, wav]);
  await runFfmpeg([
    "-y", "-f", "lavfi", "-i", `testsrc2=s=${spec.width}x${spec.height}:r=${spec.fps}:d=${spec.seconds}`, "-i", wav,
    "-c:v", spec.codec, "-preset", "ultrafast", "-pix_fmt", "yuv420p", ...(spec.videoBitrate ? ["-b:v", spec.videoBitrate, "-maxrate", spec.videoBitrate, "-bufsize", "24M"] : ["-crf", "30"]),
    ...(spec.codec === "libx265" ? ["-tag:v", "hvc1", "-x265-params", "log-level=error"] : []),
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-shortest", file,
  ]);
  await rm(wav, { force: true });
  await rm(raw, { force: true });
}

describe("evaluateChecks (no files)", () => {
  const good: PeExportProbe = { width: 1080, height: 1920, videoCodec: "h264", fieldOrder: "progressive", fps: 30, rFps: 30, durationSec: 52, videoBitrate: 15e6, audio: { codec: "aac", profile: "LC", sampleRate: 48000, channels: 2, bitrate: 192000 } };
  const loud = { integratedLufs: -14.8, truePeakDb: -2.5, lra: 5, threshold: -25, offset: 0 };
  const status = (p: PeExportProbe, l = loud) => Object.fromEntries(evaluateChecks(p, l).map((c) => [c.id, c.status]));

  it("passes a correct export", () => {
    expect(Object.values(status(good)).every((s) => s === "pass")).toBe(true);
  });

  it("fails 720x1280, 60 fps, quiet audio; warns on H.265", () => {
    const s = status({ ...good, width: 720, height: 1280, videoCodec: "hevc", fps: 60, rFps: 60 }, { ...loud, integratedLufs: -21.7, truePeakDb: -9.4 });
    expect(s.resolution).toBe("fail");
    expect(s.codec).toBe("warn");
    expect(s["frame-rate"]).toBe("fail");
    expect(s.loudness).toBe("fail");
    expect(s["true-peak"]).toBe("fail");
  });

  it("accepts 29.97 fps and the loudness window edges, rejects outside it", () => {
    expect(status({ ...good, fps: 29.97, rFps: 29.97 })["frame-rate"]).toBe("pass");
    expect(status(good, { ...loud, integratedLufs: -16.4 }).loudness).toBe("pass");
    expect(status(good, { ...loud, integratedLufs: -16.6 }).loudness).toBe("fail");
    expect(status(good, { ...loud, integratedLufs: -13.4 }).loudness).toBe("fail");
    expect(status(good, { ...loud, truePeakDb: -0.4 })["true-peak"]).toBe("fail");
    expect(status(good, { ...loud, truePeakDb: -4.6 })["true-peak"]).toBe("fail");
  });

  it("checks duration, audio format, interlacing, variable frame rate and bitrate", () => {
    expect(status({ ...good, durationSec: 30 }).duration).toBe("fail");
    expect(status({ ...good, durationSec: 75 }).duration).toBe("fail");
    expect(status({ ...good, audio: { ...good.audio!, sampleRate: 44100 } }).audio).toBe("fail");
    expect(status({ ...good, audio: { ...good.audio!, channels: 1 } }).audio).toBe("fail");
    expect(status({ ...good, audio: { ...good.audio!, bitrate: 96000 } }).audio).toBe("fail");
    expect(status({ ...good, audio: null }).audio).toBe("fail");
    expect(status({ ...good, fieldOrder: "tt" }).progressive).toBe("fail");
    expect(status({ ...good, rFps: 60 })["constant-fps"]).toBe("warn");
    expect(status({ ...good, videoBitrate: 6e6 }).bitrate).toBe("warn");
  });
});

describe("export QC on generated fixtures", () => {
  let dir: string;
  const goodFile = () => path.join(dir, "good.mp4");
  const badFile = () => path.join(dir, "episode1-profile.mp4");
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe8-"));
    // a correct export: 1080x1920, H.264, 30 fps, 47 s, -14.5 LUFS, high bitrate
    await makeExport(goodFile(), { width: 1080, height: 1920, fps: 30, codec: "libx264", seconds: 47, lufs: -14.5, videoBitrate: "12M" });
    // the Episode 1 failure profile: 720x1280, H.265, 60 fps, -21.7 LUFS
    await makeExport(badFile(), { width: 720, height: 1280, fps: 60, codec: "libx265", seconds: 47, lufs: -21.7 });
  }, 300_000);
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("probes a file", async () => {
    const p = await probeExport(goodFile());
    expect(p).toMatchObject({ width: 1080, height: 1920, videoCodec: "h264" });
    expect(p.fps).toBeCloseTo(30, 1);
    expect(p.audio).toMatchObject({ codec: "aac", sampleRate: 48000, channels: 2 });
  });

  it("a correct fixture passes (vision caption check included)", async () => {
    const qc = await runPeExportQc(goodFile(), { text: new MockTextProvider() });
    const failed = qc.checks.filter((c) => c.status === "fail");
    expect(failed, JSON.stringify(failed)).toEqual([]);
    expect(qc.passed).toBe(true);
    expect(qc.loudness?.integratedLufs).toBeGreaterThan(-16.5);
    expect(qc.loudness?.integratedLufs).toBeLessThan(-13.5);
    expect(qc.checks.find((c) => c.id === "caption-position")?.status).toBe("pass");
  }, 120_000);

  it("the Episode 1 failure profile (720x1280, H.265, 60 fps, -21.7 LUFS) trips four checks", async () => {
    const qc = await runPeExportQc(badFile(), { text: new MockTextProvider() });
    const by = Object.fromEntries(qc.checks.map((c) => [c.id, c.status]));
    expect(by.resolution).toBe("fail");
    expect(by["frame-rate"]).toBe("fail");
    expect(by.loudness).toBe("fail");
    expect(by.codec).toBe("warn"); // H.265 is allowed, but not the safe path
    expect(qc.passed).toBe(false);
    const flagged = qc.checks.filter((c) => c.status === "fail" || c.status === "warn");
    expect(flagged.length).toBeGreaterThanOrEqual(4);
    expect(qc.loudness?.integratedLufs).toBeLessThan(-20);
  }, 120_000);

  it("the loudness fix lands within -14 +/- 1 LUFS, keeps the video stream, and the re-check passes loudness", async () => {
    const fixed = path.join(dir, "export", "final-fixed.mp4");
    await fixLoudness(badFile(), fixed, -14);
    const m = await measureLoudness(fixed);
    expect(m.integratedLufs).toBeGreaterThanOrEqual(-15);
    expect(m.integratedLufs).toBeLessThanOrEqual(-13);
    const p = await probeExport(fixed);
    expect(p).toMatchObject({ width: 720, height: 1280 }); // video copied, not re-encoded
    expect(p.audio).toMatchObject({ codec: "aac", sampleRate: 48000, channels: 2 });
    const qc = await runPeExportQc(fixed);
    const by = Object.fromEntries(qc.checks.map((c) => [c.id, c.status]));
    expect(by.loudness).toBe("pass");
    expect(by["true-peak"]).toBe("pass");
    expect(by.resolution).toBe("fail"); // the fix only repairs audio
  }, 120_000);

  it("fails captions that sit too low, or are missing", async () => {
    const low = { name: "v", generate: async () => ({ text: JSON.stringify({ captionsPresent: true, lowestCaptionBottom: 0.97 }), meta: { provider: "v", model: "x", unit: "tokens", units: 1, latencyMs: 0 } }) };
    expect((await runPeExportQc(goodFile(), { text: low as never })).checks.find((c) => c.id === "caption-position")?.status).toBe("fail");
    const none = { name: "v", generate: async () => ({ text: JSON.stringify({ captionsPresent: false, lowestCaptionBottom: 0 }), meta: { provider: "v", model: "x", unit: "tokens", units: 1, latencyMs: 0 } }) };
    expect((await runPeExportQc(goodFile(), { text: none as never })).checks.find((c) => c.id === "caption-position")?.status).toBe("fail");
    expect((await runPeExportQc(goodFile())).checks.find((c) => c.id === "caption-position")?.status).toBe("skip");
  }, 120_000);

  it("caches the QC while the file is unchanged and keeps the newest export", async () => {
    const jobDir = path.join(dir, "job");
    const ctx = { jobDir, rec: new ConsoleRecorder(false), text: new MockTextProvider(), loadSkill: async () => ({ prompt: "s", provider: "g", model: "m", params: {}, checklist: [], version: 1 }) };
    const a = await checkPeExport(ctx, goodFile());
    const b = await checkPeExport(ctx, goodFile());
    expect(b.checkedAt).toBe(a.checkedAt);
    expect((await loadExportQc(jobDir))?.fileKey).toBe(a.fileKey);

    const ep = path.join(dir, "episode");
    await mkdir(path.join(ep, "Final Output"), { recursive: true });
    expect(await findPeExport(ep)).toBeNull();
    await writeFile(path.join(ep, "Final Output", "old.mp4"), "x");
    await writeFile(path.join(ep, "Final Output", "new.mp4"), "y");
    await utimes(path.join(ep, "Final Output", "old.mp4"), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    expect(path.basename((await findPeExport(ep)) as string)).toBe("new.mp4");
  }, 120_000);

  it("a mock pipeline waits at AWAITING_EDIT, then checks a dropped export and waits at Gate 3", async () => {
    const rec = new ConsoleRecorder(false);
    const jobDir = path.join(dir, "pipeline-job");
    const outRoot = path.join(dir, "PE_Outputs");
    const brief = { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok" as const], tone: "curious", mode: "pocket-engineer" as const, episodeNumber: 1 };
    const opts = { autoApproveGates: false, peOutputRoot: outRoot, peAnimatic: true };
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("SCRIPT_REVIEW", "approved");
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("KEYFRAME_REVIEW", "approved");
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("CLIP_REVIEW", "approved");
    const waiting = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(waiting.state).toBe("AWAITING_EDIT");

    const episode = path.join(outRoot, "Episode 1 — Electric Kettle");
    for (const f of ["edit-sheet.md", "edit-sheet.csv", "capcut-checklist.md", "animatic.mp4", path.join("voiceover", "voiceover.mp3"), path.join("voiceover", "captions.srt")]) {
      expect(existsSync(path.join(episode, f)), f).toBe(true);
    }
    expect(existsSync(path.join(episode, "images", "shot-01.png"))).toBe(true);
    expect(existsSync(path.join(episode, "animated clips", "shot-05.mp4"))).toBe(true);
    const animatic = await probeExport(path.join(episode, "animatic.mp4"));
    expect(animatic.durationSec).toBeGreaterThan(30);

    // drop the CapCut export and resume
    await copyFile(goodFile(), path.join(episode, "Final Output", "capcut-export.mp4"));
    const atGate = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(atGate.state).toBe("FINAL_REVIEW");
    expect(atGate.waitingGate).toBe("FINAL_REVIEW");
    const qc = JSON.parse(await readFile(path.join(jobDir, "export-qc.json"), "utf8"));
    expect(qc.file).toContain("capcut-export.mp4");
    expect(qc.passed).toBe(true);
  }, 600_000);
});

describe("edit kit", () => {
  const words = mockWordTimestamps(PE_MOCK_PLAN.shots.map((s) => s.narration).join(" "));
  const dur = words[words.length - 1].end + 0.3;
  const timings = splitShotTimings(words, PE_MOCK_PLAN.shots.map((s) => s.narration), PE_MOCK_PLAN.shots.map((s) => s.seconds), dur);
  const clips: PeClipsManifest = {
    machine: "Electric Kettle",
    episodeNumber: 1,
    rerolls: {},
    shots: {
      5: { shot: 5, status: "ok", clipPath: "x/shot-05.mp4", attempts: 1, prompts: [], reviews: [], credits: 18, resolution: "720p" },
      6: { shot: 6, status: "fallback-hardcut", attempts: 2, prompts: [], reviews: [], credits: 36, resolution: "720p", editNote: "hold shot-06-start, hard cut to shot-06-end with a 10% zoom bounce, click SFX on the cut" },
    },
  };

  it("lists every shot in order with times, images used, action, narration and SFX", () => {
    const rows = buildEditSheetRows(PE_MOCK_PLAN, timings, clips);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ n: 1, timeIn: "0:00.00", kind: "still" });
    expect(rows[0].action).toMatch(/^Still shot-01: /);
    expect(rows[4].action).toBe("Vidu clip shot-05.mp4 (animated clips folder)");
    expect(rows[5].action).toBe("hold shot-06-start, hard cut to shot-06-end with a 10% zoom bounce, click SFX on the cut");
    expect(rows[6].action).toBe("Hold shot-07a, hard cut to shot-07b with a 10% zoom bounce on the cut");
    expect(rows[4].imagesUsed).toBe("shot-05-start → shot-05-end");
    expect(rows[9].narration).toContain(PE_CTA_LINE);
    for (let i = 1; i < rows.length; i++) expect(rows[i].startSec).toBe(rows[i - 1].endSec);
    expect(rows.every((r) => r.sfx.length > 0)).toBe(true);
  });

  it("notes reversed shots and defaults SFX when Sam gave none", () => {
    const plan = structuredClone(PE_MOCK_PLAN);
    plan.shots[3] = { ...plan.shots[3], kind: "reverse", images: ["shot-02"], sfx: [] };
    expect(buildEditSheetRows(plan, timings, null)[3].action).toBe("reverse shot-02 clip in CapCut");
    expect(defaultSfx({ ...plan.shots[2], sfx: [] })).toBe("whoosh");
    expect(defaultSfx({ ...plan.shots[5], sfx: [], narration: "The water starts to bubble", orangePart: "element" })).toBe("bubbling");
    expect(defaultSfx({ ...plan.shots[8], sfx: [], narration: "It snaps open", orangePart: "disc" })).toBe("sharp click");
    expect(defaultSfx({ ...plan.shots[0], sfx: ["whoosh", "tick"] })).toBe("whoosh, tick");
    expect(fmtTime(75.5)).toBe("1:15.50");
  });

  it("renders the sheet (md + csv) and the playbook checklist", () => {
    const rows = buildEditSheetRows(PE_MOCK_PLAN, timings, clips);
    const voice = { durationSec: dur, voiceId: "v" } as PeVoiceResult;
    const md = renderEditSheetMd(PE_MOCK_PLAN, rows, voice);
    expect(md).toContain("| Images used |");
    expect(md).toContain("voiceover.mp3");
    expect(md).toContain(`2 s end card: "${PE_END_CARD_TEXT}"`);
    const csv = renderEditSheetCsv(rows, rows[9].endSec);
    expect(csv.trim().split("\n")).toHaveLength(1 + 1 + 10 + 1); // header + voiceover + shots + end card
    expect(csv).toContain('"Images used"');

    const list = renderCapcutChecklist(PE_MOCK_PLAN);
    for (const needle of ["one word at a time", "bold white with a black outline", "film grain", "2 s end card", "sound off", "export resolution 1080p", "30 fps", "H.264", "Higher", "Loudness normalisation"]) {
      expect(list, needle).toContain(needle);
    }
    expect(list).toMatch(/- \[ \]/);
  });

  it("builds the kit folders without the animatic when asked", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe8k-"));
    try {
      const png = path.join(dir, "s.png");
      await runFfmpeg(["-y", "-f", "lavfi", "-i", "color=c=0x475569:s=108x192", "-frames:v", "1", png]);
      const wav = path.join(dir, "voiceover.mp3");
      await runFfmpeg(["-y", "-f", "lavfi", "-i", "sine=frequency=200:duration=2", wav]);
      await writeFile(path.join(dir, "captions.srt"), "1\n00:00:00,000 --> 00:00:00,500\nHi\n");
      const stills: PeStillsManifest = {
        machine: "Electric Kettle", episodeNumber: 1, rerolls: {},
        entries: Object.fromEntries(PE_MOCK_PLAN.shots.flatMap((s) => s.images).map((stem) => [stem, { stem, path: png, source: "generated" as const, width: 108, height: 192, updatedAt: "t" }])),
      };
      const voice = { voicePath: wav, durationSec: dur, voiceId: "v", shotTimings: timings } as unknown as PeVoiceResult;
      await writeFile(path.join(dir, "episode-plan.md"), "# plan");
      const r = await buildEditKit(PE_MOCK_PLAN, { jobDir: dir, outputRoot: path.join(dir, "out"), stills, clips: null, voice, animatic: false });
      expect(r.animatic).toBe("skipped");
      expect(existsSync(path.join(r.episodeDir, "edit-sheet.md"))).toBe(true);
      expect(existsSync(path.join(r.episodeDir, "Final Output"))).toBe(true);
      expect(existsSync(path.join(r.episodeDir, "animatic.mp4"))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

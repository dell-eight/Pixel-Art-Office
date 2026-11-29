import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runStateMachinePipeline } from "@/server/pipeline/stateMachine";
import { ConsoleRecorder } from "@/server/pipeline/recorder";
import type { Brief } from "@/shared/schemas";

const BUILD_UP_BRIEF: Brief = {
  topic: "How a Storm Drain Works",
  targetSeconds: 72,
  audience: "general",
  tone: "curious, friendly",
  platforms: ["tiktok", "instagram", "youtube", "facebook"],
  mode: "build-up",
};

describe("Build-Up Explainer Mode End-to-End", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "buildup-e2e-test-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  it("executes Build-Up Explainer mode end-to-end in MOCK_MODE with locked scene and sfx", async () => {
    const jobDir = path.join(tmpDir, "job-buildup-1");
    const rec = new ConsoleRecorder();

    const result = await runStateMachinePipeline(
      BUILD_UP_BRIEF,
      jobDir,
      rec,
      {
        autoApproveGates: true,
        fastMockVideo: false,
        enableCache: false,
      },
    );

    expect(result.state).toBe("DONE");

    // 1. Script validation: 9-13 beats and 60-89s duration
    const scriptRaw = await readFile(path.join(jobDir, "script.json"), "utf-8");
    const script = JSON.parse(scriptRaw);
    expect(script.beats.length).toBeGreaterThanOrEqual(9);
    expect(script.beats.length).toBeLessThanOrEqual(13);
    const totalScriptSec = script.beats.reduce((s: number, b: any) => s + b.seconds, 0);
    expect(totalScriptSec).toBeGreaterThanOrEqual(60);
    expect(totalScriptSec).toBeLessThanOrEqual(89);

    // 2. Single base image across all beats (zero scene morphs)
    const k00 = await readFile(path.join(jobDir, "keyframes", "k00.png"));
    const k00Hash = crypto.createHash("sha256").update(k00).digest("hex");

    for (let i = 1; i <= script.beats.length; i++) {
      const kiPath = path.join(jobDir, "keyframes", `k${String(i).padStart(2, "0")}.png`);
      const ki = await readFile(kiPath);
      const kiHash = crypto.createHash("sha256").update(ki).digest("hex");
      // Every subsequent keyframe MUST be the exact locked base cutaway plate
      expect(kiHash).toBe(k00Hash);
    }

    // 3. Captions: Lower-third subterranean dirt area (Alignment 2, MarginV 360), Impact 86pt, Outline 9, Bold white, NO highlight box
    const assContent = await readFile(path.join(jobDir, "audio", "captions.ass"), "utf-8");
    expect(assContent).toContain("BuildUpCenter");
    expect(assContent).toContain(",Impact,86,&H00FFFFFF,");
    expect(assContent).toMatch(/Style: BuildUpCenter,.*,9,0,2,.*,360,/);
    // Must NOT contain colored highlight tags
    expect(assContent).not.toContain("{\\c&H");

    // 4. SFX Track: Non-silent / non-empty sfx track generated and mixed
    const sfxPath = path.join(jobDir, "video", "sfx_track.wav");
    const sfxStat = await stat(sfxPath);
    expect(sfxStat.size).toBeGreaterThan(1000);

    // 5. Final deliverables
    const finalMp4 = path.join(jobDir, "video", "final.mp4");
    const finalStat = await stat(finalMp4);
    expect(finalStat.size).toBeGreaterThan(10000);

    // 6. Export bundle includes all 4 platforms and export.zip
    const exportZip = path.join(jobDir, "export", "export.zip");
    const zipStat = await stat(exportZip);
    expect(zipStat.size).toBeGreaterThan(1000);

    for (const platform of ["tiktok", "instagram", "youtube", "facebook"]) {
      const platformTxt = path.join(jobDir, "export", `${platform}.txt`);
      const platformStat = await stat(platformTxt);
      expect(platformStat.size).toBeGreaterThan(0);
    }
  }, 120000);
});

import { describe, expect, it } from "vitest";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { WATER_TOWER_SYSTEM } from "@/server/providers/mock/waterTowerSystem";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import { generateContactSheet } from "@/server/pipeline/buildUpCompositor";
import { runAutomatedQcCheck } from "@/server/pipeline/qcEngine";
import type { SystemGraph } from "@/shared/schemas";

describe("Pip QA System Validation and Contact Sheet", () => {
  it("generates a multi-beat contact sheet (contact-sheet.jpg) tiled across all clips", async () => {
    const tmp = path.join(os.tmpdir(), `contact-sheet-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const clipPaths: string[] = [];
      // Generate 4 mini clips
      for (let i = 0; i < 4; i++) {
        const cp = path.join(tmp, `clip_${i}.mp4`);
        await runFfmpeg([
          "-f", "lavfi", "-i", `color=c=0x${(i * 30 + 40).toString(16)}88aa:s=360x640:d=1`,
          "-c:v", "libx264", "-preset", "ultrafast", "-y", cp,
        ]);
        clipPaths.push(cp);
      }

      const outSheet = path.join(tmp, "contact-sheet.jpg");
      await generateContactSheet({
        clipPaths,
        outPath: outSheet,
      });

      const st = await stat(outSheet);
      expect(st.size).toBeGreaterThan(1000);

      const probe = await runFfprobe(outSheet);
      expect(probe.width).toBeGreaterThanOrEqual(720); // 2x2 of 360x640
      expect(probe.height).toBeGreaterThanOrEqual(1280);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("generates contact sheet directly from final video sampling each beat midpoint with timestamp burned", async () => {
    const tmp = path.join(os.tmpdir(), `contact-sheet-video-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const videoPath = path.join(tmp, "final.mp4");
      // 3 beats, total 6 seconds video
      await runFfmpeg([
        "-f", "lavfi", "-i", "testsrc=s=1080x1920:d=6",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-c:v", "libx264", "-preset", "ultrafast",
        "-t", "6",
        "-y", videoPath,
      ]);

      const shots = [
        { index: 0, beatIndex: 1, durationSec: 2.0 },
        { index: 1, beatIndex: 2, durationSec: 2.0 },
        { index: 2, beatIndex: 3, durationSec: 2.0 },
      ];

      const outSheet = path.join(tmp, "contact-sheet.jpg");
      await generateContactSheet({
        videoPath,
        shots,
        outPath: outSheet,
      });

      const st = await stat(outSheet);
      expect(st.size).toBeGreaterThan(1000);

      const probe = await runFfprobe(outSheet);
      expect(probe.width).toBeGreaterThanOrEqual(360);
      expect(probe.height).toBeGreaterThanOrEqual(640);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("validates valid system graph in QC check as passed", async () => {
    const tmp = path.join(os.tmpdir(), `qc-valid-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const dummyReel = path.join(tmp, "reel.mp4");
      await runFfmpeg([
        "-f", "lavfi", "-i", "color=c=black:s=1080x1920:d=65",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-t", "65",
        "-c:v", "libx264", "-c:a", "aac",
        "-preset", "ultrafast", "-y", dummyReel,
      ]);

      const qc = await runAutomatedQcCheck({
        jobId: "test-valid",
        filePath: dummyReel,
        system: WATER_TOWER_SYSTEM,
      });

      const sysCheck = qc.checks.find((c) => c.id === "system_graph");
      expect(sysCheck).toBeDefined();
      expect(sysCheck?.passed).toBe(true);
      expect(sysCheck?.actual).toContain("Valid connected graph");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails QC check when system graph is disconnected or missing required elements", async () => {
    const tmp = path.join(os.tmpdir(), `qc-invalid-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const dummyReel = path.join(tmp, "reel.mp4");
      await runFfmpeg([
        "-f", "lavfi", "-i", "color=c=black:s=1080x1920:d=65",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-t", "65",
        "-c:v", "libx264", "-c:a", "aac",
        "-preset", "ultrafast", "-y", dummyReel,
      ]);

      // Invalid graph: broken pipe connection, dead end
      const brokenSystem: SystemGraph = {
        ...WATER_TOWER_SYSTEM,
        parts: WATER_TOWER_SYSTEM.parts.map((p) =>
          p.id === "pump" ? { ...p, connectsTo: [] } : p,
        ),
      };

      const qc = await runAutomatedQcCheck({
        jobId: "test-broken",
        filePath: dummyReel,
        system: brokenSystem,
      });

      const sysCheck = qc.checks.find((c) => c.id === "system_graph");
      expect(sysCheck).toBeDefined();
      expect(sysCheck?.passed).toBe(false);
      expect(sysCheck?.details).toContain("NOT_CONNECTED_TO_SOURCE");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

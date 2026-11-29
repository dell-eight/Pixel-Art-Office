import { describe, expect, it } from "vitest";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { WATER_TOWER_SYSTEM } from "@/server/providers/mock/waterTowerSystem";
import { runFfmpeg, runFfprobe } from "@/server/ffmpeg";
import {
  buildFlowSegmentFilters,
  generatePopInClip,
  getActiveFlowSegments,
  POP_IN_SCALES,
  renderBuildUpBeatClip,
} from "@/server/pipeline/buildUpCompositor";

describe("Eve Build-Up Pop-in and Flow Animation", () => {
  it("generates pop-in clip with snappy spring overshoot bounce (0.8 -> 1.08 -> 0.98 -> 1.0)", async () => {
    const tmp = path.join(os.tmpdir(), `popin-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const revealPath = path.join(tmp, "pump.png");
      await runFfmpeg([
        "-f", "lavfi", "-i", "color=c=0x2a9d8f:s=220x180:d=1,format=rgba",
        "-frames:v", "1", "-y", revealPath,
      ]);

      const outClip = path.join(tmp, "popin.mov");
      const res = await generatePopInClip({
        revealPath,
        bbox: { x: 800, y: 2100, w: 220, h: 180 },
        durationSec: 3,
        outClipPath: outClip,
      });

      expect(POP_IN_SCALES[0]).toBe(0.80);
      expect(Math.max(...POP_IN_SCALES)).toBe(1.08); // peak overshoot
      expect(POP_IN_SCALES[POP_IN_SCALES.length - 1]).toBe(1.0); // settles at 1.0

      const st = await stat(res.clipPath);
      expect(st.size).toBeGreaterThan(1000);
      expect(res.padW).toBeGreaterThanOrEqual(220);
      expect(res.padH).toBeGreaterThanOrEqual(180);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("activates flow segments as beats advance and earlier paths keep flowing", () => {
    // Beat 0: intake revealed -> intake segment flows
    const segs0 = getActiveFlowSegments(WATER_TOWER_SYSTEM, 0);
    expect(segs0.length).toBeGreaterThanOrEqual(1);

    // Beat 2: pump revealed -> intake + plant + pump segments flow
    const segs2 = getActiveFlowSegments(WATER_TOWER_SYSTEM, 2);
    expect(segs2.length).toBeGreaterThan(segs0.length);

    // Beat 5: tower revealed -> tower riser + tower fill flow
    const segs5 = getActiveFlowSegments(WATER_TOWER_SYSTEM, 5);
    expect(segs5.length).toBeGreaterThan(segs2.length);

    // Beat 8: sink feed revealed -> all paths from source to sink flow
    const segs8 = getActiveFlowSegments(WATER_TOWER_SYSTEM, 8);
    expect(segs8.length).toBeGreaterThan(segs5.length);

    // Verify filter generation
    const filters = buildFlowSegmentFilters(segs8);
    expect(filters.length).toBeGreaterThan(0);
    for (const f of filters) {
      expect(f).toContain("drawbox=");
      expect(f).toContain("color=0x60A5FA@0.45");
      expect(f).toContain("mod(t *");
    }
  });

  it("renders a full Build-Up beat clip with pop-in, flow, and reference push-in camera", async () => {
    const tmp = path.join(os.tmpdir(), `buildup-clip-test-${Date.now()}`);
    await mkdir(tmp, { recursive: true });

    try {
      const baseImagePath = path.join(tmp, "base.png");
      await runFfmpeg([
        "-f", "lavfi", "-i", "color=c=0x38bdf8:s=2160x3840:d=1",
        "-vf", "drawbox=x=0:y=2000:w=2160:h=1840:color=0x78350f:t=fill",
        "-frames:v", "1", "-y", baseImagePath,
      ]);

      const revealPath = path.join(tmp, "pump_part.png");
      await runFfmpeg([
        "-f", "lavfi", "-i", "color=c=0x2a9d8f:s=220x180:d=1,format=rgba",
        "-frames:v", "1", "-y", revealPath,
      ]);

      const outClipPath = path.join(tmp, "shot_pump.mp4");
      await renderBuildUpBeatClip({
        baseImagePath,
        durationSec: 2.5,
        camera: {
          type: "focus_part",
          targetPart: "pump",
          targetBbox: { x: 800, y: 2100, width: 220, height: 180 },
          zoom: 1.8,
          leadInSec: 0.3,
          transitionDurationSec: 0.75,
        },
        partEntryTimeSec: 0.3,
        reveal: {
          path: revealPath,
          bbox: { x: 800, y: 2100, w: 220, h: 180 },
        },
        system: WATER_TOWER_SYSTEM,
        beatIndex: 2,
        outClipPath,
        tmpDir: path.join(tmp, "tmp"),
      });

      const probe = await runFfprobe(outClipPath);
      expect(probe.width).toBe(1080);
      expect(probe.height).toBe(1920);
      expect(probe.fps).toBe(30);
      expect(probe.durationSec).toBeGreaterThanOrEqual(2.3);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }, 45000);
});

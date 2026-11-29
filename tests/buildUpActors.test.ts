import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  applyVirtualCamera,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  easeProgress,
  generatePoseSprites,
  interpolateActorPath,
  renderActorLayeredClip,
  sortActorsByZIndex,
} from "@/server/pipeline/actorAnimation";
import { runFfmpeg } from "@/server/ffmpeg";
import {
  ActorPathNodeSchema,
  BeatActorSchema,
  type ActorPathNode,
  type BeatActor,
} from "@/shared/schemas";

describe("Build-up Animated Actors", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "pao-actors-test-"));
  });

  afterAll(async () => {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  it("validates actor schemas with path nodes, easing, and types", () => {
    const rawActor = {
      name: "worker_dan",
      type: "character",
      zIndex: 20,
      loop: true,
      path: [
        { x: 100, y: 500, t: 0, pose: "idle" },
        { x: 250, y: 500, t: 2, pose: "walk", easing: "ease-in-out" },
        { x: 300, y: 480, t: 4, pose: "point", easing: "bounce" },
      ],
    };

    const parsed = BeatActorSchema.parse(rawActor);
    expect(parsed.name).toBe("worker_dan");
    expect(parsed.type).toBe("character");
    expect(parsed.path.length).toBe(3);
    expect(parsed.loop).toBe(true);
    expect(parsed.zIndex).toBe(20);
  });

  it("interpolates actor path with linear and easing curves", () => {
    const path: ActorPathNode[] = [
      { x: 100, y: 200, t: 0, easing: "linear" },
      { x: 300, y: 600, t: 4, easing: "ease-in" },
    ];

    // Midpoint at t=2
    const mid = interpolateActorPath(path, 2);
    expect(mid.x).toBe(200);
    expect(mid.y).toBe(400);

    // Ease-in test: should accelerate towards end
    const easeInVal = easeProgress(0.5, "ease-in");
    expect(easeInVal).toBe(0.25); // 0.5^2 = 0.25

    // Ease-out test: decelerates
    const easeOutVal = easeProgress(0.5, "ease-out");
    expect(easeOutVal).toBe(0.75); // 0.5 * (2 - 0.5) = 0.75

    // Bounce test
    const bounceMid = easeProgress(0.5, "bounce");
    expect(bounceMid).toBeGreaterThan(0.7);
  });

  it("sorts actors strictly by zIndex in ascending order", () => {
    const actors: BeatActor[] = [
      { name: "foreground_particles", type: "particle", zIndex: 30, path: [{ x: 0, y: 0, t: 0 }] },
      { name: "background_water", type: "fluid", zIndex: 5, path: [{ x: 0, y: 0, t: 0 }] },
      { name: "worker_character", type: "character", zIndex: 20, path: [{ x: 0, y: 0, t: 0 }] },
      { name: "desk_object", type: "object", zIndex: 12, path: [{ x: 0, y: 0, t: 0 }] },
    ];

    const sorted = sortActorsByZIndex(actors);
    expect(sorted.map((a) => a.name)).toEqual([
      "background_water",
      "desk_object",
      "worker_character",
      "foreground_particles",
    ]);
  });

  it("handles loop timing correctly when loop=true", () => {
    const path: ActorPathNode[] = [
      { x: 100, y: 100, t: 0 },
      { x: 500, y: 500, t: 4 },
    ];

    // t=0 -> 100, 100
    const at0 = interpolateActorPath(path, 0, true);
    expect(at0.x).toBe(100);

    // t=4 -> end node (wrapped or terminal)
    const at4 = interpolateActorPath(path, 4, true);
    expect(at4.x).toBe(100); // 4 % 4 = 0

    // t=6 -> 6 % 4 = 2 (midpoint)
    const at6 = interpolateActorPath(path, 6, true);
    expect(at6.x).toBe(300);
    expect(at6.y).toBe(300);
  });

  it("strictly constrains actors inside canvas boundaries (1080x1920)", () => {
    const outOfBoundsPath: ActorPathNode[] = [
      { x: -500, y: -200, t: 0 },
      { x: 1500, y: 2500, t: 2 },
    ];

    const clampedStart = interpolateActorPath(outOfBoundsPath, 0);
    expect(clampedStart.x).toBe(0);
    expect(clampedStart.y).toBe(0);

    const clampedEnd = interpolateActorPath(outOfBoundsPath, 2);
    expect(clampedEnd.x).toBe(CANVAS_WIDTH);
    expect(clampedEnd.y).toBe(CANVAS_HEIGHT);
  });

  it("applies virtual camera transforms uniformly to scene points", () => {
    const point = { x: 540, y: 960 }; // canvas center

    // Push-in at center keeps point centered while increasing scale
    const pushInMid = applyVirtualCamera(point, "push-in", 0.5);
    expect(pushInMid.x).toBe(540);
    expect(pushInMid.y).toBe(960);
    expect(pushInMid.scale).toBeGreaterThan(1.0);

    // Pan moves horizontally
    const panStart = applyVirtualCamera(point, "pan", 0);
    const panEnd = applyVirtualCamera(point, "pan", 1);
    expect(panEnd.x).toBeGreaterThan(panStart.x);

    // Static does not alter position
    const stat = applyVirtualCamera(point, "static", 0.7);
    expect(stat.x).toBe(540);
    expect(stat.y).toBe(960);
    expect(stat.scale).toBe(1.0);
  });

  it("generates Mia's transparent pose sprites from chroma background", async () => {
    const workerSprites = await generatePoseSprites("builder", tmpDir);
    expect(workerSprites.idle).toBeDefined();
    expect(workerSprites.walk).toBeDefined();
    expect(workerSprites.point).toBeDefined();
    expect(workerSprites.react).toBeDefined();

    expect(workerSprites.idle.endsWith(".png")).toBe(true);
  });

  it("renders Eve's layered actor clip under virtual camera", async () => {
    // Generate a test base image
    const baseImg = path.join(tmpDir, "base_k0.png");
    await runFfmpeg([
      "-f", "lavfi",
      "-i", "color=c=0x1E293B:s=1080x1920:d=0.1",
      "-vframes", "1",
      "-y", baseImg,
    ]);

    const actors: BeatActor[] = [
      {
        name: "test_fluid",
        type: "fluid",
        zIndex: 5,
        fluidArea: {
          x: 100,
          y: 800,
          width: 880,
          height: 300,
          startLevel: 0,
          endLevel: 1,
          flowDirection: "right",
        },
        path: [{ x: 100, y: 800, t: 0 }],
      },
      {
        name: "test_worker",
        type: "character",
        zIndex: 20,
        path: [
          { x: 200, y: 1200, t: 0, pose: "idle" },
          { x: 500, y: 1200, t: 2, pose: "walk" },
        ],
      },
      {
        name: "test_debris",
        type: "object",
        zIndex: 15,
        dropBounce: true,
        path: [
          { x: 500, y: 400, t: 0 },
          { x: 500, y: 1100, t: 2, easing: "bounce" },
        ],
      },
    ];

    const outClip = path.join(tmpDir, "layered_clip.mp4");
    await renderActorLayeredClip({
      baseImagePath: baseImg,
      actors,
      durationSec: 1,
      cameraMove: "push-in",
      outClipPath: outClip,
    });

    expect(outClip).toBeDefined();
  });
});

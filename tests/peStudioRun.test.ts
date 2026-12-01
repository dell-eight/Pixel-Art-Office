import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activeRuns } from "../src/server/peStudio/activity";
import { listFilms } from "../src/server/peStudio/films";
import { evaluateQc, parseEbur128, REEL_LIMITS, verdictOf, type Measured } from "../src/server/peStudio/qc";
import { RunError, startRun } from "../src/server/peStudio/runner";
import { finalName, nextStage, parseBuildSh, runnableCheck, slugify, stageBlockers, stageCurrent, voiceChars } from "../src/server/peStudio/stagePlan";

let dir: string;
const touch = (rel: string, body = "x", ageSec = 0) => {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body);
  const t = new Date(Date.now() - ageSec * 1000);
  fs.utimesSync(f, t, t);
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pe-run-"));
});
afterEach(() => {
  activeRuns().clear();
  fs.rmSync(dir, { recursive: true, force: true });
});

const layout = () => {
  for (const f of ["timing.js", "sfx.mjs", "mix.mjs", "srt.mjs", "index.html"]) touch(f, "x", 100);
  touch("script.json", JSON.stringify({ title: "How a thermos works", voiceId: "v1", lines: ["Hello there.", "Second line."] }), 100);
};

const good: Measured = { width: 1080, height: 1920, fps: 30, durationSec: 57, hasAudio: true, lufs: -14, truePeakDb: -2 };

describe("QC checks", () => {
  it("passes a good reel", () => {
    const c = evaluateQc(good);
    expect(verdictOf(c)).toBe("pass");
    expect(c.map((x) => x.id)).toEqual(["size", "fps", "length", "audio", "loudness", "peak"]);
  });
  it("fails on size, fps or missing audio", () => {
    expect(verdictOf(evaluateQc({ ...good, width: 1920, height: 1080 }))).toBe("fail");
    expect(verdictOf(evaluateQc({ ...good, fps: 24 }))).toBe("fail");
    expect(verdictOf(evaluateQc({ ...good, hasAudio: false, lufs: null, truePeakDb: null }))).toBe("fail");
  });
  it("only warns on loudness, peak and unusual length", () => {
    expect(verdictOf(evaluateQc({ ...good, lufs: -20 }))).toBe("warn");
    expect(verdictOf(evaluateQc({ ...good, truePeakDb: 0.5 }))).toBe("warn");
    expect(verdictOf(evaluateQc({ ...good, durationSec: 80 }))).toBe("warn");
    expect(verdictOf(evaluateQc({ ...good, durationSec: 100 }))).toBe("fail");
    expect(verdictOf(evaluateQc({ ...good, lufs: null }))).toBe("warn");
  });
  it("limits match the reel spec", () => {
    expect([REEL_LIMITS.width, REEL_LIMITS.height, REEL_LIMITS.fps]).toEqual([1080, 1920, 30]);
  });
  it("reads the ebur128 summary and takes the last values", () => {
    const stderr = `[Parsed_ebur128_0 @ 0x1] t: 1 M: -20 I: -30.0 LUFS LRA: 0.0 LU
  Summary:

  Integrated loudness:
    I:         -14.8 LUFS
    Threshold: -25.0 LUFS

  Loudness range:
    LRA:         4.0 LU

  True peak:
    Peak:        -2.3 dBFS`;
    expect(parseEbur128(stderr)).toEqual({ lufs: -14.8, truePeakDb: -2.3 });
    expect(parseEbur128("nothing useful")).toEqual({ lufs: null, truePeakDb: null });
  });
});

describe("stage plan", () => {
  it("knows which stage of a folder can run", () => {
    expect(runnableCheck(dir).ok).toBe(false);
    layout();
    expect(runnableCheck(dir)).toEqual({ ok: true, missing: [] });
    // the next stage is voice, which only needs script.json and timing.js: a missing mix.mjs blocks the sound stage only
    fs.rmSync(path.join(dir, "mix.mjs"));
    expect(runnableCheck(dir).ok).toBe(true);
    expect(stageBlockers(dir, "sound")).toEqual(["mix.mjs", "voice/voice.mp3", "voice/words.json"]);
    fs.rmSync(path.join(dir, "timing.js"));
    expect(runnableCheck(dir)).toEqual({ ok: false, missing: ["timing.js"] });
  });

  it("counts the characters the voice stage would send", () => {
    layout();
    expect(voiceChars(dir)).toBe("Hello there. Second line.".length);
  });

  it("names the final file from build.sh, else from the title", () => {
    layout();
    expect(finalName(dir)).toBe("how-a-thermos-works");
    touch("build.sh", 'NAME="my-film"\nffmpeg -y -ss 31.8 -i $NAME.mp4 -frames:v 1 poster.jpg\n');
    expect(parseBuildSh(dir)).toEqual({ name: "my-film", posterAt: 31.8 });
    expect(finalName(dir)).toBe("my-film");
    touch("build.sh", 'NAME="bad name; rm -rf"\n');
    expect(parseBuildSh(dir).name).toBeNull();
    expect(slugify("Lemo - How a Thermos Works")).toBe("how-a-thermos-works");
  });

  it("walks the stages in order and notices stale outputs", () => {
    layout();
    expect(nextStage(dir)).toBe("voice");
    touch("voice/voice.mp3", "x", 50);
    touch("voice/words.json", "{}", 50);
    // an older film with a page and cues counts as drawn; only films the studio made are checked against script.json
    expect(nextStage(dir)).toBe("sound");
    touch("out/mix.wav", "x", 40);
    expect(nextStage(dir)).toBe("render");
    touch("how-a-thermos-works.mp4", "x", 30);
    expect(nextStage(dir)).toBe("qc");
    touch("qc/report.json", "{}", 20);
    expect(nextStage(dir)).toBe("thumb");
    touch("thumbnail.png", "x", 10);
    expect(nextStage(dir)).toBeNull();
    // the page changed after the render: render (and so checks) are out of date again
    touch("index.html", "new", 0);
    expect(stageCurrent(dir, "render")).toBe(false);
    expect(nextStage(dir)).toBe("render");
    // the script changed after the voice: start over from voice
    touch("script.json", JSON.stringify({ lines: ["new"], voiceId: "v" }), 0);
    expect(nextStage(dir)).toBe("voice");
  });
});

describe("startRun checks", () => {
  it("refuses a folder in the old layout", () => {
    touch("script.json", "{}");
    expect(() => startRun("x", dir, { from: "sound" })).toThrow(RunError);
  });

  it("refuses the paid voice stage without confirmation", () => {
    layout();
    expect(() => startRun("x", dir, { from: "voice" })).toThrow(/ElevenLabs and OpenAI credits/);
  });

  it("refuses to start when everything is current and no stage is named", () => {
    layout();
    touch("voice/voice.mp3", "x", 50);
    touch("voice/words.json", "{}", 50);
    touch("out/mix.wav", "x", 40);
    touch("how-a-thermos-works.mp4", "x", 30);
    touch("qc/report.json", "{}", 20);
    touch("thumbnail.png", "x", 10);
    expect(() => startRun("x", dir)).toThrow(/up to date/);
  });

  it("allows one film at a time", () => {
    layout();
    activeRuns().set("other", { runId: "r", abort: new AbortController() });
    try {
      startRun("x", dir, { from: "sound" });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(RunError);
      expect((e as RunError).status).toBe(409);
    }
  });

  it("marks a saved running run as interrupted when this process is not running it", () => {
    layout();
    touch(
      ".pe-studio.json",
      JSON.stringify({ run: { id: "1", status: "running", startedAt: "t", log: [], stages: [{ id: "render", status: "running" }] } }),
    );
    const films = listFilms(path.dirname(dir)).filter((f) => f.name === path.basename(dir));
    expect(films[0].run?.status).toBe("interrupted");
    expect(films[0].run?.stages[0]).toMatchObject({ status: "failed", message: "Interrupted" });
    expect(films[0].running).toBe(false);
  });
});

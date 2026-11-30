import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addEpisodeRespelling, buildWordSrt, generatePeVoice, loadEpisodeRespellings, loadPeVoice, peVoiceSpec, type PeVoiceDeps } from "../src/server/pipeline/pocketEngineer/voice";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { MockTtsProvider, mockWordTimestamps } from "../src/server/providers/mock";
import { PE_MOCK_PLAN } from "../src/server/providers/mock/peFixtures";
import type { TtsSynthesizeRequest } from "../src/server/providers/types";
import { applyRespellings, mergeRespellings, restoreOriginalWords, splitShotTimings, validateRespelling } from "../src/shared/peVoice";
import { PE_DEFAULT_RESPELLINGS, PE_DEFAULT_VOICE_ID, PE_VOICE_SETTINGS } from "../src/shared/pocketEngineer";

class SpyTts extends MockTtsProvider {
  requests: TtsSynthesizeRequest[] = [];
  async synthesize(req: TtsSynthesizeRequest) {
    this.requests.push(req);
    return super.synthesize(req);
  }
}

describe("respellings", () => {
  it("maps bimetallic to bye-metallic by default", () => {
    expect(PE_DEFAULT_RESPELLINGS.bimetallic).toBe("bye-metallic");
    expect(applyRespellings("A bimetallic strip bends.", mergeRespellings())).toBe("A bye-metallic strip bends.");
  });

  it("matches whole words only, case-insensitively, keeping a leading capital", () => {
    const map = mergeRespellings();
    expect(applyRespellings("Bimetallic strips. The bimetal disc.", map)).toBe("Bye-metallic strips. The bye-metal disc.");
    expect(applyRespellings("nonbimetallic", map)).toBe("nonbimetallic");
    expect(applyRespellings("bimetallic,", map)).toBe("bye-metallic,");
  });

  it("lets the episode override and extend the series map", () => {
    const map = mergeRespellings({ Thermostat: "thermo-stat", bimetal: "bye-metal-disc" });
    expect(map.thermostat).toBe("thermo-stat");
    expect(map.bimetal).toBe("bye-metal-disc");
    expect(map.bimetallic).toBe("bye-metallic");
  });

  it("validates respellings: one speakable token", () => {
    expect(validateRespelling("bimetallic", "bye-metallic")).toBeNull();
    expect(validateRespelling("bimetallic", "bye metallic")).toMatch(/one token/);
    expect(validateRespelling("bimetallic", "")).toMatch(/empty/);
    expect(validateRespelling("two words", "x")).toMatch(/single word/);
    expect(validateRespelling("kettle", "ket<tle>")).toMatch(/may only contain/);
  });
});

describe("splitting the take into shot timings", () => {
  const narrations = PE_MOCK_PLAN.shots.map((s) => s.narration);
  const planned = PE_MOCK_PLAN.shots.map((s) => s.seconds);

  it("covers all 10 shots, contiguously, in order", () => {
    const text = narrations.join(" ");
    const words = mockWordTimestamps(text);
    const dur = words[words.length - 1].end + 0.3;
    const t = splitShotTimings(words, narrations, planned, dur);
    expect(t).toHaveLength(10);
    expect(t.map((x) => x.shot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(t[0].startSec).toBe(0);
    for (let i = 1; i < t.length; i++) {
      expect(t[i].startSec).toBe(t[i - 1].endSec);
      expect(t[i].firstWord).toBe(t[i - 1].lastWord + 1);
    }
    expect(t[9].endSec).toBeCloseTo(dur, 2);
    expect(t[9].lastWord).toBe(words.length - 1);
    // each shot gets exactly its own number of words
    narrations.forEach((n, i) => expect(t[i].lastWord - t[i].firstWord + 1).toBe(n.split(/\s+/).length));
    expect(t[0].speechStart).toBe(words[0].start);
  });

  it("still lines up when a respelling is used and the voice re-tokenises (hyphenated words, split words)", () => {
    const sent = narrations.map((n) => applyRespellings(n.replace("bimetal", "bimetallic"), mergeRespellings()));
    // the voice returns the respelled text, but splits "bye-metallic" into two spoken words
    const spoken = sent.join(" ").replace("bye-metallic", "bye metallic");
    const words = mockWordTimestamps(spoken);
    const t = splitShotTimings(words, sent, planned, words[words.length - 1].end);
    expect(t).toHaveLength(10);
    const shot9 = sent[8].split(/\s+/).length + 1; // one extra spoken word
    expect(t[8].lastWord - t[8].firstWord + 1).toBe(shot9);
    expect(t[9].firstWord).toBe(t[8].lastWord + 1);
  });

  it("reports drift against the plan and rejects an empty take", () => {
    const words = mockWordTimestamps(narrations.join(" "));
    const t = splitShotTimings(words, narrations, planned, words[words.length - 1].end);
    for (const x of t) expect(x.driftSec).toBeCloseTo(x.endSec - x.startSec - x.plannedSeconds, 2);
    expect(() => splitShotTimings([], narrations, planned, 1)).toThrow();
  });

  it("restores the original words after respelling (same count only)", () => {
    const spoken = mockWordTimestamps("A bye-metallic disc");
    expect(restoreOriginalWords(spoken, "A bimetallic disc").map((w) => w.word)).toEqual(["A", "bimetallic", "disc"]);
    expect(restoreOriginalWords(spoken, "A bimetallic disc extra").map((w) => w.word)).toEqual(["A", "bye-metallic", "disc"]);
  });
});

describe("word SRT", () => {
  it("has one word per cue and never overlaps", () => {
    const words = mockWordTimestamps("How does a kettle know?");
    const srt = buildWordSrt(words);
    const cues = srt.trim().split(/\n\n/);
    expect(cues).toHaveLength(5);
    cues.forEach((c, i) => {
      const lines = c.split("\n");
      expect(lines[0]).toBe(String(i + 1));
      expect(lines[2].split(/\s+/)).toHaveLength(1);
    });
    const times = cues.map((c) => c.split("\n")[1].split(" --> "));
    for (let i = 1; i < times.length; i++) expect(times[i][0] >= times[i - 1][1]).toBe(true);
  });
});

describe("one-take voice generation", () => {
  let dir: string;
  let tts: SpyTts;
  let deps: PeVoiceDeps;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe7-"));
    tts = new SpyTts();
    deps = {
      provider: tts,
      model: "mock",
      cacheDir: path.join(dir, "tts-cache"),
      jobDir: path.join(dir, "job"),
      outputRoot: path.join(dir, "PE_Outputs"),
      retry: { maxAttempts: 1, initialDelayMs: 1 },
    };
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("sends the whole script in ONE request with the fixed voice and playbook settings", async () => {
    const delete_env = process.env.ELEVENLABS_VOICE_ID;
    delete process.env.ELEVENLABS_VOICE_ID;
    try {
      const v = await generatePeVoice(PE_MOCK_PLAN, deps);
      expect(tts.requests).toHaveLength(1);
      const req = tts.requests[0];
      // the series respelling is applied to the spoken text ("bimetal" -> "bye-metal"); nothing else changes
      expect(req.text).toBe(PE_MOCK_PLAN.shots.map((s) => s.narration).join(" ").replace("bimetal", "bye-metal"));
      expect(req.voiceId).toBe(PE_DEFAULT_VOICE_ID);
      expect(req.voiceSpec).toMatchObject({ stability: 0.5, similarity: 0.75, style: 0, speed: 1.0 });
      expect(peVoiceSpec("x")).toMatchObject({ stability: PE_VOICE_SETTINGS.stability, similarity: PE_VOICE_SETTINGS.similarity, style: 0, speed: 1 });
      expect(v.voiceId).toBe(PE_DEFAULT_VOICE_ID);
    } finally {
      if (delete_env !== undefined) process.env.ELEVENLABS_VOICE_ID = delete_env;
    }
  }, 60_000);

  it("writes voiceover.mp3, words.json, a one-word-per-cue SRT and shot timings for all 10 shots", async () => {
    const dirA = path.join(deps.jobDir, "audio");
    for (const f of ["voiceover.mp3", "words.json", "captions.srt", "shot-timings.json", "voice.json"]) expect(existsSync(path.join(dirA, f)), f).toBe(true);
    const v = await loadPeVoice(deps.jobDir);
    expect(v?.shotTimings).toHaveLength(10);
    const srt = await readFile(path.join(dirA, "captions.srt"), "utf8");
    expect(srt.trim().split(/\n\n/)).toHaveLength(v?.words.length as number);
    expect(srt).toContain("bimetal"); // captions keep the script's words
    // mirrored to the episode folder
    const mirror = path.join(deps.outputRoot, "Episode 1 — Electric Kettle", "voiceover");
    expect(existsSync(path.join(mirror, "voiceover.mp3"))).toBe(true);
    expect(existsSync(path.join(mirror, "captions.srt"))).toBe(true);
  });

  it("applies respellings to the spoken text only, and a new respelling re-records the whole take once", async () => {
    tts.requests.length = 0;
    await addEpisodeRespelling(deps.jobDir, "kettle", "ket-ul");
    expect(await loadEpisodeRespellings(deps.jobDir)).toEqual({ kettle: "ket-ul" });
    const v = await generatePeVoice(PE_MOCK_PLAN, deps);
    expect(tts.requests).toHaveLength(1);
    expect(tts.requests[0].text).toContain("ket-ul");
    expect(tts.requests[0].text).toContain("bye-metal"); // series default
    expect(tts.requests[0].text).not.toMatch(/\bkettle\b/i);
    expect(v.words.map((w) => w.word).join(" ")).toContain("kettle"); // captions keep the original word
    await expect(addEpisodeRespelling(deps.jobDir, "kettle", "two words")).rejects.toThrow(/one token/);
  }, 60_000);

  it("re-uses the cached take when nothing changed", async () => {
    tts.requests.length = 0;
    const v = await generatePeVoice(PE_MOCK_PLAN, deps);
    expect(tts.requests).toHaveLength(0);
    expect(v.cached).toBe(true);
  }, 60_000);

  it("never falls back to another voice: a provider failure stops with a clear message", async () => {
    const broken = { name: "elevenlabs", synthesize: async () => { throw new Error("quota exceeded"); } };
    await expect(
      generatePeVoice(PE_MOCK_PLAN, { ...deps, provider: broken as never, cacheDir: path.join(dir, "fresh-cache"), jobDir: path.join(dir, "job2") }),
    ).rejects.toThrow(/no fallback voice[\s\S]*quota exceeded/);
  });
});

describe("pipeline: CLIP_REVIEW -> voice -> edit kit", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe7p-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("records one voice take after the clip gate and stops at AWAITING_EDIT", async () => {
    const rec = new ConsoleRecorder(false);
    const tts = new SpyTts();
    const jobDir = path.join(dir, "job");
    const brief = { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok" as const], tone: "curious", mode: "pocket-engineer" as const, episodeNumber: 1 };
    const opts = { autoApproveGates: false, peOutputRoot: path.join(dir, "PE_Outputs"), peTtsProvider: tts, peAnimatic: false };
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("SCRIPT_REVIEW", "approved");
    await runStateMachinePipeline(brief, jobDir, rec, opts);
    rec.setGateDecision("KEYFRAME_REVIEW", "approved");
    const atClips = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(atClips.state).toBe("CLIP_REVIEW");
    expect(tts.requests).toHaveLength(0); // no voice before the clip gate

    rec.setGateDecision("CLIP_REVIEW", "approved");
    const res = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(res.state).toBe("AWAITING_EDIT");
    expect(tts.requests).toHaveLength(1);
    const stages = rec.events.filter((e) => e.kind === "stage:start").map((e) => e.stage);
    expect(stages.slice(-2)).toEqual(["VOICING", "EDITING"]);
    expect((await loadPeVoice(jobDir))?.shotTimings).toHaveLength(10);
  }, 300_000);
});

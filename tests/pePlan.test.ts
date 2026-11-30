import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isRecentlyUsedMachine } from "../src/server/pipeline/pocketEngineer/runEpisode";
import { renderEpisodePlanMd } from "../src/server/pipeline/pocketEngineer/episodePlan";
import { buildNarrationSyncPrompt, checkNarrationSync } from "../src/server/pipeline/pocketEngineer/narrationSync";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { PE_MOCK_PLAN } from "../src/server/providers/mock/peFixtures";
import { MockTextProvider } from "../src/server/providers/mock";
import { applyPeSyncMove, countWords, normalizePeEpisodePlan, peImagesUsedText } from "../src/shared/peEpisode";
import { PE_CTA_LINE } from "../src/shared/pocketEngineer";
import { PeEpisodePlanSchema, type PeEpisodePlan } from "../src/shared/schemas";

const clone = (): PeEpisodePlan => structuredClone(PE_MOCK_PLAN);
/** Rebuilds derived fields (script, word count, Images used) the way the pipeline does, then validates. */
const validate = (p: unknown) => PeEpisodePlanSchema.safeParse(normalizePeEpisodePlan(p));
const messages = (p: unknown) => {
  const r = validate(p);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("PeEpisodePlanSchema", () => {
  it("accepts the mock Electric Kettle plan", () => {
    const r = validate(clone());
    expect(r.success, r.success ? "" : JSON.stringify(r.error.issues)).toBe(true);
    const plan = PE_MOCK_PLAN;
    expect(plan.shots).toHaveLength(10);
    expect(plan.wordCount).toBeGreaterThanOrEqual(115);
    expect(plan.wordCount).toBeLessThanOrEqual(145);
    expect(plan.shots.filter((s) => s.kind === "vidu").length).toBeGreaterThanOrEqual(3);
    expect(plan.shots.filter((s) => s.kind === "vidu").length).toBeLessThanOrEqual(5);
    expect(plan.shots[9].narration).toContain(PE_CTA_LINE);
  });

  it("rejects the wrong shot count", () => {
    const p = clone();
    p.shots = p.shots.slice(0, 9);
    expect(messages(p).join("\n")).toMatch(/exactly 10 shots/);
  });

  it("rejects too many (and too few) Vidu shots", () => {
    const many = clone();
    many.shots[0] = { ...many.shots[0], kind: "vidu", images: ["shot-01-start", "shot-01-end"] };
    many.shots[1] = { ...many.shots[1], kind: "vidu", images: ["shot-02-start", "shot-02-end"] };
    expect(messages(many).join("\n")).toMatch(/3-5 shots must be kind "vidu", got 6/);

    const few = clone();
    for (const i of [4, 5, 7, 8]) few.shots[i] = { ...few.shots[i], kind: "still", images: [`shot-${String(i + 1).padStart(2, "0")}`] };
    expect(messages(few).join("\n")).toMatch(/got 0/);
  });

  it("rejects a vidu shot with a missing end (or start) image", () => {
    const p = clone();
    p.shots[4] = { ...p.shots[4], images: ["shot-05-start"] };
    expect(messages(p).join("\n")).toMatch(/vidu shot 5 needs an -end image/);
    const q = clone();
    q.shots[4] = { ...q.shots[4], images: ["shot-05-end"] };
    expect(messages(q).join("\n")).toMatch(/vidu shot 5 needs a -start image/);
  });

  it("rejects a plan whose closing line is missing the CTA", () => {
    const p = clone();
    p.shots[9] = { ...p.shots[9], narration: "The power cuts off and the kettle clicks off. Thanks for watching." };
    const msgs = messages(p).join("\n");
    expect(msgs).toMatch(/last shot's narration must contain the CTA/);
    expect(msgs).toMatch(/script must contain the CTA/);
  });

  it("rejects total seconds outside 45-60 and word counts outside 115-145", () => {
    const long = clone();
    long.shots = long.shots.map((s) => ({ ...s, seconds: s.seconds + 3 }));
    expect(messages(long).join("\n")).toMatch(/total shot seconds must be 45-60/);

    const wordy = clone();
    wordy.shots[1] = { ...wordy.shots[1], narration: `${wordy.shots[1].narration} ${"word ".repeat(30)}` };
    expect(messages(wordy).join("\n")).toMatch(/word count must be 115-145/);

    const short = clone();
    short.shots = short.shots.map((s) => ({ ...s, seconds: 3 }));
    expect(messages(short).join("\n")).toMatch(/total shot seconds/);
  });

  it("requires the section order and image stems that belong to the shot", () => {
    const p = clone();
    p.shots[2] = { ...p.shots[2], section: "payoff" };
    expect(messages(p).join("\n")).toMatch(/sections must run/);
    const q = clone();
    q.shots[2] = { ...q.shots[2], images: ["shot-04"] };
    expect(messages(q).join("\n")).toMatch(/does not belong to shot 3/);
  });

  it("requires a Gemini prompt for every vidu/hardcut image once prompts are present", () => {
    const p = clone();
    p.prompts = { gemini: [{ stem: "shot-05-start", prompt: "x", partIds: [] }], vidu: [] };
    const msgs = messages(p).join("\n");
    expect(msgs).toMatch(/shot-05-end \(shot 5\) has no Gemini prompt/);
    expect(msgs).toMatch(/shot-10a \(shot 10\) has no Gemini prompt/);
  });
});

describe("plan helpers", () => {
  it("builds the Images used column from kind + stems", () => {
    expect(peImagesUsedText({ kind: "vidu", images: ["shot-03-start", "shot-03-end"] })).toBe("shot-03-start → shot-03-end");
    expect(peImagesUsedText({ kind: "hardcut", images: ["shot-08a", "shot-08b"] })).toBe("shot-08a, hard cut to shot-08b");
    expect(peImagesUsedText({ kind: "reverse", images: ["shot-02"] })).toBe("shot-02 reversed");
    expect(peImagesUsedText({ kind: "still", images: ["shot-01"] })).toBe("shot-01");
  });

  it("recomputes word count, script and Images used from the shot lines", () => {
    const messy = clone();
    messy.wordCount = 999;
    messy.script = "wrong";
    messy.shots[4] = { ...messy.shots[4], imagesUsed: "garbage" };
    const fixed = normalizePeEpisodePlan(messy) as PeEpisodePlan;
    expect(fixed.wordCount).toBe(countWords(fixed.shots.map((s) => s.narration).join(" ")));
    expect(fixed.script).not.toBe("wrong");
    expect(fixed.shots[4].imagesUsed).toBe("shot-05-start → shot-05-end");
  });

  it("applies a narration sync move and validates", () => {
    const plan = clone();
    const move = { fromShot: 4, toShot: 5, sentence: "so all the power flows through it.", reason: "belongs with the closing switch" };
    const { plan: next, error } = applyPeSyncMove(plan, move);
    expect(error).toBeUndefined();
    expect(next.shots[3].narration).not.toContain("so all the power flows through it.");
    expect(next.shots[4].narration.startsWith("so all the power flows through it.")).toBe(true);
    expect(next.wordCount).toBe(plan.wordCount);
    expect(PeEpisodePlanSchema.safeParse(next).success).toBe(true);
  });

  it("refuses moves that do not match", () => {
    const plan = clone();
    expect(applyPeSyncMove(plan, { fromShot: 4, toShot: 5, sentence: "not in the line", reason: "x" }).error).toBeTruthy();
    expect(applyPeSyncMove(plan, { fromShot: 4, toShot: 4, sentence: "x", reason: "x" }).error).toBeTruthy();
    // moving the whole narration would leave the shot empty
    expect(applyPeSyncMove(plan, { fromShot: 1, toShot: 2, sentence: plan.shots[0].narration, reason: "x" }).error).toMatch(/no narration/);
  });

  it("renders episode-plan.md with the Images used column, script and CTA", () => {
    const md = renderEpisodePlanMd(PE_MOCK_PLAN);
    expect(md).toContain("# Episode 1: Electric Kettle");
    expect(md).toContain("| Images used |");
    expect(md).toContain("shot-05-start → shot-05-end");
    expect(md).toContain("shot-07a, hard cut to shot-07b");
    expect(md).toContain(PE_CTA_LINE);
    expect(md).toContain("#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM");
  });

  it("matches recently used machines loosely", () => {
    expect(isRecentlyUsedMachine("Electric Kettle", ["electric kettle"])).toBe("electric kettle");
    expect(isRecentlyUsedMachine("Kettle", ["How an electric kettle works"])).toBe("How an electric kettle works");
    expect(isRecentlyUsedMachine("Toaster", ["Electric Kettle"])).toBeNull();
  });
});

describe("narration sync check", () => {
  it("lists every shot with its narration in the prompt", () => {
    const prompt = buildNarrationSyncPrompt(PE_MOCK_PLAN);
    expect(prompt).toContain("NARRATION_SYNC_CHECK");
    expect(prompt).toContain('Shot 5 [slice]');
    expect(prompt).toContain("shot-05-start → shot-05-end");
  });

  it("keeps only suggestions that point at a real sentence, and never throws", async () => {
    const provider = {
      name: "stub",
      generate: async () => ({
        text: JSON.stringify({
          suggestions: [
            { fromShot: 4, toShot: 5, sentence: "so all the power flows through it.", reason: "ok" },
            { fromShot: 4, toShot: 5, sentence: "invented sentence", reason: "bad" },
          ],
        }),
        meta: { provider: "stub", model: "x", unit: "tokens", units: 1, latencyMs: 0 },
      }),
    };
    const r = await checkNarrationSync(provider, PE_MOCK_PLAN, "sys");
    expect(r.sync.suggestions).toHaveLength(1);

    const broken = { name: "broken", generate: async () => { throw new Error("boom"); } };
    const r2 = await checkNarrationSync(broken, PE_MOCK_PLAN, "sys");
    expect(r2.sync.suggestions).toEqual([]);
    expect(r2.error).toBeTruthy();
  });

  it("mock provider serves the PE fixtures", async () => {
    const t = new MockTextProvider();
    const plan = JSON.parse((await t.generate({ role: "scriptwriter", system: "", user: "PE_MODE: pocket-engineer" })).text);
    expect(plan.shots).toHaveLength(10);
    const sync = JSON.parse((await t.generate({ role: "scriptwriter", system: "", user: "PE_MODE: pocket-engineer\nNARRATION_SYNC_CHECK" })).text);
    expect(sync.suggestions).toEqual([]);
  });
});

describe("Pocket Engineer mock pipeline reaches Gate 1", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("pauses at SCRIPT_REVIEW with a valid 10-shot plan and an episode-plan.md", async () => {
    const rec = new ConsoleRecorder(false);
    const res = await runStateMachinePipeline(
      { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok"], tone: "curious", mode: "pocket-engineer", episodeNumber: 1 },
      dir,
      rec,
      { autoApproveGates: false },
    );
    expect(res.state).toBe("SCRIPT_REVIEW");
    expect(res.waitingGate).toBe("SCRIPT_REVIEW");

    const md = path.join(dir, "episode-plan.md");
    expect(existsSync(md)).toBe(true);
    const text = await readFile(md, "utf8");
    expect(text).toContain("Images used");
    expect(text).toContain(PE_CTA_LINE);

    const plan = JSON.parse(await readFile(path.join(dir, "episode-plan.json"), "utf8"));
    expect(PeEpisodePlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.shots).toHaveLength(10);
    expect(plan.episodeNumber).toBe(1);
  });

  it("does not run the standard stages before Gate 1 (only Pip then Sam)", async () => {
    const rec = new ConsoleRecorder(false);
    await runStateMachinePipeline(
      { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok"], tone: "curious", mode: "pocket-engineer" },
      path.join(dir, "stages"),
      rec,
      { autoApproveGates: false },
    );
    expect(rec.events.filter((e) => e.kind === "stage:start").map((e) => e.stage)).toEqual(["BRIEFED", "SCRIPTING"]);
  });
});

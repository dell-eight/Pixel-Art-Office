import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findDuplicate } from "../src/server/peStudio/ai/context";
import type { ModelRequest, PeModel } from "../src/server/peStudio/ai/model";
import { checkWriterScript, resolveLabels, SERIES_VOICE_ID, tokensOf } from "../src/server/peStudio/ai/scriptRules";
import { createFromTopic, reviseFilm, setModelForTests, StudioAiError } from "../src/server/peStudio/ai/service";
import { setLedgerSinkForTests } from "../src/server/peStudio/ai/usage";
import { editScript, setGate, syncPostFiles } from "../src/server/peStudio/filmFiles";
import { listFilms, readStudioState } from "../src/server/peStudio/films";
import { logFilm } from "../src/server/peStudio/logToSheet";
import { RunError, startRun } from "../src/server/peStudio/runner";
import { runnableCheck, stageBlockers } from "../src/server/peStudio/stagePlan";

const LINES = [
  "Your kettle has no brain, yet it knows exactly when to STOP. How?",
  "Let us slice one open.",
  "Heat from the base boils the water, and the steam rushes up a thin STEAM tube.",
  "At the top of the tube sits a BIMETAL strip, two metals stuck together.",
  "Hot steam heats the strip, and the two metals grow at different speeds, so it BENDS.",
  "The bending strip pushes a small LEVER, and the lever flips the power SWITCH.",
  "Click! The heating element goes dark, and the water stops boiling right on time.",
  "A tiny strip, a bit of steam, and no brain at all. Follow Pocket Engineer for more machines, sliced open.",
];

const answer = (over: Record<string, unknown> = {}) => ({
  title: "How a kettle knows when to stop",
  topic: "Electric kettle auto shut-off",
  pillar: "How Does It Know?",
  slot: "9 AM",
  hookType: "Hidden question",
  oneIdea: "A bimetal strip bends in steam and flips the switch.",
  aha: "The strip bends and the power cuts.",
  sequelIdea: "How a toaster pops up.",
  treatment: "# Treatment: kettle\nSlot: 9 AM. Chosen: follow the steam up the tube to the strip.\nOrange order: steam tube, strip, lever, switch.",
  script: {
    hook: { line1: "Your kettle has no brain", line2: "BUT KNOWS." },
    keywords: ["stop", "STEAM", "bimetal", "BENDS", "LEVER", "switch", "NOPE"],
    labels: [
      { label: "STEAM TUBE", word: "STEAM" },
      { label: "BIMETAL STRIP", word: "BIMETAL" },
      { label: "LEVER", word: "LEVER" },
      { label: "HEATER", word: "ELEMENT" },
    ],
    lines: LINES,
  },
  caption: "Why does a kettle switch itself off?\n\nA bimetal strip bends in the steam and flips the power switch.\n\nWhat machine should we slice open next? 👇\n\n#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM",
  hashtags: "#PocketEngineer #HowItWorks #Engineering #ScienceExplained #STEM",
  ...over,
});

const usage = { model: "fake", inputTokens: 1000, outputTokens: 500, estUsd: 0.006 };
function fake(replies: unknown[], seen: ModelRequest[] = []): PeModel {
  let i = 0;
  return {
    async complete(req) {
      seen.push(req);
      const r = replies[Math.min(i++, replies.length - 1)];
      return { text: typeof r === "string" ? r : JSON.stringify(r), usage };
    },
  };
}

let root: string;
const ledger: number[] = [];
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "pe-writer-"));
  ledger.length = 0;
  setLedgerSinkForTests(async (u) => void ledger.push(u.estUsd));
});
afterEach(() => {
  setModelForTests(null);
  setLedgerSinkForTests(null);
  fs.rmSync(root, { recursive: true, force: true });
});

describe("script rules", () => {
  it("tokenizes like timing.js", () => {
    expect(tokensOf("Click! It's the SWITCH.")).toEqual(["CLICK", "IT'S", "THE", "SWITCH"]);
  });

  it("accepts a good script, forces the series voice, and drops keywords that are not spoken", () => {
    const c = checkWriterScript(answer().script);
    expect(c.errors).toEqual([]);
    expect(c.script?.voiceId).toBe(SERIES_VOICE_ID);
    expect(c.script?.keywords).toEqual(["STOP", "STEAM", "BIMETAL", "BENDS", "LEVER", "SWITCH"]);
    expect(c.script?.hook.line2).toBe("BUT KNOWS.");
  });

  it("finds each label's line from its word, in order, so the model never has to count lines", () => {
    const c = checkWriterScript(answer().script);
    expect(c.script?.labels).toEqual({ "2": "STEAM TUBE", "3": "BIMETAL STRIP", "5": "LEVER", "6": "HEATER" });
    expect(c.script?.labelAt).toEqual({ "2": "STEAM", "3": "BIMETAL", "5": "LEVER", "6": "ELEMENT" });
    // a word spoken twice takes the first line after the previous label
    expect(resolveLabels(["Hook line.", "A valve opens.", "The valve shuts."], [{ label: "A", word: "valve" }, { label: "B", word: "VALVE" }])).toMatchObject({
      labelAt: { "1": "VALVE", "2": "VALVE" },
      errors: [],
    });
  });

  it("rejects a label word that is not spoken (it would crash the page), or out of order", () => {
    const s = answer().script;
    s.labels[1] = { label: "BIMETAL STRIP", word: "ZZZ" };
    expect(checkWriterScript(s).errors.join(" ")).toMatch(/the word "ZZZ" is not spoken/);
    const swapped = answer().script;
    swapped.labels = [swapped.labels[2], swapped.labels[0], swapped.labels[1], swapped.labels[3]];
    expect(checkWriterScript(swapped).errors.join(" ")).toMatch(/not spoken on any line after/);
    const hookOnly = answer().script;
    hookOnly.labels[0] = { label: "HOOK", word: "EXACTLY" };
    expect(checkWriterScript(hookOnly).errors.join(" ")).toMatch(/"EXACTLY" is not spoken/);
  });

  it("rejects a missing follow prompt, too few lines, and bad label keys", () => {
    const noFollow = { ...answer().script, lines: [...LINES.slice(0, -1), "The end of the film."] };
    expect(checkWriterScript(noFollow).errors.join(" ")).toMatch(/follow prompt/);
    expect(checkWriterScript({ ...answer().script, lines: LINES.slice(0, 3) }).errors.join(" ")).toMatch(/6 to 12 lines/);
    expect(checkWriterScript({ ...answer().script, labels: answer().script.labels.slice(0, 2) }).errors.join(" ")).toMatch(/3 to 9 labels/);
  });
});

describe("new film flow", () => {
  it("creates the folder, starts Gate 1 waiting, and writes the usage to the ledger", async () => {
    setModelForTests(fake([answer()]));
    const made = await createFromTopic("How a kettle shuts itself off", { root });
    expect(made.name).toBe("Lemo - How a kettle knows when to stop");
    for (const f of ["script.json", "TREATMENT.md", "post.json", "timing.js", "gen-voice.mjs", "mix.mjs", "srt.mjs", "fonts/Montserrat-ExtraBold.ttf"]) {
      expect(fs.existsSync(path.join(made.dir, f)), f).toBe(true);
    }
    const script = JSON.parse(fs.readFileSync(path.join(made.dir, "script.json"), "utf8"));
    expect(script.voiceId).toBe(SERIES_VOICE_ID);
    const post = JSON.parse(fs.readFileSync(path.join(made.dir, "post.json"), "utf8"));
    expect(post).toMatchObject({ title: "How a kettle knows when to stop", hook: LINES[0], pillar: "How Does It Know?", slot: "9 AM" });
    expect(post.video).toBeUndefined();
    const st = readStudioState(made.dir);
    expect(st).toMatchObject({ origin: "studio", gate1: { status: "waiting" }, usage: { writer: { calls: 1 } } });
    expect(ledger).toEqual([0.006]);
    const f = listFilms(root)[0];
    expect(f).toMatchObject({ gate1: { status: "waiting" }, stage: "drafted", usage: { calls: 1 } });
    expect(f.usage?.estUsd).toBeCloseTo(0.006);
  });

  it("gives a second film of the same title its own folder", async () => {
    setModelForTests(fake([answer()]));
    const a = await createFromTopic("kettle one", { root });
    const b = await createFromTopic("kettle two", { root });
    expect(b.name).toBe(`${a.name} v2`);
  });

  it("retries once with the problems when the first answer breaks the rules", async () => {
    const seen: ModelRequest[] = [];
    const bad = answer();
    bad.script.labels[1] = { label: "BIMETAL STRIP", word: "ZZZ" };
    setModelForTests(fake([bad, answer()], seen));
    const made = await createFromTopic("How a kettle shuts itself off", { root });
    expect(seen).toHaveLength(2);
    expect(seen[1].user).toMatch(/previous answer was rejected/);
    expect(seen[1].user).toMatch(/the word "ZZZ" is not spoken/);
    expect(readStudioState(made.dir).usage?.writer.calls).toBe(2);
  });

  it("gives up after two bad answers, makes no folder, and still puts the spent credits on the ledger", async () => {
    setModelForTests(fake(["not json", { title: "x" }]));
    await expect(createFromTopic("How a kettle shuts itself off", { root })).rejects.toThrow(StudioAiError);
    expect(fs.readdirSync(root)).toEqual([]);
    expect(ledger).toEqual([0.006, 0.006]);
  });

  it("refuses a topic that is already a film unless forced", async () => {
    setModelForTests(fake([answer()]));
    await createFromTopic("How a kettle shuts itself off", { root });
    await expect(createFromTopic("How a kettle works", { root })).rejects.toMatchObject({ status: 409 });
    expect((await createFromTopic("How a kettle works", { root, force: true })).name).toMatch(/v2$/);
  });

  it("matches duplicates by their main words", () => {
    const existing = [{ name: "Lemo - How a Thermos Works", title: "How a thermos works", topic: "Thermos / vacuum flask (science)" }];
    expect(findDuplicate("Why a thermos keeps coffee hot", existing)).not.toBeNull();
    expect(findDuplicate("How a toaster pops up", existing)).toBeNull();
  });
});

describe("gates", () => {
  const make = async () => {
    setModelForTests(fake([answer()]));
    return createFromTopic("How a kettle shuts itself off", { root });
  };

  it("keeps everything stopped until Gate 1 is approved", async () => {
    const { name, dir } = await make();
    expect(() => startRun(name, dir, { from: "voice", allowPaid: true })).toThrow(/Gate 1/);
    setGate(dir, "script", "approve");
    expect(readStudioState(dir).gate1?.status).toBe("approved");
    // approved, but a brand new film has no page or effects yet: sound and render are blocked, voice is not
    expect(stageBlockers(dir, "voice")).toEqual([]);
    // the shared sfx.mjs has nothing to play until the Animator has written sfx.json
    expect(stageBlockers(dir, "sound")).toEqual(["voice/voice.mp3", "voice/words.json", "sfx.json"]);
    expect(stageBlockers(dir, "draw")).toEqual([]);
    expect(stageBlockers(dir, "render")).toEqual(["index.html"]);
    expect(runnableCheck(dir)).toEqual({ ok: true, missing: [] });
    expect(() => startRun(name, dir, { from: "sound" })).toThrow(RunError);
    expect(() => startRun(name, dir, { from: "voice" })).toThrow(/ElevenLabs and OpenAI credits/);
  });

  it("an edit is checked, saved, and sends Gate 1 back to waiting", async () => {
    const { dir } = await make();
    setGate(dir, "script", "approve");
    const bad = editScript(dir, { lines: LINES.map((l) => l.replace(/lever/gi, "arm")) });
    expect(bad.ok).toBe(false);
    expect(readStudioState(dir).gate1?.status).toBe("approved");
    const ok = editScript(dir, { lines: LINES.map((l, i) => (i === 1 ? "Time to slice one open." : l)) });
    expect(ok.ok).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "script.json"), "utf8")).lines[1]).toBe("Time to slice one open.");
    expect(readStudioState(dir).gate1).toMatchObject({ status: "waiting", note: "Edited by hand" });
  });

  it("changes at Gate 1 call the Writer again with the note and put Gate 1 back to waiting", async () => {
    const { name, dir } = await make();
    const seen: ModelRequest[] = [];
    setModelForTests(fake([answer({ title: "How a kettle knows when to stop" })], seen));
    const r = await reviseFilm(name, dir, "make the hook a question");
    expect(r.costUsd).toBeGreaterThan(0);
    expect(seen[0].user).toMatch(/make the hook a question/);
    expect(seen[0].user).toMatch(/Previous version/);
    expect(readStudioState(dir).gate1?.status).toBe("waiting");
    expect(readStudioState(dir).usage?.writer.calls).toBe(2);
    await expect(reviseFilm(name, dir, "x")).rejects.toThrow(/few words/);
  });

  it("will not log a studio film until Gate 2 is approved, and a dry run is always allowed", async () => {
    const { dir } = await make();
    fs.writeFileSync(path.join(dir, "kettle.mp4"), "video");
    fs.writeFileSync(path.join(dir, "thumbnail.png"), "png");
    syncPostFiles(dir, "kettle.mp4");
    const post = JSON.parse(fs.readFileSync(path.join(dir, "post.json"), "utf8"));
    expect(post).toMatchObject({ video: "kettle.mp4", thumbnail: "thumbnail.png" });
    await expect(logFilm(dir, { driveDir: root, root })).rejects.toThrow(/Gate 2/);
    expect((await logFilm(dir, { dryRun: true, driveDir: root, root })).dryRun).toBe(true);
    setGate(dir, "final", "approve");
    await expect(
      logFilm(dir, { driveDir: root, root, sheet: { url: "u", secret: "s", fetchImpl: (async () => new Response(JSON.stringify({ ok: true, rowNumber: 5, slot: "x" }))) as unknown as typeof fetch } }),
    ).resolves.toMatchObject({ rowNumber: 5 });
  });

  it("older films without gates are never blocked", () => {
    const old = path.join(root, "old");
    fs.mkdirSync(old);
    fs.writeFileSync(path.join(old, "script.json"), "{}");
    expect(listFilms(root)[0]).toMatchObject({ gate1: null, gate2: null });
  });
});

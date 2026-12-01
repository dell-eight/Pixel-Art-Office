import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnimatorError, parseSections, runAnimator } from "../src/server/peStudio/ai/animator";
import { runChecker } from "../src/server/peStudio/ai/checker";
import { estimateWords } from "../src/server/peStudio/ai/estimate";
import type { ModelRequest, PeModel } from "../src/server/peStudio/ai/model";
import { lintPage } from "../src/server/peStudio/ai/pageLint";
import { composePage, EXAMPLE_MACHINE, lintMachine } from "../src/server/peStudio/ai/pageShell";
import { backlogRows, playbookKnownTopics, runScout } from "../src/server/peStudio/ai/scout";
import { setLedgerSinkForTests } from "../src/server/peStudio/ai/usage";
import { checkSfx } from "../src/server/peStudio/ai/sfxCues";
import type { RenderStills } from "../src/server/peStudio/ai/stills";
import { cleanOpts, runThumbnail, type ThumbTools } from "../src/server/peStudio/ai/thumbnail";
import { activeRuns } from "../src/server/peStudio/activity";
import { planQueue, setBatchRootForTests, startQueue, studioSpend } from "../src/server/peStudio/batch";
import { readStudioState } from "../src/server/peStudio/films";
import { RunError } from "../src/server/peStudio/runner";
import { GENERIC_SFX_MARKER, nextStage, stageBlockers, stageCurrent } from "../src/server/peStudio/stagePlan";
import { setModelForTests } from "../src/server/peStudio/ai/service";

const SCRIPT = {
  voiceId: "v",
  hook: { line1: "Your kettle has no brain", line2: "BUT KNOWS." },
  keywords: ["STOP", "STEAM", "BIMETAL", "BENDS"],
  labels: { "2": "STEAM TUBE", "3": "BIMETAL STRIP" },
  labelAt: { "2": "STEAM", "3": "BIMETAL" },
  lines: [
    "Your kettle has no brain, yet it knows exactly when to STOP. How?",
    "Let us slice one open.",
    "Heat from the base boils the water, and the steam rushes up a thin STEAM tube.",
    "At the top of the tube sits a BIMETAL strip, two metals stuck together.",
    "Hot steam heats the strip, and the two metals grow at different speeds, so it BENDS.",
    "The bending strip pushes a small LEVER, and the lever flips the power SWITCH.",
    "Click! The heating element goes dark, and the water stops boiling right on time.",
    "A tiny strip, a bit of steam, and no brain at all. Follow Pocket Engineer for more machines, sliced open.",
  ],
};

/** The finished page for the worked example machine: the shell plus the machine. */
const GOOD_MACHINE = EXAMPLE_MACHINE;
const GOOD_PAGE = composePage(GOOD_MACHINE, "Film");

const GOOD_SFX = {
  cues: [
    { at: { start: true }, kind: "thump", gain: -8 },
    { at: { shot: 1, offset: 0.1 }, kind: "sweep", gain: -14 },
    { at: { line: 2, word: "STEAM" }, kind: "hiss", d: 1, gain: -26 },
    { at: { line: 3, word: "BIMETAL" }, kind: "ding", f: 1568, gain: -22 },
    { at: { line: 4, word: "BENDS" }, kind: "blip", gain: -24, repeat: { count: 3, every: 0.25 } },
    { at: { line: 4, word: "BENDS" }, until: { line: 5, word: "SWITCH" }, kind: "pump", gain: -28 },
    { at: { end: true }, kind: "ding", gain: -16 },
  ],
};

const usage = (n = 0.05) => ({ model: "fake", inputTokens: 10000, outputTokens: 4000, estUsd: n });
const answer = (machine: string, sfx: unknown = GOOD_SFX, notes = "drew it") => `=====MACHINE.JS=====\n${machine}\n=====SFX.JSON=====\n${JSON.stringify(sfx)}\n=====NOTES=====\n${notes}`;
const OK = "=====MACHINE.JS=====\nOK\n=====SFX.JSON=====\n{}\n=====NOTES=====\nlooks right";

function scripted(replies: string[], seen: ModelRequest[] = []): PeModel {
  let i = 0;
  return {
    async complete(req) {
      seen.push(req);
      return { text: replies[Math.min(i++, replies.length - 1)], usage: usage() };
    },
  };
}

let dir: string;
const ledger: number[] = [];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pe-desks-"));
  ledger.length = 0;
  setLedgerSinkForTests(async (u) => void ledger.push(u.estUsd));
});
afterEach(() => {
  setModelForTests(null);
  setLedgerSinkForTests(null);
  setBatchRootForTests(null);
  activeRuns().clear();
  fs.rmSync(dir, { recursive: true, force: true });
});

function filmFolder(root = dir): string {
  fs.mkdirSync(path.join(root, "voice"), { recursive: true });
  fs.mkdirSync(path.join(root, "fonts"), { recursive: true });
  fs.writeFileSync(path.join(root, "script.json"), JSON.stringify(SCRIPT));
  fs.writeFileSync(path.join(root, "timing.js"), "x");
  fs.writeFileSync(path.join(root, "fonts", "Montserrat-ExtraBold.ttf"), "font");
  fs.writeFileSync(path.join(root, "voice", "words.json"), JSON.stringify({ estimated: true, words: estimateWords(SCRIPT) }));
  return root;
}

const fakeStills = (errors: string[][] = []): RenderStills => {
  let n = 0;
  return async (_d, times, outDir) => {
    fs.mkdirSync(outDir, { recursive: true });
    const errs = errors[n++] ?? [];
    const files = times.map((t) => {
      const f = path.join(outDir, `t_${t.toFixed(2)}.jpg`);
      fs.writeFileSync(f, "jpg");
      return f;
    });
    return { files: errs.length ? [] : files, errors: errs };
  };
};
const contact = async (_f: string[], out: string) => {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, "contact");
};
const readImage = () => ({ mime: "image/jpeg" as const, base64: "AAAA" });

const input = (over = {}) => ({ dir, script: SCRIPT, treatment: "# treatment", words: estimateWords(SCRIPT), endStart: 25, ...over });

describe("page lint", () => {
  it("accepts a page that meets the contract", () => {
    expect(lintPage(GOOD_PAGE).errors).toEqual([]);
  });
  it("rejects what would crash or break the house style", () => {
    const bad = (s: string) => lintPage(s).errors.join(" | ");
    expect(bad(GOOD_PAGE.replace("window.READY = true", ""))).toMatch(/READY/);
    expect(bad(GOOD_PAGE.replace("window.render =", "window.draw ="))).toMatch(/window\.render/);
    expect(bad(GOOD_PAGE.replace("const W = 1080", "const x = Math.random(); const W = 1080"))).toMatch(/Math\.random/);
    expect(bad(GOOD_PAGE.replace("const W = 1080", "const a = new Audio('x'); const W = 1080"))).toMatch(/no audio/);
    expect(bad(GOOD_PAGE.replace("const W = 1080", "const grain = 1; const W = 1080"))).toMatch(/grain/);
    expect(bad(GOOD_PAGE.replace("const W = 1080", "const t0 = Date.now(); const W = 1080"))).toMatch(/clock/);
    expect(bad(GOOD_PAGE.replace("<canvas", '<img src="https://x.com/a.png"><canvas'))).toMatch(/remote files/);
    expect(bad(GOOD_PAGE.replace("function ground() {", "function ground( {"))).toMatch(/Syntax error/);
    expect(bad("<html></html>")).toMatch(/only \d+ bytes/);
  });
});

describe("machine lint", () => {
  const bad = (js: string) => lintMachine(js).errors.join(" | ");
  it("accepts the worked example", () => {
    expect(lintMachine(EXAMPLE_MACHINE).errors).toEqual([]);
  });
  it("stops the timing API the first live run invented (TM.wordsByLine does not exist)", () => {
    expect(bad(EXAMPLE_MACHINE + "\nconst l = TM.wordsByLine[2];")).toMatch(/TM only has S, voiceEnd, T and endStart/);
  });
  it("requires closed, cutaway and cam, and forbids redeclaring or overriding the shell", () => {
    expect(bad(EXAMPLE_MACHINE.replace("function cam", "function camera"))).toMatch(/Define function cam/);
    expect(bad(EXAMPLE_MACHINE + "\nfunction ground() {}")).toMatch(/Do not declare ground/);
    expect(bad(EXAMPLE_MACHINE + "\nconst S = [];")).toMatch(/Do not declare S/);
    expect(bad(EXAMPLE_MACHINE + "\ng.setTransform(1, 0, 0, 1, 0, 0);")).toMatch(/transform/);
    expect(bad(EXAMPLE_MACHINE + "\ng.fillText('x', 1, 1);")).toMatch(/Do not draw text/);
    expect(bad(EXAMPLE_MACHINE + "\nfunction broken( {")).toMatch(/Syntax error/);
    expect(bad("function closed(t) {}")).toMatch(/too short/);
  });
});

describe("page shell", () => {
  it("composes a page with the series overlays and runs no model code of its own", () => {
    const page = composePage(EXAMPLE_MACHINE, "A <b>title</b>");
    expect(lintPage(page).errors).toEqual([]);
    for (const part of ["window.render = (t)", "fillRect(0, 118", "POCKET ENGINEER", "1600", "TIMING.compute", "fonts/Montserrat-ExtraBold.ttf"]) expect(page).toContain(part);
    expect(page).toContain("<title>A btitle/b - Pocket Engineer reel");
    expect(page.indexOf("function closed(t)")).toBeLessThan(page.indexOf("window.render = (t)"));
  });
});

describe("sound cues", () => {
  it("checks that every word anchor is spoken on its line and that there is an end-card cue", () => {
    expect(checkSfx(GOOD_SFX, SCRIPT).ok).toBe(true);
    const bad = { cues: [...GOOD_SFX.cues.slice(0, 6), { at: { line: 2, word: "NOPE" }, kind: "ding" }, { at: { line: 99, word: "X" }, kind: "ding" }] };
    const r = checkSfx(bad, SCRIPT);
    expect(r.errors.join(" ")).toMatch(/"NOPE" is not spoken on line 2/);
    expect(r.errors.join(" ")).toMatch(/line 99 does not exist/);
    expect(r.errors.join(" ")).toMatch(/end card/);
    expect(checkSfx({ cues: [] }, SCRIPT).ok).toBe(false);
    expect(checkSfx({ cues: GOOD_SFX.cues.map((c) => ({ ...c, kind: "boom" })) }, SCRIPT).ok).toBe(false);
  });

  it("the shared sfx.mjs plays a cue list into a wav bus and writes timing.json", () => {
    filmFolder();
    const template = path.join(process.cwd(), "assets", "pe-studio-template", "sfx.mjs");
    fs.copyFileSync(template, path.join(dir, "sfx.mjs"));
    fs.copyFileSync(path.join(process.cwd(), ".claude", "skills", "pocket-engineer-reel-editor", "voice", "timing.js"), path.join(dir, "timing.js"));
    fs.writeFileSync(path.join(dir, "sfx.json"), JSON.stringify(GOOD_SFX));
    const r = spawnSync(process.execPath, ["sfx.mjs"], { cwd: dir, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const wav = fs.readFileSync(path.join(dir, "sfx", "sfx_bus.wav"));
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.readUInt32LE(24)).toBe(48000);
    const timing = JSON.parse(fs.readFileSync(path.join(dir, "timing.json"), "utf8"));
    expect(timing.duration).toBeGreaterThan(10);
    expect(timing.shotStarts).toHaveLength(SCRIPT.lines.length);
    expect(r.stdout).toMatch(/cues 7/);
    // not silent: some sample is non-zero
    const samples = new Int16Array(wav.buffer, wav.byteOffset + 44, Math.floor((wav.length - 44) / 2));
    expect(samples.some((v) => Math.abs(v) > 100)).toBe(true);
  });

  it("the shared sfx.mjs stops with a clear message when a cue names a word that is not spoken", () => {
    filmFolder();
    fs.copyFileSync(path.join(process.cwd(), "assets", "pe-studio-template", "sfx.mjs"), path.join(dir, "sfx.mjs"));
    fs.copyFileSync(path.join(process.cwd(), ".claude", "skills", "pocket-engineer-reel-editor", "voice", "timing.js"), path.join(dir, "timing.js"));
    fs.writeFileSync(path.join(dir, "sfx.json"), JSON.stringify({ cues: [{ at: { line: 2, word: "NOPE" }, kind: "ding" }] }));
    const r = spawnSync(process.execPath, ["sfx.mjs"], { cwd: dir, encoding: "utf8" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/the word NOPE is not spoken on line 2/);
  });

  it("estimated timings follow the script and the gen-voice format", () => {
    const w = estimateWords(SCRIPT);
    expect(w[0]).toMatchObject({ text: "YOUR", line: 0 });
    expect(w.at(-1)?.line).toBe(SCRIPT.lines.length - 1);
    expect(w.every((x, i) => i === 0 || x.s >= w[i - 1].e)).toBe(true);
  });
});

describe("animator desk", () => {
  it("parses the three sections, with or without code fences", () => {
    const s = parseSections("=====MACHINE.JS=====\n```javascript\nfunction closed(t) {}\n```\n=====SFX.JSON=====\n```json\n{\"cues\":[]}\n```\n=====NOTES=====\nhi");
    expect(s).toEqual({ machine: "function closed(t) {}", sfx: '{"cues":[]}', notes: "hi" });
    expect(parseSections("no markers")).toBeNull();
  });

  it("draws, renders the probe frames, looks at them, and keeps the page when the review says OK", async () => {
    filmFolder();
    const seen: ModelRequest[] = [];
    const r = await runAnimator(input(), { model: scripted([answer(GOOD_MACHINE), OK], seen), stills: fakeStills(), contact, readImage });
    expect(r).toMatchObject({ rounds: 2, reviewOpen: false });
    expect(r.machine).toBe(GOOD_MACHINE);
    expect(r.html).toBe(GOOD_PAGE);
    expect(seen[0].user).toMatch(/The shell your machine code runs in/);
    expect(seen[1].images).toHaveLength(1);
    expect(seen[1].user).toMatch(/Review your film/);
    expect(seen[0].tier).toBe("draw");
    expect(seen[0].user).toMatch(/Finished film: Lemo - How a Hydraulic Jack Works|# This film/);
    expect(r.usage).toHaveLength(2);
    expect(fs.existsSync(path.join(dir, "draw", "contact.jpg"))).toBe(true);
    // the staging copy never replaces the film's own page
    expect(fs.existsSync(path.join(dir, "index.html"))).toBe(false);
  });

  it("sends lint and cue problems back before rendering anything", async () => {
    filmFolder();
    const seen: ModelRequest[] = [];
    let rendered = 0;
    const stills: RenderStills = async (...a) => {
      rendered++;
      return fakeStills()(...a);
    };
    const bad = answer(GOOD_MACHINE.replace("function cam", "function camera"), { cues: [...GOOD_SFX.cues.slice(0, 6), { at: { line: 2, word: "NOPE" }, kind: "ding" }] });
    const r = await runAnimator(input(), { model: scripted([bad, answer(GOOD_MACHINE), OK], seen), stills, contact, readImage });
    expect(rendered).toBe(1);
    expect(seen[1].user).toMatch(/needs fixing/);
    expect(seen[1].user).toMatch(/Define function cam/);
    expect(seen[1].user).toMatch(/"NOPE" is not spoken/);
    expect(r.rounds).toBe(3);
  });

  it("feeds a page error from the renderer back to the model", async () => {
    filmFolder();
    const seen: ModelRequest[] = [];
    const r = await runAnimator(input(), {
      model: scripted([answer(GOOD_MACHINE), answer(GOOD_MACHINE), OK], seen),
      stills: fakeStills([["PAGE ERROR g.foo is not a function"]]),
      contact,
      readImage,
    });
    expect(seen[1].user).toMatch(/failed to render: PAGE ERROR g\.foo is not a function/);
    expect(r.rounds).toBe(3);
  });

  it("gives up with the cost when nothing ever renders", async () => {
    filmFolder();
    const err = await runAnimator(input(), { model: scripted([answer("function closed(t) {}")]), stills: fakeStills(), contact, readImage }).catch((e) => e);
    expect(err).toBeInstanceOf(AnimatorError);
    expect((err as AnimatorError).usage).toHaveLength(3);
  });

  it("keeps the last page that rendered when a later fix attempt breaks", async () => {
    filmFolder();
    const r = await runAnimator(input(), { model: scripted([answer(GOOD_MACHINE), answer("this is not javascript {{"), answer("this is not javascript {{")]), stills: fakeStills(), contact, readImage });
    expect(r.machine).toBe(GOOD_MACHINE);
    expect(r.reviewOpen).toBe(true);
    expect(r.usage).toHaveLength(3);
  });

  it("a redraw gives the model the current page and the notes", async () => {
    filmFolder();
    const seen: ModelRequest[] = [];
    await runAnimator(input({ revision: { note: "make the spring bigger", machine: "// old machine code", sfx: { cues: [] } } }), { model: scripted([answer(GOOD_MACHINE), OK], seen), stills: fakeStills(), contact, readImage });
    expect(seen[0].user).toMatch(/make the spring bigger/);
    expect(seen[0].user).toMatch(/\/\/ old machine code/);
  });
});

describe("checker desk", () => {
  const model = (text: string): PeModel => ({ complete: async () => ({ text, usage: usage(0.01) }) });
  const args = { contact: { mime: "image/jpeg" as const, base64: "AAAA" }, treatment: "t", labels: { "2": "STEAM TUBE" } };
  it("reports the problems it sees", async () => {
    const { look } = await runChecker(model(JSON.stringify({ verdict: "problems", problems: [{ severity: "major", what: "caption covers the strip in frame 6" }] })), args);
    expect(look).toMatchObject({ verdict: "problems", problems: [{ severity: "major" }] });
  });
  it("passes only when it says so and lists nothing", async () => {
    expect((await runChecker(model('{"verdict":"pass","problems":[]}'), args)).look.verdict).toBe("pass");
    expect((await runChecker(model('{"verdict":"pass","problems":[{"severity":"minor","what":"tiny gap"}]}'), args)).look.verdict).toBe("problems");
    await expect(runChecker(model("nonsense"), args)).rejects.toThrow();
  });
});

describe("thumbnail desk", () => {
  const tools = (renders: unknown[] = []): ThumbTools => ({
    probe: async (_d, times, outDir) => {
      fs.mkdirSync(outDir, { recursive: true });
      return times.map((t) => {
        const f = path.join(outDir, `t${t}.png`);
        fs.writeFileSync(f, "png");
        return f;
      });
    },
    render: async (d, o, out) => {
      renders.push(o);
      fs.writeFileSync(out, "png");
    },
    shrink: async () => ({ mime: "image/jpeg", base64: "AAAA" }),
    contact: async (_f, out) => {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, "c");
    },
    readImage: () => ({ mime: "image/jpeg", base64: "AAAA" }),
  });
  const opts = { t: 14.2, zoom: 1.2, dx: -40, dy: 120, glow: [540, 900], words: ["why", "does", "it", "snap?"], orange: 3 };
  const base = { dir: "", title: "How a tape measure works", hook: "h", from: 5, endStart: 40 };

  it("picks the moment, upper-cases the title, renders, and keeps the first render when the review passes", async () => {
    fs.mkdirSync(dir, { recursive: true });
    const renders: unknown[] = [];
    const seen: ModelRequest[] = [];
    const model: PeModel = {
      complete: async (req) => {
        seen.push(req);
        return { text: seen.length === 1 ? JSON.stringify(opts) : '{"pass":true,"reason":"fine"}', usage: usage(0.02) };
      },
    };
    const r = await runThumbnail(model, { ...base, dir }, tools(renders));
    expect(r.opts.words).toEqual(["WHY", "DOES", "IT", "SNAP?"]);
    expect(renders).toHaveLength(1);
    expect(fs.existsSync(path.join(dir, "thumbnail.png"))).toBe(true);
    expect(seen[0].images).toHaveLength(1);
    expect(r.usage).toHaveLength(2);
  });

  it("adjusts once when the review finds a problem, and keeps the first if the adjustment fails to render", async () => {
    fs.mkdirSync(dir, { recursive: true });
    const renders: unknown[] = [];
    let n = 0;
    const model: PeModel = {
      complete: async () => ({ text: ++n === 1 ? JSON.stringify(opts) : JSON.stringify({ pass: false, reason: "too small", fix: { zoom: 1.6 } }), usage: usage(0.02) }),
    };
    const r = await runThumbnail(model, { ...base, dir }, tools(renders));
    expect(renders).toHaveLength(2);
    expect(r.opts.zoom).toBe(1.6);

    const t = tools();
    let calls = 0;
    t.render = async (_d, _o, out) => {
      if (++calls === 2) throw new Error("boom");
      fs.writeFileSync(out, "first");
    };
    n = 0;
    const r2 = await runThumbnail(model, { ...base, dir }, t);
    expect(r2.opts.zoom).toBe(1.2);
    expect(fs.readFileSync(path.join(dir, "thumbnail.png"), "utf8")).toBe("first");
  });

  it("rejects a title outside 2 to 5 words and clamps the orange word", async () => {
    fs.mkdirSync(dir, { recursive: true });
    const model: PeModel = { complete: async () => ({ text: JSON.stringify({ ...opts, words: ["ONE"] }), usage: usage() }) };
    await expect(runThumbnail(model, { ...base, dir }, tools())).rejects.toThrow(/not valid/);
    expect(cleanOpts({ ...opts, glow: undefined, words: ["a", "b"], orange: 4 } as never).orange).toBe(1);
  });
});

describe("scout desk", () => {
  it("reads the playbook backlog and its list of topics already in the sheet", () => {
    const rows = backlogRows();
    expect(rows.length).toBeGreaterThan(15);
    expect(rows.find((r) => /Tape measure/i.test(r.topic))).toBeTruthy();
    expect(rows.find((r) => /Refrigerator/i.test(r.topic))?.done).toBe(true);
    expect(playbookKnownTopics()).toEqual(expect.arrayContaining(["espresso machine", "thermos"]));
  });

  it("scores in code, drops low scores and repeats, and orders by score", async () => {
    const cand = (topic: string, s: number[]) => ({
      topic,
      pillar: "Hidden",
      slot: "9 AM",
      hook: "How does it know?",
      reason: "everyone has one",
      scores: { familiar: s[0], curiosityGap: s[1], visualReveal: s[2], mechanismDepth: s[3], accuracy: s[4] },
    });
    const model: PeModel = {
      complete: async () => ({
        text: JSON.stringify({
          candidates: [
            cand("How a zipper locks", [2, 1, 2, 1, 1]),
            cand("How a thermos keeps coffee hot", [2, 2, 2, 2, 2]),
            cand("How a stapler bends the staple", [2, 2, 2, 2, 1]),
            cand("How a doorbell rings", [1, 1, 1, 1, 1]),
            cand("How zippers lock", [2, 2, 2, 2, 2]),
          ],
        }),
        usage: usage(0.02),
      }),
    };
    const r = await runScout(model, { count: 5 });
    expect(r.candidates.map((c) => c.topic)).toEqual(["How a stapler bends the staple", "How a zipper locks"]);
    expect(r.candidates[0].score).toBe(9);
    expect(r.checked.playbookList).toBeGreaterThan(10);
  });
});

describe("queue and spend", () => {
  const studioFilm = (root: string, name: string, gate1: string, extra: Record<string, unknown> = {}) => {
    const d = path.join(root, name);
    filmFolder(d);
    fs.writeFileSync(path.join(d, ".pe-studio.json"), JSON.stringify({ origin: "studio", gate1: { status: gate1, at: "t" }, ...extra }));
    return d;
  };

  it("plans only approved studio films whose next stage can run", () => {
    setBatchRootForTests(dir);
    studioFilm(dir, "A approved", "approved");
    studioFilm(dir, "B waiting", "waiting");
    // a film at the sound stage whose mix script is missing: it is skipped, with the reason
    const c = studioFilm(dir, "C blocked", "approved");
    for (const f of ["index.html", "srt.mjs", "sfx.json"]) fs.writeFileSync(path.join(c, f), "x");
    fs.writeFileSync(path.join(c, "sfx.mjs"), `${GENERIC_SFX_MARKER}\n`);
    fs.writeFileSync(path.join(c, "voice", "voice.mp3"), "x");
    const old = path.join(dir, "old film");
    filmFolder(old); // no .pe-studio.json: never queued
    const plan = planQueue();
    expect(plan.films.map((f) => f.name)).toEqual(["A approved"]);
    expect(plan.films[0]).toMatchObject({ nextStage: "voice", voiceChars: SCRIPT.lines.join(" ").length });
    expect(plan.elevenLabsChars).toBe(SCRIPT.lines.join(" ").length);
    // from the voice stage on: the Animator, the checks look and the thumbnail are all still to come
    expect(plan.films[0].roughUsd).toBeCloseTo(0.36, 2);
    expect(plan.roughOpenAiUsd).toBeCloseTo(0.36, 2);
    expect(plan.skipped).toEqual(expect.arrayContaining([{ name: "B waiting", why: "Gate 1 is waiting" }, { name: "C blocked", why: "Sound needs mix.mjs" }]));
  });

  it("refuses to start with nothing to run, and records a failed film without stopping", async () => {
    setBatchRootForTests(dir);
    expect(() => startQueue()).toThrow(RunError);
    // one film whose only open stage is the checks, on a file that is not a video: the run fails, the queue still ends cleanly
    const d = studioFilm(dir, "D qc", "approved");
    for (const f of ["index.html", "mix.mjs", "srt.mjs", "sfx.mjs", "thumbnail.png"]) fs.writeFileSync(path.join(d, f), "x");
    fs.writeFileSync(path.join(d, "voice", "voice.mp3"), "x");
    fs.mkdirSync(path.join(d, "out"), { recursive: true });
    fs.writeFileSync(path.join(d, "out", "mix.wav"), "x");
    fs.writeFileSync(path.join(d, "d-qc.mp4"), "not a video");
    setModelForTests(scripted([OK]));
    expect(nextStage(d)).toBe("qc");
    const q = startQueue(["D qc"]);
    expect(q.films.map((f) => f.name)).toEqual(["D qc"]);
    for (let i = 0; i < 100 && !readQueueDone(dir); i++) await new Promise((r) => setTimeout(r, 100));
    const end = JSON.parse(fs.readFileSync(path.join(dir, ".pe-studio-queue.json"), "utf8"));
    expect(end.finishedAt).toBeTruthy();
    expect(end.films[0].status).toBe("failed");
    expect(readStudioState(d).run?.status).toBe("failed");
  });

  it("counts the month's ElevenLabs characters from the films' voice logs", async () => {
    setBatchRootForTests(dir);
    studioFilm(dir, "E voiced", "approved", { voiceLog: [{ at: new Date().toISOString(), chars: 700 }, { at: "2020-01-01T00:00:00Z", chars: 9999 }] });
    const s = await studioSpend();
    expect(s.elevenLabsChars).toBe(700);
    expect(s.month).toMatch(/^\d{4}-\d{2}$/);
  });
});

function readQueueDone(root: string): boolean {
  try {
    return !!JSON.parse(fs.readFileSync(path.join(root, ".pe-studio-queue.json"), "utf8")).finishedAt;
  } catch {
    return false;
  }
}

describe("stage rules for the studio's own films", () => {
  it("a studio film is redrawn when its script changes, an older film is not", () => {
    filmFolder();
    fs.writeFileSync(path.join(dir, "index.html"), "x");
    fs.writeFileSync(path.join(dir, "sfx.mjs"), "hand-made");
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(dir, "index.html"), old, old);
    expect(stageCurrent(dir, "draw")).toBe(true);
    fs.writeFileSync(path.join(dir, ".pe-studio.json"), JSON.stringify({ origin: "studio" }));
    expect(stageCurrent(dir, "draw")).toBe(false);
  });

  it("the generic sfx.mjs needs sfx.json, the hand-made one does not", () => {
    filmFolder();
    for (const f of ["mix.mjs"]) fs.writeFileSync(path.join(dir, f), "x");
    fs.writeFileSync(path.join(dir, "voice", "voice.mp3"), "x");
    fs.writeFileSync(path.join(dir, "sfx.mjs"), `${GENERIC_SFX_MARKER}\n`);
    expect(stageBlockers(dir, "sound")).toEqual(["sfx.json"]);
    fs.writeFileSync(path.join(dir, "sfx.json"), "{}");
    expect(stageBlockers(dir, "sound")).toEqual([]);
  });
});

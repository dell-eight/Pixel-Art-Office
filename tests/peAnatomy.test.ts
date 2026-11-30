import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildAnatomyPrompt } from "../src/server/pipeline/pocketEngineer/anatomy";
import { applyArtPlan, buildArtPlanPrompt, PeArtPlanSchema } from "../src/server/pipeline/pocketEngineer/artPlan";
import { EDIT_PHRASE, generateAccuracyChecklist, lintPePlanPrompts, lintPePrompt, shotSegment } from "../src/server/pipeline/pocketEngineer/promptLint";
import { renderEpisodePlanMd } from "../src/server/pipeline/pocketEngineer/episodePlan";
import { ConsoleRecorder } from "../src/server/pipeline/recorder";
import { runStateMachinePipeline } from "../src/server/pipeline/stateMachine";
import { MockImageProvider } from "../src/server/providers/mock";
import { PE_MOCK_ART, PE_MOCK_PLAN, PE_MOCK_SHEET } from "../src/server/providers/mock/peFixtures";
import { PE_AVOID_LINE, PE_MASTER_STYLE_PROMPT } from "../src/shared/pocketEngineer";
import { PeEpisodePlanSchema, PePartsSheetSchema } from "../src/shared/schemas";
import { assemblePocketEngineerImagePrompt } from "../src/shared/styleLock";

const sheet = PE_MOCK_SHEET;
const art = () => PeArtPlanSchema.parse(structuredClone(PE_MOCK_ART));
const stems = new Set(PE_MOCK_PLAN.shots.flatMap((s) => s.images));
const ctx = { machine: "Electric Kettle", sheet, allStems: stems };
const entry = (over: Partial<{ stem: string; shot: string; partIds: string[]; editInstruction: string; editOf: string }> = {}) => {
  const shot = over.shot ?? "The sliced electric kettle, the flat heating element highlighted in orange.";
  const stem = over.stem ?? "shot-03";
  const isEnd = stem.endsWith("-end");
  return {
    stem,
    shot,
    partIds: over.partIds ?? ["heating_element"],
    editInstruction: over.editInstruction,
    editOf: over.editOf,
    prompt: assemblePocketEngineerImagePrompt(
      isEnd ? { shot, mode: "edit", editInstruction: over.editInstruction ?? "bubbles rise" } : { shot, mode: "t2i" },
    ),
  };
};
const rules = (e: ReturnType<typeof entry>) => lintPePrompt(e, ctx).map((i) => i.rule);

describe("PePartsSheetSchema", () => {
  it("accepts the mock Electric Kettle sheet", () => {
    expect(PePartsSheetSchema.safeParse(sheet).success).toBe(true);
  });
  it("rejects duplicate ids and connections to unknown parts", () => {
    const dup = structuredClone(sheet);
    dup.parts[1].id = dup.parts[0].id;
    expect(PePartsSheetSchema.safeParse(dup).success).toBe(false);
    const bad = structuredClone(sheet);
    bad.parts[0].connectsTo = ["ghost_part"];
    const r = PePartsSheetSchema.safeParse(bad);
    expect(!r.success && r.error.issues.map((i) => i.message).join()).toMatch(/unknown part "ghost_part"/);
  });
  it("generates the accuracy checklist from parts and must-not-draw", () => {
    const list = generateAccuracyChecklist(sheet);
    expect(list.some((l) => l.includes("heating element") && l.includes("flat under the floor"))).toBe(true);
    expect(list).toContain("Nothing like: circuit board");
  });
});

describe("prompt lint", () => {
  it("passes a clean prompt", () => {
    expect(rules(entry())).toEqual([]);
  });

  it("requires the master style at the start and the avoid line at the end", () => {
    const e = entry();
    expect(rules({ ...e, prompt: e.prompt.replace(PE_MASTER_STYLE_PROMPT, "A nice picture.") })).toContain("master-style");
    expect(rules({ ...e, prompt: e.prompt.replace(PE_AVOID_LINE, "") })).toContain("avoid-line");
  });

  it("requires exactly one orange part", () => {
    expect(rules(entry({ shot: "The sliced electric kettle, the flat heating element under the floor." }))).toContain("one-orange");
    expect(rules(entry({ shot: "The sliced kettle, the heating element in orange and the switch in orange." }))).toContain("one-orange");
  });

  it("requires known parts whose names appear in the shot text", () => {
    expect(rules(entry({ partIds: [] }))).toContain("parts");
    expect(rules(entry({ partIds: ["ghost"] }))).toContain("parts");
    expect(rules(entry({ partIds: ["bimetal_disc"] }))).toContain("parts"); // disc is not mentioned in the shot text
  });

  it("rejects must-not-draw items in the positive text but allows them in the avoid line", () => {
    expect(rules(entry({ shot: "The sliced electric kettle with a circuit board, the heating element highlighted in orange." }))).toContain("must-not-draw");
    const withAvoid = entry();
    expect(withAvoid.prompt.endsWith(PE_AVOID_LINE)).toBe(true);
  });

  it("requires close-ups to be inside the cut-open machine", () => {
    expect(rules(entry({ shot: "Close-up of the heating element highlighted in orange." }))).toContain("close-up");
    expect(rules(entry({ shot: "Close-up inside the cut-open Electric Kettle, the heating element highlighted in orange." }))).not.toContain("close-up");
  });

  it("requires -end images to be edits of their -start image", () => {
    const good = entry({ stem: "shot-05-end", partIds: ["heating_element"], editInstruction: "bubbles rise", editOf: "shot-05-start" });
    expect(rules(good)).toEqual([]);
    expect(rules({ ...good, editOf: undefined as unknown as string })).toContain("edit-of");
    expect(rules({ ...good, prompt: good.prompt.replace(EDIT_PHRASE, "Also:") })).toContain("edit-phrase");
  });

  it("flags banned style words", () => {
    expect(rules(entry({ shot: "A clay model of the kettle, the heating element highlighted in orange." }))).toContain("banned-style");
  });

  it("splits the shot segment out of the prompt", () => {
    expect(shotSegment(entry().prompt)).toBe("The sliced electric kettle, the flat heating element highlighted in orange.");
  });
});

describe("art planning", () => {
  it("assembles a clean prompt for every image of the mock plan (every prompt passes the lint)", () => {
    const { plan, issues } = applyArtPlan(PE_MOCK_PLAN, sheet, art());
    expect(issues).toEqual([]);
    expect(plan.prompts?.gemini).toHaveLength(16);
    for (const p of plan.prompts!.gemini) {
      expect(p.prompt.startsWith(PE_MASTER_STYLE_PROMPT)).toBe(true);
      expect(p.prompt.endsWith(PE_AVOID_LINE)).toBe(true);
    }
    expect(plan.prompts!.gemini.find((p) => p.stem === "shot-05-end")?.editOf).toBe("shot-05-start");
    expect(plan.prompts!.vidu.map((v) => v.shot)).toEqual([5, 6, 8, 9]);
    expect(plan.partsSheet?.parts).toHaveLength(6);
    expect(PeEpisodePlanSchema.safeParse(plan).success).toBe(true);
  });

  it("reports missing prompts, a missing Vidu prompt and a Vidu prompt without 'camera static'", () => {
    const a = art();
    a.images = a.images.filter((i) => i.stem !== "shot-03");
    a.vidu = a.vidu.filter((v) => v.shot !== 5);
    a.vidu[0] = { ...a.vidu[0], prompt: "it moves a lot" };
    const msgs = applyArtPlan(PE_MOCK_PLAN, sheet, a).issues.map((i) => i.message).join("\n");
    expect(msgs).toContain("no Gemini prompt for shot-03");
    expect(msgs).toContain("shot 5 has no Vidu prompt");
    expect(msgs).toMatch(/camera static/);
  });

  it("lints a whole plan", () => {
    const { plan } = applyArtPlan(PE_MOCK_PLAN, sheet, art());
    plan.prompts!.gemini[0] = { ...plan.prompts!.gemini[0], prompt: "no master style here" };
    expect(lintPePlanPrompts(plan, sheet).some((i) => i.stem === "shot-01" && i.rule === "master-style")).toBe(true);
  });

  it("puts the parts sheet and checklist in episode-plan.md", () => {
    const { plan } = applyArtPlan(PE_MOCK_PLAN, sheet, art());
    const md = renderEpisodePlanMd(plan);
    expect(md).toContain("## Parts sheet");
    expect(md).toContain("heating_element");
    expect(md).toContain("**Must never be drawn:**");
    expect(md).toContain("### Gemini (images)");
    expect(md).toContain("- [ ] heating element");
  });

  it("prompts name the plan's machine and parts", () => {
    expect(buildAnatomyPrompt(PE_MOCK_PLAN)).toContain("PE_ANATOMY");
    expect(buildArtPlanPrompt(PE_MOCK_PLAN, sheet)).toContain("heating_element");
  });
});

describe("mock pipeline: Gate 1 -> anatomy -> art planning -> stills -> Gate 2", () => {
  let dir: string;
  let outRoot: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "pao-pe3-"));
    outRoot = path.join(dir, "PE_Outputs");
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("shows the parts sheet stage, writes prompts into episode-plan.md and pauses at Gate 2", async () => {
    const rec = new ConsoleRecorder(false);
    const jobDir = path.join(dir, "job");
    const brief = { topic: "How an electric kettle works", audience: "general", platforms: ["tiktok" as const], tone: "curious", mode: "pocket-engineer" as const, episodeNumber: 1 };
    const opts = { autoApproveGates: false, peOutputRoot: outRoot };

    // Gate 1 pause
    const first = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(first.state).toBe("SCRIPT_REVIEW");

    // Approve Gate 1 and resume
    rec.setGateDecision("SCRIPT_REVIEW", "approved");
    const second = await runStateMachinePipeline(brief, jobDir, rec, opts);
    expect(second.state).toBe("KEYFRAME_REVIEW");
    expect(second.waitingGate).toBe("KEYFRAME_REVIEW");

    const stages = rec.events.filter((e) => e.kind === "stage:start").map((e) => e.stage);
    expect(stages).toEqual(["BRIEFED", "SCRIPTING", "ANATOMY", "ART_PLANNING", "ILLUSTRATING"]);

    const plan = JSON.parse(await readFile(path.join(jobDir, "episode-plan.json"), "utf8"));
    expect(plan.partsSheet.parts.length).toBeGreaterThanOrEqual(3);
    expect(lintPePlanPrompts(PeEpisodePlanSchema.parse(plan), PePartsSheetSchema.parse(plan.partsSheet))).toEqual([]);
    expect(await readFile(path.join(jobDir, "episode-plan.md"), "utf8")).toContain("## Parts sheet");
    expect(existsSync(path.join(jobDir, "images", "shot-01.png"))).toBe(true);
    expect(MockImageProvider).toBeDefined();
  }, 120_000);
});

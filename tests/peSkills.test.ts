import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMPLOYEE_CHECKLISTS } from "../src/shared/checklists";
import { PE_CTA_LINE, PE_HASHTAGS, PE_MASTER_STYLE_PROMPT, PE_VOICE_SETTINGS } from "../src/shared/pocketEngineer";
import { PE_CHECKLISTS, PE_SKILLS, PE_SKILL_VERSION } from "../src/shared/pocketEngineerSkills";
import { ROLES } from "../src/shared/roster";

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const STALE = [/30 seconds/i, /25[–-]35/, /20[–-]35/, /(?:about|at) -16 LUFS/i, /4-beat/i, /K0\b/];

describe("Pocket Engineer playbook skills (v2)", () => {
  it("has a skill and a checklist for all 8 roles", () => {
    for (const r of ROLES) {
      expect(PE_SKILLS[r], r).toBeDefined();
      expect(PE_SKILLS[r].prompt.length).toBeGreaterThan(200);
      expect(EMPLOYEE_CHECKLISTS[r].length).toBeGreaterThanOrEqual(4);
    }
    expect(EMPLOYEE_CHECKLISTS).toBe(PE_CHECKLISTS);
    expect(PE_SKILL_VERSION).toBe(2);
  });

  it("contains no stale 30-second / 4-beat / -16 LUFS content", () => {
    const all = [...Object.values(PE_SKILLS).map((s) => s.prompt), ...Object.values(EMPLOYEE_CHECKLISTS).flat()].join("\n");
    for (const re of STALE) expect(all, String(re)).not.toMatch(re);
    expect(read("src/server/pipeline/skills.ts")).not.toMatch(/30 seconds/);
  });

  it("encodes the series facts from the single constants home", () => {
    expect(PE_SKILLS.scriptwriter.prompt).toContain(PE_CTA_LINE);
    expect(PE_SKILLS.scriptwriter.prompt).toMatch(/exactly 10 shots/i);
    expect(PE_SKILLS.artDirector.prompt).toContain(PE_MASTER_STYLE_PROMPT);
    expect(PE_SKILLS.socialManager.prompt).toContain(PE_HASHTAGS.join(" "));
    expect(PE_SKILLS.voiceActor.params).toMatchObject({
      stability: PE_VOICE_SETTINGS.stability,
      similarity: PE_VOICE_SETTINGS.similarity,
      style: 0,
      speed: 1,
    });
    expect(PE_SKILLS.editor.params).toMatchObject({ audio_lufs: -14, audio_floor_lufs: -16 });
  });

  it("seed writes v2 as the active version and keeps v1", () => {
    const seed = read("prisma/seed.ts");
    expect(seed).toContain("PE_SKILL_VERSION");
    expect(seed).toMatch(/activeVersion: PE_SKILL_VERSION/);
    expect(seed).toMatch(/version: 1,/); // v1 still seeded
  });

  it("docs/employee_skills.md describes the playbook", () => {
    const doc = read("docs/employee_skills.md");
    for (const re of STALE) expect(doc, String(re)).not.toMatch(re);
    expect(doc).toContain(PE_CTA_LINE);
  });
});

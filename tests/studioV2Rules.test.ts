import { describe, expect, it } from "vitest";
import { RESOURCES } from "../src/server/studio/resources";
import { PUBLISH_CHECKLIST, DEPTS, DEPT_INFO, STAGE_INFO, STAGES, CODE_FILM_MODES, MANUAL_MODES } from "../src/shared/studio/model";
import { addDays, dayStart, monthSpan, partsIn } from "../src/shared/studio/time";
import { PILLAR_TO_CATEGORY } from "../src/server/studio/core";

const guard = RESOURCES.publishing.guard!;
const all = Object.fromEntries(PUBLISH_CHECKLIST.map((c) => [c.id, true]));

describe("publishing status rules", () => {
  it("lets a record go back to draft or be marked failed at any time", () => {
    expect(guard({ checklistJson: "{}" }, { status: "draft" })).toBeNull();
    expect(guard({ checklistJson: "{}" }, { status: "failed" })).toBeNull();
    expect(guard({}, { caption: "only a caption change" })).toBeNull();
  });
  it("needs the whole checklist before ready or scheduled, and names what is missing", () => {
    const why = guard({ checklistJson: JSON.stringify({ video: true }) }, { status: "ready" });
    expect(why).toMatch(/Audio checked/);
    expect(why).not.toMatch(/Video checked/);
    expect(guard({ checklistJson: "{}" }, { status: "ready", checklist: all })).toBeNull();
  });
  it("needs a date to be scheduled and never lets PATCH mark a post published", () => {
    expect(guard({ checklistJson: JSON.stringify(all), scheduledAt: null }, { status: "scheduled" })).toMatch(/date and time/);
    expect(guard({ checklistJson: JSON.stringify(all), scheduledAt: new Date() }, { status: "scheduled" })).toBeNull();
    expect(guard({ checklistJson: JSON.stringify(all) }, { status: "published" })).toMatch(/Mark as published/);
  });
});

describe("pipeline and office definitions", () => {
  it("every stage belongs to a department and every department has a module", () => {
    for (const s of STAGES) expect(DEPTS, s).toContain(STAGE_INFO[s].dept);
    for (const d of DEPTS) expect(DEPT_INFO[d].href, d).toMatch(/^\/studio/);
    expect(DEPTS).toHaveLength(9);
  });
  it("code-drawn films skip the generation stages; a manual video skips none", () => {
    expect(CODE_FILM_MODES.images).toBe("not_used");
    expect(CODE_FILM_MODES.video_gen).toBe("not_used");
    expect(Object.values(MANUAL_MODES).every((m) => m === "manual")).toBe(true);
  });
  it("maps the playbook pillars to idea categories", () => {
    expect(Object.keys(PILLAR_TO_CATEGORY).sort()).toEqual(["Everyday", "Hidden", "Knows", "Magic", "Secrets"]);
  });
});

describe("calendar maths in the studio timezone", () => {
  const TZ = "Asia/Manila";
  it("adds days keeping the wall-clock time, across a month end", () => {
    const d = new Date("2026-12-31T01:00:00Z"); // 09:00 Manila
    expect(partsIn(addDays(d, 1, TZ), TZ)).toMatchObject({ y: 2027, m: 1, d: 1, h: 9 });
    expect(partsIn(addDays(d, -31, TZ), TZ)).toMatchObject({ m: 11, d: 30, h: 9 });
  });
  it("finds the start of a day and the length of a month", () => {
    expect(dayStart(new Date("2026-12-02T20:00:00Z"), TZ).toISOString()).toBe("2026-12-02T16:00:00.000Z");
    expect(monthSpan(new Date("2026-02-10T00:00:00Z"), TZ).days).toBe(28);
    expect(monthSpan(new Date("2028-02-10T00:00:00Z"), TZ).days).toBe(29);
    expect(partsIn(monthSpan(new Date("2026-12-15T00:00:00Z"), TZ).start, TZ)).toMatchObject({ d: 1, wd: 1 }); // Tuesday 1 Dec 2026
  });
});

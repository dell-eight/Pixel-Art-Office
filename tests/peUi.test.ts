import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { peEpisodeLabel } from "../src/shared/peLabel";

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");

describe("Ep N · machine labels", () => {
  it("builds the label from a Pocket Engineer brief", () => {
    expect(peEpisodeLabel(JSON.stringify({ mode: "pocket-engineer", episodeNumber: 3, machine: "Padlock" }))).toBe("Ep 3 · Padlock");
    expect(peEpisodeLabel(JSON.stringify({ mode: "pocket-engineer", episodeNumber: 3 }))).toBe("Ep 3");
    expect(peEpisodeLabel(JSON.stringify({ mode: "pocket-engineer", machine: "Padlock" }))).toBe("Padlock");
  });

  it("is null for other modes and bad input", () => {
    expect(peEpisodeLabel(JSON.stringify({ mode: "standard", episodeNumber: 3, machine: "x" }))).toBeNull();
    expect(peEpisodeLabel("not json")).toBeNull();
    expect(peEpisodeLabel(null)).toBeNull();
    expect(peEpisodeLabel(undefined)).toBeNull();
  });

  it("shows on the job cards and in the header", () => {
    expect(read("src/components/views/PipelineKanbanView.tsx")).toContain('data-testid="job-episode-label"');
    expect(read("src/components/layout/Header.tsx")).toContain("episodeLabel");
    expect(read("src/app/page.tsx")).toContain("peEpisodeLabel(j.briefJson)");
  });
});

describe("desk inspectors for Pocket Engineer jobs", () => {
  const floor = read("src/components/views/OfficeFloorView.tsx");

  it("adds PARTS to Dan, EDIT KIT and EXPORT CHECK to Eve, and CLIPS (credits) to Kai, only for PE jobs", () => {
    expect(floor).toContain('if (role === "artDirector") return ["parts"]');
    expect(floor).toContain('if (role === "editor") return ["kit", "export"]');
    expect(floor).toContain('if (role === "animator") return ["clips"]');
    expect(floor).toContain('if (mode !== "pocket-engineer") return []');
    expect(floor).toContain("PePartsSheetView");
    expect(floor).toContain("PeEditKitPanel");
    expect(floor).toContain("PeExportPanel");
    expect(floor).toContain("PeClipCredits");
  });

  it("shows Eve's waiting bubble for AWAITING_EDIT", () => {
    expect(read("src/app/page.tsx")).toContain("Edit kit ready — drop your CapCut export here.");
  });

  it("has a kanban column for each new state", () => {
    const kb = read("src/components/views/PipelineKanbanView.tsx");
    for (const s of ["ANATOMY", "CLIP_REVIEW", "AWAITING_EDIT"]) expect(kb).toContain(`state: "${s}"`);
  });
});

describe("legacy modes and docs", () => {
  it("keeps Standard and Build-Up, collapsed behind a Legacy toggle", () => {
    const modal = read("src/components/layout/NewReelModal.tsx");
    expect(modal).toContain('data-testid="legacy-toggle"');
    expect(modal).toContain('handleModeChange("standard")');
    expect(modal).toContain('handleModeChange("build-up")');
    expect(read("src/server/pipeline/stateMachine.ts")).toContain('brief.mode === "build-up"'); // the legacy path is untouched
  });

  it("documents the Pocket Engineer pipeline, with every state, and the 2.0.0 changelog", () => {
    const arch = read("docs/ARCHITECTURE.md");
    for (const s of ["BRIEFED", "SCRIPTING", "SCRIPT_REVIEW", "ANATOMY", "ART_PLANNING", "ILLUSTRATING", "KEYFRAME_REVIEW", "ANIMATING", "CLIP_REVIEW", "VOICING", "EDITING", "AWAITING_EDIT", "FINAL_REVIEW", "SOCIAL", "READY_TO_POST", "DONE"]) {
      expect(arch, s).toContain(s);
    }
    expect(read("CHANGELOG.md")).toContain("## [2.0.0] - Pocket Engineer workflow");
    expect(read("README.md")).toContain("Pocket Engineer mode (default)");
    expect(read("README.md")).not.toContain("6,000");
  });
});

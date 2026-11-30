import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");

describe("New Reel mode default + job card badge", () => {
  it("defaults New Reel to Pocket Engineer (58s) and keeps Standard and Build-Up selectable behind a Legacy toggle", () => {
    const src = read("src/components/layout/NewReelModal.tsx");
    expect(src).toMatch(/useState<"standard" \| "build-up" \| "pocket-engineer">\("pocket-engineer"\)/);
    expect(src).toMatch(/useState\(58\)/);
    expect(src).toContain('data-testid="legacy-toggle"');
    expect(src).toContain('handleModeChange("build-up")');
    expect(src).toContain('handleModeChange("standard")');
  });

  it("shows the selected mode on the job card and passes job.mode through", () => {
    const card = read("src/components/views/PipelineKanbanView.tsx");
    expect(card).toContain('data-testid="job-mode-badge"');
    expect(card).toMatch(/Build-Up/);
    const page = read("src/app/page.tsx");
    expect(page).toMatch(/mode: j\.mode \?\? "standard"/);
  });
});

import { describe, expect, it } from "vitest";
import { buildCapcutOps, parseSrt, ORANGE } from "../src/server/pipeline/pocketEngineer/capcutDraft";
import type { PeEditRow } from "../src/server/pipeline/pocketEngineer/editKit";

const SRT = `1
00:00:00,000 --> 00:00:00,400
Every

2
00:00:00,400 --> 00:00:00,900
switch,
`;

const row = (n: number, s: number, e: number, kw = ""): PeEditRow => ({
  n, timeIn: "", timeOut: "", startSec: s, endSec: e, imagesUsed: "", kind: "still", action: "", fileEdits: "",
  narration: "", onScreenCaption: "", orangeKeywords: kw, sfx: "",
});

describe("capcut draft ops", () => {
  it("parses word-per-cue SRT", () => {
    const c = parseSrt(SRT);
    expect(c).toHaveLength(2);
    expect(c[1]).toEqual({ startSec: 0.4, endSec: 0.9, text: "switch," });
  });

  it("builds audio, shots, orange keyword captions and the end card", () => {
    const plan = {
      episodeNumber: 3,
      machine: "Toaster",
      shots: [
        { index: 1, kind: "still", images: ["shot-01"], onScreenCaption: "Toaster" },
        { index: 2, kind: "hardcut", images: ["shot-02-start", "shot-02-end"] },
      ],
    } as never;
    const ops = buildCapcutOps({
      plan,
      rows: [row(1, 0, 1, "switch"), row(2, 1, 3)],
      episodeDir: "C:/out/Episode 3",
      outputRoot: "C:/out",
      clips: null,
      captions: parseSrt(SRT),
      onScreenTrack: 5,
      draft: "d",
    });
    expect(ops[0].tool).toBe("capcut_add_audio");
    expect(ops.filter((o) => o.tool === "capcut_add_image")).toHaveLength(3); // still + 2 hardcut halves
    const texts = ops.filter((o) => o.tool === "capcut_add_text");
    expect(texts.find((o) => o.args.text === "switch,")?.args.color).toBe(ORANGE);
    expect(texts.find((o) => o.args.text === "Every")?.args.color).toBe("#FFFFFF");
    expect(texts[texts.length - 1].args.atSec).toBe(3); // end card after the last shot
    expect(texts.find((o) => o.args.text === "Toaster")?.args.trackIndex).toBe(5);
  });
});

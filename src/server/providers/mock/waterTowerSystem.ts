import type { SystemGraph } from "@/shared/schemas";

/**
 * A known-good connected water-supply system on the 2160x3840 canvas.
 * Used as the MOCK_MODE layout and as the "good graph" in validator tests.
 * Ground line y=2000. House is the scale reference (height 600).
 */
export const WATER_TOWER_SYSTEM: SystemGraph = {
  canvas: { width: 2160, height: 3840 },
  groundY: 2000,
  source: { name: "river reservoir", x: 140, y: 2160 },
  sink: { name: "house tap", x: 1820, y: 2000 },
  parts: [
    {
      id: "house", name: "house", kind: "house", layer: "ground",
      bbox: { x: 1560, y: 1400, w: 520, h: 600 },
      ports: [{ name: "tap", x: 1820, y: 2000 }],
      connectsTo: [],
    },
    {
      id: "intake", name: "intake pipe", kind: "pipe", layer: "underground", beat: 0, sfxTag: "whoosh",
      bbox: { x: 140, y: 2130, w: 300, h: 60 },
      ports: [{ name: "in", x: 140, y: 2160 }, { name: "out", x: 440, y: 2160 }],
      connectsTo: [{ partId: "source", fromPort: "in", toPort: "out" }],
    },
    {
      id: "plant", name: "treatment plant", kind: "plant", layer: "underground", beat: 1, sfxTag: "clunk",
      bbox: { x: 440, y: 2060, w: 360, h: 260 },
      ports: [{ name: "in", x: 440, y: 2160 }, { name: "out", x: 800, y: 2160 }],
      connectsTo: [{ partId: "intake", fromPort: "in", toPort: "out" }],
    },
    {
      id: "pump", name: "booster pump", kind: "pump", layer: "underground", beat: 2, sfxTag: "clunk",
      bbox: { x: 800, y: 2100, w: 220, h: 180 },
      ports: [{ name: "in", x: 800, y: 2160 }, { name: "out", x: 1020, y: 2160 }],
      connectsTo: [{ partId: "plant", fromPort: "in", toPort: "out" }],
    },
    {
      id: "main", name: "main pipe", kind: "pipe", layer: "underground", beat: 3, sfxTag: "clunk",
      bbox: { x: 1020, y: 2130, w: 700, h: 60 },
      ports: [
        { name: "in", x: 1020, y: 2160 },
        { name: "tee", x: 1300, y: 2160 },
        { name: "valve", x: 1500, y: 2160 },
        { name: "out", x: 1720, y: 2160 },
      ],
      connectsTo: [{ partId: "pump", fromPort: "in", toPort: "out" }],
    },
    {
      id: "riser", name: "riser pipe", kind: "pipe", layer: "underground", beat: 4, sfxTag: "clunk",
      bbox: { x: 1270, y: 2000, w: 60, h: 160 },
      ports: [{ name: "bottom", x: 1300, y: 2160 }, { name: "top", x: 1300, y: 2000 }],
      connectsTo: [{ partId: "main", fromPort: "bottom", toPort: "tee" }],
    },
    {
      id: "tower", name: "water tower", kind: "tower", layer: "ground", beat: 5, sfxTag: "clunk",
      bbox: { x: 1100, y: 800, w: 400, h: 1200 },
      ports: [{ name: "base", x: 1300, y: 2000 }],
      connectsTo: [{ partId: "riser", fromPort: "base", toPort: "top" }],
    },
    {
      id: "valve", name: "pressure valve", kind: "valve", layer: "underground", beat: 6, sfxTag: "pop",
      bbox: { x: 1500, y: 2120, w: 80, h: 80 },
      ports: [{ name: "in", x: 1500, y: 2160 }, { name: "out", x: 1580, y: 2160 }],
      connectsTo: [{ partId: "main", fromPort: "in", toPort: "valve" }],
    },
    {
      id: "service", name: "service line", kind: "pipe", layer: "underground", beat: 7, sfxTag: "clunk",
      bbox: { x: 1720, y: 2130, w: 100, h: 60 },
      ports: [{ name: "in", x: 1720, y: 2160 }, { name: "out", x: 1820, y: 2160 }],
      connectsTo: [{ partId: "main", fromPort: "in", toPort: "out" }],
    },
    {
      id: "feed", name: "house feed", kind: "pipe", layer: "underground", beat: 8, sfxTag: "splash",
      bbox: { x: 1790, y: 2000, w: 60, h: 160 },
      ports: [{ name: "bottom", x: 1820, y: 2160 }, { name: "top", x: 1820, y: 2000 }],
      connectsTo: [
        { partId: "service", fromPort: "bottom", toPort: "out" },
        { partId: "sink", fromPort: "top", toPort: "in" },
      ],
    },
  ],
  flowPaths: [
    {
      id: "supply", medium: "water", terminal: "sink",
      points: [
        { x: 140, y: 2160 }, { x: 440, y: 2160 }, { x: 800, y: 2160 }, { x: 1020, y: 2160 },
        { x: 1500, y: 2160 }, { x: 1580, y: 2160 }, { x: 1720, y: 2160 }, { x: 1820, y: 2160 },
        { x: 1820, y: 2000 },
      ],
    },
    {
      id: "tower-fill", medium: "water", terminal: "tower",
      points: [{ x: 140, y: 2160 }, { x: 1300, y: 2160 }, { x: 1300, y: 2000 }, { x: 1300, y: 900 }],
    },
  ],
};

/** Narration for the 9 beats; each names the part it reveals verbatim. Casual, short sentences. */
export const WATER_TOWER_NARRATION: string[] = [
  "Ever wonder how water gets to your tap? It starts at a river, and an intake pipe pulls it in.",
  "Next, the water goes through a treatment plant. That's where it gets cleaned up so it's safe to drink.",
  "Now it needs a push. A booster pump gives it the pressure to keep moving.",
  "From there it runs into the main pipe, which is the big highway running under the road.",
  "Here's the clever part. A riser pipe branches off the main and heads straight up.",
  "It feeds a water tower. The tower stores water high up, so gravity does the pushing for you.",
  "A pressure valve sits on the main to keep the flow steady, so nothing slams or bursts.",
  "Then a service line splits off toward your street. It's much smaller than the main.",
  "And the house feed carries it up into your home. Turn the tap, and there it is.",
];

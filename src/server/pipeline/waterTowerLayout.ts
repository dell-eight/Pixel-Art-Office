import type { Script, SystemGraph } from "@/shared/schemas";

/**
 * Builds a physically connected system graph for a water tower explainer reel,
 * mapping the script's beats to the system parts so that every beat reveals exactly
 * one part in physical connected order from source to sink.
 */
export function buildWaterTowerSystemForScript(script: Script): SystemGraph {
  const groundY = 2000;

  // 10 canonical beats for water tower:
  // Beat 1: well pump
  // Beat 2: second giant pump
  // Beat 3: relief valves
  // Beat 4: ground tank
  // Beat 5: steel legs
  // Beat 6: concrete pilings
  // Beat 7: central riser
  // Beat 8: internal feed pipe
  // Beat 9: steel dome
  // Beat 10: breather vents

  return {
    canvas: { width: 2160, height: 3840 },
    groundY,
    source: { name: "well source", x: 140, y: 2160 },
    sink: { name: "house tap", x: 1820, y: 2000 },
    parts: [
      {
        id: "house",
        name: "house",
        kind: "house",
        layer: "ground",
        bbox: { x: 1560, y: 1400, w: 520, h: 600 },
        ports: [{ name: "tap", x: 1820, y: 2000 }],
        connectsTo: [],
      },
      // Beat 1: well pump
      {
        id: "p1",
        name: "well pump",
        kind: "pump",
        layer: "underground",
        beat: 1,
        sfxTag: "clunk",
        bbox: { x: 140, y: 2100, w: 180, h: 120 },
        ports: [
          { name: "in", x: 140, y: 2160 },
          { name: "out", x: 320, y: 2160 },
        ],
        connectsTo: [{ partId: "source", fromPort: "in", toPort: "out" }],
      },
      // Beat 2: second giant pump
      {
        id: "p2",
        name: "second giant pump",
        kind: "pump",
        layer: "underground",
        beat: 2,
        sfxTag: "clunk",
        bbox: { x: 320, y: 2080, w: 200, h: 160 },
        ports: [
          { name: "in", x: 320, y: 2160 },
          { name: "out", x: 520, y: 2160 },
        ],
        connectsTo: [{ partId: "p1", fromPort: "in", toPort: "out" }],
      },
      // Beat 3: relief valves
      {
        id: "p3",
        name: "relief valves",
        kind: "valve",
        layer: "underground",
        beat: 3,
        sfxTag: "pop",
        bbox: { x: 520, y: 2120, w: 80, h: 80 },
        ports: [
          { name: "in", x: 520, y: 2160 },
          { name: "out", x: 600, y: 2160 },
        ],
        connectsTo: [{ partId: "p2", fromPort: "in", toPort: "out" }],
      },
      // Beat 4: big ground tank
      {
        id: "p4",
        name: "big ground tank",
        kind: "tank",
        layer: "underground",
        beat: 4,
        sfxTag: "clunk",
        bbox: { x: 600, y: 2020, w: 260, h: 200 },
        ports: [
          { name: "in", x: 600, y: 2160 },
          { name: "out", x: 860, y: 2160 },
        ],
        connectsTo: [{ partId: "p3", fromPort: "in", toPort: "out" }],
      },
      // Underground pipe connecting ground tank to tower area
      {
        id: "tank_main",
        name: "tank main",
        kind: "pipe",
        layer: "underground",
        bbox: { x: 860, y: 2000, w: 240, h: 160 },
        diameter: 60,
        ports: [
          { name: "in", x: 860, y: 2160 },
          { name: "out", x: 1100, y: 2000 },
        ],
        connectsTo: [{ partId: "p4", fromPort: "in", toPort: "out" }],
      },
      // Beat 6: concrete pilings
      {
        id: "p6",
        name: "concrete pilings",
        kind: "support",
        layer: "underground",
        beat: 6,
        sfxTag: "clunk",
        bbox: { x: 920, y: 2000, w: 360, h: 140 },
        ports: [{ name: "top", x: 1100, y: 2000 }],
        connectsTo: [],
      },
      // Beat 5: steel legs
      {
        id: "p5",
        name: "steel legs",
        kind: "support",
        layer: "ground",
        beat: 5,
        sfxTag: "clunk",
        bbox: { x: 920, y: 1100, w: 360, h: 900 },
        ports: [
          { name: "base", x: 1100, y: 2000 },
          { name: "top", x: 1100, y: 1100 },
        ],
        connectsTo: [{ partId: "p6", fromPort: "base", toPort: "top" }],
      },
      // Beat 7: giant central riser
      {
        id: "p7",
        name: "giant central riser",
        kind: "pipe",
        layer: "ground",
        beat: 7,
        sfxTag: "clunk",
        bbox: { x: 1050, y: 1100, w: 100, h: 900 },
        diameter: 80,
        ports: [
          { name: "bottom", x: 1100, y: 2000 },
          { name: "top", x: 1100, y: 1100 },
        ],
        connectsTo: [{ partId: "tank_main", fromPort: "bottom", toPort: "out" }],
      },
      // Beat 8: internal feed pipe
      {
        id: "p8",
        name: "internal feed pipe",
        kind: "pipe",
        layer: "ground",
        beat: 8,
        sfxTag: "clunk",
        bbox: { x: 1070, y: 1100, w: 60, h: 900 },
        diameter: 60,
        ports: [
          { name: "in", x: 1100, y: 2000 },
          { name: "out", x: 1100, y: 1100 },
        ],
        connectsTo: [{ partId: "p7", fromPort: "in", toPort: "bottom" }],
      },
      // Beat 9: steel dome
      {
        id: "p9",
        name: "steel dome",
        kind: "tank",
        layer: "above",
        beat: 9,
        sfxTag: "clunk",
        bbox: { x: 920, y: 500, w: 360, h: 600 },
        ports: [
          { name: "fill", x: 1100, y: 1100 },
          { name: "discharge", x: 1100, y: 1100 },
          { name: "vent_port", x: 1100, y: 500 },
        ],
        connectsTo: [{ partId: "p8", fromPort: "fill", toPort: "out" }],
      },
      // Beat 10: screened breather vents
      {
        id: "p10",
        name: "screened breather vents",
        kind: "support",
        layer: "above",
        beat: 10,
        sfxTag: "whoosh",
        bbox: { x: 1070, y: 440, w: 60, h: 60 },
        ports: [{ name: "mount", x: 1100, y: 500 }],
        connectsTo: [{ partId: "p9", fromPort: "mount", toPort: "vent_port" }],
      },
      // Downpipe from steel dome to underground
      {
        id: "tower_downpipe",
        name: "tower downpipe",
        kind: "pipe",
        layer: "ground",
        bbox: { x: 1130, y: 1100, w: 60, h: 900 },
        diameter: 60,
        ports: [
          { name: "top", x: 1100, y: 1100 },
          { name: "bottom", x: 1100, y: 2000 },
        ],
        connectsTo: [{ partId: "p9", fromPort: "top", toPort: "discharge" }],
      },
      // Delivery pipe from tower downpipe to house tap
      {
        id: "delivery",
        name: "delivery pipe",
        kind: "pipe",
        layer: "underground",
        sfxTag: "splash",
        bbox: { x: 1100, y: 2000, w: 720, h: 60 },
        diameter: 60,
        ports: [
          { name: "in", x: 1100, y: 2000 },
          { name: "out", x: 1820, y: 2000 },
        ],
        connectsTo: [
          { partId: "tower_downpipe", fromPort: "in", toPort: "bottom" },
          { partId: "sink", fromPort: "out", toPort: "in" },
        ],
      },
    ],
    flowPaths: [
      {
        id: "supply",
        medium: "water",
        terminal: "sink",
        points: [
          { x: 140, y: 2160 },
          { x: 320, y: 2160 },
          { x: 520, y: 2160 },
          { x: 600, y: 2160 },
          { x: 860, y: 2160 },
          { x: 1100, y: 2160 },
          { x: 1100, y: 2000 },
          { x: 1100, y: 1100 },
          { x: 1100, y: 2000 },
          { x: 1820, y: 2000 },
        ],
      },
    ],
  };
}

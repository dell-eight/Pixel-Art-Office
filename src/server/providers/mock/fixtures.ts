import type { Role } from "@/shared/roster";
import { systemToLayoutParts, type ArtPlan, type ProducerPlan, type Script, type Social } from "@/shared/schemas";
import { WATER_TOWER_NARRATION, WATER_TOWER_SYSTEM } from "./waterTowerSystem";
import {
  FLAT_CUTAWAY_NEGATIVE,
  FLAT_CUTAWAY_STYLE,
  FLAT_CUTAWAY_WORKER_STYLE,
} from "@/shared/styleLock";

/**
 * Offline fixtures returned by the mock TextProvider, one per text role.
 * Shape matches the zod schemas in src/shared/schemas.ts.
 */
const producer: ProducerPlan = {
  workingTitle: "Building the perfect home office",
  angle: "Each fix creates the next need - a side-on flat cutaway that reveals underground systems one object at a time.",
  targetSeconds: 24,
  beatCount: 4,
};

const script: Script = {
  title: "The Perfect Home Office (in 24 seconds)",
  hook: "Your home office is missing four things.",
  beats: [
    {
      index: 0,
      you_do: "sit down at an empty desk",
      problem: "your back hurts after an hour",
      so_you_add: "an ergonomic chair",
      narration: "You sit down at an empty desk, but your back hurts after an hour, so you add an ergonomic chair.",
      seconds: 6,
    },
    {
      index: 1,
      you_do: "work late into the night",
      problem: "the room is too dark",
      so_you_add: "a desk lamp",
      narration: "You work late into the night, but the room is too dark, so you add a desk lamp.",
      seconds: 6,
    },
    {
      index: 2,
      you_do: "jump on video calls",
      problem: "your voice echoes off the floor",
      so_you_add: "a thick rug",
      narration: "You jump on video calls, but your voice echoes off the floor, so you add a thick rug.",
      seconds: 6,
    },
    {
      index: 3,
      you_do: "stare at the screen all day",
      problem: "the air feels stale",
      so_you_add: "a big green plant",
      narration: "You stare at the screen all day, but the air feels stale, so you add a big green plant.",
      seconds: 6,
    },
  ],
};

const artPlan: ArtPlan = {
  style: FLAT_CUTAWAY_STYLE,
  styleBible: {
    palette: [
      { name: "Warm Cream Wall", hex: "#F2E8CF" },
      { name: "Sandstone Floor", hex: "#D9C5A0" },
      { name: "Walnut Desk", hex: "#8B5A2B" },
      { name: "Terracotta Accent", hex: "#E4572E" },
      { name: "Amber Glow", hex: "#F3A712" },
      { name: "Sage Leaf", hex: "#2A9D8F" },
    ],
    lighting: "Light even lighting, clean flat shading, no depth of field, no harsh shadows",
    camera: "Exact side-on orthographic cross-section, camera perfectly level, zero perspective, 9:16 vertical frame with 8% safe top/bottom margins",
    propsAndCharacters: [
      "Ground cut open showing flat brown soil layer with subtle texture",
      "Above ground: flat grey road/concrete, green grass, simple house with orange tile roof and blue shutters, bright blue sky with a few soft white clouds, simple tree",
      `Characters: ${FLAT_CUTAWAY_WORKER_STYLE}`,
      "Smooth rigid materials (concrete, metal, plastic pipes)",
    ],
    negativePrompt: FLAT_CUTAWAY_NEGATIVE,
  },
  seed: 42016,
  k0Prompt:
    "Simple 3D render like an educational explainer animation. Exact side-on orthographic cross-section of ground and cabin setup with flat brown soil and green grass, 9:16 vertical, smooth rigid materials.",
  edits: [
    {
      beatIndex: 0,
      addObject: "ergonomic chair",
      instruction: "Add an ergonomic office chair at the desk. Change nothing else.",
      actors: [
        {
          name: "worker_ian",
          type: "character",
          zIndex: 20,
          loop: false,
          path: [
            { x: 300, y: 1200, t: 0, pose: "idle" },
            { x: 450, y: 1200, t: 3, pose: "walk", easing: "ease-in-out" },
            { x: 500, y: 1180, t: 6, pose: "point" },
          ],
        },
      ],
    },
    {
      beatIndex: 1,
      addObject: "desk lamp",
      instruction: "Add a warm amber desk lamp on the desk. Change nothing else.",
      actors: [
        {
          name: "lamp_fixture",
          type: "object",
          zIndex: 15,
          dropBounce: true,
          sfxSyncTag: "clunk",
          path: [
            { x: 520, y: 600, t: 0, rotationDeg: -15 },
            { x: 520, y: 980, t: 2.5, rotationDeg: 0, easing: "bounce" },
          ],
        },
      ],
    },
    {
      beatIndex: 2,
      addObject: "rug",
      instruction: "Add a thick round rug under the desk. Change nothing else.",
      actors: [
        {
          name: "water_cleanse",
          type: "fluid",
          zIndex: 5,
          loop: true,
          path: [{ x: 200, y: 1100, t: 0 }],
          fluidArea: {
            x: 200,
            y: 1100,
            width: 680,
            height: 250,
            startLevel: 0,
            endLevel: 0.8,
            flowDirection: "right",
          },
        },
      ],
    },
    {
      beatIndex: 3,
      addObject: "plant",
      instruction: "Add a big green potted plant in the corner. Change nothing else.",
      actors: [
        {
          name: "air_sparkles",
          type: "particle",
          zIndex: 25,
          loop: true,
          particleKind: "bubbles",
          path: [
            { x: 540, y: 1300, t: 0 },
            { x: 540, y: 1000, t: 5, easing: "linear" },
          ],
        },
      ],
    },
  ],
  layout: {
    beatActors: {
      "0": [
        {
          name: "worker_ian",
          type: "character",
          zIndex: 20,
          loop: false,
          path: [
            { x: 300, y: 1200, t: 0, pose: "idle" },
            { x: 450, y: 1200, t: 3, pose: "walk", easing: "ease-in-out" },
            { x: 500, y: 1180, t: 6, pose: "point" },
          ],
        },
      ],
    },
  },
};

const disclosure = "Made with AI: visuals and voice are AI-generated.";
const social: Social = {
  posts: [
    {
      platform: "tiktok",
      caption: "Stop scrolling! Your home office is missing these 4 essentials 👀 Which one do you need most?",
      hashtags: ["#homeoffice", "#wfh", "#desksetup", "#productivity"],
      pinnedComment: "Links to everything featured are pinned in our profile!",
      aiDisclosure: disclosure,
      aiLabelFlag: true,
    },
    {
      platform: "instagram",
      caption: "Stop scrolling! Transform your productivity with this cozy home office aesthetic. Save this for your weekend redesign ✨",
      hashtags: ["#homeoffice", "#wfhlife", "#desksetup", "#interiorstyling", "#workspace"],
      pinnedComment: "Drop a comment with your favorite desk upgrade below 👇",
      aiDisclosure: disclosure,
      aiLabelFlag: true,
    },
    {
      platform: "youtube",
      title: "4 Desk Upgrades You Actually Need in 2026",
      caption: "Stop scrolling! 4 essential upgrades for the ultimate home office productivity setup.\n\nSubscribe for daily creator workspace setups and desk inspiration!",
      hashtags: ["#shorts", "#desksetup", "#homeoffice", "#productivity"],
      pinnedComment: "Which desk item would you add first?",
      aiDisclosure: disclosure,
      aiLabelFlag: true,
    },
    {
      platform: "facebook",
      caption: "Stop scrolling! A comfortable workspace makes all the difference when working from home. Check out these 4 simple upgrades to level up your focus.",
      hashtags: ["#homeoffice", "#wfh", "#workspace", "#productivity"],
      aiDisclosure: disclosure,
      aiLabelFlag: true,
    },
  ],
};

export const TEXT_FIXTURES: Partial<Record<Role, unknown>> = {
  producer,
  scriptwriter: script,
  artDirector: artPlan,
  socialManager: social,
};

const buildUpProducer: ProducerPlan = {
  workingTitle: "How a water tower keeps your tap running",
  angle: "Locked side-on cutaway where one connected water system builds up a part at a time",
  targetSeconds: 66,
  beatCount: 9,
};

const BEAT_SFX = ["whoosh", "clunk", "clunk", "clunk", "clunk", "clunk", "pop", "clunk", "splash"];
const buildUpScript: Script = {
  title: "How a Water Tower Keeps Your Tap Running",
  hook: "Ever wonder how water gets to your tap?",
  beats: WATER_TOWER_SYSTEM.parts
    .filter((p) => p.beat !== undefined)
    .sort((x, y) => (x.beat ?? 0) - (y.beat ?? 0))
    .map((p, i) => ({
      index: i,
      you_do: `add the ${p.name}`,
      problem: "the water has nowhere to go yet",
      so_you_add: p.name,
      narration: WATER_TOWER_NARRATION[i],
      seconds: [7, 7, 7, 8, 7, 8, 7, 7, 8][i],
      sfxTag: BEAT_SFX[i],
    })),
};

const buildUpArtPlan: ArtPlan = {
  style: FLAT_CUTAWAY_STYLE,
  styleBible: {
    palette: [
      { name: "Sky Blue", hex: "#38BDF8" },
      { name: "Asphalt Grey", hex: "#64748B" },
      { name: "Soil Brown", hex: "#78350F" },
      { name: "Grass Green", hex: "#22C55E" },
      { name: "PVC White", hex: "#F8FAFC" },
      { name: "Safety Orange", hex: "#F97316" },
    ],
    lighting: "Light even lighting, clean flat shading, no depth of field, no harsh shadows",
    camera: "Exact side-on orthographic cross-section, camera perfectly level, zero perspective, 9:16 vertical frame with 8% safe top/bottom margins",
    propsAndCharacters: [
      "Ground cut open showing flat brown soil layer with subtle texture",
      "Above ground: flat grey road/concrete, green grass, simple house with orange tile roof and blue shutters, bright blue sky with a few soft white clouds, simple tree",
      `Characters: ${FLAT_CUTAWAY_WORKER_STYLE}`,
      "Smooth rigid materials (concrete, metal, plastic pipes)",
    ],
    negativePrompt: FLAT_CUTAWAY_NEGATIVE,
  },
  seed: 42016,
  k0Prompt:
    "Simple 3D render like an educational explainer animation. Exact side-on orthographic cross-section of ground with flat brown soil and green grass, 9:16 vertical, smooth rigid materials.",
  layout: {
    baseScene: {
      description: "Locked orthographic side-on cutaway: river on the left, soil below, street and one house on the right",
      background: "#38BDF8",
      camera: "orthographic cutaway",
    },
    parts: systemToLayoutParts(WATER_TOWER_SYSTEM),
    system: WATER_TOWER_SYSTEM,
    beatActors: {
      "0": [
        {
          name: "worker_dan",
          type: "character",
          zIndex: 20,
          loop: false,
          path: [
            { x: 900, y: 1900, t: 0, pose: "idle" },
            { x: 1400, y: 1900, t: 3, pose: "walk", easing: "ease-in-out" },
            { x: 1480, y: 1900, t: 6, pose: "point" },
          ],
        },
      ],
    },
  },
  edits: WATER_TOWER_SYSTEM.parts
    .filter((p) => p.beat !== undefined)
    .sort((x, y) => (x.beat ?? 0) - (y.beat ?? 0))
    .map((p, i) => ({
      beatIndex: i,
      addObject: p.name,
      instruction: `Install the ${p.name}, already connected to the previous part. Keep camera locked.`,
    })),
};

export const BUILD_UP_TEXT_FIXTURES: Partial<Record<Role, unknown>> = {
  producer: buildUpProducer,
  scriptwriter: buildUpScript,
  artDirector: buildUpArtPlan,
  socialManager: social,
};

const testBuildUpProducer: ProducerPlan = {
  workingTitle: "How a Hydroelectric Dam Turns a River Into Electricity",
  angle: "Locked 3D architectural cutaway where a hydroelectric dam builds up one component at a time",
  targetSeconds: 26,
  beatCount: 4,
};

const testBuildUpScript: Script = {
  title: "How a Hydroelectric Dam Powers Your Home",
  hook: "A rushing river carries massive raw kinetic power, but without a barrier, all that energy rushes past.",
  beats: [
    {
      index: 0,
      you_do: "block the river",
      problem: "rushing water escapes unused",
      so_you_add: "concrete gravity dam wall and reservoir",
      narration: "A rushing river carries massive raw energy, but it all rushes past unused until you block it with concrete. This is a dam.",
      seconds: 6.5,
      sfxTag: "whoosh",
    },
    {
      index: 1,
      you_do: "funnel the trapped water",
      problem: "trapped reservoir water does nothing sitting still",
      so_you_add: "penstock pressure tunnel",
      narration: "Trapped water behind the dam does nothing sitting still, so you carve a deep subterranean pressure tunnel. This is the penstock.",
      seconds: 6.5,
      sfxTag: "clunk",
    },
    {
      index: 2,
      you_do: "convert water pressure to motion",
      problem: "high-velocity water slams into dead rock unless something catches it",
      so_you_add: "hydro turbine runner",
      narration: "High-pressure water shoots down the tunnel at highway speeds, so you position curved steel blades to catch it. This is the hydro turbine.",
      seconds: 6.5,
      sfxTag: "clunk",
    },
    {
      index: 3,
      you_do: "convert spinning motion to clean electricity",
      problem: "a spinning metal shaft alone doesn't power lightbulbs",
      so_you_add: "copper generator, transmission line, and energized home",
      narration: "A spinning shaft alone does not power homes, so you mount a copper generator that feeds overhead lines straight to your house. This is the generator.",
      seconds: 6.5,
      sfxTag: "splash",
    },
  ],
};

const testBuildUpArtPlan: ArtPlan = {
  style: FLAT_CUTAWAY_STYLE,
  styleBible: {
    palette: [
      { name: "Sky Blue", hex: "#38BDF8" },
      { name: "Concrete Grey", hex: "#E0E5EB" },
      { name: "Dark Charcoal", hex: "#1C222B" },
      { name: "Soil Brown", hex: "#78350F" },
      { name: "Water Cyan", hex: "#00E5FF" },
      { name: "Copper Amber", hex: "#F59E0B" },
    ],
    lighting: "Light even lighting, clean flat shading, no depth of field, no harsh shadows",
    camera: "Exact side-on orthographic cross-section, camera perfectly level, zero perspective, 9:16 vertical frame with 8% safe top/bottom margins",
    propsAndCharacters: [
      "Subterranean cutaway showing dark chocolate soil with concrete dam and penstock",
      "Above ground: mountain reservoir, green hills, transmission pylon, suburban house, blue sky",
      "Smooth rigid materials (concrete, steel turbine, copper coils)",
    ],
    negativePrompt: FLAT_CUTAWAY_NEGATIVE,
  },
  seed: 42,
  k0Prompt:
    "Stylized 3D architectural cutaway diorama of a hydroelectric dam and river reservoir, 9:16 vertical, smooth rigid materials.",
  layout: {
    baseScene: {
      description: "Hydroelectric dam cutaway diorama: reservoir on left, concrete dam crest, subterranean penstock and turbine chamber, suburban house on right",
      background: "#38BDF8",
      camera: "orthographic cutaway",
    },
    parts: systemToLayoutParts(WATER_TOWER_SYSTEM).slice(0, 4),
    system: {
      ...WATER_TOWER_SYSTEM,
      parts: WATER_TOWER_SYSTEM.parts
        .filter((p) => p.beat === undefined || p.beat < 4)
        .map((p) => ({ ...p })),
    },
    beatActors: {},
  },
  edits: [
    {
      beatIndex: 0,
      addObject: "dam wall",
      instruction: "Add concrete dam wall and rising reservoir water. Keep camera locked.",
    },
    {
      beatIndex: 1,
      addObject: "penstock",
      instruction: "Add steep penstock pressure tunnel descending from dam intake. Keep camera locked.",
    },
    {
      beatIndex: 2,
      addObject: "hydro turbine",
      instruction: "Add spinning hydro turbine runner at base of penstock. Keep camera locked.",
    },
    {
      beatIndex: 3,
      addObject: "generator and house",
      instruction: "Add copper-coil generator above turbine connected by power lines to suburban house with glowing windows. Keep camera locked.",
    },
  ],
};

export const TEST_BUILD_UP_TEXT_FIXTURES: Partial<Record<Role, unknown>> = {
  producer: testBuildUpProducer,
  scriptwriter: testBuildUpScript,
  artDirector: testBuildUpArtPlan,
  socialManager: social,
};

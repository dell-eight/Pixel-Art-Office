import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  planBlenderSceneFromSystem,
  validateDominoChainScript,
} from "@/server/pipeline/blenderRenderer";
import type { Script } from "@/shared/schemas";

describe("Build-Up Explainer: Domino-Chain Writing & 1:1 Visual Part Lock", () => {
  const validDominoScript: Script = {
    title: "How a water tower keeps your tap running",
    hook: "Turn on your shower at 7 AM, and the water drops to a weak trickle.",
    beats: [
      {
        index: 0,
        seconds: 6,
        you_do: "Drill deep into the subterranean aquifer",
        problem: "Pumping directly from underground into thousands of homes crashes water pressure during morning peak.",
        so_you_add: "groundwater well pump",
        narration:
          "Turn on your shower at 7 AM, and the water drops to a weak trickle. Pumping straight to every home crashes pressure, so you drill down and install this: a groundwater well pump.",
        sfxTag: "build-clunk",
      },
      {
        index: 1,
        seconds: 6,
        you_do: "Elevate water reserve 50 feet high",
        problem: "A well pump alone cannot keep up with everyone showering at the exact same moment.",
        so_you_add: "elevated water tower",
        narration:
          "A single pump can't fight the morning rush, so you lift a giant steel tank fifty feet into the air. This is a water tower, holding millions of gallons in reserve.",
        sfxTag: "heavy-drop",
      },
      {
        index: 2,
        seconds: 6,
        you_do: "Lay underground distribution mains and street protection",
        problem: "Massive downward head pressure must be safely isolated, and firefighters need emergency street access.",
        so_you_add: "distribution main, gate valve, and municipal fire hydrant",
        narration:
          "Now you need to control that heavy downward force. You bury a distribution main, install a heavy shutoff gate valve, and hook up this bright red municipal fire hydrant.",
        sfxTag: "build-clunk",
      },
      {
        index: 3,
        seconds: 6,
        you_do: "Deliver pressurized flow to residential fixtures",
        problem: "What happens when a severe storm knocks out the entire city electrical power grid?",
        so_you_add: "residential cutaway house and kitchen faucet",
        narration:
          "When a storm knocks out the electric grid, you don't lose running water. Gravity continuously pushes steady clean water right out of your kitchen faucet—zero electricity needed.",
        sfxTag: "heavy-drop",
      },
    ],
  };

  it("passes valid domino-chain script with 1:1 physical part alignment", () => {
    const result = validateDominoChainScript(validDominoScript);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("flags scripts missing an everyday relatable failure hook in Beat 1", () => {
    const badHookScript: Script = {
      ...validDominoScript,
      hook: "Hello viewers welcome to the video.",
      beats: [
        {
          ...validDominoScript.beats[0],
          narration: "Today we are looking at municipal civil engineering infrastructure and well pumps.",
        },
        ...validDominoScript.beats.slice(1),
      ],
    };
    const result = validateDominoChainScript(badHookScript);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes("relatable everyday failure"))).toBe(true);
  });

  it("flags scripts where narration does not name the active 3D part", () => {
    const missingPartScript: Script = {
      ...validDominoScript,
      beats: [
        validDominoScript.beats[0],
        {
          ...validDominoScript.beats[1],
          so_you_add: "elevated water tower",
          narration: "Next we store a lot of liquid somewhere high up so gravity can pull it downward.",
        },
        validDominoScript.beats[2],
        validDominoScript.beats[3],
      ],
    };
    const result = validateDominoChainScript(missingPartScript);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes("Beat 2 narration must name"))).toBe(true);
  });

  it("strictly catches and rejects unmodeled concept hallucinations", () => {
    const hallucinatedScript: Script = {
      ...validDominoScript,
      beats: [
        validDominoScript.beats[0],
        validDominoScript.beats[1],
        {
          ...validDominoScript.beats[2],
          narration:
            "We wrap all our pipes in thermal pipe insulation and add a smart water meter before connecting to the hydrant.",
        },
        validDominoScript.beats[3],
      ],
    };
    const result = validateDominoChainScript(hallucinatedScript);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.includes("hallucinates unmodeled concept"))).toBe(true);
  });

  it("verifies 1:1 match between script beats and planned Blender 3D scene parts", () => {
    const sceneSpec = planBlenderSceneFromSystem({
      script: validDominoScript,
      fps: 30,
    });

    // Check that scene has matching 3D components for each beat
    const partKinds = sceneSpec.parts.map((p) => p.kind);
    expect(partKinds).toContain("pump");
    expect(partKinds).toContain("tower");
    expect(partKinds).toContain("valve");
    expect(partKinds).toContain("hydrant");
    expect(partKinds).toContain("house");

    // Verify each beat in the script explicitly corresponds to planned part
    expect(validDominoScript.beats[0].so_you_add.toLowerCase()).toContain("pump");
    expect(validDominoScript.beats[1].so_you_add.toLowerCase()).toContain("tower");
    expect(validDominoScript.beats[2].so_you_add.toLowerCase()).toContain("hydrant");
    expect(validDominoScript.beats[3].so_you_add.toLowerCase()).toContain("faucet");
  });

  it("verifies 8-beat Hydroelectric Dam domino-chain script validation", () => {
    const hydroScript: Script = {
      title: "How a Hydroelectric Dam Turns a River Into Electricity",
      hook: "A rushing river wastes massive kinetic energy flowing out to sea.",
      beats: [
        {
          index: 0,
          seconds: 8,
          you_do: "Block the valley with concrete",
          problem: "River energy is lost without elevation",
          so_you_add: "curved concrete dam",
          narration: "A rushing river wastes massive energy flowing to the sea. So you block it with a curved concrete dam wall. This is a dam.",
        },
        {
          index: 1,
          seconds: 8,
          you_do: "Bolt a heavy grate on the intake",
          problem: "River logs and debris smash machinery",
          so_you_add: "steel trash rack",
          narration: "Logs and river debris would smash anything downstream. So you bolt a steel trash rack over the intake. This is a trash rack.",
        },
        {
          index: 2,
          seconds: 8,
          you_do: "Carve a steep pressure tunnel",
          problem: "Trapped water does nothing until it falls",
          so_you_add: "penstock tunnel",
          narration: "Trapped water does nothing until it falls. So you carve a steep pressure tunnel straight through the wall. This is the penstock.",
        },
        {
          index: 3,
          seconds: 8,
          you_do: "Drop steel blades in the falling stream",
          problem: "Water hits like a freight train with nothing to catch it",
          so_you_add: "hydro turbine",
          narration: "Falling water hits like a freight train—so you drop giant steel blades right in its path. This is the hydro turbine.",
        },
        {
          index: 4,
          seconds: 8,
          you_do: "Flare an exit chute",
          problem: "Spent water backs up and stalls the blades",
          so_you_add: "draft tube",
          narration: "Spent water backs up and stalls the blades. So you flare an exit chute into the lower river. This is the draft tube.",
        },
        {
          index: 5,
          seconds: 8,
          you_do: "Mount magnets and copper coils",
          problem: "Spinning metal alone doesn't light a bulb",
          so_you_add: "generator",
          narration: "Spinning metal alone doesn't light a bulb. So you mount giant magnets inside copper coils right on top. This is the generator.",
        },
        {
          index: 6,
          seconds: 8,
          you_do: "Boost voltage across steel towers",
          problem: "Low-voltage power burns away as heat over long miles",
          so_you_add: "step-up transformer",
          narration: "Low-voltage power burns away as heat over long miles. So you boost it sky-high and string it across steel towers. This is the step-up transformer.",
        },
        {
          index: 7,
          seconds: 8,
          you_do: "Open overflow spillway to protect homes",
          problem: "Storm surges threaten to overfill the reservoir",
          so_you_add: "overflow spillway and lit house",
          narration: "If storms overfill the lake, an overflow chute—the spillway—drains the excess, while clean power lights up your home, zero fuel burned.",
        },
      ],
    };

    const res = validateDominoChainScript(hydroScript);
    expect(res.valid).toBe(true);
    expect(res.issues).toHaveLength(0);
  });

  it("verifies CC0 .glb asset library manifest and models exist on disk", () => {
    const manifestPath = path.join(process.cwd(), "assets", "blender", "manifest.json");
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    expect(manifest.license).toContain("CC0");
    expect(manifest.assets.length).toBeGreaterThanOrEqual(7);

    const requiredIds = ["tree", "bush", "cloud", "rock", "hydrant", "pump", "house"];
    for (const reqId of requiredIds) {
      const asset = manifest.assets.find((a: any) => a.id === reqId);
      expect(asset).toBeDefined();
      const modelPath = path.join(process.cwd(), asset.file);
      expect(fs.existsSync(modelPath)).toBe(true);
      const stat = fs.statSync(modelPath);
      expect(stat.size).toBeGreaterThan(1000); // Valid GLB file
    }
  });
});

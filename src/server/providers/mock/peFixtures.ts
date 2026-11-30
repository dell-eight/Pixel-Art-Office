/** Mock-mode fixtures for the Pocket Engineer episode planning stages (Pip + Sam). Offline, deterministic. */
import { normalizePeEpisodePlan } from "@/shared/peEpisode";
import type { PeEpisodeIdea, PeEpisodePlan, PeNarrationSync, PePartsSheet } from "@/shared/schemas";

export const PE_MOCK_IDEA: PeEpisodeIdea = {
  episodeNumber: 1,
  machine: "Electric Kettle",
  oneIdea: "A bimetal disc feels the steam and cuts the power.",
  thingToFollow: "electricity",
  hook: "How does a kettle know when to switch itself off?",
  factsToVerify: ["Most kettles use a steam-sensing bimetal disc; designs vary by brand."],
};

type Shot = PeEpisodePlan["shots"][number];
type ShotSeed = Pick<Shot, "section" | "seconds" | "narration" | "kind" | "images" | "orangePart"> & Partial<Shot>;

const shotSeeds: ShotSeed[] = [
  { section: "hook", seconds: 3, narration: "How does a kettle know when to switch itself off?", kind: "still", images: ["shot-01"], orangePart: "power switch", capcutEdits: ["slow push-in 5%"], sfx: ["whoosh"] },
  { section: "intact", seconds: 5, narration: "This is an electric kettle. Fill it, press a button, and wait.", kind: "still", images: ["shot-02"], orangePart: "power button", capcutEdits: ["slow push-in 5%"], sfx: ["click"] },
  { section: "slice", seconds: 5, narration: "Slice it open. Under the floor sits a flat metal heating element.", kind: "still", images: ["shot-03"], orangePart: "heating element", capcutEdits: ["zoom to base"], sfx: ["slice"] },
  { section: "slice", seconds: 5, narration: "A small switch sits in line with it, so all the power flows through it.", kind: "still", images: ["shot-04"], orangePart: "switch", capcutEdits: ["pan to switch"], sfx: ["tick"] },
  { section: "slice", seconds: 6, narration: "Press the button and the switch closes. Power flows into the element.", kind: "vidu", images: ["shot-05-start", "shot-05-end"], orangePart: "switch", sfx: ["click"] },
  { section: "follow", seconds: 6, narration: "The element glows hot, and the water around it starts to bubble.", kind: "vidu", images: ["shot-06-start", "shot-06-end"], orangePart: "heating element", sfx: ["bubbles"] },
  { section: "follow", seconds: 6, narration: "Boiling water makes steam, and the steam rushes up a narrow tube.", kind: "hardcut", images: ["shot-07a", "shot-07b"], orangePart: "steam tube", capcutEdits: ["10% zoom bounce"], sfx: ["steam"] },
  { section: "follow", seconds: 6, narration: "At the top, the steam hits a small metal disc and heats it fast.", kind: "vidu", images: ["shot-08-start", "shot-08-end"], orangePart: "bimetal disc", sfx: ["hiss"] },
  { section: "follow", seconds: 6, narration: "The disc is bimetal, two metals that bend when hot. It snaps and pushes the switch open.", kind: "vidu", images: ["shot-09-start", "shot-09-end"], orangePart: "bimetal disc", sfx: ["snap"] },
  { section: "payoff", seconds: 9, narration: "The power cuts off and the kettle clicks off. Follow Pocket Engineer for more machines, sliced open.", kind: "hardcut", images: ["shot-10a", "shot-10b"], orangePart: "switch", capcutEdits: ["10% zoom bounce", "end card"], sfx: ["click"] },
];

export const PE_MOCK_PLAN = normalizePeEpisodePlan({
  episodeNumber: 1,
  machine: PE_MOCK_IDEA.machine,
  oneIdea: PE_MOCK_IDEA.oneIdea,
  thingToFollow: "electricity",
  hook: PE_MOCK_IDEA.hook,
  shots: shotSeeds.map((s, i) => ({ index: i + 1, keywordsOrange: [], capcutEdits: [], sfx: [], ...s })),
  accuracyChecklist: [
    "Heating element sits under the floor of the kettle",
    "The bimetal disc sits at the top of the steam tube",
  ],
  simplifications: ["The real disc is pressed into a dome so it snaps; the picture shows the bending principle."],
  postCaption:
    "How does a kettle know when to switch itself off? A steam-sensing metal disc cuts the power. Follow Pocket Engineer for more machines, sliced open.",
}) as PeEpisodePlan;

export const PE_MOCK_SYNC: PeNarrationSync = { suggestions: [] };

/* ---------------- Phase 3: anatomy + art planning fixtures ---------------- */

export const PE_MOCK_SHEET: PePartsSheet = {
  machine: "Electric Kettle",
  parts: [
    { id: "kettle_body", name: "kettle body", whereItSits: "forms the outer wall and holds the water", connectsTo: ["heating_element"], material: "white plastic", movesInShot: [] },
    { id: "power_button", name: "power button", whereItSits: "on the handle, at the top", connectsTo: ["control_switch"], material: "white plastic", movesInShot: [2] },
    { id: "heating_element", name: "heating element", whereItSits: "flat under the floor of the kettle", connectsTo: ["control_switch"], material: "metal", movesInShot: [6] },
    { id: "control_switch", name: "switch", whereItSits: "in the base, wired in line with the heating element", connectsTo: ["heating_element", "bimetal_disc"], material: "metal", movesInShot: [5, 9] },
    { id: "steam_tube", name: "steam tube", whereItSits: "a narrow channel running up inside the handle", connectsTo: ["bimetal_disc"], material: "white plastic", movesInShot: [7] },
    { id: "bimetal_disc", name: "bimetal disc", whereItSits: "at the top of the steam tube, just above the switch", connectsTo: ["steam_tube", "control_switch"], material: "metal", movesInShot: [8, 9] },
  ],
  mustNotDraw: ["circuit board", "gears", "a battery"],
  simplifications: ["The real disc is pressed into a dome so it snaps; the picture shows the bending principle."],
  sources: [],
};

const ORANGE_BY_SHOT: Record<number, { id: string; text: string; closeUp?: boolean }> = {
  1: { id: "power_button", text: "A whole electric kettle standing closed on its base, the power button highlighted in orange" },
  2: { id: "power_button", text: "The same closed electric kettle from the front, the power button highlighted in orange" },
  3: { id: "heating_element", text: "The electric kettle sliced in half, the flat heating element under the floor highlighted in orange" },
  4: { id: "control_switch", text: "The sliced electric kettle, the switch in the base highlighted in orange", closeUp: true },
  5: { id: "control_switch", text: "Close-up inside the cut-open Electric Kettle, the switch highlighted in orange", closeUp: true },
  6: { id: "heating_element", text: "The sliced electric kettle with water above the heating element, the heating element highlighted in orange" },
  7: { id: "steam_tube", text: "The sliced electric kettle, the steam tube inside the handle highlighted in orange" },
  8: { id: "bimetal_disc", text: "Close-up inside the cut-open Electric Kettle, the bimetal disc at the top of the steam tube highlighted in orange", closeUp: true },
  9: { id: "bimetal_disc", text: "Close-up inside the cut-open Electric Kettle, the bimetal disc next to the switch highlighted in orange", closeUp: true },
  10: { id: "control_switch", text: "The whole sliced electric kettle at rest, the switch in the base highlighted in orange" },
};

/** Second image of a hard-cut pair: a visibly different moment of the same shot. */
const VARIANT_TEXT: Record<string, string> = {
  "shot-07b": "The sliced electric kettle with steam filling the steam tube, the steam tube highlighted in orange",
  "shot-10b": "The sliced electric kettle after it switched off, the switch in the base highlighted in orange",
};

const END_EDITS: Record<number, string> = {
  5: "the switch is pressed down and closed",
  6: "bubbles rise from the water above the heating element",
  8: "steam curls around the bimetal disc",
  9: "the bimetal disc bends upward and pushes the switch open",
};

export const PE_MOCK_ART = {
  images: PE_MOCK_PLAN.shots.flatMap((s) =>
    s.images.map((stem) => {
      const o = ORANGE_BY_SHOT[s.index];
      const isEnd = stem.endsWith("-end");
      return {
        stem,
        shot: (VARIANT_TEXT[stem] ?? o.text) + ".",
        partIds: [o.id],
        ...(isEnd ? { editInstruction: END_EDITS[s.index] } : {}),
      };
    }),
  ),
  vidu: PE_MOCK_PLAN.shots
    .filter((s) => s.kind === "vidu")
    .map((s) => ({
      shot: s.index,
      prompt: `${END_EDITS[s.index]}; everything else stays still, nothing falls or floats, camera static, no zoom.`,
    })),
};

/* ---------------- Phase 5/6: vision review fixtures (everything passes) ---------------- */

export const PE_MOCK_VISION_IMAGE = { visibleParts: [], misplaced: [], forbiddenSeen: [], extraParts: [], insideMachine: true, hasText: false };
export const PE_MOCK_VISION_PAIR = { whatChanged: "the one planned part", onlyPlannedPartChanged: true, matchesPlan: true };
export const PE_MOCK_VISION_PARTS = { samePosition: true, details: "" };
export const PE_MOCK_VISION_CLIP = { namedPartMoved: true, onlyItMoved: true, strayObjects: false, fallingOrFloating: false, notes: "" };
export const PE_MOCK_VISION_CAPTIONS = { captionsPresent: true, lowestCaptionBottom: 0.8 };
export const PE_MOCK_SOCIAL = { answer: "A steam-sensing metal disc bends and cuts the power.", pinnedComment: "What machine should we slice open next?" };

/* ---------------- Phase 10: weekly batch proposal ---------------- */

const mk = (machine: string, oneIdea: string, thingToFollow: "water" | "heat" | "electricity" | "force", hook: string) => ({ machine, oneIdea, thingToFollow, hook });
export const PE_MOCK_BATCH_PROPOSAL = {
  machines: [
    mk("Electric Kettle", "A bimetal disc feels the steam and cuts the power.", "electricity", "How does a kettle know when to switch itself off?"),
    mk("Pop-Up Toaster", "A spring-loaded carriage latches down and a timer releases it.", "electricity", "How does a toaster know when your bread is done?"),
    mk("Bicycle Pump", "A one-way valve lets air in and stops it escaping.", "force", "Why does pushing a pump handle fill a tyre?"),
    mk("Padlock", "Spring-loaded pins block the shackle until the key lifts them.", "force", "How does a tiny key beat a padlock's pins?"),
    mk("Flush Toilet", "A siphon pulls the whole bowl out in one go.", "water", "Why does a toilet empty itself with one push?"),
    mk("Retractable Ballpoint Pen", "A cam and spring click the tip in and out.", "force", "How does a pen click stay clicked?"),
    mk("Soap Pump Dispenser", "A piston and two valves push soap up the tube.", "force", "How does a soap pump lift liquid upward?"),
    mk("Thermos Flask", "A vacuum gap stops heat leaving.", "heat", "How does a flask keep coffee hot all day?"),
    mk("Smoke Detector", "Smoke blocks a tiny beam and sets off the alarm.", "electricity", "How does a smoke alarm sniff the air?"),
    mk("Door Closer", "A spring and oil-filled piston slow the door down.", "force", "Why doesn't a closing door slam?"),
  ],
};

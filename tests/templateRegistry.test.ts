import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  HeroTemplateManifestSchema,
  loadTemplateManifests,
  matchTopicKeywords,
  matchTopicToTemplate,
  calculateRetime,
  remapFrame,
  type HeroTemplateBeat,
} from "@/server/pipeline/templateRegistry";
import { templatesDir } from "@/server/env";

describe("Hero Template Registry & Manifest", () => {
  const sampleBeats: HeroTemplateBeat[] = [
    { id: "BEAT_0_HOOK", start: 1, end: 90, camera: "HeroCamera", purpose: "Push-in on full cutaway toilet" },
    { id: "BEAT_1_LEVER_FLAPPER", start: 91, end: 225, camera: "HeroCamera", purpose: "Tank close-up; chrome lever pulls" },
    { id: "BEAT_2_RIM_TO_BOWL", start: 226, end: 375, camera: "HeroCamera", purpose: "Bowl rim close-up; rim-jet streams flow" },
    { id: "BEAT_3_SIPHON_CREST", start: 376, end: 540, camera: "HeroCamera", purpose: "Tight on S-bend trapway; water fills past weir crest" },
    { id: "BEAT_4_BOWL_GULP", start: 541, end: 720, camera: "HeroCamera", purpose: "Bowl drains, trapway empties, air breaks siphon" },
    { id: "BEAT_5_REFILL_PAYOFF", start: 721, end: 900, camera: "HeroCamera", purpose: "Flapper closes, tank and bowl refill, pullback" },
  ];

  const sampleManifest = {
    id: "toilet_siphon_hero",
    name: "Toilet Siphon Hero Cutaway",
    topicKeywords: ["toilet", "flush", "siphon toilet", "how a toilet flushes", "toilet siphon"],
    blendFile: "toilet_siphon_hero.blend",
    fps: 30,
    totalFrames: 900,
    brandPaletteVersion: "1.0",
    animatedObjects: ["HeroCamera", "Camera_Target", "GLB_Flapper_Pivot"],
    beats: sampleBeats,
  };

  it("validates manifest schema correctly", () => {
    const parsed = HeroTemplateManifestSchema.parse(sampleManifest);
    expect(parsed.id).toBe("toilet_siphon_hero");
    expect(parsed.totalFrames).toBe(900);
    expect(parsed.beats.length).toBe(6);
    expect(parsed.beats[0].start).toBe(1);
    expect(parsed.beats[0].end).toBe(90);
    expect(parsed.beats[5].end).toBe(900);
  });

  it("loads template manifests from topic subdirectories with resolved asset paths", async () => {
    const manifests = await loadTemplateManifests(templatesDir());
    const toiletTpl = manifests.find((m) => m.id === "toilet_siphon_hero");
    expect(toiletTpl).toBeDefined();
    expect(toiletTpl?.blendFile).toBe("toilet_siphon_hero.blend");
    expect(toiletTpl?.totalFrames).toBe(900);
    expect(toiletTpl?.beats.length).toBe(6);
    expect(toiletTpl?.templateDir).toContain("toilet_siphon");

    const espressoTpl = manifests.find((m) => m.id === "espresso_machine_hero");
    expect(espressoTpl).toBeDefined();
    expect(espressoTpl?.blendFile).toBe("espresso_machine_hero.blend");
    expect(espressoTpl?.templateDir).toContain("espresso_machine");
  });

  describe("Topic Matching", () => {
    it("matches toilet-related topics via keywords", () => {
      expect(matchTopicKeywords("How a toilet flushes", sampleManifest)).toBe(true);
      expect(matchTopicKeywords("The Secret Siphon Inside Every Toilet", sampleManifest)).toBe(true);
      expect(matchTopicKeywords("How Does A Toilet Flush In 30 Seconds", sampleManifest)).toBe(true);
      expect(matchTopicKeywords("toilet siphon mechanism", sampleManifest)).toBe(true);
    });

    it("does NOT match unrelated topics", () => {
      expect(matchTopicKeywords("How an Espresso Machine Turns Cold Water Into Crema-Topped Espresso", sampleManifest)).toBe(false);
      expect(matchTopicKeywords("How a Hydroelectric Dam Powers a City", sampleManifest)).toBe(false);
      expect(matchTopicKeywords("Inside a Mechanical Padlock", sampleManifest)).toBe(false);
      expect(matchTopicKeywords("How Fire Sprinklers Work", sampleManifest)).toBe(false);
    });

    it("matchTopicToTemplate returns template for registered topics and null for unmatched topics", async () => {
      const matchToilet = await matchTopicToTemplate("How a toilet flushes", { dir: templatesDir() });
      expect(matchToilet).not.toBeNull();
      expect(matchToilet?.id).toBe("toilet_siphon_hero");

      const matchEspresso = await matchTopicToTemplate("How an Espresso Machine Works", { dir: templatesDir() });
      expect(matchEspresso).not.toBeNull();
      expect(matchEspresso?.id).toBe("espresso_machine_hero");

      const matchJetEngine = await matchTopicToTemplate("How a Jet Engine Turbofan Generates Thrust", { dir: templatesDir() });
      expect(matchJetEngine).toBeNull();
    });
  });

  describe("Retime Math", () => {
    it("retimes beats to voice durations and keeps total frames continuous", () => {
      // Original durations: [3.0, 4.5, 5.0, 5.5, 6.0, 6.0] sec
      const voiceTakes = [3.2, 4.3, 5.2, 5.4, 6.1, 5.8];
      const plan = calculateRetime(sampleBeats, voiceTakes, 30);

      expect(plan.beats.length).toBe(6);
      expect(plan.beats[0].newStart).toBe(1);

      // Verify continuity: each beat starts exactly 1 frame after previous beat ends
      for (let i = 1; i < plan.beats.length; i++) {
        expect(plan.beats[i].newStart).toBe(plan.beats[i - 1].newEnd + 1);
      }

      // Check scale factors are calculated and all clamped flags false
      for (const b of plan.beats) {
        expect(b.scaleFactor).toBeGreaterThanOrEqual(0.8);
        expect(b.scaleFactor).toBeLessThanOrEqual(1.3);
        expect(b.clamped).toBe(false);
      }

      expect(plan.newTotalFrames).toBe(plan.beats[5].newEnd);
    });

    it("clamps fast narration to min 0.8x speed limit", () => {
      // Beat 0 orig 3.0s, target 1.5s -> scale 0.5 -> should clamp to 0.8
      const fastTakes = [1.5, 4.5, 5.0, 5.5, 6.0, 6.0];
      const plan = calculateRetime(sampleBeats, fastTakes, 30);

      expect(plan.beats[0].scaleFactor).toBe(0.8);
      expect(plan.beats[0].clamped).toBe(true);
      expect(plan.beats[0].scaledFrames).toBe(Math.round(90 * 0.8)); // 72 frames
    });

    it("clamps slow narration to max 1.3x speed limit", () => {
      // Beat 0 orig 3.0s, target 6.0s -> scale 2.0 -> should clamp to 1.3
      const slowTakes = [6.0, 4.5, 5.0, 5.5, 6.0, 6.0];
      const plan = calculateRetime(sampleBeats, slowTakes, 30);

      expect(plan.beats[0].scaleFactor).toBe(1.3);
      expect(plan.beats[0].clamped).toBe(true);
      expect(plan.beats[0].scaledFrames).toBe(Math.round(90 * 1.3)); // 117 frames
    });

    it("remaps keyframe values continuously", () => {
      const voiceTakes = [3.0, 4.5, 5.0, 5.5, 6.0, 6.0];
      const plan = calculateRetime(sampleBeats, voiceTakes, 30);

      // Frame 1 should map to 1
      expect(remapFrame(1, plan)).toBe(1);
      // Midpoint of beat 0 (frame 45) should map to midpoint of new beat 0
      const mid = remapFrame(45.5, plan);
      expect(mid).toBeCloseTo(45.5, 0);
      // Last frame (900) should map to newTotalFrames
      expect(remapFrame(900, plan)).toBe(plan.newTotalFrames);
    });
  });
});

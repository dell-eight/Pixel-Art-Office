import { z } from "zod";
import { PE_CTA_LINE } from "./pocketEngineer";

/** Reel format constants (spec: 20-35 s, 9:16, 4-8 s beats). */
export const REEL = {
  width: 1080,
  height: 1920,
  fps: 30,
  minSeconds: 20,
  maxSeconds: 35,
  minBeatSeconds: 4,
  maxBeatSeconds: 8,
} as const;

/** Pocket Engineer series format (see src/shared/pocketEngineer.ts for the rest of the series constants). */
export const PE_REEL = {
  width: 1080,
  height: 1920,
  fps: 30,
  minSeconds: 45,
  targetSeconds: [55, 60],
  maxSeconds: 60,
  shotCount: 10,
  targetWords: 130,
  heroClipRange: [3, 5],
} as const;

export const BUILD_UP_REEL = {
  minSeconds: 20,
  maxSeconds: 89, // hard max 89s
  minBeats: 4,
  maxBeats: 13,
  minBeatSeconds: 4,
  maxBeatSeconds: 10,
} as const;

export const BriefSchema = z.object({
  topic: z.string().min(3),
  targetSeconds: z.number().optional(),
  audience: z.string().default("general"),
  platforms: z.array(z.enum(["tiktok", "instagram", "youtube", "facebook"])).min(1).default(["tiktok"]),
  tone: z.string().default("curious, friendly"),
  mode: z.enum(["pocket-engineer", "build-up", "standard"]).default("pocket-engineer").optional(),
  episodeNumber: z.number().int().positive().optional(),
  machine: z.string().min(1).optional(),
  batchId: z.string().min(1).optional(),
  renderer: z.enum(["image", "blender", "ai-keyframe-video", "cartoony-25d-cutaway", "blender-cartoony-cutaway"]).default("image").optional(),
});
export type Brief = z.infer<typeof BriefSchema>;

export const ProducerPlanSchema = z.object({
  workingTitle: z.string(),
  angle: z.string(),
  targetSeconds: z.number().min(REEL.minSeconds).max(BUILD_UP_REEL.maxSeconds),
  beatCount: z.number().int().min(3).max(BUILD_UP_REEL.maxBeats),
  mode: z.string().optional(),
  templateId: z.string().optional(),
});
export type ProducerPlan = z.infer<typeof ProducerPlanSchema>;

/** "you do X, but problem Y, so you add Z" loop - one object added per beat. */
export const BeatSchema = z.object({
  index: z.number().int().min(0),
  you_do: z.string(),
  problem: z.string(),
  so_you_add: z.string(),
  narration: z.string().min(3),
  seconds: z.number().min(REEL.minBeatSeconds).max(BUILD_UP_REEL.maxBeatSeconds),
  sfxTag: z.string().optional(),
  actors: z.array(z.lazy(() => BeatActorSchema)).optional(),
});
export const ScriptSchema = z
  .object({
    title: z.string(),
    hook: z.string(),
    beats: z.array(BeatSchema).min(3).max(BUILD_UP_REEL.maxBeats),
    socialCaption: z.string().optional(),
    pinnedComment: z.string().optional(),
  })
  .refine(
    (s) => {
      const total = s.beats.reduce((a, b) => a + b.seconds, 0);
      return total >= REEL.minSeconds && total <= BUILD_UP_REEL.maxSeconds;
    },
    { message: `total beat seconds must be within ${REEL.minSeconds}-${BUILD_UP_REEL.maxSeconds}` },
  );
export type Script = z.infer<typeof ScriptSchema>;

export const PaletteSwatchSchema = z.object({
  name: z.string().min(1),
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export type PaletteSwatch = z.infer<typeof PaletteSwatchSchema>;

export const StyleBibleSchema = z.object({
  palette: z.array(PaletteSwatchSchema).min(4).max(8),
  lighting: z.string().min(5),
  camera: z.string().min(5),
  propsAndCharacters: z.array(z.string().min(2)).min(1),
  negativePrompt: z.string().min(5),
});
export type StyleBible = z.infer<typeof StyleBibleSchema>;

export const ActorTypeSchema = z.enum(["character", "object", "fluid", "particle"]);
export type ActorType = z.infer<typeof ActorTypeSchema>;

export const ActorPoseSchema = z.enum(["idle", "walk", "point", "react"]);
export type ActorPose = z.infer<typeof ActorPoseSchema>;

export const ActorEasingSchema = z.enum(["linear", "ease-in", "ease-out", "ease-in-out", "bounce"]);
export type ActorEasing = z.infer<typeof ActorEasingSchema>;

export const ActorPathNodeSchema = z.object({
  x: z.number(), // pixel coord (0..1080)
  y: z.number(), // pixel coord (0..1920)
  t: z.number().min(0), // timestamp in seconds (or normalized 0..1)
  pose: ActorPoseSchema.optional(),
  rotationDeg: z.number().optional(),
  easing: ActorEasingSchema.default("linear").optional(),
});
export type ActorPathNode = z.infer<typeof ActorPathNodeSchema>;

export const BeatActorSchema = z.object({
  name: z.string().min(1),
  type: ActorTypeSchema,
  path: z.array(ActorPathNodeSchema).default([]),
  loop: z.boolean().default(false).optional(),
  zIndex: z.number().int().default(10).optional(),
  // Character specific
  spritePoses: z.record(ActorPoseSchema, z.string()).optional(),
  // Object specific
  spritePath: z.string().optional(),
  dropBounce: z.boolean().default(false).optional(),
  // Fluid specific
  fluidArea: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
      startLevel: z.number().min(0).max(1).default(0),
      endLevel: z.number().min(0).max(1).default(1),
      flowDirection: z.enum(["right", "left", "down", "up"]).default("right"),
    })
    .optional(),
  // Particle specific
  particleKind: z.enum(["sand", "splash", "bubbles"]).optional(),
  // Audio sync
  sfxSyncTag: z.string().optional(),
  // Flag indicating whether beat is too complex for 2.5D layer tricks and must use Kai (Vidu)
  isComplexEventBeat: z.boolean().default(false).optional(),
});
export type BeatActor = z.infer<typeof BeatActorSchema>;

export const BeatActorItemSchema = z.union([
  BeatActorSchema,
  z.string().transform((name) => ({ name, type: "object" as const, path: [] })),
]);

export const LayoutPartSchema = z.object({
  name: z.string().min(1),
  x: z.number(), // pixel coords on 1080x1920
  y: z.number(),
  width: z.number(),
  height: z.number(),
  zIndex: z.number().int().default(10).optional(),
  entryTimeSec: z.number().default(0.3).optional(), // 0.3s bounce/pop
  sfxTag: z.string().default("pop").optional(),
});
export type LayoutPart = z.infer<typeof LayoutPartSchema>;

/* ---------------- Connected system graph (Build-Up physical coherence) ---------------- */

export const PortSchema = z.object({ name: z.string().min(1), x: z.number(), y: z.number() });
export const BBoxSchema = z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() });

export const PartLayerSchema = z
  .enum(["underground", "ground", "above"])
  .or(
    z.string().transform((s) => {
      const lower = s.toLowerCase();
      if (lower.includes("under") || lower.includes("sub") || lower.includes("buried")) return "underground" as const;
      if (lower.includes("above") || lower.includes("air") || lower.includes("sky") || lower.includes("elevated")) return "above" as const;
      return "ground" as const;
    }),
  );

export const ConnectsToItemSchema = z.union([
  z.string().transform((partId) => ({ partId, fromPort: "out", toPort: "in" })),
  z
    .object({
      partId: z.string().min(1),
      fromPort: z.string().optional(),
      toPort: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
    })
    .transform((c) => ({
      partId: c.partId,
      fromPort: c.fromPort ?? c.from ?? "out",
      toPort: c.toPort ?? c.to ?? "in",
    })),
]);

export const SystemPartSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** pump | tower | pipe | main | valve | plant | house | tank ... (see scaleRules.ts) */
  kind: z.string().min(1),
  layer: PartLayerSchema,
  /** Beat that reveals this part. Omit for parts that are already in the base scene (e.g. the house). */
  beat: z.number().int().min(0).optional(),
  bbox: BBoxSchema,
  /** Pipe diameter in canvas px (defaults to the bbox short side). */
  diameter: z.number().positive().optional(),
  ports: z.array(PortSchema).default([]),
  connectsTo: z.array(ConnectsToItemSchema).default([]),
  sfxTag: z.string().optional(),
});
export type SystemPart = z.infer<typeof SystemPartSchema>;

export const SystemNodeSchema = z.object({
  name: z.string().min(1),
  x: z.number(),
  y: z.number(),
});

export const FlowPathSchema = z.object({
  id: z.string().optional(),
  medium: z.string().default("water"),
  /** "sink" or the id of the dead-end part this path ends in (e.g. a tower). */
  terminal: z.string().default("sink"),
  points: z.array(z.object({ x: z.number(), y: z.number() })).min(2),
});
export type FlowPath = z.infer<typeof FlowPathSchema>;

export const SystemGraphSchema = z.object({
  canvas: z.object({ width: z.number(), height: z.number() }).default({ width: 2160, height: 3840 }),
  /** y of the ground surface on the canvas. Underground parts sit at y >= groundY. */
  groundY: z.number(),
  /** Implicit part id "source", single port "out" at (x, y). */
  source: SystemNodeSchema,
  /** Implicit part id "sink", single port "in" at (x, y). */
  sink: SystemNodeSchema,
  parts: z.array(SystemPartSchema).min(1),
  flowPaths: z.array(FlowPathSchema).min(1),
});
export type SystemGraph = z.infer<typeof SystemGraphSchema>;

export const SceneLayoutSchema = z.object({
  baseScene: z
    .object({
      description: z.string().optional(),
      background: z.string().optional(),
      camera: z.string().default("orthographic cutaway").optional(),
    })
    .optional(),
  parts: z.array(LayoutPartSchema).default([]),
  system: SystemGraphSchema.optional(),
  beatActors: z.record(z.string(), z.array(BeatActorItemSchema)).optional(),
});
export type SceneLayout = z.infer<typeof SceneLayoutSchema>;

/** Derives the legacy flat part placement list (one entry per revealing beat) from a system graph. */
export function systemToLayoutParts(system: SystemGraph): LayoutPart[] {
  return system.parts
    .filter((p) => p.beat !== undefined)
    .sort((a, b) => (a.beat ?? 0) - (b.beat ?? 0))
    .map((p, i) => ({
      name: p.name,
      x: p.bbox.x,
      y: p.bbox.y,
      width: p.bbox.w,
      height: p.bbox.h,
      zIndex: 10 + i,
      entryTimeSec: 0.3,
      sfxTag: p.sfxTag ?? "clunk",
    }));
}


/** K0 is text-to-image; in Build-Up mode K0 is the ONE locked base image reused for all beats. */
export const ArtPlanSchema = z.object({
  style: z.string(),
  styleBible: StyleBibleSchema,
  seed: z.number().int().nonnegative().default(42016),
  k0Prompt: z.string(),
  layout: SceneLayoutSchema.optional(),
  edits: z.array(
    z.object({
      beatIndex: z.number().int().min(0),
      addObject: z.string(),
      instruction: z.string(),
      actors: z.array(BeatActorSchema).optional(),
    }),
  ),
});
export type ArtPlan = z.infer<typeof ArtPlanSchema>;

/** Formats an Art Director style bible into a consistent block prepended/shared across K0..Kn. */
export function formatStyleBibleBlock(art: ArtPlan): string {
  const paletteStr = art.styleBible.palette.map((c) => `${c.name} (${c.hex})`).join(", ");
  const propsStr = art.styleBible.propsAndCharacters.join("; ");
  return [
    `STYLE: ${art.style}.`,
    `CAMERA: ${art.styleBible.camera}.`,
    `LIGHTING: ${art.styleBible.lighting}.`,
    `PALETTE: ${paletteStr}.`,
    `RECURRING ELEMENTS: ${propsStr}.`,
    `NEGATIVE: ${art.styleBible.negativePrompt}.`,
  ].join(" ");
}

export const VoiceSpecSchema = z.object({
  voiceId: z.string().optional(),
  stability: z.number().min(0).max(1).default(0.5),
  similarity: z.number().min(0).max(1).default(0.75),
  style: z.number().min(0).max(1).default(0.05),
  speakingRate: z.number().min(0.5).max(2.0).default(1.0),
  speed: z.number().min(0.5).max(2.0).default(1.0).optional(),
  text: z.string().optional(),
  pronunciationHints: z.record(z.string(), z.string()).default({}),
});
export type VoiceSpec = z.infer<typeof VoiceSpecSchema>;

export const NarrationLineSchema = z.object({
  beatIndex: z.number().int().min(0),
  text: z.string().min(1),
  targetSeconds: z.number().min(REEL.minBeatSeconds).max(REEL.maxBeatSeconds),
  voiceSpec: VoiceSpecSchema.optional(),
});
export type NarrationLine = z.infer<typeof NarrationLineSchema>;

/** Splits an approved script into narration lines matching keyframe beat timing. */
export function prepareNarrationLines(script: Script, voiceSpec?: VoiceSpec): NarrationLine[] {
  return script.beats.map((beat) => ({
    beatIndex: beat.index,
    text: beat.narration,
    targetSeconds: beat.seconds,
    voiceSpec: voiceSpec
      ? { ...voiceSpec, text: beat.narration }
      : { ...VoiceSpecSchema.parse({}), text: beat.narration },
  }));
}

export const CameraMoveSchema = z.enum(["push-in", "pan", "orbit", "static", "reference"]);
export type CameraMove = z.infer<typeof CameraMoveSchema>;

export const CameraMotionOptionSchema = z.enum(["reference", "off", "subtle", "dynamic"]);
export type CameraMotionOption = z.infer<typeof CameraMotionOptionSchema>;

export const CameraMotionTypeSchema = z.enum([
  "focus_part",
  "wide",
  "push-in",
  "pan",
  "orbit",
  "static",
]);
export type CameraMotionType = z.infer<typeof CameraMotionTypeSchema>;

export const CameraSpecSchema = z.object({
  type: CameraMotionTypeSchema,
  targetPart: z.string().optional(),
  zoom: z.number().min(1.0).max(3.0).default(1.0),
  targetBbox: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number().default(0),
      height: z.number().default(0),
    })
    .optional(),
  transitionDurationSec: z.number().min(0.1).max(3.0).default(0.75).optional(), // 0.6–0.9s ease-in-out
  leadInSec: z.number().min(0).max(2.0).default(0.3).optional(), // starts ~0.3s before part entry
  holdDrift: z.number().min(0).max(0.1).default(0.015).optional(), // 1–2% drift
});
export type CameraSpec = z.infer<typeof CameraSpecSchema>;

export const TransitionTypeSchema = z.enum(["cut", "crossfade"]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const ShotItemSchema = z.object({
  index: z.number().int().min(0),
  beatIndex: z.number().int().min(0),
  firstKeyframeIndex: z.number().int().min(0),
  lastKeyframeIndex: z.number().int().min(0),
  durationSec: z.number().positive(),
  motionPrompt: z.string().min(1),
  cameraMove: CameraMoveSchema.default("push-in"),
  camera: CameraSpecSchema.optional(),
  transition: TransitionTypeSchema.default("crossfade"),
  transitionDurationSec: z.number().min(0).max(2).default(0.5),
});
export type ShotItem = z.infer<typeof ShotItemSchema>;

export const ShotPlanSchema = z.object({
  title: z.string(),
  shots: z.array(ShotItemSchema).min(1),
  totalDurationSec: z.number().positive(),
});
export type ShotPlan = z.infer<typeof ShotPlanSchema>;

export interface BuildDefaultShotPlanParams {
  script: Script;
  voiceManifestTakes?: Array<{ beat: number; durationSec: number }>;
  artPlan?: ArtPlan;
  cameraMotion?: CameraMotionOption;
  maxTotalDurationSec?: number;
}

export function buildDefaultShotPlan(params: BuildDefaultShotPlanParams): ShotPlan {
  const { script, voiceManifestTakes, artPlan } = params;
  const cameraMotion = params.cameraMotion ?? "reference";
  const numBeats = script.beats.length;

  const legacyMoves: CameraMove[] = ["push-in", "pan", "orbit", "push-in", "static"];

  const shots: ShotItem[] = script.beats.map((beat, i) => {
    const manifestTake = voiceManifestTakes?.find((t) => t.beat === beat.index);
    const durationSec = manifestTake ? manifestTake.durationSec : beat.seconds;
    const isFirst = i === 0;
    const isLast = i === numBeats - 1;

    const edit = artPlan?.edits?.find((e) => e.beatIndex === beat.index);
    const targetPart = edit?.addObject || beat.so_you_add || `part_${i + 1}`;

    const legacyMoves: CameraMove[] = ["push-in", "pan", "orbit", "push-in", "static"];
    let cameraMove: CameraMove = legacyMoves[i % legacyMoves.length];
    let camera: CameraSpec;

    if (cameraMotion === "off") {
      cameraMove = "static";
      camera = { type: "static", zoom: 1.0 };
    } else if (cameraMotion === "subtle") {
      cameraMove = "push-in";
      camera = { type: "push-in", zoom: 1.1 };
    } else if (cameraMotion === "dynamic") {
      cameraMove = "push-in";
      camera = { type: "push-in", zoom: 1.3 };
    } else {
      // "reference" mode:
      // In Build-Up mode (with connected system graph), every beat reveals a component and dynamically focuses on it.
      // In standard mode: opens on wide, pushes in on intermediate beats, and pulls back on the payoff beat.
      const isBuildUpSystem = Boolean(artPlan?.layout?.system);
      if (!isBuildUpSystem && (isFirst || isLast)) {
        camera = { type: "wide", zoom: 1.0 };
      } else {
        // In Build-Up mode: 1.55x. In standard mode: 1.6–1.8x
        const zoom = isBuildUpSystem ? 1.55 : Math.round((1.6 + ((i % 3) - 1) * 0.1) * 10) / 10;
        const matchedPart =
          artPlan?.layout?.system?.parts.find(
            (p) =>
              p.id.toLowerCase() === targetPart.toLowerCase() ||
              p.name.toLowerCase() === targetPart.toLowerCase() ||
              p.beat === beat.index,
          ) ??
          artPlan?.layout?.parts?.find(
            (p) =>
              p.name.toLowerCase() === targetPart.toLowerCase() ||
              (p.entry && p.entry.toLowerCase().includes(targetPart.toLowerCase())),
          );
        const targetBbox = matchedPart?.bbox
          ? {
              x: matchedPart.bbox.x,
              y: matchedPart.bbox.y,
              width: matchedPart.bbox.w,
              height: matchedPart.bbox.h,
            }
          : {
              x: 540,
              y: 960,
              width: 200,
              height: 200,
            };
        camera = {
          type: "focus_part",
          targetPart,
          zoom: Math.max(1.4, Math.min(2.2, zoom)),
          targetBbox,
          transitionDurationSec: 0.75, // 0.6–0.9s ease-in-out
          leadInSec: 0.3, // starts ~0.3s before part entry
          holdDrift: 0.015, // 1–2% hold drift
        };
      }
    }

    return {
      index: i,
      beatIndex: beat.index,
      firstKeyframeIndex: i,
      lastKeyframeIndex: i + 1,
      durationSec: Math.round(durationSec * 100) / 100,
      motionPrompt: `${beat.so_you_add} appears with smooth fluid motion. ${beat.you_do}.`,
      cameraMove,
      camera,
      transition: isLast ? "cut" : "crossfade",
      transitionDurationSec: isLast ? 0 : 0.5,
    };
  });

  let totalDurationSec = Math.round(shots.reduce((acc, s) => acc + s.durationSec, 0) * 100) / 100;

  if (params.maxTotalDurationSec && totalDurationSec > params.maxTotalDurationSec && shots.length > 0) {
    const scale = params.maxTotalDurationSec / totalDurationSec;
    let accumulated = 0;
    for (let i = 0; i < shots.length; i++) {
      if (i === shots.length - 1) {
        shots[i].durationSec = Math.max(0.5, Math.round((params.maxTotalDurationSec - accumulated) * 100) / 100);
      } else {
        const scaled = Math.round(shots[i].durationSec * scale * 100) / 100;
        shots[i].durationSec = scaled;
        accumulated += scaled;
      }
    }
    totalDurationSec = Math.round(shots.reduce((acc, s) => acc + s.durationSec, 0) * 100) / 100;
  }

  return {
    title: script.title,
    shots,
    totalDurationSec,
  };
}

export const QcCheckItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  passed: z.boolean(),
  actual: z.string(),
  expected: z.string(),
  details: z.string().optional(),
});
export type QcCheckItem = z.infer<typeof QcCheckItemSchema>;

export const QcReportSchema = z.object({
  jobId: z.string(),
  passed: z.boolean(),
  checks: z.array(QcCheckItemSchema),
  checkedAt: z.string(),
  mediaSpecs: z.object({
    width: z.number(),
    height: z.number(),
    fps: z.number(),
    durationSec: z.number(),
    hasAudio: z.boolean(),
    integratedLufs: z.number().optional(),
  }),
});
export type QcReport = z.infer<typeof QcReportSchema>;

export const SocialPlatformEnum = z.enum(["tiktok", "instagram", "youtube", "facebook"]);
export type SocialPlatform = z.infer<typeof SocialPlatformEnum>;

export const PlatformPostSchema = z
  .object({
    platform: SocialPlatformEnum,
    title: z.string().max(100).optional(),
    caption: z.string().min(1),
    hashtags: z.array(z.string().regex(/^#[\w\d_]+$/)).min(3).max(30),
    pinnedComment: z.string().optional(),
    aiDisclosure: z.string().min(1),
    aiLabelFlag: z.literal(true).or(z.boolean()),
    plannedPostTime: z.string().nullable().optional(),
  })
  .superRefine((val, ctx) => {
    // Platform character limits:
    // TikTok: caption <= 2200 chars
    if (val.platform === "tiktok" && val.caption.length > 2200) {
      ctx.addIssue({
        code: "custom",
        message: "TikTok caption exceeds 2,200 character limit",
        path: ["caption"],
      });
    }
    // Instagram: caption <= 2200 chars, max 30 hashtags
    if (val.platform === "instagram") {
      if (val.caption.length > 2200) {
        ctx.addIssue({
          code: "custom",
          message: "Instagram caption exceeds 2,200 character limit",
          path: ["caption"],
        });
      }
      if (val.hashtags.length > 30) {
        ctx.addIssue({
          code: "custom",
          message: "Instagram exceeds 30 hashtags limit",
          path: ["hashtags"],
        });
      }
    }
    // YouTube Shorts: title <= 100 chars, description <= 5000 chars
    if (val.platform === "youtube") {
      if (val.title && val.title.length > 100) {
        ctx.addIssue({
          code: "custom",
          message: "YouTube title exceeds 100 character limit",
          path: ["title"],
        });
      }
      if (val.caption.length > 5000) {
        ctx.addIssue({
          code: "custom",
          message: "YouTube description exceeds 5,000 character limit",
          path: ["caption"],
        });
      }
    }
    // Facebook Reels: caption <= 5000 chars
    if (val.platform === "facebook" && val.caption.length > 5000) {
      ctx.addIssue({
        code: "custom",
        message: "Facebook caption exceeds 5,000 character limit",
        path: ["caption"],
      });
    }
  });

export type PlatformPost = z.infer<typeof PlatformPostSchema>;

export const SocialSchema = z.object({
  title: z.string().optional(),
  posts: z.array(PlatformPostSchema).min(1),
  updatedAt: z.string().optional(),
});
export type Social = z.infer<typeof SocialSchema>;
export const SocialPackageSchema = SocialSchema;
export type SocialPackage = Social;

/* ---------------- Pocket Engineer episode plan (Phase 2) ---------------- */

export const PE_SECTIONS = ["hook", "intact", "slice", "follow", "payoff"] as const;
export const PeSectionSchema = z.enum(PE_SECTIONS);
export type PeSection = z.infer<typeof PeSectionSchema>;

export const PE_THINGS_TO_FOLLOW = ["water", "heat", "electricity", "force"] as const;

export const PeShotKindSchema = z.enum(["still", "vidu", "hardcut", "reverse"]);
export type PeShotKind = z.infer<typeof PeShotKindSchema>;

/** shot-03, shot-05b, shot-03-start, shot-07a-end */
export const PE_IMAGE_STEM_RE = /^shot-(\d{2})([a-z])?(-start|-end)?$/;

/** Pip's output: the episode idea. */
export const PeEpisodeIdeaSchema = z.object({
  episodeNumber: z.number().int().positive().optional(),
  machine: z.string().min(2),
  oneIdea: z.string().min(5),
  thingToFollow: z.enum(PE_THINGS_TO_FOLLOW),
  hook: z.string().min(5),
  factsToVerify: z.array(z.string()).default([]),
  safetyNote: z.string().optional(),
});
export type PeEpisodeIdea = z.infer<typeof PeEpisodeIdeaSchema>;

export const PeShotSchema = z.object({
  index: z.number().int().min(1).max(PE_REEL.shotCount),
  section: PeSectionSchema,
  seconds: z.number().positive(),
  narration: z.string().min(3),
  onScreenCaption: z.string().optional(),
  keywordsOrange: z.array(z.string()).default([]),
  kind: PeShotKindSchema,
  /** exact file stems, e.g. shot-03-start, shot-03-end, shot-08a, shot-08b */
  images: z.array(z.string().regex(PE_IMAGE_STEM_RE, "image stems look like shot-03, shot-05b, shot-03-start")).min(1),
  /** human-readable "Images used" column, e.g. "shot-03-start -> shot-03-end" */
  imagesUsed: z.string().default(""),
  capcutEdits: z.array(z.string()).default([]),
  sfx: z.array(z.string()).default([]),
  orangePart: z.string().min(1),
});
export type PeShot = z.infer<typeof PeShotSchema>;

export const PeSyncSuggestionSchema = z.object({
  fromShot: z.number().int().min(1).max(PE_REEL.shotCount),
  toShot: z.number().int().min(1).max(PE_REEL.shotCount),
  sentence: z.string().min(1),
  reason: z.string().min(1),
});
export type PeSyncSuggestion = z.infer<typeof PeSyncSuggestionSchema>;

export const PeNarrationSyncSchema = z.object({
  suggestions: z.array(PeSyncSuggestionSchema).default([]),
});
export type PeNarrationSync = z.infer<typeof PeNarrationSyncSchema>;

/** One verified part of the real machine (Phase 3). */
export const PePartSchema = z.object({
  /** stable id, e.g. "heating_element"; prompts reference parts by id */
  id: z.string().regex(/^[a-z][a-z0-9_]*$/, "part ids are snake_case"),
  name: z.string().min(2),
  whereItSits: z.string().min(3),
  connectsTo: z.array(z.string()).default([]),
  material: z.string().min(2),
  movesInShot: z.array(z.number().int().min(1).max(PE_REEL.shotCount)).default([]),
});
export type PePart = z.infer<typeof PePartSchema>;

export const PePartsSheetSchema = z
  .object({
    machine: z.string().min(2),
    parts: z.array(PePartSchema).min(3),
    /** things that must NEVER be drawn (e.g. "gears in a drill handle") */
    mustNotDraw: z.array(z.string().min(2)).default([]),
    simplifications: z.array(z.string()).default([]),
    sources: z.array(z.string()).default([]),
  })
  .superRefine((sheet, ctx) => {
    const ids = new Set<string>();
    sheet.parts.forEach((p, i) => {
      if (ids.has(p.id)) ctx.addIssue({ code: "custom", message: `duplicate part id "${p.id}"`, path: ["parts", i, "id"] });
      ids.add(p.id);
    });
    sheet.parts.forEach((p, i) => {
      for (const c of p.connectsTo) {
        if (!ids.has(c)) ctx.addIssue({ code: "custom", message: `part "${p.id}" connects to unknown part "${c}"`, path: ["parts", i, "connectsTo"] });
      }
    });
  });
export type PePartsSheet = z.infer<typeof PePartsSheetSchema>;

/** Prompts are written after the anatomy check (Phase 3), so they are optional at Gate 1. */
export const PePromptsSchema = z.object({
  gemini: z
    .array(
      z.object({
        stem: z.string().regex(PE_IMAGE_STEM_RE),
        /** the full assembled prompt: master style + shot (+ edit instruction) + avoid line */
        prompt: z.string().min(1),
        /** shot description without the master/avoid lines (what the image shows) */
        shot: z.string().optional(),
        /** for -end images: the "change only this" instruction (an edit of editOf) */
        editInstruction: z.string().optional(),
        editOf: z.string().regex(PE_IMAGE_STEM_RE).optional(),
        /** parts-sheet ids this image shows; the first is the orange part */
        partIds: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  vidu: z.array(z.object({ shot: z.number().int().min(1).max(PE_REEL.shotCount), prompt: z.string().min(1) })).default([]),
  elevenlabs: z.string().optional(),
});

const PE_VIDU_SHOTS = { min: 3, max: 5 } as const;
const PE_WORDS = { min: 115, max: 145 } as const;

export const PeEpisodePlanSchema = z
  .object({
    episodeNumber: z.number().int().positive(),
    machine: z.string().min(2),
    oneIdea: z.string().min(5),
    thingToFollow: z.enum(PE_THINGS_TO_FOLLOW),
    hook: z.string().min(5),
    /** full spoken script */
    script: z.string().min(20),
    wordCount: z.number().int().positive(),
    estSeconds: z.number().positive(),
    shots: z.array(PeShotSchema),
    prompts: PePromptsSchema.optional(),
    partsSheet: PePartsSheetSchema.optional(),
    accuracyChecklist: z.array(z.string()).default([]),
    simplifications: z.array(z.string()).default([]),
    postCaption: z.string().min(1),
    /** Line-by-line narration/picture sync suggestions shown at Gate 1. */
    syncCheck: PeNarrationSyncSchema.optional(),
  })
  .superRefine((plan, ctx) => {
    const issue = (message: string, p: (string | number)[] = []) => ctx.addIssue({ code: "custom", message, path: p });
    const { shots } = plan;

    if (shots.length !== PE_REEL.shotCount) {
      issue(`exactly ${PE_REEL.shotCount} shots required, got ${shots.length}`, ["shots"]);
    }
    shots.forEach((s, i) => {
      if (s.index !== i + 1) issue(`shot indexes must run 1..${PE_REEL.shotCount} in order (position ${i + 1} has index ${s.index})`, ["shots", i, "index"]);
    });

    const total = shots.reduce((a, s) => a + s.seconds, 0);
    if (total < PE_REEL.minSeconds || total > PE_REEL.maxSeconds) {
      issue(`total shot seconds must be ${PE_REEL.minSeconds}-${PE_REEL.maxSeconds}, got ${Math.round(total * 10) / 10}`, ["shots"]);
    }
    if (plan.wordCount < PE_WORDS.min || plan.wordCount > PE_WORDS.max) {
      issue(`word count must be ${PE_WORDS.min}-${PE_WORDS.max}, got ${plan.wordCount}`, ["wordCount"]);
    }

    const viduShots = shots.filter((s) => s.kind === "vidu");
    if (viduShots.length < PE_VIDU_SHOTS.min || viduShots.length > PE_VIDU_SHOTS.max) {
      issue(`${PE_VIDU_SHOTS.min}-${PE_VIDU_SHOTS.max} shots must be kind "vidu", got ${viduShots.length}`, ["shots"]);
    }

    shots.forEach((s, i) => {
      const at = (f: string) => ["shots", i, f];
      if (s.kind === "vidu") {
        if (!s.images.some((x) => x.endsWith("-start"))) issue(`vidu shot ${s.index} needs a -start image`, at("images"));
        if (!s.images.some((x) => x.endsWith("-end"))) issue(`vidu shot ${s.index} needs an -end image`, at("images"));
      }
      if (s.kind === "hardcut" && s.images.length < 2) issue(`hardcut shot ${s.index} needs two images (a, b)`, at("images"));
      if (s.kind !== "reverse") {
        for (const stem of s.images) {
          const m = PE_IMAGE_STEM_RE.exec(stem);
          if (m && Number(m[1]) !== s.index) issue(`image ${stem} does not belong to shot ${s.index}`, at("images"));
        }
      }
    });

    if (shots.length === PE_REEL.shotCount) {
      if (shots[0].section !== "hook") issue("shot 1 must be the hook section", ["shots", 0, "section"]);
      if (shots[shots.length - 1].section !== "payoff") issue("the last shot must be the payoff section", ["shots", shots.length - 1, "section"]);
      let prev = -1;
      shots.forEach((s, i) => {
        const rank = PE_SECTIONS.indexOf(s.section);
        if (rank < prev) issue(`sections must run hook, intact, slice, follow, payoff (shot ${s.index} goes backwards)`, ["shots", i, "section"]);
        prev = Math.max(prev, rank);
      });
      const last = shots[shots.length - 1];
      if (!last.narration.includes(PE_CTA_LINE)) issue(`the last shot's narration must contain the CTA line: "${PE_CTA_LINE}"`, ["shots", shots.length - 1, "narration"]);
    }

    if (!plan.script.includes(PE_CTA_LINE)) issue("the script must contain the CTA line", ["script"]);

    if (plan.prompts && plan.prompts.gemini.length > 0) {
      const have = new Set(plan.prompts.gemini.map((p) => p.stem));
      shots.forEach((s, i) => {
        if (s.kind === "vidu" || s.kind === "hardcut") {
          for (const stem of s.images) {
            if (!have.has(stem)) issue(`image ${stem} (shot ${s.index}) has no Gemini prompt`, ["prompts", "gemini"]);
          }
        }
        void i;
      });
    }
  });
export type PeEpisodePlan = z.infer<typeof PeEpisodePlanSchema>;

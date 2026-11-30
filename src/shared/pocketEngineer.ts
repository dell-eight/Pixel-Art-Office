/**
 * Pocket Engineer series constants - the single home for everything that is fixed across episodes.
 * Format numbers (duration, shot count, ...) live in PE_REEL in schemas.ts.
 * Pure module: no node imports, safe to use from client and server.
 */

export const PE_MASTER_STYLE_PROMPT =
  "Clean 3D cutaway illustration, object sliced cleanly in half to reveal its internal parts, studio product render, matte slate-gray background, soft overhead light, subtle reflections, the key part highlighted in vivid orange (#FF5A1F), all other parts in realistic metal and white plastic, crisp technical-illustration style, simple and easy to read, no text, no labels, vertical 9:16 composition, subject centered with empty space at top and bottom for captions.";

export const PE_AVOID_LINE =
  "Avoid: text, letters, numbers, labels, watermarks, logos, brand names, people, hands, clutter, extra random parts, distorted shapes, blurry, dark background.";

export const PE_ACCENT_HEX = "#FF5A1F";

export const PE_HASHTAGS = ["#PocketEngineer", "#HowItWorks", "#Engineering", "#ScienceExplained", "#STEM"] as const;

export const PE_CTA_LINE = "Follow Pocket Engineer for more machines, sliced open.";

export const PE_END_CARD_TEXT = "Follow for more machines.";

/** ElevenLabs voice used in PE mode when ELEVENLABS_VOICE_ID is unset. */
export const PE_DEFAULT_VOICE_ID = "uFIXVu9mmnDZ7dTKCBTX";

export const PE_VOICE_SETTINGS = {
  stability: 0.5,
  similarity: 0.75,
  style: 0,
  speed: 1.0,
} as const;

/* ---------------- File naming ---------------- */

export type PeFrameRole = "start" | "end";

export interface PeShotNameOptions {
  /** Sub-shot letter for shots split into variants, e.g. "b" -> shot-05b. */
  variant?: string;
  /** Start/end frame of a hero-clip pair. Omit for a single still. */
  role?: PeFrameRole;
}

/** "shot-01", "shot-05b-start", "shot-07a-end". Shot numbers are 1-based and zero-padded to 2 digits. */
export function peShotStem(shot: number, opts: PeShotNameOptions = {}): string {
  if (!Number.isInteger(shot) || shot < 1) throw new Error(`Invalid PE shot number: ${shot}`);
  if (opts.variant !== undefined && !/^[a-z]$/.test(opts.variant)) {
    throw new Error(`Invalid PE shot variant "${opts.variant}" (expected a single lowercase letter)`);
  }
  const n = String(shot).padStart(2, "0");
  return `shot-${n}${opts.variant ?? ""}${opts.role ? `-${opts.role}` : ""}`;
}

export function peImageFileName(shot: number, opts: PeShotNameOptions = {}): string {
  return `${peShotStem(shot, opts)}.png`;
}

export function peClipFileName(shot: number, opts: Pick<PeShotNameOptions, "variant"> = {}): string {
  return `${peShotStem(shot, opts)}.mp4`;
}

const FORBIDDEN_FOLDER_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

/** Episode subfolders under the episode folder (names match the desk layout the user keeps). */
export const PE_IMAGES_FOLDER = "images";
export const PE_CLIPS_FOLDER = "animated clips";
export const PE_VOICEOVER_FOLDER = "voiceover";
export const PE_FINAL_FOLDER = "Final Output";
/** Holds the episode plan (episode-plan.md / .json) next to the assets it describes. */
export const PE_PLANNING_FOLDER = "planning";

/** "Episode 3 — Water Heater"; characters Windows forbids in folder names are dropped. */
export function peEpisodeFolderName(episodeNumber: number, machine: string): string {
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid PE episode number: ${episodeNumber}`);
  }
  const safeMachine = machine.replace(FORBIDDEN_FOLDER_CHARS, "").replace(/\s+/g, " ").trim();
  if (!safeMachine) throw new Error("PE machine name is empty");
  return `Episode ${episodeNumber} — ${safeMachine}`;
}

function winJoin(...parts: string[]): string {
  return parts.map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, "") : p.replace(/^[\\/]+|[\\/]+$/g, ""))).join("\\");
}

/** "<PE_OUTPUT_ROOT>\Episode N <machine>" - always Windows-style, since the output root is a Windows path. */
export function peEpisodeDir(outputRoot: string, episodeNumber: number, machine: string): string {
  return winJoin(outputRoot, peEpisodeFolderName(episodeNumber, machine));
}

/** "<PE_OUTPUT_ROOT>\Episode N — <machine>\images" */
export function peImagesDir(outputRoot: string, episodeNumber: number, machine: string): string {
  return winJoin(peEpisodeDir(outputRoot, episodeNumber, machine), PE_IMAGES_FOLDER);
}

/** "<PE_OUTPUT_ROOT>\Episode N — <machine>\animated clips" */
export function peClipsDir(outputRoot: string, episodeNumber: number, machine: string): string {
  return winJoin(peEpisodeDir(outputRoot, episodeNumber, machine), PE_CLIPS_FOLDER);
}

/** "<PE_OUTPUT_ROOT>\Episode N — <machine>\planning" */
export function pePlanningDir(outputRoot: string, episodeNumber: number, machine: string): string {
  return winJoin(peEpisodeDir(outputRoot, episodeNumber, machine), PE_PLANNING_FOLDER);
}

/* ---------------- Phase 6: hero clips ---------------- */

/** Clip length for Vidu Start-End to Video in PE mode (snapViduDuration still applies per model). */
export const PE_CLIP_SECONDS = 5;
/** Playbook: about 18 Vidu credits per 720p clip. The ledger records credits, not seconds. */
export const PE_VIDU_CREDITS_PER_CLIP = 18;
/** API price per credit (USD) used for the budget estimate. */
export const PE_VIDU_USD_PER_CREDIT = 0.005;

/** Appended to the Vidu prompt for the one stricter retry. */
export function peStricterClipSuffix(part: string): string {
  return ` Only the ${part} moves; everything else is completely still; nothing falls, floats or appears; camera locked, no zoom, no pan.`;
}

/** What the edit sheet says for a hero shot whose clip failed review twice (free, honest fallback). */
export function peHardCutNote(shot: number): string {
  const n = String(shot).padStart(2, "0");
  return `hold shot-${n}-start, hard cut to shot-${n}-end with a 10% zoom bounce, click SFX on the cut`;
}

/** What the edit sheet says for a reversed shot. */
export function peReverseNote(sourceStem: string): string {
  return `reverse ${sourceStem} clip in CapCut`;
}

/* ---------------- Phase 7: voice ---------------- */

/** Series respellings (lower-case word -> one speakable token). Applied to the text sent to the voice only. */
export const PE_DEFAULT_RESPELLINGS: Readonly<Record<string, string>> = {
  bimetallic: "bye-metallic",
  bimetal: "bye-metal",
};

/* ---------------- Phase 9: post ---------------- */

/** Third line of every post: invites the next machine request. */
export const PE_POST_PROMPT_LINE = "What machine should we slice open next? 👇";
export const PE_AI_DISCLOSURE = "Made with AI: script, 3D cutaway visuals and voiceover.";
export const PE_AI_LABEL_REMINDER = "Switch on the AI label in Meta Planner before scheduling.";
export const PE_TIMEZONE = "Asia/Manila";
/** Default daily slot (24h, Asia/Manila). Same time every day; a hypothesis to test, not a fact. */
export const PE_DEFAULT_POST_TIME = "19:00";

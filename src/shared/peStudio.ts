/**
 * Pocket Engineer Studio: the second world. Client-safe definitions (no node imports).
 * See docs/pocket-engineer-studio-plan.md.
 */

export type WorldId = "reel-office" | "pe-studio";

/**
 * The Reel Office (the older Gemini + Vidu + CapCut line) is hidden for now: its code, data and API stay as they are, it is just
 * not reachable from the interface. Set this to true to bring back the world switcher and its tabs.
 */
export const SHOW_REEL_OFFICE = false;

/** Tabs that belong to the Reel Office. While it is hidden, nothing should open them. */
export const REEL_OFFICE_TABS = ["office-floor", "pipeline-kanban", "templates", "content-calendar", "staff-roster"] as const;

const ALL_WORLDS: readonly { id: WorldId; label: string; icon: string }[] = [
  { id: "reel-office", label: "Reel Office", icon: "apartment" },
  { id: "pe-studio", label: "PE Studio", icon: "movie_filter" },
];
export const WORLDS = ALL_WORLDS.filter((w) => SHOW_REEL_OFFICE || w.id !== "reel-office");

/** What a desk is run by (Phase 1 only draws them; later phases run them). */
export type StudioDeskKind = "ai" | "script" | "human";

export interface StudioDesk {
  id: string;
  code: string;
  name: string;
  title: string;
  kind: StudioDeskKind;
  /** the film stage that must be reached for this desk's work to count as done */
  doneAt: FilmStage;
  /** which office character look to borrow (Role key of ROLE_PALETTES) */
  look: "producer" | "scriptwriter" | "artDirector" | "illustrator" | "animator" | "voiceActor" | "editor" | "socialManager";
  /** tile position on the studio floor (16 px tiles) */
  col: number;
  row: number;
}

/** A film's furthest reached stage, from the files in its folder. Order matters. */
export const FILM_STAGES = [
  "empty",
  "drafted", // script.json
  "voiced", // voice/voice.mp3 + voice/words.json
  "drawn", // index.html
  "rendered", // final .mp4
  "thumbnail", // thumbnail.png
  "ready", // post.json (packaged, not yet logged from the studio)
  "logged", // logged to the sheet (.pe-studio.json)
] as const;
export type FilmStage = (typeof FILM_STAGES)[number];

export const STAGE_LABEL: Record<FilmStage, string> = {
  empty: "Empty",
  drafted: "Script",
  voiced: "Voiced",
  drawn: "Drawn",
  rendered: "Rendered",
  thumbnail: "Thumbnail",
  ready: "Packaged",
  logged: "Logged",
};

export function stageIndex(stage: FilmStage): number {
  return FILM_STAGES.indexOf(stage);
}

/** The 8 working desks. The two gates are doors on the floor, drawn by the view. */
export const STUDIO_DESKS: readonly StudioDesk[] = [
  { id: "scout", code: "SCT", name: "Tess", title: "Topic Scout", kind: "ai", doneAt: "drafted", look: "producer", col: 3, row: 4 },
  { id: "writer", code: "WRI", name: "Ren", title: "Writer", kind: "ai", doneAt: "drafted", look: "scriptwriter", col: 9, row: 4 },
  { id: "voice", code: "VOX", name: "Jarn", title: "Voice", kind: "script", doneAt: "voiced", look: "voiceActor", col: 15, row: 4 },
  { id: "draw", code: "DRW", name: "Lemo", title: "Animator", kind: "ai", doneAt: "drawn", look: "animator", col: 21, row: 4 },
  { id: "sound", code: "SND", name: "Bo", title: "Sound", kind: "script", doneAt: "rendered", look: "editor", col: 3, row: 11 },
  { id: "render", code: "REN", name: "Rex", title: "Render", kind: "script", doneAt: "rendered", look: "illustrator", col: 9, row: 11 },
  { id: "qc", code: "QC", name: "Quinn", title: "Checker", kind: "ai", doneAt: "rendered", look: "artDirector", col: 15, row: 11 },
  { id: "thumb", code: "THB", name: "Pia", title: "Thumbnail", kind: "ai", doneAt: "thumbnail", look: "socialManager", col: 21, row: 11 },
];

export const STUDIO_GRID = { cols: 28, rows: 17, tile: 16 } as const;

/** The stages the studio runs for a film, in order. Each is run by one desk. */
export const RUN_STAGES = ["voice", "draw", "sound", "render", "qc", "thumb"] as const;
export type RunStageId = (typeof RUN_STAGES)[number];

/** What a stage spends: ElevenLabs credits, OpenAI credits, or nothing. */
export type StageCost = "elevenlabs" | "openai" | null;

export const RUN_STAGE_INFO: Record<RunStageId, { label: string; desk: string; cost: StageCost; what: string }> = {
  voice: { label: "Voice", desk: "voice", cost: "elevenlabs", what: "ElevenLabs voice + word timings" },
  draw: { label: "Draw", desk: "draw", cost: "openai", what: "the Animator writes the film page and the sound cues" },
  sound: { label: "Sound", desk: "sound", cost: null, what: "sound effects and the mix (-14 LUFS)" },
  render: { label: "Render", desk: "render", cost: null, what: "draw every frame, encode the MP4, poster and SRT" },
  qc: { label: "Checks", desk: "qc", cost: null, what: "size, fps, length, loudness, a contact sheet and a look" },
  thumb: { label: "Thumb", desk: "thumb", cost: "openai", what: "the thumbnail, built from the film itself" },
};

/** A human gate (Gate 1: the script, Gate 2: the final cut). Films made before the gates existed have none. */
export interface GateState {
  status: "waiting" | "approved" | "changes" | "rejected";
  note?: string;
  at: string;
}

/** What the Writer decided besides the script, kept for the per-video record in post.json. */
export interface WriterRecord {
  slot: string;
  pillar: string;
  hookType: string;
  oneIdea: string;
  aha: string;
  sequelIdea: string;
}

export interface FilmUsageSummary {
  estUsd: number;
  calls: number;
}

export type RunStatus = "running" | "done" | "failed" | "cancelled" | "interrupted";
export type StageStatus = "pending" | "running" | "done" | "skipped" | "failed";

export interface StageState {
  id: RunStageId;
  status: StageStatus;
  startedAt?: string;
  finishedAt?: string;
  message?: string;
  progress?: number;
}

export interface RunState {
  id: string;
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  stages: StageState[];
  error?: string;
  /** last lines of output from the scripts (never contains keys) */
  log: string[];
}

export interface QcCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

/** The Checker desk's look at the contact sheet (OpenAI vision). It advises; it never fails a film by itself. */
export interface QcLook {
  at: string;
  verdict: "pass" | "problems";
  problems: { severity: "major" | "minor"; what: string }[];
  /** set when the look could not run (no key, model error) */
  error?: string;
}

export interface QcReport {
  look?: QcLook;
  at: string;
  verdict: "pass" | "warn" | "fail";
  checks: QcCheck[];
  measured: { width: number; height: number; fps: number; durationSec: number; hasAudio: boolean; lufs: number | null; truePeakDb: number | null };
}

/** Live event pushed over /api/pe-studio/events while a run is going. */
export interface StudioRunEvent {
  type: "run:start" | "stage:start" | "stage:progress" | "stage:end" | "run:end";
  film: string;
  stage?: RunStageId;
  status?: RunStatus | StageStatus;
  progress?: number;
  message: string;
  level: "info" | "warn" | "error";
  at: string;
}

/** One topic the Scout proposes: scored with the playbook's five criteria (0 to 2 each, 7 of 10 needed). */
export interface ScoutCandidate {
  topic: string;
  pillar: string;
  slot: string;
  hook: string;
  reason: string;
  score: number;
  scores: { familiar: number; curiosityGap: number; visualReveal: number; mechanismDepth: number; accuracy: number };
}

/** The weekly batch: topics the Writer is turning into films one after another. */
export interface WeekItem {
  topic: string;
  status: "waiting" | "writing" | "done" | "failed";
  film?: string;
  error?: string;
}

export interface WeekState {
  id: string;
  startedAt: string;
  finishedAt?: string;
  items: WeekItem[];
}

/** The queue that runs every approved film through its stages, one after another. */
export interface QueueState {
  id: string;
  startedAt: string;
  finishedAt?: string;
  /** film folders in the order they will run */
  films: { name: string; status: "waiting" | "running" | "done" | "failed" | "skipped"; error?: string }[];
  cancelled?: boolean;
}

/** This month's spend on the studio's paid services (estimates, read from the films' own records). */
export interface StudioSpend {
  month: string;
  openaiUsd: number;
  openaiCalls: number;
  elevenLabsChars: number;
}

/** One film folder as the studio sees it. */
export interface FilmSummary {
  /** folder name under PE_OUTPUT_ROOT */
  name: string;
  title: string;
  stage: FilmStage;
  files: {
    script: boolean;
    voice: boolean;
    page: boolean;
    video: boolean;
    thumbnail: boolean;
    post: boolean;
  };
  /** set once the film has been logged to the sheet */
  logged: null | { rowNumber: number; slot: string; at: string; driveLink: string | null; fileName: string };
  /** folder modified time (ms since epoch) */
  updatedAt: number;
  /** can the studio run this folder's scripts? Older folders use a different layout. */
  runnable: { ok: boolean; missing: string[] };
  /** the first stage whose output is missing or older than its inputs; null when everything is current */
  nextStage: RunStageId | null;
  /** characters the voice stage would send to ElevenLabs */
  voiceChars: number;
  run: RunState | null;
  /** true only while this server process is really running it */
  running: boolean;
  qc: QcReport | null;
  /** null for films made before the gates existed (they are never blocked by one) */
  gate1: GateState | null;
  gate2: GateState | null;
  /** OpenAI spend on this film so far (estimate) */
  usage: FilmUsageSummary | null;
  /** true while the Writer is working on this film */
  writing: boolean;
  /** the Animator's contact sheet (draw/contact.jpg) exists */
  drawSheet: boolean;
}

export interface LogResult {
  ok: boolean;
  dryRun: boolean;
  rowNumber?: number;
  slot?: string;
  updated?: boolean;
  driveLink?: string | null;
  fileName?: string;
  message: string;
  row?: Record<string, unknown>;
  copied?: string[];
}

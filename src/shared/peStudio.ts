/**
 * Pocket Engineer Studio: the second world. Client-safe definitions (no node imports).
 * See docs/pocket-engineer-studio-plan.md.
 */

export type WorldId = "reel-office" | "pe-studio";

export const WORLDS: readonly { id: WorldId; label: string; icon: string }[] = [
  { id: "reel-office", label: "Reel Office", icon: "apartment" },
  { id: "pe-studio", label: "PE Studio", icon: "movie_filter" },
];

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

/** The four stages the studio can run by itself (no AI): each is run by one desk. */
export const RUN_STAGES = ["voice", "sound", "render", "qc"] as const;
export type RunStageId = (typeof RUN_STAGES)[number];

export const RUN_STAGE_INFO: Record<RunStageId, { label: string; desk: string; paid: boolean; what: string }> = {
  voice: { label: "Voice", desk: "voice", paid: true, what: "ElevenLabs voice + word timings" },
  sound: { label: "Sound", desk: "sound", paid: false, what: "sound effects and the mix (-14 LUFS)" },
  render: { label: "Render", desk: "render", paid: false, what: "draw every frame, encode the MP4, poster and SRT" },
  qc: { label: "Checks", desk: "qc", paid: false, what: "size, fps, length, loudness and a contact sheet" },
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

export interface QcReport {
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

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

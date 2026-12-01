import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => (v ?? "true").trim().toLowerCase() !== "false");
const boolDefaultFalse = z
  .string()
  .optional()
  .transform((v) => (v ?? "false").trim().toLowerCase() === "true");
const optStr = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required (see .env.example)"),
  MOCK_MODE: bool,
  MOCK_STAGE_MS: z.coerce.number().int().min(0).default(4000),
  MOCK_AUTO_APPROVE: boolDefaultFalse,
  DATA_DIR: z.string().default("./data"),
  OUTPUT_DIR: optStr,
  MODELS_DIR: optStr,
  TEMPLATES_DIR: optStr,
  FFMPEG_PATH: optStr,
  IMAGE_TIMEOUT_MS: z.coerce.number().int().positive().default(45000),
  TEXT_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  AUDIO_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
  VIDEO_TIMEOUT_MS: z.coerce.number().int().positive().default(300000),
  GEMINI_API_KEY: optStr,
  ELEVENLABS_API_KEY: optStr,
  VIDU_API_KEY: optStr,
  OPENAI_API_KEY: optStr,
  KLING_API_KEY: optStr,
  FAL_KEY: optStr,
  FAL_3D_MODEL: z.string().default("fal-ai/trellis"),
  GEMINI_TEXT_MODEL: optStr,
  GEMINI_IMAGE_MODEL: optStr,
  GEMINI_VIDEO_MODEL: optStr,
  VEO_MODEL: optStr,
  // TODO(pocket-engineer): PE mode should use Vidu's Q2-pro-fast model. Verify the exact API model id
  // against Vidu's API docs before setting it here; until then the existing default (viduq1) applies.
  VIDU_MODEL: optStr,
  ELEVENLABS_MODEL: optStr,
  ELEVENLABS_VOICE_ID: optStr,
  GEMINI_IMAGE_SIZE: z.string().default("2K"),
  PE_POST_TIME: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "PE_POST_TIME must be HH:mm").default("19:00"),
  PE_OUTPUT_ROOT: z.string().default("C:\\PocketEngineer_Outputs"),
  /** Pocket Engineer Studio: Google Sheet hand-off (Apps Script web app) and the synced Drive folder */
  PE_SHEET_WEBHOOK_URL: optStr,
  PE_SHEET_SECRET: optStr,
  PE_DRIVE_DIR: optStr,
  /** the Lemo-Opuscar library the film pages are rendered with (default: ~/lemo-opuscar) */
  LEMO_LIB_DIR: optStr,
  /** parallel browser workers for a film render (a render on its own can use up to 6) */
  PE_STUDIO_RENDER_WORKERS: z.coerce.number().int().min(1).max(6).default(4),
  /** OpenAI models for the studio desks. DRAW (writing the film page) wants the strongest coding model on the account. */
  PE_STUDIO_MODEL_TEXT: z.string().default("gpt-4.1"),
  PE_STUDIO_MODEL_DRAW: z.string().default("gpt-4.1"),
  /** US$ per million tokens, used to estimate what a call cost (set these to the chosen model prices) */
  PE_STUDIO_USD_PER_MTOK_IN: z.coerce.number().nonnegative().default(2),
  PE_STUDIO_USD_PER_MTOK_OUT: z.coerce.number().nonnegative().default(8),
  PE_LOUDNESS_TARGET_LUFS: z.coerce.number().default(-14),
  PE_LOUDNESS_FLOOR_LUFS: z.coerce.number().default(-16),
  /** build the CapCut draft through capcut-mcp after the edit kit ("false" to disable) */
  CAPCUT_AUTOEDIT: z.string().default("true"),
  CAPCUT_MCP_SERVER: z.string().default("C:\\Repo\\capcut-mcp\\src\\server.js"),
  CAPCUT_DRAFTS_DIR: optStr,
  /** an existing CapCut draft with video + text layers, cloned (emptied) as the base for each episode */
  CAPCUT_TEMPLATE_DRAFT: z.string().default("1128"),
  BUDGET_CAP_PHP: z.coerce.number().positive().default(5000),
  FX_USD_PHP: z.coerce.number().positive().default(58),
  MAX_REELS_IN_FLIGHT: z.coerce.number().int().positive().default(1),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = EnvSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error("Invalid environment:\n" + z.prettifyError(parsed.error));
    }
    cached = parsed.data;
  }
  return cached;
}

export function dataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), env().DATA_DIR);
}

export function outputDir(): string {
  const configured = env().OUTPUT_DIR;
  const dir = configured
    ? path.resolve(configured)
    : process.platform === "win32"
      ? "C:\\Pixel-Art-Office-Data\\outputs"
      : path.join(os.tmpdir(), "Pixel-Art-Office-Data", "outputs");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function modelsDir(): string {
  const configured = env().MODELS_DIR;
  const dir = configured
    ? path.resolve(configured)
    : process.platform === "win32"
      ? "C:\\Pixel-Art-Office-Data\\models"
      : path.join(os.tmpdir(), "Pixel-Art-Office-Data", "models");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function templatesDir(): string {
  const configured = env().TEMPLATES_DIR;
  const dir = configured
    ? path.resolve(configured)
    : path.join(modelsDir(), "templates");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

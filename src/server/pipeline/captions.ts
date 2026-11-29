import type { WordTimestamp } from "@/server/providers/types";

export interface CaptionChunk {
  id: number;
  start: number;
  end: number;
  text: string;
  words: WordTimestamp[];
}

export interface ChunkCaptionsOptions {
  maxWordsPerChunk?: number; // default 3
  maxCharsPerChunk?: number; // default 18
  pauseThresholdSec?: number; // default 0.25
}

const pad = (n: number, width: number) => String(Math.floor(n)).padStart(width, "0");

/** Format seconds to SRT timestamp: HH:MM:SS,mmm */
export function formatSrtTime(sec: number): string {
  if (sec < 0) sec = 0;
  const ms = Math.floor((sec % 1) * 1000);
  const totalSec = Math.floor(sec);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(ms, 3)}`;
}

/** Format seconds to ASS timestamp: H:MM:SS.cc (centiseconds) */
export function formatAssTime(sec: number): string {
  if (sec < 0) sec = 0;
  const cs = Math.floor((sec % 1) * 100);
  const totalSec = Math.floor(sec);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${h}:${pad(m, 2)}:${pad(s, 2)}.${pad(cs, 2)}`;
}

/**
 * Groups word-level timestamps into 1–3 word chunks (max ~18 chars)
 * for high-retention short-form ("Hormozi-style") vertical video captions.
 */
export function chunkWordTimestamps(
  words: WordTimestamp[],
  opts: ChunkCaptionsOptions = {},
): CaptionChunk[] {
  const maxWords = opts.maxWordsPerChunk ?? 3;
  const maxChars = opts.maxCharsPerChunk ?? 18;
  const pauseThreshold = opts.pauseThresholdSec ?? 0.25;

  if (words.length === 0) return [];

  const chunks: CaptionChunk[] = [];
  let currentWords: WordTimestamp[] = [];
  let chunkId = 1;

  const flushChunk = () => {
    if (currentWords.length === 0) return;
    const start = currentWords[0].start;
    const lastWord = currentWords[currentWords.length - 1];
    const end = Math.max(start + 0.15, lastWord.end);
    const text = currentWords.map((w) => w.word).join(" ");
    chunks.push({
      id: chunkId++,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      text,
      words: [...currentWords],
    });
    currentWords = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (currentWords.length === 0) {
      currentWords.push(w);
      continue;
    }

    const prevWord = currentWords[currentWords.length - 1];
    const wouldBeWordCount = currentWords.length + 1;
    const prospectiveText = [...currentWords.map((cw) => cw.word), w.word].join(" ");
    const hasLongPause = w.start - prevWord.end >= pauseThreshold;
    const prevHadPunctuation = /[.!?]$/.test(prevWord.word);

    if (
      wouldBeWordCount > maxWords ||
      prospectiveText.length > maxChars ||
      hasLongPause ||
      prevHadPunctuation
    ) {
      flushChunk();
      currentWords.push(w);
    } else {
      currentWords.push(w);
    }
  }

  flushChunk();
  return chunks;
}

/**
 * Generates standard SubRip (.srt) caption file content.
 */
export function generateSrt(chunks: CaptionChunk[]): string {
  const lines: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    lines.push(String(i + 1));
    lines.push(`${formatSrtTime(chunk.start)} --> ${formatSrtTime(chunk.end)}`);
    lines.push(chunk.text.toUpperCase());
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file formatted for 1080×1920 9:16 vertical video.
 * Features:
 * - Centered lower-third placement (Alignment: 2, MarginV: 320 to avoid TikTok/Reels UI)
 * - Bold high-contrast text (Impact/Arial Black 72pt, white with 6px black outline & shadow)
 * - Active word highlight in brand accent color (Emerald #4edea3 -> &H00A3DE4E& in ASS BGR)
 */
export interface GenerateAssOptions {
  mode?: "build-up" | "standard";
  accentBgr?: string; // default "&HA3DE4E&" (#4edea3)
  primaryBgr?: string; // default "&HFFFFFF&" (white)
  outlineBgr?: string; // default "&H000000&" (black)
  marginV?: number; // default 320 for standard, 0 for build-up
  fontSize?: number;
  outlineWidth?: number;
}

/**
 * Generates an Advanced SubStation Alpha (.ass) subtitle file formatted for 1080×1920 9:16 vertical video.
 * Supports:
 * - Standard mode: Lower-third placement (Alignment: 2), active word accent highlight.
 * - Build-Up Explainer mode: EXACT CENTER of screen (Alignment: 5), LARGE bold white text,
 *   THICK black outline (9px), NO highlight box or colored text, 1-2 words at a time.
 */
export function generateAss(
  chunks: CaptionChunk[],
  opts: GenerateAssOptions = {},
): string {
  const isBuildUp = opts.mode === "build-up";
  const accent = opts.accentBgr ?? "&HA3DE4E&";
  const primary = opts.primaryBgr ?? "&HFFFFFF&";
  const outline = opts.outlineBgr ?? "&H000000&";
  const marginV = isBuildUp ? (opts.marginV ?? 360) : (opts.marginV ?? 320);
  const fontSize = opts.fontSize ?? (isBuildUp ? 86 : 74);
  const outlineWidth = opts.outlineWidth ?? (isBuildUp ? 9 : 6);
  const alignment = isBuildUp ? 2 : 2; // 2 = bottom center (lower-third subterranean dirt zone, MarginV 360)
  const styleName = isBuildUp ? "BuildUpCenter" : "HormoziBold";

  const header = [
    "[Script Info]",
    "Title: Pixel-Art Office Short-Form Captions",
    "ScriptType: v4.00+",
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ${styleName},Impact,${fontSize},&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,${outlineWidth},0,${alignment},40,40,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

  for (const chunk of chunks) {
    if (isBuildUp || !chunk.words || chunk.words.length === 0) {
      // Build-Up mode: pure white text, thick black outline, NO highlight box or colored tags
      events.push(
        `Dialogue: 0,${formatAssTime(chunk.start)},${formatAssTime(chunk.end)},${styleName},,0,0,0,,${chunk.text.toUpperCase()}`,
      );
      continue;
    }

    // Standard mode: Emit synchronized active-word highlights during the chunk window
    for (let i = 0; i < chunk.words.length; i++) {
      const activeWord = chunk.words[i];
      const startSec = i === 0 ? chunk.start : activeWord.start;
      const nextWord = chunk.words[i + 1];
      const endSec = nextWord ? nextWord.start : chunk.end;

      if (endSec <= startSec) continue;

      const formattedWords = chunk.words.map((w, idx) => {
        const upper = w.word.toUpperCase();
        if (idx === i) {
          return `{\\c${accent}}${upper}{\\c${primary}}`;
        }
        return upper;
      });

      events.push(
        `Dialogue: 0,${formatAssTime(startSec)},${formatAssTime(endSec)},${styleName},,0,0,0,,${formattedWords.join(" ")}`,
      );
    }
  }

  return [...header, ...events, ""].join("\n");
}

import vm from "node:vm";

/**
 * House-style and contract checks on a film page, run before anything is rendered. They catch what would crash or
 * break the render (a syntax error, a missing READY, a non-deterministic clock) and what the series style forbids
 * (music, grain, a second font, remote files). They do not judge how the film looks: the probe frames do that.
 */

export interface LintResult {
  errors: string[];
  warnings: string[];
}

const FORBIDDEN: { re: RegExp; why: string }[] = [
  { re: /<audio\b|new\s+Audio\s*\(|AudioContext/i, why: "no audio in the page: the sound is built by sfx.mjs and mix.mjs (the series has no music)" },
  { re: /Math\.random\s*\(/, why: "Math.random makes frames differ between render workers: use a seeded generator" },
  { re: /Date\.now\s*\(|performance\.now\s*\(|new\s+Date\s*\(/, why: "the picture must depend only on t, not on a clock" },
  { re: /\bgrain\b/i, why: "the series style has no grain" },
  { re: /(?:src|href)\s*=\s*["']https?:|url\(\s*["']?https?:|fetch\(\s*["']https?:|import\s+.*from\s+["']https?:/i, why: "no remote files: everything is local" },
];

export function lintPage(html: string): LintResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const size = Buffer.byteLength(html);
  if (size < 4000) errors.push(`The page is only ${size} bytes: it cannot be a finished film.`);
  if (size > 90_000) errors.push(`The page is ${Math.round(size / 1000)} KB: too big to review. Simplify the drawing code.`);

  if (!/window\.READY\s*=\s*true/.test(html)) errors.push("The page never sets window.READY = true (after the font has loaded).");
  if (!/window\.render\s*=/.test(html)) errors.push("The page does not define window.render = (t) => { ... }.");
  if (!/<canvas[^>]*\bwidth="1080"[^>]*\bheight="1920"|<canvas[^>]*\bheight="1920"[^>]*\bwidth="1080"/.test(html)) {
    errors.push('The canvas must be <canvas id="c" width="1080" height="1920">.');
  }
  if (!/fonts\/Montserrat-ExtraBold\.ttf/.test(html) || !/font-family:\s*"Mont"/.test(html)) {
    errors.push('Load the font with @font-face { font-family:"Mont"; src:url("fonts/Montserrat-ExtraBold.ttf") } and use "800 Npx Mont".');
  }
  if (!/<script\s+src="timing\.js"/.test(html) || !/TIMING\.compute/.test(html)) errors.push('Include <script src="timing.js"></script> and call TIMING.compute(SCRIPT, WORDS, 2.3).');
  if (!/script\.json/.test(html) || !/voice\/words\.json/.test(html)) errors.push("Load script.json and voice/words.json with fetch at boot: never hard-code the narration or its timings.");
  if (!/#FF5A1F/i.test(html)) errors.push("The accent colour is orange #FF5A1F.");
  if (!/POCKET ENGINEER/.test(html)) errors.push("The end card needs the FOLLOW / POCKET ENGINEER pill.");
  if (!/\b1600\b/.test(html)) errors.push("Captions are drawn at y = 1600.");
  if (!/\b118\b/.test(html)) errors.push("The progress bar is a thin orange line at y = 118.");

  for (const f of FORBIDDEN) if (f.re.test(html)) errors.push(`Not allowed: ${f.why}.`);

  // compile every inline script without running it: a syntax error is reported with its line, before a browser is started
  const bodies = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (bodies.length === 0) errors.push("There is no inline <script> with the drawing code.");
  bodies.forEach((b, i) => {
    try {
      new vm.Script(b, { filename: `index.html <script ${i + 1}>` });
    } catch (e) {
      errors.push(`Syntax error: ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  const palette = new Set((html.match(/#[0-9A-Fa-f]{6}\b/g) ?? []).map((c) => c.toUpperCase()));
  if (palette.size > 40) warnings.push(`${palette.size} different colours: the style uses a small palette with one orange accent.`);
  return { errors, warnings };
}

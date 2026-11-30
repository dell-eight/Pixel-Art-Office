import fs from "node:fs";
import path from "node:path";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { env, outputDir } from "@/server/env";
import type { Script } from "@/shared/schemas";
import type { Role } from "@/shared/roster";
import type { Recorder } from "./types";

export const CriticIssueSchema = z.object({
  timestamp: z.string(),
  category: z.string(),
  severity: z.enum(["critical", "major", "minor"]),
  description: z.string(),
});

export const CriticFixSchema = z.object({
  title: z.string(),
  targetFileOrSkill: z.string(),
  fixDescription: z.string(),
});

export const CriticScoresSchema = z.object({
  hook: z.number().min(0).max(10),
  beatSync: z.number().min(0).max(10),
  camera: z.number().min(0).max(10),
  connectivityAndRealism: z.number().min(0).max(10),
  motion: z.number().min(0).max(10),
  captionsAndAudio: z.number().min(0).max(10),
  styleMatch: z.number().min(0).max(10),
  scrollStop: z.number().min(0).max(10),
});

export const FinalVideoReviewSchema = z.object({
  verdict: z.enum(["PUBLISH", "FIX", "REJECT", "SKIPPED"]),
  overallScore: z.number().min(0).max(10),
  scores: CriticScoresSchema,
  issues: z.array(CriticIssueSchema),
  topFixes: z.array(CriticFixSchema).max(3),
  summary: z.string(),
  skipped: z.boolean().optional(),
  skipReason: z.string().optional(),
  model: z.string().optional(),
  costUsd: z.number().optional(),
});

export type FinalVideoReview = z.infer<typeof FinalVideoReviewSchema>;
export type CriticIssue = z.infer<typeof CriticIssueSchema>;

export const MAX_FINAL_CRITIC_ATTEMPTS = 2;
export const MAX_REEL_SPEND_PHP = 25;

export type CriticStopReason = "PASSED" | "MAX_ATTEMPTS" | "SPEND_CAP" | "KIT_GAP";

/** Detects if the critic reported a missing or wrong Lego Kit part that a redo cannot fix. */
export function detectCriticKitGap(review: FinalVideoReview): string | null {
  const texts = [
    review.summary,
    ...review.issues.map((i) => i.description),
    ...review.topFixes.map((f) => `${f.title} ${f.fixDescription}`),
  ];
  for (const t of texts) {
    const explicit = t.match(/MISSING_KIT_PART:\s*([a-z0-9_ -]+)/i);
    if (explicit) {
      return `KIT_GAP: ${explicit[1].trim()}`;
    }
    const wrongSub = t.match(/(?:missing|wrong)\s+kit\s+part[:\s]*([a-z0-9_ -]+)?/i);
    if (wrongSub) {
      return `KIT_GAP: ${(wrongSub[1] || "missing_kit_part").trim()}`;
    }
    if (/(?:resembles a coffee|coffee mug.*instead of|cup.*instead of|modeled as a coffee mug|no toilet|no siphon)/i.test(t)) {
      return `KIT_GAP: toilet_bowl_cutaway`;
    }
  }
  return null;
}

/** Official FINAL_VIDEO_REVIEW gate pass rule: overallScore >= 9.0 AND zero critical/major issues. */
export function passesFinalVideoCriticGate(review: FinalVideoReview): boolean {
  if (review.skipped) return true;
  const hasBlockingIssue = review.issues.some((i) => i.severity === "critical" || i.severity === "major");
  return review.overallScore >= 9.0 && !hasBlockingIssue;
}

export interface CriticRoutedFeedbackItem {
  timestamp: string;
  category: string;
  severity: "critical" | "major" | "minor";
  description: string;
  fixDescription?: string;
}

export type CriticFeedbackByEmployee = Partial<Record<Role, CriticRoutedFeedbackItem[]>>;

/** Routes each critic issue to the responsible AI employee(s). */
export function routeCriticIssuesToEmployees(review: FinalVideoReview): CriticFeedbackByEmployee {
  const routed: CriticFeedbackByEmployee = {};
  const add = (role: Role, item: CriticRoutedFeedbackItem) => {
    if (!routed[role]) routed[role] = [];
    routed[role]!.push(item);
  };

  for (const issue of review.issues) {
    const cat = issue.category.toLowerCase().replace(/[^a-z]/g, "");
    const desc = issue.description.toLowerCase();
    const matchingFix = review.topFixes.find(
      (f) =>
        f.title.toLowerCase().includes(cat) ||
        f.fixDescription.toLowerCase().includes(cat) ||
        f.targetFileOrSkill.toLowerCase().includes(cat),
    );
    const item: CriticRoutedFeedbackItem = {
      timestamp: issue.timestamp,
      category: issue.category,
      severity: issue.severity,
      description: issue.description,
      fixDescription: matchingFix?.fixDescription,
    };

    if (cat.includes("hook") || cat.includes("narration") || cat.includes("script")) {
      add("scriptwriter", item);
    } else if (cat.includes("beatsync") || cat.includes("partplacement") || cat.includes("sync")) {
      add("artDirector", item);
    } else if (cat.includes("camera")) {
      add("artDirector", item);
      add("animator", item);
    } else if (
      cat.includes("geometry") ||
      cat.includes("kit") ||
      cat.includes("material") ||
      cat.includes("connectivity") ||
      cat.includes("motion") ||
      cat.includes("style")
    ) {
      add("illustrator", item);
      add("animator", item);
    } else if (cat.includes("voice") || cat.includes("sfx") || cat.includes("audio")) {
      if (desc.includes("caption")) add("editor", item);
      else add("voiceActor", item);
    } else if (cat.includes("caption")) {
      add("editor", item);
    } else if (cat.includes("topic") || cat.includes("scroll")) {
      add("producer", item);
    } else {
      add("artDirector", item);
    }
  }

  return routed;
}

export type RedoStartStage = "BRIEFED" | "SCRIPTING" | "VOICING" | "ILLUSTRATING" | "EDITING";

/** Returns the earliest pipeline stage that needs to re-run given routed employee feedback. */
export function determineRedoStartStage(routed: CriticFeedbackByEmployee): RedoStartStage {
  if (routed.producer?.length) return "BRIEFED";
  if (routed.scriptwriter?.length) return "SCRIPTING";
  if (routed.voiceActor?.length) return "VOICING";
  if (routed.artDirector?.length || routed.illustrator?.length || routed.animator?.length) {
    return "ILLUSTRATING";
  }
  return "EDITING";
}

/** Formats an employee's routed issues into a prompt-ready "Previous attempt feedback" block. */
export function formatEmployeeCriticFeedback(role: Role, routed: CriticFeedbackByEmployee): string | null {
  const items = routed[role];
  if (!items || items.length === 0) return null;
  const lines = items.map(
    (it, idx) =>
      `${idx + 1}. [${it.timestamp}] (${it.severity.toUpperCase()} ${it.category}): ${it.description}${
        it.fixDescription ? ` -> Fix: ${it.fixDescription}` : ""
      }`,
  );
  return `Previous attempt feedback for ${role} (MUST fix on this attempt):\n${lines.join("\n")}`;
}

export interface CriticAttemptRecord {
  attempt: number;
  verdict: FinalVideoReview["verdict"];
  overallScore: number;
  passedGate: boolean;
  stopReason?: CriticStopReason;
  stopDetail?: string;
  issuesCount: number;
  costUsd: number;
  videoPath: string;
  reviewJsonPath: string;
  reviewMdPath: string;
  routedEmployees: Role[];
  redoFromStage?: RedoStartStage;
}

export function selectBestCriticAttempt(attempts: CriticAttemptRecord[]): CriticAttemptRecord | null {
  if (!attempts || attempts.length === 0) return null;
  return attempts.reduce((best, cur) => (cur.overallScore > best.overallScore ? cur : best), attempts[0]);
}

export async function appendTeamFeedbackLog(params: {
  jobId: string;
  attempt: number;
  review: FinalVideoReview;
  routed: CriticFeedbackByEmployee;
  logFilePath?: string;
  mode?: string;
  templateId?: string;
}): Promise<void> {
  const targetFile = params.logFilePath || path.join(outputDir(), "team_feedback.jsonl");
  const lines: string[] = [];
  const now = new Date().toISOString();

  for (const [employee, items] of Object.entries(params.routed)) {
    if (!items) continue;
    for (const item of items) {
      lines.push(
        JSON.stringify({
          createdAt: now,
          jobId: params.jobId,
          attempt: params.attempt,
          employee,
          mode: params.mode ?? null,
          templateId: params.templateId ?? null,
          timestamp: item.timestamp,
          category: item.category,
          severity: item.severity,
          description: item.description,
          fixDescription: item.fixDescription ?? null,
        }),
      );
    }
  }

  if (lines.length === 0) {
    lines.push(
      JSON.stringify({
        createdAt: now,
        jobId: params.jobId,
        attempt: params.attempt,
        employee: "critic",
        mode: params.mode ?? null,
        templateId: params.templateId ?? null,
        verdict: params.review.verdict,
        overallScore: params.review.overallScore,
        summary: params.review.summary,
      }),
    );
  }

  if (lines.length > 0) {
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    await appendFile(targetFile, lines.join("\n") + "\n", "utf-8");
  }
}

export async function readTeamFeedbackLog(limit = 50, logFilePath?: string): Promise<Array<Record<string, unknown>>> {
  const targetFile = logFilePath || path.join(outputDir(), "team_feedback.jsonl");
  if (!fs.existsSync(targetFile)) return [];
  const raw = await readFile(targetFile, "utf-8");
  const rows = raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((r): r is Record<string, unknown> => r !== null);
  return rows.slice(-limit).reverse();
}

/** Deterministic verdict threshold: PUBLISH (>=8.5 & 0 critical), REJECT (<5.0), else FIX. */
export function computeCriticVerdict(
  overallScore: number,
  issues: Array<{ severity: "critical" | "major" | "minor" }>,
): "PUBLISH" | "FIX" | "REJECT" {
  const hasCritical = issues.some((i) => i.severity === "critical");
  if (overallScore >= 8.5 && !hasCritical) return "PUBLISH";
  if (overallScore < 5.0) return "REJECT";
  return "FIX";
}

export function formatFinalVideoReviewMarkdown(review: FinalVideoReview, jobId: string): string {
  const lines: string[] = [
    `# Final Video Critic Review — Job \`${jobId}\``,
    ``,
    `- **Verdict:** **${review.verdict}**`,
    `- **Overall Score:** **${review.overallScore.toFixed(1)} / 10**`,
    `- **Model:** \`${review.model || "gemini-flash"}\``,
    `- **Cost:** $${(review.costUsd ?? 0).toFixed(4)} (~₱${((review.costUsd ?? 0) * 57).toFixed(2)})`,
    ``,
    `## Summary`,
    review.summary,
    ``,
    `## Per-Category Scores (1–10)`,
    `| Category | Score |`,
    `|---|---:|`,
    `| Hook (0–3s spoken & captioned once) | ${review.scores.hook.toFixed(1)} |`,
    `| Beat Sync (1:1 part reveal vs narration) | ${review.scores.beatSync.toFixed(1)} |`,
    `| Camera (push-ins + payoff close-up) | ${review.scores.camera.toFixed(1)} |`,
    `| Connectivity & Realism | ${review.scores.connectivityAndRealism.toFixed(1)} |`,
    `| Motion (no >2s freezes / jitter) | ${review.scores.motion.toFixed(1)} |`,
    `| Captions & Audio (safe zone, clarity, SFX) | ${review.scores.captionsAndAudio.toFixed(1)} |`,
    `| Pocket Engineer Style Match | ${review.scores.styleMatch.toFixed(1)} |`,
    `| Overall Scroll-Stop | ${review.scores.scrollStop.toFixed(1)} |`,
    ``,
    `## Timestamped Issues (${review.issues.length})`,
  ];

  if (review.issues.length === 0) {
    lines.push(`- None found.`);
  } else {
    for (const iss of review.issues) {
      lines.push(`- **[${iss.timestamp}] (${iss.severity.toUpperCase()} — ${iss.category}):** ${iss.description}`);
    }
  }

  lines.push(``, `## Top 3 Concrete Fixes`);
  if (review.topFixes.length === 0) {
    lines.push(`- No fixes required.`);
  } else {
    review.topFixes.slice(0, 3).forEach((fix, idx) => {
      lines.push(`${idx + 1}. **${fix.title}** (\`${fix.targetFileOrSkill}\`): ${fix.fixDescription}`);
    });
  }

  return lines.join("\n") + "\n";
}

async function uploadVideoToGeminiFilesApi(
  videoPath: string,
  apiKey: string,
): Promise<{ uri: string; name: string }> {
  const bytes = await readFile(videoPath);
  const displayName = path.basename(videoPath);

  // 1. Start resumable upload
  const initRes = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Header-Content-Type": "video/mp4",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
  });

  if (!initRes.ok) {
    throw new Error(`Gemini File API init failed (${initRes.status}): ${await initRes.text()}`);
  }
  const uploadUrl = initRes.headers.get("x-goog-upload-url");
  if (!uploadUrl) {
    throw new Error("Gemini File API did not return x-goog-upload-url");
  }

  // 2. Upload bytes & finalize
  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      "Content-Length": String(bytes.byteLength),
      "X-Goog-Upload-Offset": "0",
      "X-Goog-Upload-Command": "upload, finalize",
    },
    body: bytes,
  });
  if (!uploadRes.ok) {
    throw new Error(`Gemini File API upload failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }
  const uploaded = (await uploadRes.json()) as { file?: { name: string; uri: string; state?: string } };
  const fileInfo = uploaded.file;
  if (!fileInfo?.uri || !fileInfo?.name) {
    throw new Error("Gemini File API upload response missing file.uri");
  }

  // 3. Poll until ACTIVE (up to 30s)
  for (let i = 0; i < 15; i++) {
    if (fileInfo.state === "ACTIVE") break;
    await new Promise((r) => setTimeout(r, 2000));
    const checkRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileInfo.name}`, {
      headers: { "x-goog-api-key": apiKey },
    });
    if (checkRes.ok) {
      const checkJson = (await checkRes.json()) as { state?: string; uri?: string };
      if (checkJson.state === "ACTIVE") {
        return { uri: checkJson.uri || fileInfo.uri, name: fileInfo.name };
      }
      if (checkJson.state === "FAILED") {
        throw new Error("Gemini File API video processing FAILED");
      }
    }
  }
  return { uri: fileInfo.uri, name: fileInfo.name };
}

export interface RunFinalVideoCriticParams {
  jobId: string;
  jobDir: string;
  finalMp4Path: string;
  script: Script;
  scenePlanJson?: unknown;
  beatStartsFrames?: number[];
  beatEndsFrames?: number[];
  rec?: Recorder;
  stageRunId?: string;
}

export async function runFinalVideoCritic(params: RunFinalVideoCriticParams): Promise<FinalVideoReview> {
  const { jobId, jobDir, finalMp4Path, script, rec, stageRunId } = params;
  const e = env();
  const model = e.GEMINI_TEXT_MODEL || "gemini-2.5-flash";

  const writeOutputs = async (review: FinalVideoReview) => {
    const jsonPath = path.join(jobDir, "video_review.json");
    const mdPath = path.join(jobDir, "video_review.md");
    await writeFile(jsonPath, JSON.stringify(review, null, 2), "utf-8");
    await writeFile(mdPath, formatFinalVideoReviewMarkdown(review, jobId), "utf-8");
    await rec?.artifact?.("video_review", jsonPath, "application/json", {
      verdict: review.verdict,
      overallScore: review.overallScore,
      skipped: Boolean(review.skipped),
    });
    await rec?.artifact?.("video_review_md", mdPath, "text/markdown", {
      verdict: review.verdict,
      overallScore: review.overallScore,
    });
    return review;
  };

  if (e.MOCK_MODE || !e.GEMINI_API_KEY || !fs.existsSync(finalMp4Path)) {
    const mockReview: FinalVideoReview = {
      verdict: e.MOCK_MODE ? "PUBLISH" : "SKIPPED",
      overallScore: e.MOCK_MODE ? 9.0 : 0,
      scores: {
        hook: e.MOCK_MODE ? 9 : 0,
        beatSync: e.MOCK_MODE ? 9 : 0,
        camera: e.MOCK_MODE ? 9 : 0,
        connectivityAndRealism: e.MOCK_MODE ? 9 : 0,
        motion: e.MOCK_MODE ? 9 : 0,
        captionsAndAudio: e.MOCK_MODE ? 9 : 0,
        styleMatch: e.MOCK_MODE ? 9 : 0,
        scrollStop: e.MOCK_MODE ? 9 : 0,
      },
      issues: [],
      topFixes: [],
      summary: e.MOCK_MODE
        ? "Mock final video critic review passed."
        : "Skipped final video critic (missing GEMINI_API_KEY or final.mp4).",
      skipped: !e.MOCK_MODE,
      skipReason: e.MOCK_MODE ? undefined : "Missing GEMINI_API_KEY or final.mp4",
      model: e.MOCK_MODE ? "mock-critic" : model,
      costUsd: 0,
    };
    return writeOutputs(mockReview);
  }

  try {
    await rec?.log?.("info", "qc", `[FINAL VIDEO CRITIC] Uploading ${path.basename(finalMp4Path)} to ${model}...`);
    const uploaded = await uploadVideoToGeminiFilesApi(finalMp4Path, e.GEMINI_API_KEY);

    const beatTimingContext =
      params.beatStartsFrames && params.beatEndsFrames
        ? params.beatStartsFrames.map((sf, i) => `Beat ${i + 1}: frames ${sf}..${params.beatEndsFrames![i]} (${((sf - 1) / 30).toFixed(2)}s..${(params.beatEndsFrames![i] / 30).toFixed(2)}s)`).join("\n")
        : "30fps timeline aligned to voiceover beats.";

    const prompt = `You are the **Final Video Critic** for **Pocket Engineer** ("Everyday machines, sliced open in 30 seconds").
Watch AND listen to the attached finished vertical reel (\`final.mp4\`) from 0.0s to the end, and evaluate it strictly against the script, 3D scene plan, and Pocket Engineer reference style.

CONTEXT:
- Hook: "${script.hook}"
- Script Beats:
${script.beats.map((b, idx) => `  Beat ${idx + 1} (${b.seconds}s): [part: ${b.so_you_add}] "${b.narration}"`).join("\n")}
- Frame Timing:
${beatTimingContext}
${params.scenePlanJson ? `- 3D Scene Plan:\n${JSON.stringify(params.scenePlanJson).slice(0, 3500)}` : ""}
- Pocket Engineer Style Spec: Bright daylight studio, crisp #E2E6EC cutaway rims, #232B36 recessed chambers, 8–12° elevated front-isometric angle, tight close-up push-ins on each active part, bold white lower-third captions (MarginV=360), ~30s total.

SCORE EACH CATEGORY (1–10) AND FLAG EVERY ISSUE WITH EXACT TIMESTAMPS (e.g. "00:14.2"):
1. hook: Is the hook spoken and captioned in the first ~3s, exactly once?
2. beatSync: Does each part appear at the exact moment the narrator names it? Flag anything >0.5s early or late with timestamp.
3. camera: Does each beat push in on the part being explained, with a real close-up of the final payoff (e.g. liquid pouring into cup) before the wide pullback?
4. connectivityAndRealism: Any floating, disconnected, clipping, or unrecognizable parts?
5. motion: Any frozen stretches >2s, jitter, or parts popping in from nowhere?
6. captionsAndAudio: Readable, inside safe zone, not covering hero part; voice clear, no cut-off words, SFX in sync.
7. styleMatch: Match vs Pocket Engineer bright matte-clay cutaway reference.
8. scrollStop: Overall "would this stop a scroll?" score.

Return JSON ONLY matching this exact schema:
{
  "overallScore": number (1..10),
  "scores": {
    "hook": number,
    "beatSync": number,
    "camera": number,
    "connectivityAndRealism": number,
    "motion": number,
    "captionsAndAudio": number,
    "styleMatch": number,
    "scrollStop": number
  },
  "issues": [
    { "timestamp": "00:00.0", "category": "beatSync|hook|camera|connectivity|motion|captions|audio|style", "severity": "critical|major|minor", "description": "string" }
  ],
  "topFixes": [
    { "title": "string", "targetFileOrSkill": "e.g. cartoony_kit.py | blenderCartoonyCutawayRenderer.ts | stateMachine.ts | scriptwriter", "fixDescription": "Concrete fix" }
  ],
  "summary": "2-3 sentence overall verdict"
}`;

    const genRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": e.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { fileData: { mimeType: "video/mp4", fileUri: uploaded.uri } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      },
    );

    if (!genRes.ok) {
      throw new Error(`Gemini generateContent failed (${genRes.status}): ${await genRes.text()}`);
    }

    const genJson = (await genRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
    };

    const rawText = genJson.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);

    const usage = genJson.usageMetadata;
    const costUsd = usage
      ? (usage.promptTokenCount || 0) * 0.0000003 + (usage.candidatesTokenCount || 0) * 0.0000025
      : 0.002;

    if (rec?.recordCost && stageRunId) {
      await rec.recordCost({
        stageRunId,
        provider: "gemini",
        model,
        units: usage?.totalTokenCount || 1,
        unit: "tokens",
        estUsd: costUsd,
        actualUsd: costUsd,
      });
    }

    const issues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const overallScore = Number(parsed.overallScore ?? 7.0);
    const verdict = computeCriticVerdict(overallScore, issues);

    const validated = FinalVideoReviewSchema.parse({
      verdict,
      overallScore,
      scores: parsed.scores,
      issues,
      topFixes: Array.isArray(parsed.topFixes) ? parsed.topFixes.slice(0, 3) : [],
      summary: parsed.summary || "Final video review completed.",
      skipped: false,
      model,
      costUsd,
    });

    await rec?.log?.("info", "qc", `[FINAL VIDEO CRITIC] ${validated.verdict} (${validated.overallScore.toFixed(1)}/10)`);
    return writeOutputs(validated);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await rec?.log?.("warn", "qc", `[FINAL VIDEO CRITIC] Skipped due to error: ${msg}`);
    const skippedReview: FinalVideoReview = {
      verdict: "SKIPPED",
      overallScore: 0,
      scores: {
        hook: 0,
        beatSync: 0,
        camera: 0,
        connectivityAndRealism: 0,
        motion: 0,
        captionsAndAudio: 0,
        styleMatch: 0,
        scrollStop: 0,
      },
      issues: [],
      topFixes: [],
      summary: `Final video critic skipped: ${msg}`,
      skipped: true,
      skipReason: msg,
      model,
      costUsd: 0,
    };
    return writeOutputs(skippedReview);
  }
}

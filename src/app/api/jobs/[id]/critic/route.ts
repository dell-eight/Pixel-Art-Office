import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir, outputDir } from "@/server/env";
import { prisma } from "@/server/db";
import { readTeamFeedbackLog } from "@/server/pipeline/finalVideoCritic";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) return Response.json({ error: "Job not found" }, { status: 404 });

    const candidateDirs = [
      path.join(outputDir(), "jobs", job.id),
      path.join(dataDir(), "jobs", job.id),
    ];
    const jobDir = candidateDirs.find((d) => existsSync(path.join(d, "video_review.json")) || existsSync(path.join(d, "critic_attempts.json"))) ?? candidateDirs[0];

    let attempts: unknown[] = [];
    const attemptsPath = path.join(jobDir, "critic_attempts.json");
    if (existsSync(attemptsPath)) {
      attempts = JSON.parse(await readFile(attemptsPath, "utf-8"));
    }

    let latestReview: unknown = null;
    const reviewJsonPath = path.join(jobDir, "video_review.json");
    if (existsSync(reviewJsonPath)) {
      latestReview = JSON.parse(await readFile(reviewJsonPath, "utf-8"));
    }

    let reviewMarkdown: string | null = null;
    const reviewMdPath = path.join(jobDir, "video_review.md");
    if (existsSync(reviewMdPath)) {
      reviewMarkdown = await readFile(reviewMdPath, "utf-8");
    }

    let stopReason: string | null = null;
    let stopDetail: string | null = null;
    let mode: string | null = null;
    let templateId: string | null = null;
    const stopReasonPath = path.join(jobDir, "critic_stop_reason.json");
    if (existsSync(stopReasonPath)) {
      const sr = JSON.parse(await readFile(stopReasonPath, "utf-8"));
      stopReason = sr.stopReason ?? null;
      stopDetail = sr.detail ?? null;
      mode = sr.mode ?? null;
      templateId = sr.templateId ?? null;
    } else if (Array.isArray(attempts) && attempts.length > 0) {
      const last = attempts[attempts.length - 1] as { stopReason?: string; stopDetail?: string };
      stopReason = last.stopReason ?? null;
      stopDetail = last.stopDetail ?? null;
    }

    if (!mode) {
      try {
        const brief = JSON.parse(job.briefJson);
        if (brief.templateId) {
          templateId = brief.templateId;
          mode = "TEMPLATE";
        } else if (brief.mode === "template" || job.mode === "template") {
          mode = "TEMPLATE";
        } else {
          mode = "PROCEDURAL";
        }
      } catch {
        mode = "PROCEDURAL";
      }
    }

    const teamFeedback = await readTeamFeedbackLog(50).catch(() => []);

    return Response.json({
      ok: true,
      jobState: job.state,
      stopReason,
      stopDetail,
      mode,
      templateId,
      attempts,
      latestReview,
      reviewMarkdown,
      teamFeedback,
    });
  } catch (err) {
    return Response.json({ error: "Failed to load critic review", details: String(err) }, { status: 500 });
  }
}

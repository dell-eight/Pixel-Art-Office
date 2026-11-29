import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { dataDir } from "@/server/env";

async function getDirSize(dirPath: string): Promise<{ bytes: number; filesCount: number }> {
  let bytes = 0;
  let filesCount = 0;

  async function walk(current: string) {
    try {
      const entries = await fs.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          try {
            const stat = await fs.stat(full);
            bytes += stat.size;
            filesCount += 1;
          } catch {
            // ignore missing / locked file
          }
        }
      }
    } catch {
      // ignore missing dir
    }
  }

  await walk(dirPath);
  return { bytes, filesCount };
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export async function GET() {
  try {
    const jobsDir = path.join(dataDir(), "jobs");
    const { bytes, filesCount } = await getDirSize(jobsDir);

    const [totalReels, totalCachedRuns, totalArtifacts] = await Promise.all([
      prisma.job.count(),
      prisma.stageRun.count({ where: { status: "done" } }),
      prisma.artifact.count(),
    ]);

    return NextResponse.json({
      jobsDir,
      totalBytes: bytes,
      formattedSize: formatBytes(bytes),
      totalFiles: filesCount,
      totalReels,
      totalCachedRuns,
      totalArtifacts,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to read storage metrics", details: String(err) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action !== "clear-cache") {
      return NextResponse.json({ error: "Invalid action. Expected 'clear-cache'" }, { status: 400 });
    }

    // Reset cached run outputs without deleting job records
    const updated = await prisma.stageRun.updateMany({
      where: { status: "done" },
      data: {
        outputJson: null,
      },
    });

    return NextResponse.json({
      success: true,
      clearedRuns: updated.count,
      message: `Cleared ${updated.count} cached stage outputs. Subsequent pipeline steps will re-render fresh.`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to clear cache", details: String(err) },
      { status: 500 },
    );
  }
}

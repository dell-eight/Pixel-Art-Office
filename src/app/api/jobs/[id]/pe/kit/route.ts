import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { peEpisodeDirFor } from "@/server/pipeline/pocketEngineer/stillsApi";
import { redactSecret } from "@/server/providers/retry";

export const dynamic = "force-dynamic";

const text = async (f: string) => readFile(f, "utf8").catch(() => null);

/** GET: the CapCut edit kit (edit sheet, checklist, file list) written into the episode folder. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const { plan, episodeDir } = await peEpisodeDirFor(id);
    const sheet = await text(path.join(episodeDir, "edit-sheet.md"));
    if (!sheet) return Response.json({ error: "The edit kit has not been built yet" }, { status: 404 });
    const files: string[] = [];
    for (const dir of ["", "voiceover", "images", "animated clips", "Final Output"]) {
      const names = await readdir(path.join(episodeDir, dir)).catch(() => [] as string[]);
      files.push(...names.filter((n) => !n.startsWith(".") && /\.[a-z0-9]+$/i.test(n)).map((n) => path.join(dir, n)));
    }
    return Response.json({
      ok: true,
      machine: plan.machine,
      episodeNumber: plan.episodeNumber,
      episodeDir,
      editSheetMd: sheet,
      checklistMd: await text(path.join(episodeDir, "capcut-checklist.md")),
      files,
    });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

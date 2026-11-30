import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { postJsonPath } from "@/server/pipeline/pocketEngineer/postStage";
import { peEpisodeDirFor } from "@/server/pipeline/pocketEngineer/stillsApi";
import { redactSecret } from "@/server/providers/retry";
import type { PePost } from "@/shared/peSocial";

export const dynamic = "force-dynamic";

async function load(id: string) {
  const { jobDir, episodeDir } = await peEpisodeDirFor(id);
  const post = JSON.parse(await readFile(postJsonPath(jobDir), "utf8")) as PePost;
  return { post, jobDir, episodeDir };
}

/** GET: the Pocket Engineer post (text, hashtags, AI label reminder, scheduled slot, posted state). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    return Response.json({ ok: true, post: (await load(id)).post });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 404 });
  }
}

/** POST { action: "mark-posted", posted: boolean }: you post by hand in Meta Planner, then mark it here. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "bad id" }, { status: 400 });
  try {
    const body = await req.json();
    if (body?.action !== "mark-posted") return Response.json({ error: "action must be mark-posted" }, { status: 400 });
    const { post, jobDir, episodeDir } = await load(id);
    const next: PePost = { ...post, postedAt: body.posted === false ? undefined : new Date().toISOString() };
    await writeFile(postJsonPath(jobDir), JSON.stringify(next, null, 2));
    await writeFile(path.join(episodeDir, "post.json"), JSON.stringify(next, null, 2)).catch(() => {});
    return Response.json({ ok: true, post: next });
  } catch (err) {
    return Response.json({ error: redactSecret(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }
}

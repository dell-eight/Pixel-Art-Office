import fs from "node:fs";
import path from "node:path";
import { resolveFilmDir } from "@/server/peStudio/films";

export const dynamic = "force-dynamic";

/** The only files the studio shows in the browser. Videos come with the Gate 2 panel in a later phase. */
const SERVED: Record<string, string> = {
  "qc/contact.jpg": "image/jpeg",
  "draw/contact.jpg": "image/jpeg",
  "poster.jpg": "image/jpeg",
  "thumbnail.png": "image/png",
};

export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const dir = resolveFilmDir(decodeURIComponent(name));
  const rel = new URL(req.url).searchParams.get("path") ?? "";
  const mime = SERVED[rel];
  if (!dir || !mime) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    const bytes = fs.readFileSync(path.join(dir, ...rel.split("/")));
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": mime, "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
}

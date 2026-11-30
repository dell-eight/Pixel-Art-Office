import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getTemplateById, getTemplatePreviewStripPath } from "@/server/pipeline/templateRegistry";
import { templatesDir } from "@/server/env";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const template = await getTemplateById(id);
  if (!template) {
    return new NextResponse("Template not found", { status: 404 });
  }

  const stripPath = getTemplatePreviewStripPath(template) || path.join(templatesDir(), template.previewStrip || "toilet_siphon_preview_strip.png");

  if (!fs.existsSync(stripPath)) {
    return new NextResponse("Preview strip not found", { status: 404 });
  }

  const fileBuf = fs.readFileSync(stripPath);
  return new NextResponse(fileBuf, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

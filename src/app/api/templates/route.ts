import { NextResponse } from "next/server";
import { loadTemplateManifests } from "@/server/pipeline/templateRegistry";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const templates = await loadTemplateManifests();
    return NextResponse.json({ ok: true, templates });
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err) }, { status: 500 });
  }
}

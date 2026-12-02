import { z } from "zod";
import { getSettings, saveSettings } from "@/server/studio/core";
import { settingsInput } from "@/shared/studio/model";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ok: true, settings: await getSettings() });
}

/** PUT: any subset of the settings; the rest keep their values. */
export async function PUT(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Send JSON" }, { status: 400 });
  }
  const parsed = settingsInput.partial().safeParse(body);
  if (!parsed.success) return Response.json({ ok: false, error: "Some settings are not valid", issues: parsed.error.issues.map((i: z.core.$ZodIssue) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
  try {
    new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezone ?? "Asia/Manila" });
  } catch {
    return Response.json({ ok: false, error: "That timezone is not known" }, { status: 422 });
  }
  const sent = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (body as object)));
  return Response.json({ ok: true, settings: await saveSettings(sent) });
}

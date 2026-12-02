import { ZodError } from "zod";
import { createPrompt, listPrompts } from "@/server/studio/modules";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return Response.json({ ok: true, items: await listPrompts(new URL(req.url).searchParams) });
}

export async function POST(req: Request) {
  try {
    return Response.json({ ok: true, item: await createPrompt(await req.json()) }, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) return Response.json({ ok: false, error: "Some fields are not valid", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 422 });
    return Response.json({ ok: false, error: "Could not save" }, { status: 500 });
  }
}

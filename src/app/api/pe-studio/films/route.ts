import { listFilms } from "@/server/peStudio/films";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";

/** GET: every film folder under PE_OUTPUT_ROOT with its stage, plus whether the sheet hand-off is configured. */
export async function GET() {
  const e = env();
  return Response.json({
    ok: true,
    films: listFilms(),
    sheetConfigured: !!(e.PE_SHEET_WEBHOOK_URL && e.PE_SHEET_SECRET && e.PE_DRIVE_DIR),
  });
}

import { prisma } from "@/server/db";
import { getBudgetSettings } from "@/server/pipeline/budget";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const providerFilter = url.searchParams.get("provider");
    const statusFilter = url.searchParams.get("status");
    const jobIdFilter = url.searchParams.get("jobId");

    const settings = await getBudgetSettings(prisma);
    const fx = settings.fxUsdPhp;

    const where: Record<string, unknown> = {};
    if (providerFilter && providerFilter !== "all") where.provider = providerFilter;
    if (statusFilter && statusFilter !== "all") where.status = statusFilter;
    if (jobIdFilter) where.jobId = jobIdFilter;

    const entries = await prisma.ledgerEntry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 1000,
      include: {
        job: { select: { title: true } },
      },
    });

    const headers = [
      "id",
      "date",
      "jobId",
      "jobTitle",
      "provider",
      "model",
      "units",
      "estUsd",
      "actualUsd",
      "estPhp",
      "actualPhp",
      "status",
    ].join(",");

    const rows = entries.map((e) => {
      const estUsd = Number(e.estUsd);
      const actualUsd = Number(e.actualUsd ?? e.estUsd);
      const estPhp = Math.round(estUsd * fx * 100) / 100;
      const actualPhp = Math.round(actualUsd * fx * 100) / 100;
      const date = new Date(e.createdAt).toISOString();
      const jobTitle = (e.job?.title || "").replace(/"/g, '""');

      return [
        `"${e.id}"`,
        `"${date}"`,
        `"${e.jobId || ""}"`,
        `"${jobTitle}"`,
        `"${e.provider}"`,
        `"${e.model}"`,
        e.units,
        estUsd.toFixed(4),
        actualUsd.toFixed(4),
        estPhp.toFixed(2),
        actualPhp.toFixed(2),
        `"${e.status}"`,
      ].join(",");
    });

    const csv = [headers, ...rows].join("\r\n");

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pixel-office-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (err) {
    return new Response(`Error generating CSV: ${String(err)}`, { status: 500 });
  }
}

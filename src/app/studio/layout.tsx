import type { Metadata } from "next";
import { StudioShell } from "@/components/studio/StudioShell";
import { getSettings } from "@/server/studio/core";
import "./studio.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pocket Engineer Studio" };

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const settings = await getSettings().catch(() => null);
  const c = settings?.colors;
  const vars = c
    ? ({ "--pe-orange": c.orange, "--pe-blue": c.blue, "--pe-navy": c.navy, "--pe-slate": c.slate, "--pe-white": c.white } as React.CSSProperties)
    : undefined;
  return (
    <div className="pe-studio" style={vars}>
      <StudioShell studioName={settings?.studioName ?? "Pocket Engineer Studio"}>{children}</StudioShell>
    </div>
  );
}

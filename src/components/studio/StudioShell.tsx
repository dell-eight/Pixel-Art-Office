"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useState } from "react";
import { cx, ToastProvider } from "./ui";

const NAV = [
  { href: "/studio", label: "Office", icon: "apartment", exact: true },
  { href: "/studio/ideas", label: "Ideas", icon: "lightbulb" },
  { href: "/studio/calendar", label: "Calendar", icon: "calendar_month" },
  { href: "/studio/videos", label: "Videos", icon: "movie" },
  { href: "/studio/prompts", label: "Prompts", icon: "terminal" },
  { href: "/studio/assets", label: "Assets", icon: "folder" },
  { href: "/studio/publishing", label: "Publishing", icon: "send" },
  { href: "/studio/analytics", label: "Analytics", icon: "monitoring" },
  { href: "/studio/finance", label: "Finance", icon: "payments" },
  { href: "/studio/settings", label: "Settings", icon: "settings" },
] as const;

export function StudioShell({ studioName, children }: { studioName: string; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (n: (typeof NAV)[number]) => ("exact" in n && n.exact ? path === n.href : path === n.href || path.startsWith(`${n.href}/`));

  const links = (
    <nav aria-label="Studio" className="flex flex-col gap-0.5">
      {NAV.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          onClick={() => setOpen(false)}
          aria-current={active(n) ? "page" : undefined}
          className={cx(
            "flex items-center gap-2.5 rounded px-3 py-2 text-sm font-semibold border-2 transition",
            active(n) ? "bg-[var(--pe-navy-3)] border-[var(--pe-orange)] text-white" : "border-transparent text-[var(--pe-muted)] hover:text-white hover:bg-[var(--pe-navy-2)]",
          )}
        >
          <span className={cx("material-symbols-outlined text-[20px]", active(n) && "text-[var(--pe-orange)]")}>{n.icon}</span>
          {n.label}
        </Link>
      ))}
      <div className="my-2 border-t-2 border-[var(--pe-line)]" />
      <Link href="/console" className="flex items-center gap-2.5 rounded px-3 py-2 text-sm text-[var(--pe-muted)] hover:text-white border-2 border-transparent" title="The film runner: gates, runs, the AI desks">
        <span className="material-symbols-outlined text-[20px]">precision_manufacturing</span>
        Production console
      </Link>
    </nav>
  );

  return (
    <ToastProvider>
      <div className="min-h-screen lg:grid lg:grid-cols-[14rem_1fr]">
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-2 px-3 py-2 bg-[var(--pe-navy-2)] border-b-2 border-[var(--pe-line)]">
          <Link href="/studio" className="font-bold truncate">
            <span className="text-[var(--pe-orange)]">▮</span> {studioName}
          </Link>
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Menu" className="rounded border-2 border-[var(--pe-line)] p-1">
            <span className="material-symbols-outlined">{open ? "close" : "menu"}</span>
          </button>
        </header>
        {open && <div className="lg:hidden p-3 bg-[var(--pe-navy-2)] border-b-2 border-[var(--pe-line)]">{links}</div>}
        <aside className="hidden lg:flex flex-col gap-4 p-3 border-r-2 border-[var(--pe-line)] bg-[var(--pe-navy-2)] sticky top-0 h-screen overflow-y-auto">
          <Link href="/studio" className="px-1 pt-1">
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--pe-orange)]">Pocket Engineer</div>
            <div className="font-bold leading-tight">{studioName}</div>
          </Link>
          {links}
        </aside>
        <main className="min-w-0 p-3 sm:p-5 max-w-[1400px] w-full">{children}</main>
      </div>
    </ToastProvider>
  );
}

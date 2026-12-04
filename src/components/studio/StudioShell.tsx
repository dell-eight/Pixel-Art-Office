"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, cx, errorText, ToastProvider, useLoad, useToast } from "./ui";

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

type SyncReply = { skipped?: boolean; sheet: { ok: boolean; error?: string; matched?: number; rows?: number; created?: number; updated?: number }; errors: string[] };
const LAST_KEY = "pe-studio-last-sync";
type Last = { at: number; sheetError: string | null };
function readLast(): Last | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? "null");
    return v && typeof v.at === "number" ? v : null;
  } catch {
    return null;
  }
}

/**
 * One button that brings everything up to date: film folders, assets, and the content sheet's calendar. It also does it by
 * itself every few minutes while the studio is open and visible (Settings > Auto sync), quietly: the label under the button
 * says when it last ran and whether the sheet could be read.
 */
function SyncButton() {
  const toast = useToast();
  const settings = useLoad<{ settings: { autoSyncMinutes?: number } }>("/api/studio/settings");
  const minutes = settings.data?.settings.autoSyncMinutes ?? 10;
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Last | null>(null);
  const running = useRef(false);
  // the sidebar and the mobile menu each show this button: both read the same last-sync record
  useEffect(() => {
    const read = () => setLast(readLast());
    read();
    window.addEventListener("pe-studio-sync", read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("pe-studio-sync", read);
      window.removeEventListener("storage", read);
    };
  }, []);

  const sync = useCallback(async (quiet: boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    const r = await api<SyncReply>("/api/studio/sync/all", { body: {} });
    running.current = false;
    setBusy(false);
    if (!r.ok) {
      if (!quiet) toast("error", errorText(r));
      return;
    }
    const d = r.data;
    if (d.skipped) return;
    const now = Date.now();
    const rec: Last = { at: now, sheetError: d.sheet.ok ? null : (d.sheet.error ?? "not synced") };
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify(rec));
    } catch {
      /* private mode: the label still works for this tab */
    }
    setLast(rec);
    if (!quiet) {
      const sheet = d.sheet.ok ? `sheet: ${d.sheet.matched} of ${d.sheet.rows} rows, ${d.sheet.created} added, ${d.sheet.updated} updated` : `sheet not synced (${d.sheet.error})`;
      toast(d.sheet.ok && !d.errors.length ? "ok" : "info", `Synced film folders and assets; ${sheet}${d.errors.length ? `; ${d.errors.join("; ")}` : ""}`);
    }
    window.dispatchEvent(new Event("pe-studio-sync"));
  }, [toast]);

  // the timer: check every 30 s, run when the interval has passed since the last sync (shared by tabs through localStorage)
  useEffect(() => {
    if (!settings.data || minutes <= 0) return;
    const due = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - (readLast()?.at ?? 0) >= minutes * 60_000) void sync(true);
    };
    due();
    const t = setInterval(due, 30_000);
    document.addEventListener("visibilitychange", due);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", due);
    };
  }, [minutes, settings.data, sync]);

  const time = last ? new Date(last.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <div>
      <button
        onClick={() => void sync(false)}
        disabled={busy}
        data-testid="sync-all"
        title="Film folders, assets and the content sheet's calendar, all at once"
        className="flex w-full items-center justify-center gap-2 rounded border-2 border-[var(--pe-orange)] px-3 py-2 text-sm font-bold text-white hover:bg-[var(--pe-orange)] disabled:opacity-60 transition"
      >
        <span className={cx("material-symbols-outlined text-[20px]", busy && "animate-spin")}>sync</span>
        {busy ? "Syncing..." : "Sync everything"}
      </button>
      <div className="mt-1 px-1 text-[11px] leading-tight text-[var(--pe-muted)]" data-testid="sync-status">
        {minutes > 0 ? `Auto every ${minutes} min` : "Auto sync off"}
        {time && ` · last ${time}`}
        {last?.sheetError && <span className="block text-[var(--pe-amber)]">Sheet not synced: {last.sheetError}</span>}
      </div>
    </div>
  );
}

export function StudioShell({ studioName, children }: { studioName: string; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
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
      <div className="mt-3">
        <SyncButton />
      </div>
    </nav>
  );

  return (
    <ToastProvider>
      <div className="min-h-screen lg:grid lg:grid-cols-[14rem_1fr]">
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-2 px-3 py-2 bg-[var(--pe-navy-2)] border-b-2 border-[var(--pe-line)]">
          <Link href="/studio" className="font-bold text-xl truncate">
            <span className="inline-flex items-center gap-2"><span className="h-14 w-14 shrink-0 overflow-hidden rounded-full"><img src="/assets/pe-logo.webp" alt="" className="h-full w-full scale-[1.18] object-cover" /></span>{studioName}</span>
          </Link>
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Menu" className="rounded border-2 border-[var(--pe-line)] p-1">
            <span className="material-symbols-outlined">{open ? "close" : "menu"}</span>
          </button>
        </header>
        {open && (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-16 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Studio menu"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm max-h-full overflow-y-auto rounded-lg border-2 border-[var(--pe-orange)] bg-[var(--pe-navy-2)] p-3 shadow-2xl"
            >
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <span className="font-bold truncate">
                  <span className="inline-flex items-center gap-2"><span className="h-12 w-12 shrink-0 overflow-hidden rounded-full"><img src="/assets/pe-logo.webp" alt="" className="h-full w-full scale-[1.18] object-cover" /></span>{studioName}</span>
                </span>
                <button onClick={() => setOpen(false)} aria-label="Close menu" className="rounded border-2 border-[var(--pe-line)] p-1">
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
              {links}
            </div>
          </div>
        )}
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

"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Shared building blocks of Pocket Engineer Studio v2: buttons, fields, panels, states, dialogs, toasts and a small
 * data hook. Plain, readable UI; the pixel identity lives in the office and in small details (the stepped panel corner,
 * status lights).
 */

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------------------------------------------------------------- data

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T & { ok?: boolean; error?: string; issues?: { path: string; message: string }[] };
}

export async function api<T = Record<string, unknown>>(url: string, init?: { method?: string; body?: unknown }): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { ok: false, error: "The studio server did not answer" } as unknown as ApiResult<T>["data"] };
  }
}

export const errorText = (r: ApiResult<unknown>): string =>
  r.data.issues?.length ? r.data.issues.map((i) => `${i.path || "form"}: ${i.message}`).join(" · ") : r.data.error ?? `Request failed (HTTP ${r.status})`;

/** Load a URL and keep it fresh: { data, error, loading, reload }. */
export function useLoad<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!url);
  const seq = useRef(0);
  const reload = useCallback(async (silent = false) => {
    if (!url) return;
    const n = ++seq.current;
    if (!silent) setLoading(true);
    const r = await api<T>(url);
    if (n !== seq.current) return;
    if (r.ok) {
      setData(r.data);
      setError(null);
    } else setError(errorText(r));
    setLoading(false);
  }, [url]);
  useEffect(() => {
    void reload();
  }, [reload]);
  // the studio's pages share one database: refresh quietly when the tab comes back into view
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") void reload(true);
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    window.addEventListener("pe-studio-sync", again); // the Sync button in the shell
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      window.removeEventListener("pe-studio-sync", again);
    };
  }, [reload]);
  return { data, error, loading, reload: useCallback(() => reload(), [reload]), setData };
}

// ---------------------------------------------------------------- toasts

type Toast = { id: number; kind: "ok" | "error" | "info"; text: string };
const ToastCtx = createContext<(kind: Toast["kind"], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((t) => t.filter((x) => x.id !== id)), kind === "error" ? 8000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] space-y-2 w-80 max-w-[calc(100vw-2rem)]" role="status" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={cx(
              "pe-panel px-3 py-2 text-sm",
              t.kind === "error" && "border-[var(--pe-red)] text-[var(--pe-red)]",
              t.kind === "ok" && "border-[var(--pe-green)]",
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- layout pieces

export function PageHeader({ title, sub, actions, icon, logo }: { title: string; sub?: string; actions?: React.ReactNode; icon?: string; logo?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          {logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <span className="h-14 w-14 shrink-0 overflow-hidden rounded-full">
              <img src={logo} alt="" className="h-full w-full scale-[1.18] object-cover" />
            </span>
          )}
          {!logo && icon && <span className="material-symbols-outlined text-[var(--pe-orange)]">{icon}</span>}
          {title}
        </h1>
        {sub && <p className="text-sm text-[var(--pe-muted)] mt-0.5">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className, pad = true }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx("pe-panel", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-[var(--pe-line)]">
          <h2 className="font-mono text-xs uppercase tracking-wider text-[var(--pe-muted)]">{title}</h2>
          {actions}
        </div>
      )}
      <div className={pad ? "p-3" : undefined}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "orange" | "blue" | "green" }) {
  const color = tone === "orange" ? "text-[var(--pe-orange)]" : tone === "blue" ? "text-[var(--pe-blue)]" : tone === "green" ? "text-[var(--pe-green)]" : "text-[var(--pe-white)]";
  return (
    <div className="pe-panel p-3 min-w-0">
      <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--pe-muted)] truncate">{label}</div>
      <div className={cx("text-2xl font-bold mt-1 tabular-nums", color)}>{value}</div>
      {hint && <div className="text-xs text-[var(--pe-muted)] mt-0.5">{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- controls

export function Button({
  variant = "primary",
  size = "md",
  icon,
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; icon?: string }) {
  const v = {
    primary: "bg-[var(--pe-orange)] text-white border-[#c2410c] hover:brightness-110",
    secondary: "bg-[var(--pe-navy-3)] text-[var(--pe-white)] border-[var(--pe-line)] hover:border-[var(--pe-blue)]",
    ghost: "bg-transparent text-[var(--pe-muted)] border-transparent hover:text-[var(--pe-white)]",
    danger: "bg-transparent text-[var(--pe-red)] border-[var(--pe-red)]/50 hover:bg-[var(--pe-red)]/10",
  }[variant];
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded border-2 font-semibold transition active:translate-y-px disabled:opacity-40 disabled:pointer-events-none",
        size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm",
        v,
        className,
      )}
    >
      {icon && <span className="material-symbols-outlined text-[18px] leading-none">{icon}</span>}
      {children}
    </button>
  );
}

const fieldCls =
  "w-full rounded border-2 border-[var(--pe-line)] bg-[var(--pe-navy)] px-2.5 py-1.5 text-sm text-[var(--pe-white)] placeholder:text-[var(--pe-slate)] focus:border-[var(--pe-blue)]";

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="block text-xs font-semibold text-[var(--pe-muted)] mb-1">{label}</span>
      {children}
      {hint && !error && <span className="block text-[11px] text-[var(--pe-slate)] mt-0.5">{hint}</span>}
      {error && <span className="block text-[11px] text-[var(--pe-red)] mt-0.5">{error}</span>}
    </label>
  );
}

export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(fieldCls, p.className)} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(fieldCls, "leading-snug", p.className)} />;
export function Select({ options, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: readonly (string | { value: string; label: string })[] }) {
  return (
    <select {...p} className={cx(fieldCls, p.className)}>
      {options.map((o) => {
        const v = typeof o === "string" ? o : o.value;
        return (
          <option key={v} value={v}>
            {typeof o === "string" ? o.replace(/_/g, " ") : o.label}
          </option>
        );
      })}
    </select>
  );
}

// ---------------------------------------------------------------- status

const CHIP: Record<string, string> = {
  green: "border-[var(--pe-green)]/60 text-[var(--pe-green)]",
  blue: "border-[var(--pe-blue)]/60 text-[var(--pe-blue)]",
  orange: "border-[var(--pe-orange)]/60 text-[var(--pe-orange)]",
  amber: "border-[var(--pe-amber)]/60 text-[var(--pe-amber)]",
  red: "border-[var(--pe-red)]/60 text-[var(--pe-red)]",
  slate: "border-[var(--pe-slate)]/60 text-[var(--pe-muted)]",
};

/** Colour per status word used across the app. */
export function toneOf(status: string): keyof typeof CHIP {
  if (["published", "approved", "paid", "active", "produced", "done", "pass", "delivered"].includes(status)) return "green";
  if (["scheduled", "ready", "signed", "in_production"].includes(status)) return "blue";
  if (["draft", "new", "lead", "planned", "waiting", "negotiating", "researching"].includes(status)) return "amber";
  if (["failed", "rejected", "lost", "dropped", "off"].includes(status)) return "red";
  return "slate";
}

export function Chip({ children, tone = "slate" }: { children: React.ReactNode; tone?: keyof typeof CHIP }) {
  return <span className={cx("inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider whitespace-nowrap", CHIP[tone])}>{children}</span>;
}

export const StatusChip = ({ status }: { status: string }) => <Chip tone={toneOf(status)}>{status.replace(/_/g, " ")}</Chip>;

export function Progress({ value, tone = "orange" }: { value: number; tone?: "orange" | "blue" | "green" }) {
  const c = tone === "blue" ? "bg-[var(--pe-blue)]" : tone === "green" ? "bg-[var(--pe-green)]" : "bg-[var(--pe-orange)]";
  return (
    <div className="h-2 rounded-sm bg-[var(--pe-navy)] border border-[var(--pe-line)] overflow-hidden" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx("h-full", c)} style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------- states

export function Loading({ text = "Loading" }: { text?: string }) {
  return (
    <div className="flex items-center gap-2 py-8 justify-center text-sm text-[var(--pe-muted)]" role="status">
      <span className="inline-block w-2 h-2 bg-[var(--pe-orange)] animate-pulse" />
      {text}...
    </div>
  );
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="pe-panel border-[var(--pe-red)]/60 p-3 text-sm text-[var(--pe-red)] flex items-center justify-between gap-2" role="alert">
      <span>{text}</span>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Empty({ icon = "inbox", title, text, action }: { icon?: string; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <span className="material-symbols-outlined text-4xl text-[var(--pe-slate)]">{icon}</span>
      <div className="font-semibold mt-2">{title}</div>
      {text && <p className="text-sm text-[var(--pe-muted)] mt-1 max-w-md mx-auto">{text}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- dialog

export function Dialog({ open, title, onClose, children, footer, wide }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx("pe-panel w-full max-h-[92vh] flex flex-col", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="flex items-center justify-between px-4 py-3 border-b-2 border-[var(--pe-line)]">
          <h2 className="font-bold">{title}</h2>
          <button onClick={onClose} className="text-[var(--pe-muted)] hover:text-white" aria-label="Close">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <div className="p-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-4 py-3 border-t-2 border-[var(--pe-line)] flex justify-end gap-2 flex-wrap">{footer}</div>}
      </div>
    </div>
  );
}

/** Ask before a destructive action. */
export function useConfirm() {
  const [state, setState] = useState<{ text: string; resolve: (v: boolean) => void } | null>(null);
  const ask = (text: string) => new Promise<boolean>((resolve) => setState({ text, resolve }));
  const node = (
    <Dialog
      open={!!state}
      title="Are you sure?"
      onClose={() => {
        state?.resolve(false);
        setState(null);
      }}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              state?.resolve(false);
              setState(null);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              state?.resolve(true);
              setState(null);
            }}
          >
            Yes, do it
          </Button>
        </>
      }
    >
      <p className="text-sm">{state?.text}</p>
    </Dialog>
  );
  return { ask, node };
}

// ---------------------------------------------------------------- formatting

export const fmtNum = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-PH").format(n));
export const fmtMoney = (n: number, currency = "PHP") => new Intl.NumberFormat("en-PH", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
export function fmtDate(d: string | Date | null | undefined, tz = "Asia/Manila", withTime = false): string {
  if (!d) return "–";
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("en-PH", { timeZone: tz, month: "short", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) }).format(date);
}

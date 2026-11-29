"use client";

import React, { useEffect } from "react";

export interface ToastItem {
  id: string;
  type: "info" | "success" | "warning" | "error";
  title: string;
  message: string;
  timestamp?: number;
}

export interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) =>
      setTimeout(() => {
        onDismiss(t.id);
      }, 4500),
    );
    return () => timers.forEach((tm) => clearTimeout(tm));
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
    >
      {toasts.map((toast) => {
        const borderClass =
          toast.type === "error"
            ? "border-error bg-[#1f1315]/95 shadow-[0_0_12px_rgba(239,68,68,0.4)]"
            : toast.type === "warning"
              ? "border-primary bg-[#1f180d]/95 shadow-[0_0_12px_rgba(245,158,11,0.4)]"
              : toast.type === "success"
                ? "border-secondary bg-[#0e1d18]/95 shadow-[0_0_12px_rgba(78,222,163,0.4)]"
                : "border-[#272a3b] bg-[#0b0d19]/95 shadow-xl";

        const icon =
          toast.type === "error"
            ? "error"
            : toast.type === "warning"
              ? "warning"
              : toast.type === "success"
                ? "check_circle"
                : "notifications";

        const iconColor =
          toast.type === "error"
            ? "text-error"
            : toast.type === "warning"
              ? "text-primary"
              : toast.type === "success"
                ? "text-secondary"
                : "text-on-surface-variant";

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto border rounded-lg p-3 font-mono text-body-xs transition-all duration-200 transform translate-y-0 opacity-100 ${borderClass}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <span className={`material-symbols-outlined text-[18px] shrink-0 ${iconColor}`}>
                  {icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-on-surface truncate">{toast.title}</div>
                  <div className="text-[11px] text-on-surface-variant break-words mt-0.5">
                    {toast.message}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss toast"
                onClick={() => onDismiss(toast.id)}
                className="text-outline hover:text-on-surface p-1 rounded transition-colors shrink-0"
              >
                ✕
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

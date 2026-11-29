"use client";

import React, { useEffect } from "react";
import { MechanicalButton } from "./MechanicalButton";

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = "CONFIRM",
  cancelLabel = "CANCEL",
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-[#11131e] border-2 border-[#272a3b] rounded-lg shadow-2xl p-5 space-y-4 font-mono overflow-hidden">
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`material-symbols-outlined text-[22px] ${
              danger ? "text-error" : "text-primary"
            }`}
          >
            {danger ? "warning" : "help"}
          </span>
          <h2
            id="confirm-dialog-title"
            className="font-headline font-bold text-headline-sm text-on-surface uppercase"
          >
            {title}
          </h2>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <p className="text-body-sm text-on-surface-variant leading-relaxed">{message}</p>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2 shrink-0">
          <MechanicalButton variant="secondary" onClick={onCancel} className="px-4 py-2">
            {cancelLabel}
          </MechanicalButton>
          <MechanicalButton
            variant={danger ? "primary" : "secondary"}
            onClick={onConfirm}
            className={`px-4 py-2 ${
              danger ? "bg-error hover:bg-error/90 text-on-error border-error" : ""
            }`}
          >
            {confirmLabel}
          </MechanicalButton>
        </div>
      </div>
    </div>
  );
}

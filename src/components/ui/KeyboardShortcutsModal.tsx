"use client";

import React, { useEffect } from "react";
import { MechanicalButton } from "./MechanicalButton";

export interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function KeyboardShortcutsModal({ isOpen, onClose }: KeyboardShortcutsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "?") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shortcuts = [
    { key: "A", desc: "Approve current waiting gate (Gate 1, 2, or 3)" },
    { key: "R", desc: "Open Gate Review modal to inspect outputs & request changes" },
    { key: "Esc", desc: "Close open modal, help dialog, or inspector" },
    { key: "1", desc: "Jump to Desk 1: Pip (Producer)" },
    { key: "2", desc: "Jump to Desk 2: Sam (Scriptwriter)" },
    { key: "3", desc: "Jump to Desk 3: Dan (Art Director)" },
    { key: "4", desc: "Jump to Desk 4: Mia (Illustrator)" },
    { key: "5", desc: "Jump to Desk 5: Vox (Voice Actor)" },
    { key: "6", desc: "Jump to Desk 6: Kai (Animator)" },
    { key: "7", desc: "Jump to Desk 7: Eve (Editor)" },
    { key: "8", desc: "Jump to Desk 8: Sol (Social Manager)" },
    { key: "9", desc: "Jump to Desk 9: Ivo (Budget & Costs View)" },
    { key: "?", desc: "Toggle this Keyboard Shortcuts reference" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col bg-[#11131e] border-2 border-[#272a3b] rounded-lg shadow-2xl p-5 space-y-4 font-mono overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#272a3b] pb-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[22px]">keyboard</span>
            <h2
              id="shortcuts-dialog-title"
              className="font-headline font-bold text-headline-sm text-on-surface uppercase"
            >
              KEYBOARD SHORTCUTS
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts dialog"
            onClick={onClose}
            className="p-1 rounded text-outline hover:text-on-surface transition-colors"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 flex-1 min-h-0 overflow-y-auto pr-1">
          {shortcuts.map((sc) => (
            <div
              key={sc.key}
              className="flex items-center justify-between gap-3 p-2 rounded bg-surface-container-lowest border border-[#272a3b] text-body-xs"
            >
              <kbd className="px-2.5 py-1 rounded bg-[#0b0d19] border border-primary/50 text-primary font-bold text-label-sm shadow-[0_2px_0_rgba(245,158,11,0.3)]">
                {sc.key}
              </kbd>
              <span className="text-on-surface-variant flex-1 text-right">{sc.desc}</span>
            </div>
          ))}
        </div>

        <div className="flex justify-end pt-2 border-t border-[#272a3b] shrink-0">
          <MechanicalButton variant="secondary" onClick={onClose} className="px-4 py-2">
            CLOSE (ESC)
          </MechanicalButton>
        </div>
      </div>
    </div>
  );
}

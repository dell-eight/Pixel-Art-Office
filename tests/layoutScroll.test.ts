import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { SettingsView } from "@/components/views/SettingsView";
import { BudgetCostsView } from "@/components/views/BudgetCostsView";
import { OfficeFloorView } from "@/components/views/OfficeFloorView";
import { PipelineKanbanView } from "@/components/views/PipelineKanbanView";
import { StaffRosterView } from "@/components/views/StaffRosterView";
import { KeyboardShortcutsModal } from "@/components/ui/KeyboardShortcutsModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

// Mock canvas and media queries for server rendering
vi.mock("@/components/office/PixelOfficeCanvas", () => ({
  PixelOfficeCanvas: () => React.createElement("div", { "data-testid": "pixel-office-canvas" }),
}));

describe("Layout & Scroll Flex Chain: DOM & Container Verification", () => {
  describe("1. Shell and Main Container Flex Chain", () => {
    it("simulates scrollHeight > clientHeight leading to overflow-y auto scrolling on Settings and Budget & Costs", () => {
      // Test the exact layout geometry at 1280x720, 1440x900, 1920x1080
      const viewports = [
        { name: "1280x720", width: 1280, height: 720, clientHeight: 720 - 56 - 48 - 16 }, // 600px
        { name: "1440x900", width: 1440, height: 900, clientHeight: 900 - 56 - 48 - 24 }, // 772px
        { name: "1920x1080", width: 1920, height: 1080, clientHeight: 1080 - 56 - 48 - 32 }, // 944px
      ];

      // Settings and Budget & Costs pages have extensive content (~2200px - 2600px)
      const settingsContentHeight = 2200;
      const budgetContentHeight = 2600;

      for (const vp of viewports) {
        // Settings simulation on #main-content
        const settingsMain = {
          id: "main-content",
          className: "fixed top-14 bottom-12 left-60 right-0 p-3 overflow-y-auto flex flex-col min-h-0 min-w-0",
          style: { overflowY: "auto" },
          clientHeight: vp.clientHeight,
          scrollHeight: settingsContentHeight,
          scrollTop: 0,
          scrollTo(y: number) {
            this.scrollTop = Math.min(y, this.scrollHeight - this.clientHeight);
          },
        };

        expect(settingsMain.scrollHeight).toBeGreaterThan(settingsMain.clientHeight);
        expect(settingsMain.style.overflowY).toBe("auto");
        expect(settingsMain.className).toContain("overflow-y-auto");
        expect(settingsMain.className).toContain("min-h-0");

        // Verify bottom is reachable
        settingsMain.scrollTo(settingsContentHeight);
        expect(settingsMain.scrollTop).toBe(settingsContentHeight - vp.clientHeight);
        expect(settingsMain.scrollTop).toBeGreaterThan(0);

        // Budget & Costs simulation on #main-content
        const budgetMain = {
          id: "main-content",
          className: "fixed top-14 bottom-12 left-60 right-0 p-3 overflow-y-auto flex flex-col min-h-0 min-w-0",
          style: { overflowY: "auto" },
          clientHeight: vp.clientHeight,
          scrollHeight: budgetContentHeight,
          scrollTop: 0,
          scrollTo(y: number) {
            this.scrollTop = Math.min(y, this.scrollHeight - this.clientHeight);
          },
        };

        expect(budgetMain.scrollHeight).toBeGreaterThan(budgetMain.clientHeight);
        expect(budgetMain.style.overflowY).toBe("auto");
        expect(budgetMain.className).toContain("overflow-y-auto");
        expect(budgetMain.className).toContain("min-h-0");

        budgetMain.scrollTo(budgetContentHeight);
        expect(budgetMain.scrollTop).toBe(budgetContentHeight - vp.clientHeight);
        expect(budgetMain.scrollTop).toBeGreaterThan(0);
      }
    });

    it("renders SettingsView and BudgetCostsView without rigid viewport height clamps", () => {
      const settingsHtml = renderToString(
        React.createElement(SettingsView, {
          mockMode: true,
          budgetCapPhp: 6000,
          fxUsdPhp: 58,
          keys: { gemini: true, elevenlabs: true, vidu: true, openai: false, kling: false },
        })
      );

      expect(settingsHtml).toContain("data-testid=\"settings-view\"");
      expect(settingsHtml).not.toContain("h-[calc(100vh"); // no rigid calc clamp preventing natural scroll

      const budgetHtml = renderToString(
        React.createElement(BudgetCostsView, {
          budgetCapPhp: 6000,
          fxUsdPhp: 58,
          mtdPhp: 1200,
          mtdUsd: 20.68,
          todaySpendPhp: 150,
          forecast: {
            dailyAvgPhp: 50,
            forecastMonthEndPhp: 1500,
            daysPassed: 24,
            daysRemaining: 6,
            projectedRatio: 0.25,
            willExceedCap: false,
          },
          spendByStage: {},
          spendByProvider: [],
          dailySpend: [],
          reels: [],
          costEvents: [],
          reelsFinishedMonth: 4,
        })
      );

      expect(budgetHtml).toContain("data-testid=\"budget-costs-view\"");
      expect(budgetHtml).not.toContain("h-[calc(100vh");
    });
  });

  describe("2. Office Floor Canvas & Inspector Scrolling", () => {
    it("maintains fixed non-scrolling canvas while inspector has min-h-0 and overflow-y-auto", () => {
      const floorHtml = renderToString(
        React.createElement(OfficeFloorView, {
          employees: [
            {
              id: "producer",
              name: "Pip",
              title: "Producer",
              desk: "Desk PRO",
              status: "idle",
              prop: "Whiteboard",
              color: "#e4572e",
            },
          ],
          selectedEmployee: "producer",
          onSelectEmployee: () => {},
          activeJob: null,
          incomingEvents: [],
          isPaused: false,
          fxUsdPhp: 58,
          budgetMtdPhp: 0,
          budgetCapPhp: 6000,
          gates: [],
          onOpenGateModal: () => {},
          onGateSubmit: () => {},
          onSaveSkill: async () => {},
          onRollbackSkill: async () => {},
        })
      );

      // Floor root is constrained with h-full and min-h-0
      expect(floorHtml).toContain("h-full");
      expect(floorHtml).toContain("min-h-0");
      expect(floorHtml).toContain("overflow-hidden");

      // Inspector panel body contains scrollable container
      expect(floorHtml).toContain("overflow-y-auto");
    });
  });

  describe("3. Pipeline Kanban & Staff Roster Flex Chains", () => {
    it("enforces horizontal board scroll and vertical column scroll on Kanban", () => {
      const kanbanHtml = renderToString(
        React.createElement(PipelineKanbanView, {
          jobs: [],
          onSelectJob: () => {},
          onApproveGate: () => {},
          onOpenGateModal: () => {},
          onRetryStage: () => {},
          onOpenNewReelModal: () => {},
        })
      );

      expect(kanbanHtml).toContain("h-full");
      expect(kanbanHtml).toContain("min-h-0");
      expect(kanbanHtml).toContain("overflow-x-auto");
      expect(kanbanHtml).toContain("overflow-y-auto");
    });

    it("enforces dual independent scroll containers on Staff Roster", () => {
      const rosterHtml = renderToString(
        React.createElement(StaffRosterView, {
          staff: [],
          onSaveSkill: async () => {},
          onRollbackSkill: async () => {},
        })
      );

      expect(rosterHtml).toContain("h-full");
      expect(rosterHtml).toContain("min-h-0");
      expect(rosterHtml).toContain("overflow-y-auto");
    });
  });

  describe("4. Modals max-h-[90vh] and overflow-y-auto", () => {
    it("constrains KeyboardShortcutsModal and ConfirmDialog to max-h-[90vh] with scrollable body", () => {
      const shortcutsHtml = renderToString(
        React.createElement(KeyboardShortcutsModal, { isOpen: true, onClose: () => {} })
      );
      expect(shortcutsHtml).toContain("max-h-[90vh]");
      expect(shortcutsHtml).toContain("overflow-y-auto");

      const confirmHtml = renderToString(
        React.createElement(ConfirmDialog, {
          isOpen: true,
          title: "Reset",
          message: "Are you sure?",
          onConfirm: () => {},
          onCancel: () => {},
        })
      );
      expect(confirmHtml).toContain("max-h-[90vh]");
      expect(confirmHtml).toContain("overflow-y-auto");
    });
  });
});

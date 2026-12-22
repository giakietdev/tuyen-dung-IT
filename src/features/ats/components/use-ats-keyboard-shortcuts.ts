"use client";

import * as React from "react";

export type AtsShortcutAction =
  | "next_applicant"
  | "prev_applicant"
  | "focus_stage_select"
  | "open_reject_dialog"
  | "toggle_help"
  | null;

export interface AtsShortcutTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export interface AtsShortcutKeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: AtsShortcutTargetLike | EventTarget | null;
}

export interface AtsShortcutState {
  hasOpenOverlay: boolean;
  canMutate: boolean;
  hasActiveApplicant: boolean;
}

const EDITABLE_TAG_NAMES = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const EDITABLE_ANCESTOR_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

function isEditableTarget(
  target: AtsShortcutTargetLike | EventTarget | null | undefined
): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }

  const candidate = target as AtsShortcutTargetLike;
  if (typeof candidate.tagName === "string") {
    if (EDITABLE_TAG_NAMES.has(candidate.tagName.toUpperCase())) {
      return true;
    }
  }

  if (candidate.isContentEditable === true) {
    return true;
  }

  if (typeof candidate.getAttribute === "function") {
    const contentEditableAttr = candidate.getAttribute("contenteditable");
    if (contentEditableAttr === "true" || contentEditableAttr === "") {
      return true;
    }
  }

  if (typeof candidate.closest === "function") {
    if (candidate.closest(EDITABLE_ANCESTOR_SELECTOR)) {
      return true;
    }
  }

  return false;
}

/**
 * Pure keyboard shortcut resolver for the 3-Pane ATS workspace.
 * Ignores events when:
 * - focused inside INPUT / TEXTAREA / SELECT / [contenteditable="true"]
 * - Ctrl / Meta / Alt modifier is held
 * - any Dialog or Sheet overlay is open
 */
export function resolveAtsShortcutAction(
  event: AtsShortcutKeyEventLike,
  state: AtsShortcutState
): AtsShortcutAction {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }

  if (isEditableTarget(event.target)) {
    return null;
  }

  if (state.hasOpenOverlay) {
    return null;
  }

  const key = event.key;
  if (key === "j" || key === "J" || key === "ArrowDown") {
    return "next_applicant";
  }
  if (key === "k" || key === "K" || key === "ArrowUp") {
    return "prev_applicant";
  }
  if (key === "s" || key === "S") {
    return state.canMutate ? "focus_stage_select" : null;
  }
  if (key === "r" || key === "R") {
    return state.canMutate && state.hasActiveApplicant ? "open_reject_dialog" : null;
  }
  if (key === "?") {
    return "toggle_help";
  }

  return null;
}

export interface UseAtsKeyboardShortcutsOptions {
  enabled?: boolean;
  hasOpenOverlay: boolean;
  canMutate: boolean;
  hasActiveApplicant: boolean;
  onNextApplicant: () => void;
  onPrevApplicant: () => void;
  onFocusStageSelect: () => void;
  onOpenRejectDialog: () => void;
  onToggleHelp: () => void;
}

function hasDomDialogOrSheetOpen(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  return Boolean(
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [data-slot="dialog-content"], [data-slot="sheet-content"]'
    )
  );
}

export function useAtsKeyboardShortcuts({
  enabled = true,
  hasOpenOverlay,
  canMutate,
  hasActiveApplicant,
  onNextApplicant,
  onPrevApplicant,
  onFocusStageSelect,
  onOpenRejectDialog,
  onToggleHelp,
}: UseAtsKeyboardShortcutsOptions): void {
  React.useEffect(() => {
    if (!enabled) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const overlayOpen = hasOpenOverlay || hasDomDialogOrSheetOpen();
      const action = resolveAtsShortcutAction(event, {
        hasOpenOverlay: overlayOpen,
        canMutate,
        hasActiveApplicant,
      });

      if (!action) {
        return;
      }

      event.preventDefault();

      switch (action) {
        case "next_applicant":
          onNextApplicant();
          break;
        case "prev_applicant":
          onPrevApplicant();
          break;
        case "focus_stage_select":
          onFocusStageSelect();
          break;
        case "open_reject_dialog":
          onOpenRejectDialog();
          break;
        case "toggle_help":
          onToggleHelp();
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    enabled,
    hasOpenOverlay,
    canMutate,
    hasActiveApplicant,
    onNextApplicant,
    onPrevApplicant,
    onFocusStageSelect,
    onOpenRejectDialog,
    onToggleHelp,
  ]);
}

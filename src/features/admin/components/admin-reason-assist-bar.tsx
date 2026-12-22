"use client";

import * as React from "react";
import { AlertCircle, Bot, Check, Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { draftAdminModerationReasonAction } from "@/features/admin/ai-reason-actions";
import {
  getModerationReasonPresets,
  type AdminAiSource,
  type ModerationReasonDraftDecision,
  type ModerationReasonDraftResult,
  type ModerationReasonDraftTarget,
} from "@/features/admin/ai-types";
import { useT } from "@/components/i18n/locale-provider";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface AdminReasonAssistBarProps {
  targetType: ModerationReasonDraftTarget;
  targetId: string;
  decision: ModerationReasonDraftDecision;
  onInsertReason: (text: string) => void;
  disabled?: boolean;
  className?: string;
}

function getSourceBadgeLabel(source: AdminAiSource, t: Translator): string {
  switch (source) {
    case "gemini":
      return t("adminAi.sourceGemini");
    case "cache":
      return t("adminAi.sourceCache");
    case "deterministic_fallback":
      return t("adminAi.sourceFallback");
  }
}

/**
 * Shared human-in-the-loop reason helper for `/admin/organizations`, `/admin/jobs`,
 * and `/admin/reviews`:
 * - Row of 0-token Vietnamese preset chips for 1-click insertion.
 * - On-demand Electric Sky (`#0284C7`) AI draft button with explicit "Chèn vào ô lý do"
 *   confirmation (never auto-submits any moderation action).
 */
export function AdminReasonAssistBar({
  targetType,
  targetId,
  decision,
  onInsertReason,
  disabled = false,
  className,
}: AdminReasonAssistBarProps) {
  const t = useT();
  const presets = React.useMemo(
    () => getModerationReasonPresets(targetType, decision),
    [targetType, decision]
  );

  const contextKey = `${targetType}:${targetId}:${decision}`;
  const [isDrafting, startDraftTransition] = React.useTransition();
  const [draftState, setDraftState] = React.useState<{
    key: string;
    data: ModerationReasonDraftResult;
  } | null>(null);
  const [errorState, setErrorState] = React.useState<{
    key: string;
    message: string;
  } | null>(null);

  const draft = draftState?.key === contextKey ? draftState.data : null;
  const error = errorState?.key === contextKey ? errorState.message : null;

  const handleDraftWithAi = () => {
    const requestKey = contextKey;
    setErrorState(null);
    startDraftTransition(async () => {
      const result = await draftAdminModerationReasonAction({
        targetType,
        targetId,
        decision,
      });

      if (!result.ok) {
        setErrorState({ key: requestKey, message: result.error });
        return;
      }

      setDraftState({ key: requestKey, data: result.data });
    });
  };

  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      {presets.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[var(--text-muted)]">
            {t("adminAi.presetsLabel")}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => onInsertReason(preset.text)}
                className="inline-flex min-h-[28px] cursor-pointer items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || isDrafting}
          onClick={handleDraftWithAi}
          className="border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
        >
          {isDrafting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Bot className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>
            {isDrafting ? t("adminAi.draftingReason") : t("adminAi.draftReasonAction")}
          </span>
        </Button>
      </div>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-2 text-xs text-[#EA580C]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}

      {draft ? (
        <div className="flex flex-col gap-2 rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-3.5 w-3.5 text-[#0284C7]" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-semibold text-[#0369a1]">
                {t("adminAi.draftPreviewTitle")}
              </span>
              <Badge variant="sky">{getSourceBadgeLabel(draft.source, t)}</Badge>
            </div>
            <button
              type="button"
              onClick={() => setDraftState(null)}
              aria-label={t("common.close")}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/70 hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-primary)]">{draft.draftReason}</p>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={disabled}
              onClick={() => onInsertReason(draft.draftReason)}
              className="bg-[#0284C7] text-white hover:bg-[#0369a1]"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminAi.insertReasonAction")}</span>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

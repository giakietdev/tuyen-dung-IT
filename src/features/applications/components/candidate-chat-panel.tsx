"use client";

import * as React from "react";
import {
  MessageSquare,
  Send,
  Lock,
  Radio,
  RefreshCw,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  markCandidateMessagesReadAction,
  sendCandidateApplicationMessageAction,
  type MarkApplicationMessagesReadActionResult,
  type SendApplicationMessageActionResult,
} from "@/features/ats/messages/actions";
import type {
  ApplicationMessageDto,
  ApplicationMessagesThreadResult,
  ChatReadOnlyReason,
  SendApplicationMessageInput,
} from "@/features/ats/messages/schemas";
import { useRealtimeChannel } from "@/hooks/use-realtime-channel";
import { ATS_CHAT_MAX_LENGTH } from "@/lib/constants";
import { cn } from "@/lib/utils";

export interface CandidateChatPanelProps {
  applicationId: string;
  initialThread: ApplicationMessagesThreadResult;
  organizationName?: string;
  onSendMessage?: (
    input: SendApplicationMessageInput,
  ) => Promise<SendApplicationMessageActionResult>;
  onMarkRead?: (applicationId: string) => Promise<MarkApplicationMessagesReadActionResult>;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function parseRealtimeMessage(
  payload: Record<string, unknown>,
  fallbackAppId: string,
): ApplicationMessageDto | null {
  if (
    typeof payload.id !== "string" ||
    typeof payload.senderUserId !== "string" ||
    typeof payload.senderName !== "string" ||
    (payload.senderSide !== "candidate" && payload.senderSide !== "employer") ||
    typeof payload.bodyPlain !== "string" ||
    typeof payload.createdAt !== "string"
  ) {
    return null;
  }

  return {
    id: payload.id,
    applicationId:
      typeof payload.applicationId === "string" ? payload.applicationId : fallbackAppId,
    senderUserId: payload.senderUserId,
    senderName: payload.senderName,
    senderSide: payload.senderSide,
    bodyPlain: payload.bodyPlain,
    readAt: typeof payload.readAt === "string" ? new Date(payload.readAt) : null,
    createdAt: new Date(payload.createdAt),
  };
}

export function CandidateChatPanel({
  applicationId,
  initialThread,
  organizationName,
  onSendMessage,
  onMarkRead,
}: CandidateChatPanelProps) {
  const { intlLocale, t } = useI18n();
  const timeFormatter = React.useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale, {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
    [intlLocale],
  );
  const dateFormatter = React.useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale, {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }),
    [intlLocale],
  );
  const [messages, setMessages] = React.useState<ApplicationMessageDto[]>(initialThread.messages);
  const [isReadOnly, setIsReadOnly] = React.useState(initialThread.isReadOnly);
  const [readOnlyReason, setReadOnlyReason] = React.useState<ChatReadOnlyReason | null>(
    initialThread.readOnlyReason,
  );
  const [readOnlyAt, setReadOnlyAt] = React.useState<Date | null>(initialThread.readOnlyAt);
  const [draft, setDraft] = React.useState("");
  const [errorText, setErrorText] = React.useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = React.useState<Set<string>>(() => new Set());
  const [isPending, startTransition] = React.useTransition();
  const highlightTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const flashHighlight = React.useCallback((messageId: string) => {
    setHighlightedIds((prev) => {
      const next = new Set(prev);
      next.add(messageId);
      return next;
    });
    const existing = highlightTimersRef.current.get(messageId);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      setHighlightedIds((prev) => {
        if (!prev.has(messageId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(messageId);
        return next;
      });
      highlightTimersRef.current.delete(messageId);
    }, 1800);
    highlightTimersRef.current.set(messageId, timer);
  }, []);

  React.useEffect(() => {
    const timers = highlightTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const [prevInitialThread, setPrevInitialThread] = React.useState(initialThread);
  if (prevInitialThread !== initialThread) {
    setPrevInitialThread(initialThread);
    setMessages(initialThread.messages);
    setIsReadOnly(initialThread.isReadOnly);
    setReadOnlyReason(initialThread.readOnlyReason);
    setReadOnlyAt(initialThread.readOnlyAt);
  }

  // Mark unread HR messages as read on mount
  React.useEffect(() => {
    if (initialThread.unreadCount <= 0) {
      return;
    }
    const runner = onMarkRead ?? markCandidateMessagesReadAction;
    void runner(applicationId).catch(() => {
      // Quietly ignore transient mark-read failures
    });
  }, [applicationId, initialThread.unreadCount, onMarkRead]);

  const appendMessage = React.useCallback(
    (incoming: ApplicationMessageDto, shouldHighlight: boolean) => {
      setMessages((prev) => {
        if (prev.some((msg) => msg.id === incoming.id)) {
          return prev;
        }
        return [...prev, incoming];
      });
      if (shouldHighlight) {
        flashHighlight(incoming.id);
      }
    },
    [flashHighlight],
  );

  const pollMessages = React.useCallback(async () => {
    const response = await fetch(`/api/applications/${applicationId}/messages`, {
      cache: "no-store",
    });
    if (!response.ok) {
      return;
    }
    const data = (await response.json()) as {
      messages?: Array<{
        id: string;
        applicationId: string;
        senderUserId: string;
        senderName: string;
        senderSide: "candidate" | "employer";
        bodyPlain: string;
        readAt: string | null;
        createdAt: string;
      }>;
      isReadOnly?: boolean;
      readOnlyReason?: ChatReadOnlyReason | null;
      readOnlyAt?: string | null;
    };

    if (typeof data.isReadOnly === "boolean") {
      setIsReadOnly(data.isReadOnly);
    }
    if (data.readOnlyReason !== undefined) {
      setReadOnlyReason(data.readOnlyReason);
    }
    if (data.readOnlyAt !== undefined) {
      setReadOnlyAt(data.readOnlyAt ? new Date(data.readOnlyAt) : null);
    }

    if (Array.isArray(data.messages)) {
      const normalized: ApplicationMessageDto[] = data.messages.map((item) => ({
        ...item,
        readAt: item.readAt ? new Date(item.readAt) : null,
        createdAt: new Date(item.createdAt),
      }));

      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const newlyAdded = normalized.filter((m) => !existingIds.has(m.id));
        if (newlyAdded.length === 0) {
          return prev;
        }
        for (const msg of newlyAdded) {
          flashHighlight(msg.id);
        }
        return normalized;
      });
    }
  }, [applicationId, flashHighlight]);

  const realtime = useRealtimeChannel({
    topic: `app:${applicationId}`,
    events: ["message_created"],
    enabled: !isReadOnly,
    onEvent: (eventName, payload) => {
      if (eventName !== "message_created") {
        return;
      }
      const parsed = parseRealtimeMessage(payload, applicationId);
      if (parsed) {
        appendMessage(parsed, true);
      }
    },
    onPoll: pollMessages,
    pollIntervalMs: 8_000,
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || isReadOnly || isPending) {
      return;
    }

    setErrorText(null);
    startTransition(async () => {
      const runner = onSendMessage ?? sendCandidateApplicationMessageAction;
      const result = await runner({
        applicationId,
        bodyPlain: trimmed,
      });

      if (!result.ok) {
        setErrorText(result.error);
        if (result.code === "CHAT_READ_ONLY_ARCHIVED") {
          setIsReadOnly(true);
          setReadOnlyReason("archived_14d");
        }
        return;
      }

      appendMessage(result.data.message, true);
      setDraft("");
    });
  }

  return (
    <Card className="border-[var(--border-default)] bg-[var(--bg-surface)]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquare
              className="h-4 w-4 text-[var(--accent-sky)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>
              {t("chat.title")}
              {organizationName ? ` · ${organizationName}` : ""}
            </span>
          </CardTitle>

          {!isReadOnly ? (
            <Badge variant="secondary" className="gap-1 text-[11px]">
              {realtime.mode === "supabase" && realtime.connected ? (
                <>
                  <Radio
                    className="h-3 w-3 text-[var(--status-success)]"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>{t("chat.realtimeLiveBadge")}</span>
                </>
              ) : (
                <>
                  <RefreshCw
                    className="h-3 w-3 text-[var(--text-muted)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{t("chat.realtimePollingBadge")}</span>
                </>
              )}
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1 text-[11px]">
              <Lock className="h-3 w-3 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateUi.applications.chatReadOnlyBadge")}</span>
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Messages Thread */}
        <div
          className="flex max-h-[360px] flex-col gap-3 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5"
          aria-live="polite"
        >
          {messages.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              {t("chat.emptyState")}
            </p>
          ) : (
            messages.map((msg) => {
              const isCandidate = msg.senderSide === "candidate";
              const isHighlighted = highlightedIds.has(msg.id);

              return (
                <div
                  key={msg.id}
                  data-highlighted={isHighlighted ? "true" : "false"}
                  className={cn(
                    "flex flex-col gap-1",
                    isCandidate ? "items-end" : "items-start",
                  )}
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {isCandidate ? t("candidateUi.applications.chatYouLabel") : msg.senderName}
                    </span>
                    <time className="tabular-nums">
                      {timeFormatter.format(toDate(msg.createdAt))}
                    </time>
                  </div>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap transition-colors duration-700 motion-reduce:transition-none",
                      isHighlighted
                        ? "border-[var(--accent-sky)]/40 bg-[var(--accent-sky-soft)] text-[var(--text-primary)]"
                        : isCandidate
                          ? "border-[var(--accent-primary)]/25 bg-[var(--accent-primary-soft)]/50 text-[var(--text-primary)]"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]",
                    )}
                  >
                    {msg.bodyPlain}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {errorText ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{errorText}</span>
          </div>
        ) : null}

        {/* Read-Only Lock Banner vs Active Composer */}
        {isReadOnly ? (
          <div
            role="status"
            data-testid="chat-readonly-banner"
            className="flex items-start gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3.5 text-xs text-[var(--text-secondary)]"
          >
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <p className="font-medium text-[var(--text-primary)]">
                {readOnlyReason === "moderation_frozen"
                  ? t("chat.readOnlyModerationFrozenNotice")
                  : readOnlyReason === "hiring_manager_readonly"
                    ? t("chat.readOnlyHiringManagerNotice")
                    : t("chat.readOnlyArchivedNotice")}
              </p>
              {readOnlyAt ? (
                <p className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {t("candidateUi.applications.chatArchivedFrom", {
                    date: dateFormatter.format(toDate(readOnlyAt)),
                  })}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-2">
            <label htmlFor={`chat-input-${applicationId}`} className="sr-only">
              {t("chat.placeholder")}
            </label>
            <textarea
              id={`chat-input-${applicationId}`}
              rows={3}
              maxLength={ATS_CHAT_MAX_LENGTH}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t("chat.placeholder")}
              disabled={isPending}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
            />
            <div className="flex items-center justify-between gap-2">
              <span
                data-testid="chat-char-counter"
                className="text-xs tabular-nums text-[var(--text-muted)]"
              >
                {t("chat.charCounter", { count: draft.length, max: ATS_CHAT_MAX_LENGTH })}
              </span>
              <Button
                type="submit"
                size="sm"
                disabled={draft.trim().length === 0 || isPending}
                className="min-h-[38px]"
              >
                {isPending ? (
                  <Loader2
                    className="h-4 w-4 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{t("chat.sendAction")}</span>
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

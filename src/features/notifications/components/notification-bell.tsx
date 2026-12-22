"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Briefcase,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  FileCheck2,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import type { NotificationFilter } from "@/features/notifications/schemas";
import type { NotificationItemDto } from "@/features/notifications/service";
import { formatVnDateTime } from "@/lib/datetime";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const VISIBILITY_REFRESH_THROTTLE_MS = 60_000;

export interface NotificationBellProps {
  initialUnreadCount?: number;
  className?: string;
}

interface NotificationsListResponse {
  ok: boolean;
  items?: NotificationItemDto[];
  unreadCount?: number;
  nextCursor?: string | null;
  error?: string;
}

interface NotificationSummaryResponse {
  ok: boolean;
  unreadCount?: number;
}

interface MarkReadResponse {
  ok: boolean;
  id?: string;
  readAt?: string;
  unreadCount?: number;
}

interface MarkAllReadResponse {
  ok: boolean;
  updatedCount?: number;
  unreadCount?: number;
}

interface NotificationVisualMeta {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
  containerClass: string;
}

function getNotificationVisualMeta(type: string): NotificationVisualMeta {
  if (type === "application_message" || type.startsWith("message_")) {
    return {
      icon: MessageSquare,
      containerClass:
        "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]",
    };
  }
  if (type.startsWith("offer_")) {
    return {
      icon: FileCheck2,
      containerClass:
        "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]",
    };
  }
  if (type.startsWith("interview_")) {
    return {
      icon: CalendarClock,
      containerClass:
        "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]",
    };
  }
  if (type.startsWith("application_")) {
    return {
      icon: Briefcase,
      containerClass:
        "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]",
    };
  }
  if (type.startsWith("talent_invite_")) {
    return {
      icon: UserPlus,
      containerClass:
        "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]",
    };
  }
  if (
    type.startsWith("org_") ||
    type.startsWith("job_") ||
    type.startsWith("user_") ||
    type.startsWith("admin_")
  ) {
    return {
      icon: ShieldCheck,
      containerClass:
        "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]",
    };
  }
  return {
    icon: Bell,
    containerClass:
      "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
  };
}

function formatRelativeTime(isoTimestamp: string, t: Translator): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return formatVnDateTime(isoTimestamp);
  }
  const diffMs = Math.max(0, Date.now() - parsed.getTime());
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) {
    return t("notifications.relativeTime.justNow");
  }
  if (diffMinutes < 60) {
    return t("notifications.relativeTime.minutesAgo", { count: diffMinutes });
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return t("notifications.relativeTime.hoursAgo", { count: diffHours });
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 7) {
    return t("notifications.relativeTime.daysAgo", { count: diffDays });
  }
  return formatVnDateTime(isoTimestamp);
}

export function NotificationBell({
  initialUnreadCount = 0,
  className,
}: NotificationBellProps) {
  const { t } = useI18n();
  const router = useRouter();
  const panelId = React.useId();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const lastSyncAtRef = React.useRef<number>(0);
  const activeFetchIdRef = React.useRef<number>(0);

  const normalizedInitialCount = Math.max(0, initialUnreadCount);
  const [open, setOpen] = React.useState(false);
  const [syncedInitialCount, setSyncedInitialCount] = React.useState<number>(normalizedInitialCount);
  const [unreadCount, setUnreadCount] = React.useState<number>(normalizedInitialCount);
  const [filter, setFilter] = React.useState<NotificationFilter>("all");
  const [items, setItems] = React.useState<NotificationItemDto[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (normalizedInitialCount !== syncedInitialCount) {
    setSyncedInitialCount(normalizedInitialCount);
    setUnreadCount(normalizedInitialCount);
  }

  React.useEffect(() => {
    lastSyncAtRef.current = Date.now();
  }, [normalizedInitialCount]);

  const fetchList = React.useCallback(
    async (targetFilter: NotificationFilter, cursor?: string) => {
      const fetchId = activeFetchIdRef.current + 1;
      activeFetchIdRef.current = fetchId;

      if (cursor) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams({ filter: targetFilter });
        if (cursor) {
          params.set("cursor", cursor);
        }
        const response = await fetch(`/api/notifications?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const data = (await response.json()) as NotificationsListResponse;
        if (activeFetchIdRef.current !== fetchId) {
          return;
        }

        const fetchedItems = Array.isArray(data.items) ? data.items : [];
        if (cursor) {
          setItems((prev) => {
            const seen = new Set(prev.map((entry) => entry.id));
            const appended = fetchedItems.filter((entry) => !seen.has(entry.id));
            return [...prev, ...appended];
          });
        } else {
          setItems(fetchedItems);
        }

        if (typeof data.unreadCount === "number") {
          setUnreadCount(Math.max(0, data.unreadCount));
        }
        setNextCursor(data.nextCursor ?? null);
        lastSyncAtRef.current = Date.now();
      } catch {
        if (activeFetchIdRef.current === fetchId) {
          setError(t("notifications.errorGeneric"));
        }
      } finally {
        if (activeFetchIdRef.current === fetchId) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [t]
  );

  // Zero-polling: refresh summary badge only when tab becomes visible after >= 60s
  React.useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      const now = Date.now();
      if (now - lastSyncAtRef.current < VISIBILITY_REFRESH_THROTTLE_MS) {
        return;
      }
      lastSyncAtRef.current = now;

      void fetch("/api/notifications?summaryOnly=1", {
        method: "GET",
        cache: "no-store",
      })
        .then(async (response) => {
          if (!response.ok) {
            return;
          }
          const data = (await response.json()) as NotificationSummaryResponse;
          if (typeof data.unreadCount === "number") {
            setUnreadCount(Math.max(0, data.unreadCount));
          }
        })
        .catch(() => {
          // Non-blocking background badge refresh
        });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  // Close panel on Escape (restoring focus to bell trigger) or click-outside
  React.useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchList(filter);
    }
  };

  const handleFilterChange = (nextFilter: NotificationFilter) => {
    if (nextFilter === filter) {
      return;
    }
    setFilter(nextFilter);
    setNextCursor(null);
    void fetchList(nextFilter);
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) {
      return;
    }
    setMarkingAll(true);
    const nowIso = new Date().toISOString();

    try {
      const response = await fetch("/api/notifications/read-all", {
        method: "POST",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as MarkAllReadResponse;
      setUnreadCount(typeof data.unreadCount === "number" ? Math.max(0, data.unreadCount) : 0);
      lastSyncAtRef.current = Date.now();
      setItems((prev) =>
        filter === "unread"
          ? []
          : prev.map((entry) => (entry.readAt ? entry : { ...entry, readAt: nowIso }))
      );
      if (filter === "unread") {
        setNextCursor(null);
      }
    } catch {
      setError(t("notifications.errorGeneric"));
    } finally {
      setMarkingAll(false);
    }
  };

  const handleItemClick = (item: NotificationItemDto) => {
    const wasUnread = item.readAt === null;
    const optimisticReadAt = new Date().toISOString();

    if (wasUnread) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
      setItems((prev) =>
        filter === "unread"
          ? prev.filter((entry) => entry.id !== item.id)
          : prev.map((entry) =>
              entry.id === item.id ? { ...entry, readAt: optimisticReadAt } : entry
            )
      );

      void fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, {
        method: "PATCH",
        cache: "no-store",
      })
        .then(async (response) => {
          if (!response.ok) {
            return;
          }
          const data = (await response.json()) as MarkReadResponse;
          if (typeof data.unreadCount === "number") {
            setUnreadCount(Math.max(0, data.unreadCount));
          }
          lastSyncAtRef.current = Date.now();
        })
        .catch(() => {
          // Keep optimistic state; next open will reconcile from server
        });
    }

    if (item.actionUrl) {
      setOpen(false);
      router.push(item.actionUrl);
    }
  };

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);
  const bellAriaLabel =
    unreadCount > 0
      ? t("notifications.bellAriaLabelUnread", { count: unreadCount })
      : t("notifications.bellAriaLabel");

  return (
    <div ref={containerRef} className={cn("relative shrink-0", className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={bellAriaLabel}
        className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.05)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-1"
      >
        <Bell className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#EA580C] px-1 text-[10px] font-bold leading-none text-white tabular-nums ring-2 ring-white"
          >
            {badgeText}
          </span>
        ) : null}
      </button>

      {open ? (
        <section
          id={panelId}
          role="region"
          aria-label={t("notifications.regionAriaLabel")}
          className="fixed inset-x-3 top-16 z-40 flex max-h-[min(70dvh,480px)] flex-col overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-left shadow-[0_12px_32px_rgba(9,9,11,0.12)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px]"
        >
          <div className="border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                  {t("notifications.title")}
                </h2>
                {unreadCount > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[var(--accent-coral-text)] tabular-nums">
                    {badgeText}
                  </span>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                disabled={unreadCount === 0 || markingAll}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary-soft)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
              >
                <CheckCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {markingAll ? t("notifications.markingAllRead") : t("notifications.markAllRead")}
                </span>
              </button>
            </div>

            <div className="mt-2.5 flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={filter === "all"}
                onClick={() => handleFilterChange("all")}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium transition-colors",
                  filter === "all"
                    ? "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                    : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                {t("notifications.tabAll")}
              </button>
              <button
                type="button"
                aria-pressed={filter === "unread"}
                onClick={() => handleFilterChange("unread")}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center rounded-md border px-2.5 text-xs font-medium transition-colors",
                  filter === "unread"
                    ? "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]"
                    : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                {t("notifications.tabUnread")}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            {loading ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t("notifications.loading")}</span>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-10 text-center">
                <p className="text-xs text-[var(--text-secondary)]">{error}</p>
                <button
                  type="button"
                  onClick={() => void fetchList(filter)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("notifications.retryAction")}</span>
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-5 py-10 text-center">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                  <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                  {filter === "unread"
                    ? t("notifications.emptyUnreadTitle")
                    : t("notifications.emptyAllTitle")}
                </p>
                <p className="max-w-[280px] text-xs leading-relaxed text-[var(--text-muted)]">
                  {filter === "unread"
                    ? t("notifications.emptyUnreadDescription")
                    : t("notifications.emptyAllDescription")}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-default)]">
                {items.map((item) => {
                  const visual = getNotificationVisualMeta(item.type);
                  const Icon = visual.icon;
                  const isUnread = item.readAt === null;
                  const exactTimestamp = formatVnDateTime(item.createdAt);

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleItemClick(item)}
                        className={cn(
                          "flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]/80 focus-visible:bg-[var(--bg-subtle)] focus-visible:outline-none",
                          isUnread ? "bg-[var(--accent-primary-soft)]/35" : "bg-transparent"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                            visual.containerClass
                          )}
                        >
                          <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden={true} />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={cn(
                                "line-clamp-2 text-[13px] leading-snug text-[var(--text-primary)]",
                                isUnread ? "font-semibold" : "font-medium"
                              )}
                            >
                              {item.title}
                            </p>
                            {isUnread ? (
                              <span
                                className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]"
                                title={t("notifications.unreadDotLabel")}
                              >
                                <span className="sr-only">{t("notifications.unreadDotLabel")}</span>
                              </span>
                            ) : null}
                          </div>

                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                            {item.bodyPlain}
                          </p>

                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <time
                              dateTime={item.createdAt}
                              title={exactTimestamp}
                              className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums"
                            >
                              {formatRelativeTime(item.createdAt, t)}
                            </time>

                            {item.actionUrl ? (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent-sky-text)]">
                                <span>{t("notifications.openLinkAction")}</span>
                                <ChevronRight className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {nextCursor ? (
            <div className="border-t border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchList(filter, nextCursor)}
                className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>{t("notifications.loadingMore")}</span>
                  </>
                ) : (
                  <span>{t("notifications.loadMore")}</span>
                )}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

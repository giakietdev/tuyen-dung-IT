"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  Info,
  Layers,
  Loader2,
  Plus,
  Trash2,
  User,
  Users,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AvailabilitySlotStatus, OrgRole } from "@/db/schema";
import {
  cancelAvailabilitySlotAction,
  createAvailabilitySlotAction,
  createAvailabilitySlotsBatchAction,
} from "@/features/ats/scheduling/actions";
import {
  ATS_HR_ROLES,
  MAX_BATCH_SLOTS,
  MAX_SLOT_DURATION_MINUTES,
  MIN_SLOT_DURATION_MINUTES,
  ORG_ADMIN_ROLES,
  type AvailabilitySlotItem,
  type CreateAvailabilitySlotInput,
} from "@/features/ats/scheduling/schemas";
import { useI18n, useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const VIETNAM_TZ = "Asia/Ho_Chi_Minh";
const VIETNAM_OFFSET = "+07:00";
const DURATION_PRESETS = [30, 45, 60, 90] as const;
const BATCH_BREAK_OPTIONS = [0, 15, 30] as const;

type ScopeMode = "mine" | "team";
type StatusFilter = "all" | AvailabilitySlotStatus;
type CreateMode = "single" | "batch";

export interface AvailabilityManagerProps {
  orgSlug: string;
  orgName: string;
  currentUserId: string;
  currentUserName: string;
  currentUserEmail: string;
  memberRole: OrgRole;
  initialSlots: AvailabilitySlotItem[];
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Returns `YYYY-MM-DD` in `Asia/Ho_Chi_Minh` timezone.
 */
function getVietnamDateKey(dateInput: Date | string): string {
  const date = toDate(dateInput);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function getDefaultVietnamDateStr(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return getVietnamDateKey(tomorrow);
}

/**
 * Builds an exact UTC `Date` from a Vietnam local `YYYY-MM-DD` and `HH:mm`.
 */
function buildVietnamDateTime(dateStr: string, timeStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return null;
  }
  const parsed = new Date(`${dateStr}T${timeStr}:00${VIETNAM_OFFSET}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseTimeToMinutes(timeStr: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function addMinutesToTime(timeStr: string, deltaMinutes: number): string {
  const base = parseTimeToMinutes(timeStr);
  if (base === null) {
    return timeStr;
  }
  return formatMinutesToTime(base + deltaMinutes);
}

function formatVietnamTime(dateInput: Date | string, intlLocale: string): string {
  return new Intl.DateTimeFormat(intlLocale, {
    timeZone: VIETNAM_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(toDate(dateInput));
}

function formatVietnamDateHeading(dateKey: string, intlLocale: string): string {
  const date = new Date(`${dateKey}T00:00:00${VIETNAM_OFFSET}`);
  if (Number.isNaN(date.getTime())) {
    return dateKey;
  }
  const formatted = new Intl.DateTimeFormat(intlLocale, {
    timeZone: VIETNAM_TZ,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function getDurationMinutes(startAt: Date | string, endAt: Date | string): number {
  return Math.max(0, Math.round((toDate(endAt).getTime() - toDate(startAt).getTime()) / 60_000));
}

function sortSlotsChronologically(slots: AvailabilitySlotItem[]): AvailabilitySlotItem[] {
  return [...slots].sort((a, b) => {
    const diff = toDate(a.startAt).getTime() - toDate(b.startAt).getTime();
    if (diff !== 0) {
      return diff;
    }
    return a.id.localeCompare(b.id);
  });
}

function buildBatchSlotDrafts(
  dateStr: string,
  windowStart: string,
  windowEnd: string,
  durationMinutes: number,
  breakMinutes: number
): Array<{ startAt: Date; endAt: Date; label: string }> {
  const startMin = parseTimeToMinutes(windowStart);
  const endMin = parseTimeToMinutes(windowEnd);
  if (
    startMin === null ||
    endMin === null ||
    endMin <= startMin ||
    durationMinutes < MIN_SLOT_DURATION_MINUTES ||
    durationMinutes > MAX_SLOT_DURATION_MINUTES
  ) {
    return [];
  }

  const drafts: Array<{ startAt: Date; endAt: Date; label: string }> = [];
  let cursor = startMin;
  while (cursor + durationMinutes <= endMin && drafts.length < MAX_BATCH_SLOTS) {
    const slotStartStr = formatMinutesToTime(cursor);
    const slotEndStr = formatMinutesToTime(cursor + durationMinutes);
    const startAt = buildVietnamDateTime(dateStr, slotStartStr);
    const endAt = buildVietnamDateTime(dateStr, slotEndStr);
    if (startAt && endAt) {
      drafts.push({
        startAt,
        endAt,
        label: `${slotStartStr} – ${slotEndStr}`,
      });
    }
    cursor += durationMinutes + breakMinutes;
  }

  return drafts;
}

function SlotStatusBadge({ status }: { status: AvailabilitySlotStatus }) {
  const t = useT();
  if (status === "open") {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("scheduling.slotStatuses.open")}</span>
      </Badge>
    );
  }
  if (status === "booked") {
    return (
      <Badge variant="default">
        <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("wsFull.availability.bookedBadge")}</span>
      </Badge>
    );
  }
  return (
    <Badge variant="secondary">
      <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      <span>{t("scheduling.slotStatuses.cancelled")}</span>
    </Badge>
  );
}

export function AvailabilityManager({
  orgSlug,
  orgName,
  currentUserId,
  currentUserName,
  currentUserEmail,
  memberRole,
  initialSlots,
}: AvailabilityManagerProps) {
  const { t, intlLocale } = useI18n();
  const router = useRouter();
  const canViewTeam = (ATS_HR_ROLES as readonly string[]).includes(memberRole);
  const isOrgAdmin = (ORG_ADMIN_ROLES as readonly string[]).includes(memberRole);

  const [prevInitialSlots, setPrevInitialSlots] = React.useState(initialSlots);
  const [slots, setSlots] = React.useState<AvailabilitySlotItem[]>(() =>
    sortSlotsChronologically(initialSlots)
  );
  if (prevInitialSlots !== initialSlots) {
    setPrevInitialSlots(initialSlots);
    setSlots(sortSlotsChronologically(initialSlots));
  }
  const [scope, setScope] = React.useState<ScopeMode>(canViewTeam ? "team" : "mine");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");
  const [createMode, setCreateMode] = React.useState<CreateMode>("single");

  const [dateStr, setDateStr] = React.useState<string>(() => getDefaultVietnamDateStr());
  const [startTime, setStartTime] = React.useState<string>("09:00");
  const [endTime, setEndTime] = React.useState<string>("10:00");
  const [selectedPreset, setSelectedPreset] = React.useState<number | null>(60);

  // Batch creation state
  const [batchEndTime, setBatchEndTime] = React.useState<string>("12:00");
  const [batchDuration, setBatchDuration] = React.useState<number>(60);
  const [batchBreak, setBatchBreak] = React.useState<number>(0);

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [cancellingSlotId, setCancellingSlotId] = React.useState<string | null>(null);
  const [errorAlert, setErrorAlert] = React.useState<{
    title: string;
    message: string;
    code?: string;
  } | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const scopedSlots = React.useMemo(() => {
    if (!canViewTeam || scope === "mine") {
      return slots.filter((slot) => slot.interviewerUserId === currentUserId);
    }
    return slots;
  }, [slots, canViewTeam, scope, currentUserId]);

  const counts = React.useMemo(() => {
    let open = 0;
    let booked = 0;
    let cancelled = 0;
    for (const slot of scopedSlots) {
      if (slot.status === "open") {
        open += 1;
      } else if (slot.status === "booked") {
        booked += 1;
      } else {
        cancelled += 1;
      }
    }
    return { total: scopedSlots.length, open, booked, cancelled };
  }, [scopedSlots]);

  const visibleSlots = React.useMemo(() => {
    if (statusFilter === "all") {
      return scopedSlots;
    }
    return scopedSlots.filter((slot) => slot.status === statusFilter);
  }, [scopedSlots, statusFilter]);

  const groupedSlots = React.useMemo(() => {
    const map = new Map<string, AvailabilitySlotItem[]>();
    for (const slot of visibleSlots) {
      const key = getVietnamDateKey(slot.startAt);
      const list = map.get(key);
      if (list) {
        list.push(slot);
      } else {
        map.set(key, [slot]);
      }
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [visibleSlots]);

  const batchDrafts = React.useMemo(() => {
    if (createMode !== "batch") {
      return [];
    }
    return buildBatchSlotDrafts(dateStr, startTime, batchEndTime, batchDuration, batchBreak);
  }, [createMode, dateStr, startTime, batchEndTime, batchDuration, batchBreak]);

  const handleStartTimeChange = (nextStart: string) => {
    setStartTime(nextStart);
    if (createMode === "single" && selectedPreset !== null) {
      setEndTime(addMinutesToTime(nextStart, selectedPreset));
    }
  };

  const handleEndTimeChange = (nextEnd: string) => {
    setEndTime(nextEnd);
    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(nextEnd);
    if (startMin !== null && endMin !== null) {
      const diff = endMin - startMin;
      const matched = (DURATION_PRESETS as readonly number[]).includes(diff) ? diff : null;
      setSelectedPreset(matched);
    } else {
      setSelectedPreset(null);
    }
  };

  const handleDurationPresetClick = (minutes: number) => {
    if (createMode === "single") {
      setSelectedPreset(minutes);
      setEndTime(addMinutesToTime(startTime, minutes));
    } else {
      setBatchDuration(minutes);
    }
  };

  const handleCreateSingleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorAlert(null);
    setSuccessMessage(null);

    const startAt = buildVietnamDateTime(dateStr, startTime);
    const endAt = buildVietnamDateTime(dateStr, endTime);

    if (!startAt || !endAt) {
      setErrorAlert({
        title: t("wsFull.availability.invalidTimeTitle"),
        message: t("wsFull.availability.invalidTimeMessage"),
      });
      return;
    }

    const durationMinutes = getDurationMinutes(startAt, endAt);
    if (endAt.getTime() <= startAt.getTime()) {
      setErrorAlert({
        title: t("wsFull.availability.invalidRangeTitle"),
        message: t("wsFull.availability.invalidRangeMessage"),
      });
      return;
    }

    if (
      durationMinutes < MIN_SLOT_DURATION_MINUTES ||
      durationMinutes > MAX_SLOT_DURATION_MINUTES
    ) {
      setErrorAlert({
        title: t("wsFull.availability.invalidDurationTitle"),
        message: t("wsFull.availability.invalidDurationMessage", {
          min: MIN_SLOT_DURATION_MINUTES,
          max: MAX_SLOT_DURATION_MINUTES,
        }),
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createAvailabilitySlotAction(orgSlug, {
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
      });

      if (!result.ok) {
        if (result.code === "AVAILABILITY_SLOT_OVERLAP" || result.statusCode === 409) {
          setErrorAlert({
            title: t("wsFull.availability.overlapTitle"),
            message: result.error || t("scheduling.overlapError"),
            code: result.code,
          });
        } else {
          setErrorAlert({
            title: t("wsFull.availability.createErrorTitle"),
            message: result.error,
            code: result.code,
          });
        }
        return;
      }

      const createdItem: AvailabilitySlotItem = {
        id: result.data.id,
        organizationId: result.data.organizationId,
        interviewerUserId: result.data.interviewerUserId,
        interviewerName: currentUserName,
        interviewerEmail: currentUserEmail,
        startAt: toDate(result.data.startAt),
        endAt: toDate(result.data.endAt),
        status: result.data.status,
        bookedByRoundId: null,
        bookedRound: null,
        createdAt: toDate(result.data.createdAt),
      };

      setSlots((prev) => sortSlotsChronologically([...prev, createdItem]));
      setSuccessMessage(
        t("wsFull.availability.createdSingleSuccess", {
          start: formatVietnamTime(createdItem.startAt, intlLocale),
          end: formatVietnamTime(createdItem.endAt, intlLocale),
        })
      );
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateBatchSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorAlert(null);
    setSuccessMessage(null);

    if (batchDrafts.length === 0) {
      setErrorAlert({
        title: t("wsFull.availability.noBatchSlotsTitle"),
        message: t("wsFull.availability.noBatchSlotsMessage"),
      });
      return;
    }

    const inputs: CreateAvailabilitySlotInput[] = batchDrafts.map((draft) => ({
      startAt: draft.startAt.toISOString(),
      endAt: draft.endAt.toISOString(),
    }));

    setIsSubmitting(true);
    try {
      const result = await createAvailabilitySlotsBatchAction(orgSlug, inputs);

      if (!result.ok) {
        if (result.code === "AVAILABILITY_SLOT_OVERLAP" || result.statusCode === 409) {
          setErrorAlert({
            title: t("wsFull.availability.overlapTitle"),
            message: result.error || t("scheduling.overlapError"),
            code: result.code,
          });
        } else {
          setErrorAlert({
            title: t("wsFull.availability.batchErrorTitle"),
            message: result.error,
            code: result.code,
          });
        }
        return;
      }

      const createdItems: AvailabilitySlotItem[] = result.data.map((item) => ({
        id: item.id,
        organizationId: item.organizationId,
        interviewerUserId: item.interviewerUserId,
        interviewerName: currentUserName,
        interviewerEmail: currentUserEmail,
        startAt: toDate(item.startAt),
        endAt: toDate(item.endAt),
        status: item.status,
        bookedByRoundId: null,
        bookedRound: null,
        createdAt: toDate(item.createdAt),
      }));

      setSlots((prev) => sortSlotsChronologically([...prev, ...createdItems]));
      setSuccessMessage(
        t("wsFull.availability.createdBatchSuccess", { count: createdItems.length })
      );
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelSlot = async (slot: AvailabilitySlotItem) => {
    if (slot.status !== "open") {
      return;
    }
    setErrorAlert(null);
    setSuccessMessage(null);
    setCancellingSlotId(slot.id);

    try {
      const result = await cancelAvailabilitySlotAction(orgSlug, slot.id);
      if (!result.ok) {
        setErrorAlert({
          title: t("wsFull.availability.cancelErrorTitle"),
          message: result.error,
          code: result.code,
        });
        return;
      }

      setSlots((prev) =>
        prev.map((item) =>
          item.id === slot.id ? { ...item, status: "cancelled" as const } : item
        )
      );
      setSuccessMessage(
        t("wsFull.availability.cancelledSlotSuccess", {
          start: formatVietnamTime(slot.startAt, intlLocale),
          end: formatVietnamTime(slot.endAt, intlLocale),
        })
      );
      router.refresh();
    } finally {
      setCancellingSlotId(null);
    }
  };

  const singleDurationMinutes = React.useMemo(() => {
    const startAt = buildVietnamDateTime(dateStr, startTime);
    const endAt = buildVietnamDateTime(dateStr, endTime);
    if (!startAt || !endAt || endAt.getTime() <= startAt.getTime()) {
      return null;
    }
    return getDurationMinutes(startAt, endAt);
  }, [dateStr, startTime, endTime]);

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("scheduling.availabilityTitle")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("scheduling.availabilitySubtitle")}{" "}
            <span className="font-semibold text-[var(--text-primary)]">{orgName}</span>.
          </p>
        </div>

        {/* Scope Toggle for HR / Admins */}
        {canViewTeam ? (
          <div
            role="group"
            aria-label={t("wsFull.availability.scopeGroupAria")}
            className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-1"
          >
            <button
              type="button"
              onClick={() => setScope("mine")}
              aria-pressed={scope === "mine"}
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                scope === "mine"
                  ? "bg-[var(--accent-primary)] text-[var(--on-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              )}
            >
              <User className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("scheduling.mySlotsTab")}</span>
            </button>
            <button
              type="button"
              onClick={() => setScope("team")}
              aria-pressed={scope === "team"}
              className={cn(
                "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                scope === "team"
                  ? "bg-[var(--accent-primary)] text-[var(--on-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              )}
            >
              <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("wsFull.availability.teamScopeTab")}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Role notice for Hiring Manager */}
      {!canViewTeam ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-sm text-[var(--text-secondary)]"
        >
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>
            {t("wsFull.availability.hmNoticePrefix")} <strong>Hiring Manager</strong>{" "}
            {t("wsFull.availability.hmNoticeSuffix")}
          </span>
        </div>
      ) : null}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t("scheduling.slotStatuses.open")}
            </span>
            <CheckCircle2
              className="h-4 w-4 text-[var(--status-success)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {counts.open}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t("wsFull.availability.kpiOpenSub")}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t("wsFull.availability.bookedBadge")}
            </span>
            <CalendarCheck
              className="h-4 w-4 text-[var(--accent-primary)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {counts.booked}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t("wsFull.availability.kpiBookedSub")}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t("scheduling.slotStatuses.cancelled")}
            </span>
            <XCircle
              className="h-4 w-4 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {counts.cancelled}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t("wsFull.availability.kpiCancelledSub")}
          </p>
        </Card>
      </div>

      {/* Main 2-Column Technical Workspace Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Create Slot Form */}
        <Card className="lg:col-span-4">
          <CardHeader className="border-b border-[var(--border-default)] pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarPlus
                  className="h-5 w-5 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <CardTitle>{t("scheduling.createSlotTitle")}</CardTitle>
              </div>
              <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                GMT+7
              </span>
            </div>
            <CardDescription>
              {t("wsFull.availability.createCardDescription")}
            </CardDescription>

            {/* Single vs Batch mode switcher */}
            <div
              role="group"
              aria-label={t("wsFull.availability.createModeAria")}
              className="mt-2 grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-1"
            >
              <button
                type="button"
                onClick={() => {
                  setCreateMode("single");
                  setErrorAlert(null);
                }}
                aria-pressed={createMode === "single"}
                className={cn(
                  "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                  createMode === "single"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                )}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("wsFull.availability.singleModeButton")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreateMode("batch");
                  setErrorAlert(null);
                }}
                aria-pressed={createMode === "batch"}
                className={cn(
                  "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                  createMode === "batch"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                )}
              >
                <Layers className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("wsFull.availability.batchModeButton")}</span>
              </button>
            </div>
          </CardHeader>

          <CardContent className="pt-5">
            {errorAlert ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="font-semibold">{errorAlert.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed">{errorAlert.message}</p>
                </div>
              </div>
            ) : null}

            {successMessage ? (
              <div
                role="status"
                className="mb-4 flex items-start gap-2.5 rounded-lg border border-[var(--status-success)]/25 bg-[var(--status-success-soft)] p-3 text-sm text-[var(--status-success-text)]"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium leading-relaxed">{successMessage}</span>
              </div>
            ) : null}

            {createMode === "single" ? (
              <form onSubmit={handleCreateSingleSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="availability-date">{t("scheduling.dateLabel")}</Label>
                  <Input
                    id="availability-date"
                    type="date"
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="tabular-nums"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="availability-start-time">{t("scheduling.startTimeLabel")}</Label>
                    <Input
                      id="availability-start-time"
                      type="time"
                      value={startTime}
                      onChange={(e) => handleStartTimeChange(e.target.value)}
                      className="tabular-nums"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="availability-end-time">{t("scheduling.endTimeLabel")}</Label>
                    <Input
                      id="availability-end-time"
                      type="time"
                      value={endTime}
                      onChange={(e) => handleEndTimeChange(e.target.value)}
                      className="tabular-nums"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    {t("scheduling.durationQuickLabel")}
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {DURATION_PRESETS.map((minutes) => {
                      const active = selectedPreset === minutes;
                      return (
                        <button
                          key={minutes}
                          type="button"
                          onClick={() => handleDurationPresetClick(minutes)}
                          aria-pressed={active}
                          className={cn(
                            "min-h-9 cursor-pointer rounded-lg border text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                            active
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                          )}
                        >
                          {t("wsFull.common.minutesShort", { minutes })}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live slot preview */}
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                      <span className="tabular-nums">
                        {startTime} – {endTime}
                      </span>
                    </span>
                    <span className="tabular-nums text-[var(--text-muted)]">
                      {singleDurationMinutes !== null
                        ? t("wsFull.common.minutesFull", { minutes: singleDurationMinutes })
                        : "—"}
                    </span>
                  </div>
                </div>

                <Button type="submit" disabled={isSubmitting} className="w-full">
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("wsFull.common.saving")}</span>
                    </>
                  ) : (
                    <>
                      <CalendarPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("scheduling.createSlotAction")}</span>
                    </>
                  )}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleCreateBatchSubmit} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="batch-availability-date">{t("scheduling.dateLabel")}</Label>
                  <Input
                    id="batch-availability-date"
                    type="date"
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="tabular-nums"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="batch-start-time">{t("wsFull.availability.fromTimeLabel")}</Label>
                    <Input
                      id="batch-start-time"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="tabular-nums"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="batch-end-time">{t("wsFull.availability.toTimeLabel")}</Label>
                    <Input
                      id="batch-end-time"
                      type="time"
                      value={batchEndTime}
                      onChange={(e) => setBatchEndTime(e.target.value)}
                      className="tabular-nums"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    {t("wsFull.availability.durationPerSlotLabel")}
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {DURATION_PRESETS.map((minutes) => {
                      const active = batchDuration === minutes;
                      return (
                        <button
                          key={minutes}
                          type="button"
                          onClick={() => handleDurationPresetClick(minutes)}
                          aria-pressed={active}
                          className={cn(
                            "min-h-9 cursor-pointer rounded-lg border text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                            active
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                          )}
                        >
                          {t("wsFull.common.minutesShort", { minutes })}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    {t("wsFull.availability.breakBetweenLabel")}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {BATCH_BREAK_OPTIONS.map((minutes) => {
                      const active = batchBreak === minutes;
                      return (
                        <button
                          key={minutes}
                          type="button"
                          onClick={() => setBatchBreak(minutes)}
                          aria-pressed={active}
                          className={cn(
                            "min-h-9 cursor-pointer rounded-lg border text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                            active
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                          )}
                        >
                          {minutes === 0
                            ? t("wsFull.availability.backToBackOption")
                            : t("wsFull.common.minutesShort", { minutes })}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                    <span>{t("wsFull.availability.batchPreviewLabel")}</span>
                    <span className="tabular-nums text-[var(--accent-primary)]">
                      {t("wsFull.common.slotsCount", { count: batchDrafts.length })}
                    </span>
                  </div>
                  {batchDrafts.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {batchDrafts.slice(0, 8).map((draft) => (
                        <span
                          key={draft.label}
                          className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]"
                        >
                          {draft.label}
                        </span>
                      ))}
                      {batchDrafts.length > 8 ? (
                        <span className="px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                          +{batchDrafts.length - 8}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                      {t("wsFull.availability.batchPreviewEmpty")}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting || batchDrafts.length === 0}
                  className="w-full"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("wsFull.availability.creatingBatch")}</span>
                    </>
                  ) : (
                    <>
                      <Layers className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {t("wsFull.availability.createBatchButton", { count: batchDrafts.length })}
                      </span>
                    </>
                  )}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        {/* Right: Grouped Slot List */}
        <div className="flex flex-col gap-4 lg:col-span-8">
          {/* Status Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label={t("wsFull.availability.statusFilterAria")}
            >
              {(
                [
                  { key: "all", label: t("wsFull.common.all"), count: counts.total },
                  { key: "open", label: t("scheduling.slotStatuses.open"), count: counts.open },
                  {
                    key: "booked",
                    label: t("wsFull.availability.bookedBadge"),
                    count: counts.booked,
                  },
                  {
                    key: "cancelled",
                    label: t("scheduling.slotStatuses.cancelled"),
                    count: counts.cancelled,
                  },
                ] as const
              ).map((item) => {
                const active = statusFilter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setStatusFilter(item.key)}
                    aria-pressed={active}
                    className={cn(
                      "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                      active
                        ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <span>{item.label}</span>
                    <span className="text-[11px] tabular-nums opacity-80">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {t("wsFull.availability.timezoneLabel", { tz: VIETNAM_TZ })}
            </span>
          </div>

          {/* Empty State */}
          {groupedSlots.length === 0 ? (
            <Card className="p-10 text-center">
              <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                <Calendar className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
                {t("wsFull.availability.emptyTitle")}
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {t("wsFull.availability.emptyDescription")}
              </p>
            </Card>
          ) : (
            <div className="flex flex-col gap-4">
              {groupedSlots.map(([dateKey, daySlots]) => (
                <section
                  key={dateKey}
                  aria-label={t("wsFull.availability.daySectionAria", { date: dateKey })}
                  className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                >
                  <header className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <Calendar
                        className="h-4 w-4 text-[var(--accent-primary)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {formatVietnamDateHeading(dateKey, intlLocale)}
                      </h2>
                    </div>
                    <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--text-secondary)]">
                      {t("wsFull.common.slotsCount", { count: daySlots.length })}
                    </span>
                  </header>

                  <ul className="divide-y divide-[var(--border-default)]">
                    {daySlots.map((slot) => {
                      const duration = getDurationMinutes(slot.startAt, slot.endAt);
                      const isOwnSlot = slot.interviewerUserId === currentUserId;
                      const canCancelThisOpenSlot =
                        slot.status === "open" && (isOwnSlot || isOrgAdmin);
                      const isCancelling = cancellingSlotId === slot.id;

                      return (
                        <li
                          key={slot.id}
                          data-testid={`availability-slot-${slot.id}`}
                          className="flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-[var(--bg-canvas)]/70 motion-reduce:transition-none sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                                <Clock
                                  className="h-3.5 w-3.5 text-[var(--text-muted)]"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                {formatVietnamTime(slot.startAt, intlLocale)} – {formatVietnamTime(slot.endAt, intlLocale)}
                              </span>
                              <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                                {t("wsFull.common.minutesShort", { minutes: duration })}
                              </span>
                              <SlotStatusBadge status={slot.status} />
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                              <span className="inline-flex items-center gap-1">
                                <User
                                  className="h-3.5 w-3.5 text-[var(--text-muted)]"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span>{slot.interviewerName}</span>
                                {isOwnSlot ? (
                                  <span className="text-[var(--text-muted)]">
                                    {t("wsFull.common.youSuffix")}
                                  </span>
                                ) : null}
                              </span>

                              {slot.status === "booked" && slot.bookedRound ? (
                                <span className="inline-flex flex-wrap items-center gap-1 font-medium text-[var(--text-primary)]">
                                  <span>·</span>
                                  <span>{slot.bookedRound.candidateName}</span>
                                  <span className="text-[var(--text-muted)]">—</span>
                                  <span>{slot.bookedRound.title}</span>
                                </span>
                              ) : null}
                            </div>

                            {slot.status === "booked" ? (
                              <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                                <Info className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                <span>{t("wsFull.availability.bookedCancelNotice")}</span>
                              </p>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {slot.status === "booked" && slot.bookedByRoundId ? (
                              <a
                                href={`/api/interviews/${slot.bookedByRoundId}/ics`}
                                download
                                className={buttonVariants({ variant: "outline", size: "sm" })}
                              >
                                <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                <span>{t("scheduling.downloadIcsAction")}</span>
                              </a>
                            ) : null}

                            {canCancelThisOpenSlot ? (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isCancelling}
                                onClick={() => handleCancelSlot(slot)}
                                className="border-[var(--status-danger)]/25 text-[var(--status-danger-text)] hover:border-[var(--status-danger)]/40 hover:bg-[var(--status-danger-soft)]"
                              >
                                {isCancelling ? (
                                  <>
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin"
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    <span>{t("wsFull.availability.cancelling")}</span>
                                  </>
                                ) : (
                                  <>
                                    <Trash2
                                      className="h-3.5 w-3.5"
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    <span>{t("scheduling.cancelSlotAction")}</span>
                                  </>
                                )}
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

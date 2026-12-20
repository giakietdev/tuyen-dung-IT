"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Flag,
  Info,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Star,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ReviewProofTier, ReviewStatus, ReviewTrack } from "@/db/schema";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import {
  moderateReviewAction,
  rescanReviewAiAction,
} from "@/features/admin/reviews-actions";
import type {
  AdminReviewDecision,
  AdminReviewStatusFilter,
} from "@/features/admin/reviews-service";
import type { AdminCompanyReviewItem } from "@/features/reviews/types";
import { REVIEW_STRIKE_COOLDOWN_DAYS, REVIEW_STRIKE_LOCK_THRESHOLD } from "@/lib/constants";
import { formatVnDate, formatVnDateTime } from "@/lib/datetime";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ReviewModerationListProps {
  items: AdminCompanyReviewItem[];
  activeStatus: AdminReviewStatusFilter;
  activeFlag: string | null;
  targetId?: string | null;
  pendingCount: number;
  total: number;
  page: number;
  pageSize: number;
}

interface ActionDraft {
  reviewId: string;
  decision: AdminReviewDecision;
  reason: string;
  issueStrike: boolean;
  error: string | null;
}

interface RowFeedback {
  type: "success" | "error";
  message: string;
}

interface ParsedModerationSummary {
  decision: string | null;
  category: string | null;
  provider: string | null;
  modelName: string | null;
  reasons: string[];
}

const REVIEW_STATUS_TABS: ReadonlyArray<{
  value: AdminReviewStatusFilter;
  label: string;
}> = [
  { value: "pending_moderation", label: "Chờ duyệt" },
  { value: "published", label: "Đã xuất bản" },
  { value: "hidden", label: "Đang ẩn" },
  { value: "rejected", label: "Bị từ chối" },
  { value: "all", label: "Tất cả" },
];

const RISK_FLAG_FILTERS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "all", label: "Tất cả cờ rủi ro" },
  { value: "ai_flagged", label: "AI gắn cờ" },
  { value: "ai_unavailable_quarantine", label: "AI tạm gián đoạn" },
  { value: "self_hr_ip_overlap", label: "Trùng IP HR nội bộ" },
  { value: "competitor_hr_ip_overlap", label: "Trùng IP HR đối thủ" },
  { value: "trigram_duplicate", label: "Trùng lặp nội dung" },
  { value: "burst_quarantine", label: "Đột biến bất thường" },
  { value: "legal_allegation", label: "Cáo buộc pháp lý" },
  { value: "prompt_injection_suspected", label: "Nghi vấn Prompt Injection" },
];

const RISK_FLAG_LABELS: Record<string, string> = {
  ai_flagged: "AI gắn cờ kiểm duyệt",
  ai_unavailable_quarantine: "Cách ly do AI tạm gián đoạn",
  self_hr_ip_overlap: "Trùng IP HR nội bộ",
  competitor_hr_ip_overlap: "Trùng IP HR đối thủ",
  trigram_duplicate: "Trùng lặp nội dung (Trigram)",
  burst_quarantine: "Đột biến bất thường (Burst)",
  static_doxxing_or_legal: "Phát hiện từ khóa pháp lý / lộ PII",
  legal_allegation: "Cáo buộc pháp lý nhạy cảm",
  profanity_harassment: "Ngôn từ công kích / tục tĩu",
  doxxing_pii: "Nguy cơ lộ thông tin cá nhân",
  coordinated_spam: "Nghi vấn spam có tổ chức",
  gemini_pending_moderation: "AI đề nghị kiểm duyệt thủ công",
  prompt_injection_suspected: "Nghi vấn thao túng AI (Prompt Injection)",
};

const MODERATION_CATEGORY_LABELS: Record<string, string> = {
  clean: "Nội dung hợp lệ",
  constructive_criticism: "Góp ý xây dựng",
  legal_allegation: "Cáo buộc pháp lý",
  doxxing_pii: "Lộ thông tin cá nhân (PII)",
  abusive_profanity: "Ngôn từ công kích / tục tĩu",
  profanity_harassment: "Ngôn từ công kích / quấy rối",
  coordinated_spam: "Nghi vấn spam có tổ chức",
  off_topic_spam: "Nội dung rác / lạc đề",
};

const MODERATION_DECISION_LABELS: Record<string, string> = {
  allow: "Cho phép xuất bản",
  pending_moderation: "Cần kiểm duyệt thủ công",
  block: "Chặn xuất bản",
  reject_inline: "Từ chối trực tiếp",
};

function formatRiskFlagLabel(flag: string): string {
  return RISK_FLAG_LABELS[flag] ?? "Cờ kiểm duyệt bổ sung";
}

function formatModerationCategoryLabel(category: string): string {
  return MODERATION_CATEGORY_LABELS[category] ?? "Phân loại kiểm duyệt khác";
}

function formatModerationDecisionLabel(decision: string | null): string {
  if (!decision) {
    return "Cần kiểm duyệt thủ công";
  }
  return MODERATION_DECISION_LABELS[decision] ?? "Cần kiểm duyệt thủ công";
}

const PROOF_TIER_BADGES: Record<
  ReviewProofTier,
  { label: string; variant: "success" | "sky" | "outline" }
> = {
  verified_employee: { label: "Nhân viên / Cựu NV xác thực", variant: "success" },
  verified_interviewee: { label: "Ứng viên phỏng vấn xác thực", variant: "sky" },
  community_declared: { label: "Đóng góp cộng đồng", variant: "outline" },
};

const TRACK_LABELS: Record<ReviewTrack, string> = {
  workplace: "Môi trường làm việc",
  interview: "Trải nghiệm phỏng vấn",
};

const STATUS_BADGES: Record<
  ReviewStatus,
  { label: string; variant: "warning" | "success" | "danger" | "outline" | "secondary" }
> = {
  pending_moderation: { label: "Chờ kiểm duyệt", variant: "warning" },
  published: { label: "Đã xuất bản", variant: "success" },
  hidden: { label: "Đang tạm ẩn", variant: "outline" },
  rejected: { label: "Bị từ chối", variant: "danger" },
  withdrawn: { label: "Tác giả đã rút (24h)", variant: "secondary" },
  retracted_by_author: { label: "Tác giả tự gỡ", variant: "secondary" },
};

const DECISION_LABELS: Record<
  AdminReviewDecision,
  { title: string; confirmLabel: string; successMessage: string; placeholder: string }
> = {
  approve: {
    title: "Phê duyệt đánh giá công ty",
    confirmLabel: "Xác nhận phê duyệt",
    successMessage: "Đã phê duyệt đánh giá và đưa vào hàng đợi xuất bản theo lô.",
    placeholder: "Ví dụ: Nội dung khách quan, không vi phạm tiêu chuẩn cộng đồng.",
  },
  reject: {
    title: "Từ chối đánh giá công ty",
    confirmLabel: "Xác nhận từ chối",
    successMessage: "Đã từ chối đánh giá và xóa token escrow kiểm duyệt.",
    placeholder: "Ví dụ: Nghi vấn spam có tổ chức / nội dung sai sự thật hoặc chứa PII.",
  },
  hide: {
    title: "Tạm ẩn đánh giá đang hiển thị",
    confirmLabel: "Xác nhận tạm ẩn",
    successMessage: "Đã tạm ẩn đánh giá khỏi trang công khai.",
    placeholder: "Ví dụ: Tạm ẩn để xác minh khiếu nại báo cáo vi phạm.",
  },
  restore: {
    title: "Khôi phục đánh giá đã tạm ẩn",
    confirmLabel: "Xác nhận khôi phục",
    successMessage: "Đã khôi phục đánh giá về trạng thái xuất bản.",
    placeholder: "Ví dụ: Đã xác minh nội dung hợp lệ sau khi rà soát báo cáo.",
  },
};

function parseModerationSummary(
  summaryJson: Record<string, unknown> | null
): ParsedModerationSummary | null {
  if (!summaryJson) {
    return null;
  }

  const decision = typeof summaryJson.decision === "string" ? summaryJson.decision : null;
  const category = typeof summaryJson.category === "string" ? summaryJson.category : null;
  const provider = typeof summaryJson.provider === "string" ? summaryJson.provider : null;
  const modelName = typeof summaryJson.modelName === "string" ? summaryJson.modelName : null;
  const reasons = Array.isArray(summaryJson.reasons)
    ? summaryJson.reasons.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];

  if (!decision && !category && reasons.length === 0) {
    return null;
  }

  return { decision, category, provider, modelName, reasons };
}

function buildReviewsHref(params: {
  status: AdminReviewStatusFilter;
  flag: string | null;
  page?: number;
}): string {
  const query = new URLSearchParams();
  query.set("status", params.status);
  if (params.flag) {
    query.set("flag", params.flag);
  }
  if (params.page && params.page > 1) {
    query.set("page", String(params.page));
  }
  return `/admin/reviews?${query.toString()}`;
}

export function ReviewModerationList({
  items,
  activeStatus,
  activeFlag,
  targetId = null,
  pendingCount,
  total,
  page,
  pageSize,
}: ReviewModerationListProps) {
  const router = useRouter();
  const [busyReviewId, setBusyReviewId] = React.useState<string | null>(null);
  const [rescanningReviewId, setRescanningReviewId] = React.useState<string | null>(null);
  const [rescanOverrides, setRescanOverrides] = React.useState<
    Record<string, { riskFlags: string[]; moderationSummaryJson: Record<string, unknown> }>
  >({});
  const [draft, setDraft] = React.useState<ActionDraft | null>(null);
  const [feedbackByReview, setFeedbackByReview] = React.useState<Record<string, RowFeedback>>({});

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function handleRescanAi(reviewId: string) {
    setRescanningReviewId(reviewId);
    try {
      const result = await rescanReviewAiAction({ reviewId });
      if (!result.ok) {
        setFeedbackByReview((prev) => ({
          ...prev,
          [reviewId]: { type: "error", message: result.error },
        }));
        return;
      }

      setRescanOverrides((prev) => ({
        ...prev,
        [reviewId]: {
          riskFlags: result.riskFlags,
          moderationSummaryJson: result.moderationSummaryJson,
        },
      }));
      setFeedbackByReview((prev) => ({
        ...prev,
        [reviewId]: {
          type: "success",
          message:
            "Đã cập nhật phân tích AI văn bản. Toàn bộ cờ IP/burst/trigram và trạng thái xuất bản vẫn được giữ nguyên.",
        },
      }));
      router.refresh();
    } finally {
      setRescanningReviewId(null);
    }
  }

  function openActionForm(reviewId: string, decision: AdminReviewDecision) {
    setDraft({
      reviewId,
      decision,
      reason: "",
      issueStrike: false,
      error: null,
    });
  }

  async function handleConfirmAction() {
    if (!draft) {
      return;
    }

    const trimmedReason = draft.reason.trim();
    if (trimmedReason.length < 3) {
      setDraft({
        ...draft,
        error: "Vui lòng nhập lý do kiểm duyệt tối thiểu 3 ký tự.",
      });
      return;
    }

    setBusyReviewId(draft.reviewId);
    try {
      const result = await moderateReviewAction({
        reviewId: draft.reviewId,
        decision: draft.decision,
        reason: trimmedReason,
        issueStrike: draft.decision === "reject" ? draft.issueStrike : false,
      });

      if (!result.ok) {
        setFeedbackByReview((prev) => ({
          ...prev,
          [draft.reviewId]: { type: "error", message: result.error },
        }));
        return;
      }

      const meta = DECISION_LABELS[draft.decision];
      const strikeNote = result.strikeApplied
        ? " Đã ghi nhận +1 strike cho token chống lạm dụng."
        : "";
      setDraft(null);
      setFeedbackByReview((prev) => ({
        ...prev,
        [draft.reviewId]: { type: "success", message: `${meta.successMessage}${strikeNote}` },
      }));
      router.refresh();
    } finally {
      setBusyReviewId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] px-4 py-3 text-sm text-[var(--accent-sky-text)]"
      >
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-sky)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p>
          Hàng đợi kiểm duyệt ẩn danh tuyệt đối (Blind Vault): quản trị viên không thể xem danh
          tính tác giả. Khi phê duyệt, bài sẽ được đưa vào lô xuất bản 02:00 UTC (tối thiểu sau 2
          ngày) và tự động xóa token escrow.
        </p>
      </div>

      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-3">
        <nav
          aria-label="Lọc trạng thái đánh giá công ty"
          className="flex flex-wrap items-center gap-2"
        >
          {REVIEW_STATUS_TABS.map((tab) => {
            const isActive = activeStatus === tab.value;
            return (
              <Link
                key={tab.value}
                href={buildReviewsHref({ status: tab.value, flag: activeFlag })}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                  isActive
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{tab.label}</span>
                {tab.value === "pending_moderation" ? (
                  <span className="rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-coral-text)] tabular-nums">
                    {pendingCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-1.5" aria-label="Lọc theo cờ rủi ro">
          <span className="mr-1 text-xs font-medium text-[var(--text-muted)]">Cờ rủi ro:</span>
          {RISK_FLAG_FILTERS.map((flagFilter) => {
            const isSelected =
              flagFilter.value === "all" ? !activeFlag : activeFlag === flagFilter.value;
            return (
              <Link
                key={flagFilter.value}
                href={buildReviewsHref({
                  status: activeStatus,
                  flag: flagFilter.value === "all" ? null : flagFilter.value,
                })}
                className={cn(
                  "inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors duration-150",
                  isSelected
                    ? "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                )}
              >
                {flagFilter.label}
              </Link>
            );
          })}
        </div>
      </div>

      {targetId ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70 px-4 py-2.5 text-sm text-[var(--accent-coral-text)]"
        >
          <span className="font-medium">
            {t("adminOps.filteredByTargetIdNotice", { id: targetId.slice(0, 8) })}
          </span>
          <Link
            href={buildReviewsHref({ status: activeStatus, flag: activeFlag })}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("adminOps.clearTargetFilterAction")}
          </Link>
        </div>
      ) : null}

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <MessageSquareText
              className="h-8 w-8 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Không có đánh giá nào phù hợp với bộ lọc hiện tại.
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Thử chuyển sang tab trạng thái khác hoặc bỏ bộ lọc cờ rủi ro.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => {
            const statusInfo = STATUS_BADGES[item.status];
            const tierInfo = PROOF_TIER_BADGES[item.proofTier];
            const rescanOverride = rescanOverrides[item.id];
            const effectiveRiskFlags = rescanOverride?.riskFlags ?? item.riskFlags;
            const modSummary = parseModerationSummary(
              rescanOverride?.moderationSummaryJson ?? item.moderationSummaryJson
            );
            const activeDraft = draft?.reviewId === item.id ? draft : null;
            const isRescanning = rescanningReviewId === item.id;
            const isBusy = busyReviewId === item.id || isRescanning;
            const feedback = feedbackByReview[item.id];
            const canRescanAi =
              item.status === "pending_moderation" ||
              item.status === "published" ||
              item.status === "hidden";
            const hasAiUnavailableQuarantine = effectiveRiskFlags.includes(
              "ai_unavailable_quarantine"
            );

            const isTargeted = Boolean(targetId && item.id === targetId);

            return (
              <Card
                key={item.id}
                className={cn(
                  "transition-colors duration-150 hover:border-[var(--border-strong)]",
                  isTargeted ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/25" : undefined
                )}
              >
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-[var(--text-primary)]">
                          {item.titlePlain}
                        </h2>
                        <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                        <Badge variant={tierInfo.variant}>{tierInfo.label}</Badge>
                        <Badge variant="outline">{TRACK_LABELS[item.reviewTrack]}</Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                        <Link
                          href={`/companies/${item.organizationSlug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline"
                        >
                          <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          <span>{item.organizationName}</span>
                        </Link>
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] tabular-nums">
                          <Star
                            className="h-3.5 w-3.5 fill-[#f59e0b] text-[#f59e0b]"
                            aria-hidden="true"
                          />
                          <span>{item.overallRating}/5</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          {item.isRecommended ? (
                            <>
                              <ThumbsUp className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                              <span className="text-[var(--status-success-text)]">
                                Khuyên làm việc
                              </span>
                            </>
                          ) : (
                            <>
                              <ThumbsDown className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                              <span className="text-[var(--status-danger)]">Không khuyến nghị</span>
                            </>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <CalendarClock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          <span>Ngày gửi: {formatVnDate(item.createdAt)}</span>
                        </span>
                        {item.visibleAt ? (
                          <span className="tabular-nums text-[var(--text-muted)]">
                            Lịch hiển thị: {formatVnDateTime(item.visibleAt)}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {item.openReportsCount > 0 ? (
                        <Link
                          href={`/admin/reports?status=open&type=review_violation&targetId=${item.id}`}
                        >
                          <Badge variant="danger" className="gap-1 tabular-nums">
                            <Flag className="h-3 w-3" aria-hidden="true" />
                            <span>{item.openReportsCount} báo cáo mở</span>
                          </Badge>
                        </Link>
                      ) : null}
                      {item.hasAbuseEscrowToken ? (
                        <Badge variant="outline" className="gap-1 text-xs">
                          <ShieldAlert className="h-3 w-3 text-[var(--accent-coral)]" />
                          <span>Có Escrow Strike</span>
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  {effectiveRiskFlags.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-coral-text)]">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cờ rủi ro:</span>
                      </span>
                      {effectiveRiskFlags.map((flag) => (
                        <Badge key={flag} variant="warning" className="text-xs">
                          {formatRiskFlagLabel(flag)}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5">
                      <p className="mb-1 text-xs font-semibold text-[var(--status-success-text)]">
                        Ưu điểm
                      </p>
                      <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)]">
                        {item.prosPlain}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5">
                      <p className="mb-1 text-xs font-semibold text-[var(--accent-coral-text)]">
                        Điểm cần cải thiện
                      </p>
                      <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)]">
                        {item.consPlain}
                      </p>
                    </div>
                  </div>

                  {item.workplaceRatings ? (
                    <div className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Lương &amp; phúc lợi: <strong>{item.workplaceRatings.salary}/5</strong>
                      </span>
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Đào tạo &amp; học hỏi: <strong>{item.workplaceRatings.training}/5</strong>
                      </span>
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Quản lý: <strong>{item.workplaceRatings.management}/5</strong>
                      </span>
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Văn hóa: <strong>{item.workplaceRatings.culture}/5</strong>
                      </span>
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Không gian làm việc:{" "}
                        <strong>{item.workplaceRatings.workspace}/5</strong>
                      </span>
                    </div>
                  ) : null}

                  {item.interviewRatings ? (
                    <div className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Độ chính xác JD: <strong>{item.interviewRatings.jdAccuracy}/5</strong>
                      </span>
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Thái độ phỏng vấn:{" "}
                        <strong>{item.interviewRatings.interviewerRespect}/5</strong>
                      </span>
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                        Minh bạch quy trình:{" "}
                        <strong>{item.interviewRatings.processTransparency}/5</strong>
                      </span>
                    </div>
                  ) : null}

                  {modSummary ? (
                    <div className="rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 p-3.5 text-xs">
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 font-semibold text-[var(--accent-sky-text)]">
                        <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Phân tích tiền kiểm duyệt tự động</span>
                        {modSummary.category ? (
                          <Badge variant="sky" className="text-[11px]">
                            {formatModerationCategoryLabel(modSummary.category)}
                          </Badge>
                        ) : null}
                        {modSummary.modelName ? (
                          <span className="font-mono text-[11px] font-normal text-[var(--text-muted)]">
                            {modSummary.modelName}
                          </span>
                        ) : null}
                      </div>
                      {modSummary.reasons.length > 0 ? (
                        <ul className="list-disc space-y-1 pl-5 text-[var(--text-secondary)]">
                          {modSummary.reasons.map((reasonText, index) => (
                            <li key={index}>{reasonText}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[var(--text-secondary)]">
                          Kết luận tự động: {formatModerationDecisionLabel(modSummary.decision)}
                        </p>
                      )}
                    </div>
                  ) : null}

                  {item.employerReplyPlain ? (
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs">
                      <p className="mb-1 font-semibold text-[var(--text-primary)]">
                        Phản hồi chính thức từ doanh nghiệp
                        {item.employerRepliedAt
                          ? ` · ${formatVnDateTime(item.employerRepliedAt)}`
                          : ""}
                      </p>
                      <p className="whitespace-pre-line text-[var(--text-secondary)]">
                        {item.employerReplyPlain}
                      </p>
                    </div>
                  ) : null}

                  {item.moderationNotePlain ? (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs text-[var(--text-secondary)]">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                      <div>
                        <span className="font-medium text-[var(--text-primary)]">
                          Ghi chú kiểm duyệt gần nhất
                          {item.moderatedByName ? ` (${item.moderatedByName})` : ""}
                          {item.moderatedAt ? ` · ${formatVnDateTime(item.moderatedAt)}` : ""}:
                        </span>{" "}
                        {item.moderationNotePlain}
                      </div>
                    </div>
                  ) : null}

                  {feedback ? (
                    <div
                      role="status"
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium",
                        feedback.type === "success"
                          ? "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                          : "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                      )}
                    >
                      {feedback.type === "success" ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{feedback.message}</span>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      ID: #{item.id.slice(0, 8)} · Hữu ích: {item.helpfulCount}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {canRescanAi ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={hasAiUnavailableQuarantine ? "default" : "outline"}
                          disabled={isBusy}
                          onClick={() => void handleRescanAi(item.id)}
                          title="Quét lại AI văn bản (bảo toàn cờ IP/burst/trigram và trạng thái xuất bản)"
                          className={
                            hasAiUnavailableQuarantine
                              ? "bg-[#0284C7] text-white hover:bg-[#0369a1]"
                              : "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
                          }
                        >
                          {isRescanning ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw
                              className="h-3.5 w-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {isRescanning
                              ? t("adminAi.rescanReviewAiRunning")
                              : t("adminAi.rescanReviewAiAction")}
                          </span>
                        </Button>
                      ) : null}

                      {item.status === "pending_moderation" ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            disabled={isBusy}
                            onClick={() => openActionForm(item.id, "approve")}
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>Phê duyệt</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={isBusy}
                            onClick={() => openActionForm(item.id, "reject")}
                          >
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Từ chối</span>
                          </Button>
                        </>
                      ) : null}

                      {item.status === "published" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => openActionForm(item.id, "hide")}
                        >
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                          <span>Tạm ẩn</span>
                        </Button>
                      ) : null}

                      {item.status === "hidden" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          disabled={isBusy}
                          onClick={() => openActionForm(item.id, "restore")}
                        >
                          <RotateCcw className="h-4 w-4" aria-hidden="true" />
                          <span>Khôi phục</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {canRescanAi ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Lưu ý quét lại AI: chỉ phân tích lại văn bản bài đánh giá đơn lẻ — bảo toàn
                      100% cờ IP/burst/trigram và không tự thay đổi trạng thái xuất bản.
                    </p>
                  ) : null}

                  {activeDraft ? (
                    <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)]/70 p-4">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {DECISION_LABELS[activeDraft.decision].title}
                      </p>

                      <AdminReasonAssistBar
                        targetType="review"
                        targetId={item.id}
                        decision={activeDraft.decision}
                        disabled={isBusy}
                        onInsertReason={(text) =>
                          setDraft((current) =>
                            current && current.reviewId === item.id
                              ? {
                                  ...current,
                                  reason: text,
                                  error: null,
                                }
                              : current
                          )
                        }
                      />

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`review-reason-${item.id}`}>
                          Lý do kiểm duyệt (bắt buộc)
                        </Label>
                        <Input
                          id={`review-reason-${item.id}`}
                          value={activeDraft.reason}
                          onChange={(event) =>
                            setDraft({
                              ...activeDraft,
                              reason: event.target.value,
                              error: null,
                            })
                          }
                          placeholder={DECISION_LABELS[activeDraft.decision].placeholder}
                          aria-invalid={activeDraft.error ? true : undefined}
                          disabled={isBusy}
                        />
                        {activeDraft.error ? (
                          <p className="text-xs font-medium text-[var(--status-danger)]">
                            {activeDraft.error}
                          </p>
                        ) : null}
                      </div>

                      {activeDraft.decision === "reject" && item.hasAbuseEscrowToken ? (
                        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#fed7aa] bg-[var(--accent-coral-soft)]/60 p-3 text-xs text-[var(--text-primary)]">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-coral)]"
                            checked={activeDraft.issueStrike}
                            onChange={(event) =>
                              setDraft({
                                ...activeDraft,
                                issueStrike: event.target.checked,
                              })
                            }
                            disabled={isBusy}
                          />
                          <span>
                            <strong className="block text-[var(--accent-coral-text)]">
                              Ghi nhận vi phạm (+1 strike chống lạm dụng)
                            </strong>
                            Đạt {REVIEW_STRIKE_LOCK_THRESHOLD} strike sẽ tự động khóa quyền gửi
                            đánh giá trong {REVIEW_STRIKE_COOLDOWN_DAYS} ngày. Token escrow luôn bị
                            xóa trắng sau khi xử lý.
                          </span>
                        </label>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => setDraft(null)}
                        >
                          Hủy
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={activeDraft.decision === "reject" ? "destructive" : "default"}
                          disabled={isBusy}
                          onClick={() => void handleConfirmAction()}
                        >
                          {isBusy
                            ? "Đang xử lý..."
                            : DECISION_LABELS[activeDraft.decision].confirmLabel}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-4 text-sm text-[var(--text-secondary)]">
          <span className="tabular-nums">
            Trang {page} / {totalPages} · Tổng {total} đánh giá
          </span>
          <div className="flex items-center gap-2">
            {page > 1 ? (
              <Link
                href={buildReviewsHref({
                  status: activeStatus,
                  flag: activeFlag,
                  page: page - 1,
                })}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Trước</span>
              </Link>
            ) : null}
            {page < totalPages ? (
              <Link
                href={buildReviewsHref({
                  status: activeStatus,
                  flag: activeFlag,
                  page: page + 1,
                })}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <span>Sau</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

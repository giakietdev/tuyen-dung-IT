"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Briefcase,
  Building2,
  Calculator,
  Loader2,
  Lock,
  MapPin,
  RotateCcw,
  Send,
  ShieldAlert,
  Star,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { CopilotCompassMark, VerifiedSealIcon } from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  CopilotCompanyTrustCard,
  CopilotJobCard,
  CopilotPageContext,
  CopilotQuickAction,
  CopilotResponse,
  CopilotSalarySummary,
} from "@/features/ai/copilot";
import { COPILOT_MAX_MESSAGE_CHARS } from "@/lib/constants";
import type { MessageKey, Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface CopilotDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface CopilotChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  response?: CopilotResponse;
}

interface CopilotApiEnvelope {
  ok: boolean;
  data?: CopilotResponse;
  error?: string;
}

const SAMPLE_PROMPT_KEYS: readonly MessageKey[] = [
  "copilot.samplePrompts.jobs",
  "copilot.samplePrompts.salary",
  "copilot.samplePrompts.company",
  "copilot.samplePrompts.cv",
] as const;

const SAMPLE_JOB_PROMPT_KEYS: readonly MessageKey[] = [
  "copilot.sampleJobPrompts.requirements",
  "copilot.sampleJobPrompts.salary",
  "copilot.sampleJobPrompts.interview",
] as const;

const RESERVED_JOB_PATH_SEGMENTS = new Set(["remote", "skill", "city", "new", "search"]);

/**
 * Extracts strictly public page context (`/jobs/[slug]` or `/companies/[slug]`) from pathname.
 * Never emits query strings or private workspace/candidate/admin routes.
 */
export function deriveCopilotPageContext(
  pathname: string | null | undefined
): CopilotPageContext | undefined {
  if (!pathname) {
    return undefined;
  }

  const normalizedPath = pathname.split("?")[0]?.split("#")[0]?.replace(/\/+$/, "") ?? "";
  if (!normalizedPath) {
    return undefined;
  }

  const jobMatch = /^\/jobs\/([^/]+)$/.exec(normalizedPath);
  if (jobMatch?.[1]) {
    const slug = jobMatch[1].trim();
    if (slug.length > 0 && slug.length <= 180 && !RESERVED_JOB_PATH_SEGMENTS.has(slug.toLowerCase())) {
      return {
        pathname: normalizedPath.slice(0, 240),
        jobSlug: slug,
      };
    }
  }

  const companyMatch = /^\/companies\/([^/]+)$/.exec(normalizedPath);
  if (companyMatch?.[1]) {
    const slug = companyMatch[1].trim();
    if (slug.length > 0 && slug.length <= 180) {
      return {
        pathname: normalizedPath.slice(0, 240),
        companySlug: slug,
      };
    }
  }

  return undefined;
}

function formatVnd(amount: number, intlLocale: "vi-VN" | "en-US"): string {
  return `${new Intl.NumberFormat(intlLocale).format(Math.round(amount))}\u00A0₫`;
}

const SALARY_BULLET_LINE_RE =
  /^\s*(?:[-•*]|\d+\.)\s*(?:Lương\s+Gross|Lương\s+Net|Thực\s+nhận|BHXH|BHYT|BHTN|Bảo\s+hiểm|Thuế\s+TNCN|Tổng\s+chi\s+phí|Gross\s+Salary|Reference\s+Gross|Net\s+Salary|Take-home|Employee\s+Insurance|Personal\s+Income\s+Tax|PIT\b|Total\s+Employer\s+Cost)/i;

/**
 * Strips duplicated Gross/Net/BHXH/PIT bullet lines from the assistant text bubble
 * when the structured `<CopilotSalarySummaryCard />` is rendered right below it.
 */
export function stripRedundantSalaryBullets(
  content: string,
  hasSalaryCard: boolean,
): string {
  if (!hasSalaryCard) {
    return content;
  }
  const lines = content.split(/\r?\n/);
  const kept = lines.filter((line) => !SALARY_BULLET_LINE_RE.test(line));
  const cleaned = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length > 0 ? cleaned : (lines[0]?.trim() ?? content);
}

const SAFE_INTERNAL_COPILOT_HREF_RE =
  /^\/(?:jobs|companies|salary|search)(?:(?:\/[a-zA-Z0-9._~/?=&%+-]*)|(?:\?[a-zA-Z0-9._~=&%+-]+))?$/;

const INLINE_MARKDOWN_TOKEN_RE =
  /(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)\n]+\)|`[^`\n]+`|\*[^*\s\n](?:[^*\n]*[^*\s\n])?\*)/g;
const MARKDOWN_LINK_TOKEN_RE = /(\[[^\]\n]+\]\([^\s)\n]+\))/g;
const MARKDOWN_LINK_PARTS_RE = /^\[([^\]\n]+)\]\(([^\s)\n]+)\)$/;

function isSafeInternalCopilotHref(rawHref: string): boolean {
  const href = rawHref.trim();
  if (!href) {
    return false;
  }
  if (
    href.includes("..") ||
    href.includes("//") ||
    href.includes("\\") ||
    /(?:^|[/?=&])(?:https?|javascript|data):/i.test(href)
  ) {
    return false;
  }
  return SAFE_INTERNAL_COPILOT_HREF_RE.test(href);
}

function renderBoldOnly(text: string, keyPrefix: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((segment, index) => {
    if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${index}`} className="font-semibold text-[var(--text-primary)]">
          {segment.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${index}`}>{segment}</React.Fragment>;
  });
}

function renderLinksOnly(
  text: string,
  keyPrefix: string,
  onNavigate?: () => void
): React.ReactNode {
  const parts = text.split(MARKDOWN_LINK_TOKEN_RE);
  return parts.map((segment, index) => {
    const match = MARKDOWN_LINK_PARTS_RE.exec(segment);
    if (match?.[1] && match[2]) {
      const label = match[1];
      const href = match[2].trim();
      if (isSafeInternalCopilotHref(href)) {
        return (
          <Link
            key={`${keyPrefix}-l-${index}`}
            href={href}
            onClick={onNavigate}
            className="font-medium text-[var(--accent-sky-text)] underline decoration-[#7dd3fc] underline-offset-2 transition-colors hover:text-[var(--accent-sky)]"
          >
            {label}
          </Link>
        );
      }
    }
    return <React.Fragment key={`${keyPrefix}-p-${index}`}>{segment}</React.Fragment>;
  });
}

/**
 * Pure React inline renderer for Copilot assistant replies (NO `dangerouslySetInnerHTML`).
 * Supports `**bold**`, `*italic*`, `` `inline code` `` (auto-linking allowlisted internal routes),
 * allowlisted internal relative links (`/jobs/*`, `/companies/*`, `/salary`, `/search`),
 * and nested bold+link combinations (`**[Label](/jobs/slug)**` or `[**Label**](/jobs/slug)`).
 * Unsafe or external links are rendered safely as plain text.
 */
export function renderInlineFormattedText(
  text: string,
  onNavigate?: () => void
): React.ReactNode {
  const parts = text.split(INLINE_MARKDOWN_TOKEN_RE);
  return parts.map((segment, index) => {
    if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
      return (
        <strong key={index} className="font-semibold text-[var(--text-primary)]">
          {renderLinksOnly(segment.slice(2, -2), `bold-${index}`, onNavigate)}
        </strong>
      );
    }

    const linkMatch = MARKDOWN_LINK_PARTS_RE.exec(segment);
    if (linkMatch?.[1] && linkMatch[2]) {
      const label = linkMatch[1];
      const href = linkMatch[2].trim();
      if (isSafeInternalCopilotHref(href)) {
        return (
          <Link
            key={index}
            href={href}
            onClick={onNavigate}
            className="font-medium text-[var(--accent-sky-text)] underline decoration-[#7dd3fc] underline-offset-2 transition-colors hover:text-[var(--accent-sky)]"
          >
            {renderBoldOnly(label, `link-${index}`)}
          </Link>
        );
      }
    }

    if (segment.startsWith("`") && segment.endsWith("`") && segment.length > 2) {
      const codeContent = segment.slice(1, -1).trim();
      if (isSafeInternalCopilotHref(codeContent)) {
        return (
          <Link
            key={index}
            href={codeContent}
            onClick={onNavigate}
            className="font-mono text-[12px] font-medium text-[var(--accent-sky-text)] underline decoration-[#7dd3fc] underline-offset-2 transition-colors hover:text-[var(--accent-sky)]"
          >
            {codeContent}
          </Link>
        );
      }
      return (
        <code
          key={index}
          className="rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[12px] text-[var(--text-primary)]"
        >
          {segment.slice(1, -1)}
        </code>
      );
    }

    if (
      segment.startsWith("*") &&
      segment.endsWith("*") &&
      !segment.startsWith("**") &&
      segment.length > 2
    ) {
      return (
        <em key={index} className="italic text-[var(--text-primary)]">
          {segment.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={index}>{segment}</React.Fragment>;
  });
}

function CopilotJobCardItem({
  job,
  onNavigate,
  t,
}: {
  job: CopilotJobCard;
  onNavigate: () => void;
  t: Translator;
}) {
  return (
    <Link
      href={job.href}
      onClick={onNavigate}
      className="group block rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-crisp)] transition-[border-color,background-color] duration-150 hover:border-[#7dd3fc] hover:bg-[var(--bg-canvas)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-sky-text)]">
            {job.title}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-secondary)]">
            <span className="truncate font-medium">{job.companyName}</span>
            {job.hasVerifiedDomain ? (
              <Badge variant="sky" className="px-1.5 py-0 text-[10px]">
                <VerifiedSealIcon className="h-3 w-3" />
                Verified
              </Badge>
            ) : null}
          </div>
        </div>
        <ArrowUpRight
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)] transition-colors duration-150 group-hover:text-[var(--accent-sky)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold tabular-nums text-[var(--accent-primary)]">
          {job.salaryDisplay}
          {job.salaryTypeLabel ? (
            <span className="ml-1 font-normal text-[var(--text-muted)]">
              ({job.salaryTypeLabel})
            </span>
          ) : null}
        </span>

        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
          <MapPin className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
          {job.cityLabel} · {t(`jobs.workingForms.${job.workingForm}` as MessageKey)}
        </span>
      </div>

      {job.skills.length > 0 || job.responseRate90d !== null ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {job.skills.slice(0, 4).map((skill) => (
            <Badge key={skill} variant="secondary" className="px-2 py-0 text-[11px]">
              {skill}
            </Badge>
          ))}
          {job.responseRate90d !== null ? (
            <span className="ml-auto text-[11px] tabular-nums text-[var(--accent-coral-text)]">
              SLA {job.responseRate90d}%
            </span>
          ) : null}
        </div>
      ) : null}
    </Link>
  );
}

function CopilotSalarySummaryCard({
  summary,
  onNavigate,
  intlLocale,
  t,
}: {
  summary: CopilotSalarySummary;
  onNavigate: () => void;
  intlLocale: "vi-VN" | "en-US";
  t: Translator;
}) {
  const modeLabel =
    summary.mode === "net_to_gross"
      ? t("copilotUi.modeNetToGross")
      : t("copilotUi.modeGrossToNet");
  const policyLabel =
    summary.policyCode === "vn_2026_h2_decree_161"
      ? t("copilotUi.policyH2")
      : t("copilotUi.policyH1");

  return (
    <div
      data-testid="copilot-salary-summary"
      className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Calculator
            className="h-3.5 w-3.5 text-[var(--accent-primary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{modeLabel}</span>
        </div>
        <Badge variant="outline" className="text-[10px] tabular-nums">
          {t("copilotUi.regionDependents", {
            region: summary.region,
            dependents: summary.dependents,
          })}
        </Badge>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5">
          <p className="text-[11px] text-[var(--text-muted)]">{t("copilotUi.grossLabel")}</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {formatVnd(summary.grossVnd, intlLocale)}
          </p>
        </div>
        <div className="rounded-lg border border-[var(--status-success)]/25 bg-[var(--status-success-soft)] p-2.5">
          <p className="text-[11px] text-[var(--status-success-text)]">{t("copilotUi.netLabel")}</p>
          <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--status-success-text)]">
            {formatVnd(summary.netVnd, intlLocale)}
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] tabular-nums">
        <span className="text-[var(--accent-sky-text)]">
          {t("copilotUi.insuranceShort")}: {formatVnd(summary.totalInsuranceVnd, intlLocale)}
        </span>
        <span className="text-[var(--accent-coral-text)]">
          {t("copilotUi.pitShort")}: {formatVnd(summary.pitVnd, intlLocale)}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
        <span className="text-[11px] text-[var(--text-muted)]">{policyLabel}</span>
        <Link
          href="/salary"
          onClick={onNavigate}
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
        >
          <span>{t("copilotUi.openFullCalc")}</span>
          <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function CopilotCompanyTrustCardItem({
  company,
  onNavigate,
  t,
}: {
  company: CopilotCompanyTrustCard;
  onNavigate: () => void;
  t: Translator;
}) {
  const reviewSummary = company.reviewSummary;
  const showReviewScore =
    reviewSummary !== undefined &&
    reviewSummary.bayesianScore !== null &&
    (reviewSummary.displayState === "official" ||
      reviewSummary.displayState === "community_reference");

  return (
    <Link
      href={company.href}
      onClick={onNavigate}
      className="group block rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-crisp)] transition-[border-color,background-color] duration-150 hover:border-[#7dd3fc] hover:bg-[var(--bg-canvas)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Building2
              className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="truncate text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-sky-text)]">
              {company.name}
            </span>
            {company.hasVerifiedDomain ? (
              <Badge variant="sky" className="px-1.5 py-0 text-[10px]">
                <VerifiedSealIcon className="h-3 w-3" />
                Verified
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {company.cityLabel} ·{" "}
            <span className="tabular-nums text-[var(--accent-primary)]">
              {t("copilotUi.openJobsCount", { count: company.activeJobsCount })}
            </span>
          </p>
        </div>
        <ArrowUpRight
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent-sky)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </div>

      <div className="mt-2 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs">
        {company.sampleQualified && company.responseRate90d !== null ? (
          <span className="tabular-nums text-[var(--accent-coral-text)]">
            {t("copilotUi.sla90d", { rate: company.responseRate90d })}
            {company.medianResponseHours90d !== null
              ? ` · ${t("copilotUi.slaMedianHours", { hours: company.medianResponseHours90d })}`
              : ""}
          </span>
        ) : (
          <span className="text-[var(--text-muted)]">{t("copilotUi.slaInsufficient")}</span>
        )}
      </div>

      {showReviewScore && reviewSummary && reviewSummary.bayesianScore !== null ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs">
          <div className="flex items-center gap-1.5">
            <Star
              className="h-3.5 w-3.5 shrink-0 fill-amber-500 text-amber-500"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="font-semibold tabular-nums text-[var(--text-primary)]">
              {reviewSummary.bayesianScore.toFixed(1)}/5
            </span>
            <Badge
              variant={reviewSummary.displayState === "official" ? "success" : "coral"}
              className="px-1.5 py-0 text-[10px]"
            >
              {reviewSummary.displayState === "official"
                ? t("copilotUi.reviewOfficial")
                : t("copilotUi.reviewReference")}
            </Badge>
          </div>
          <span className="tabular-nums text-[var(--text-muted)]">
            {t("copilotUi.reviewsCount", { count: reviewSummary.totalCount })}
            {reviewSummary.verifiedCount > 0
              ? ` · ${t("copilotUi.verifiedCount", { count: reviewSummary.verifiedCount })}`
              : ""}
          </span>
        </div>
      ) : null}
    </Link>
  );
}

export function CopilotDrawer({ open, onOpenChange }: CopilotDrawerProps) {
  const pathname = usePathname();
  const { locale, intlLocale, t } = useI18n();
  const defaultQuickActions = React.useMemo<readonly CopilotQuickAction[]>(
    () => [
      { label: t("copilot.quickActionJobs"), href: "/search" },
      { label: t("copilot.quickActionSalary"), href: "/salary" },
    ],
    [t]
  );
  const pageContext = React.useMemo(() => deriveCopilotPageContext(pathname), [pathname]);
  const [messages, setMessages] = React.useState<CopilotChatMessage[]>([]);
  const [inputValue, setInputValue] = React.useState("");
  const [interactionId, setInteractionId] = React.useState<string | null>(null);
  const [isSending, setIsSending] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const scrollAnchorRef = React.useRef<HTMLDivElement | null>(null);
  const messageIdCounterRef = React.useRef(1);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  React.useEffect(() => {
    const handleOpenEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt && typeof detail.prompt === "string") {
        setInputValue(detail.prompt);
      }
    };

    window.addEventListener("vnitjobs:open-copilot", handleOpenEvent);
    return () => window.removeEventListener("vnitjobs:open-copilot", handleOpenEvent);
  }, []);

  React.useEffect(() => {
    if (open) {
      document.getElementById("copilot-drawer-input")?.focus();
    }
  }, [open]);

  React.useEffect(() => {
    if (typeof scrollAnchorRef.current?.scrollIntoView === "function") {
      scrollAnchorRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isSending]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) {
      return;
    }

    setErrorMessage(null);
    const userMsgId = `user-${messageIdCounterRef.current++}`;
    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: trimmed },
    ]);
    setInputValue("");
    setIsSending(true);

    try {
      const response = await fetch("/api/ai/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          locale,
          ...(interactionId ? { previousInteractionId: interactionId } : {}),
          ...(pageContext ? { pageContext } : {}),
        }),
      });

      let payload: CopilotApiEnvelope | null = null;
      try {
        payload = (await response.json()) as CopilotApiEnvelope;
      } catch {
        payload = null;
      }

      if (!response.ok || !payload?.ok || !payload.data) {
        setErrorMessage(payload?.error ?? t("copilot.errorGeneric"));
        return;
      }

      const data = payload.data;
      if (data.interactionId) {
        setInteractionId(data.interactionId);
      }

      const assistantMsgId = `assistant-${messageIdCounterRef.current++}`;
      setMessages((prev) => [
        ...prev,
        {
          id: assistantMsgId,
          role: "assistant",
          content: data.reply,
          response: data,
        },
      ]);
    } catch {
      setErrorMessage(t("copilot.errorGeneric"));
    } finally {
      setIsSending(false);
    }
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(inputValue);
  };

  const handleClearChat = () => {
    setMessages([]);
    setInteractionId(null);
    setErrorMessage(null);
    setInputValue("");
    document.getElementById("copilot-drawer-input")?.focus();
  };

  const closeDrawer = () => onOpenChange(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-[460px]">
        <SheetHeader className="border-b border-[var(--border-default)] bg-gradient-to-b from-[var(--accent-sky-soft)]/45 to-[var(--bg-surface)] px-4 py-3 pr-12 sm:px-5 sm:py-4 sm:pr-14">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]">
                <CopilotCompassMark className="h-4 w-4" />
              </span>
              <SheetTitle className="font-display text-base leading-snug">
                {t("copilot.title")}
              </SheetTitle>
              {messages.length === 0 ? (
                <kbd className="hidden min-w-[28px] shrink-0 items-center justify-center rounded-[5px] border border-[var(--border-default)] border-b-2 border-b-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-px font-mono text-[10px] font-medium leading-4 text-[var(--text-muted)] sm:inline-flex">
                  {t("nav.aiShortcut")}
                </kbd>
              ) : null}
            </div>
            {messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearChat}
                disabled={isSending}
                aria-label={t("copilot.clearAction")}
                title={t("copilot.clearAction")}
                className="min-h-[36px] shrink-0 px-2 text-xs text-[var(--text-secondary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">{t("copilotUi.resetShort")}</span>
              </Button>
            ) : null}
          </div>
          <SheetDescription className="hidden sm:block">{t("copilot.scopeNotice")}</SheetDescription>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 sm:mt-1.5">
            <Badge variant="sky" className="text-[11px]">
              <VerifiedSealIcon className="h-3.5 w-3.5" />
              <span>{t("copilot.domainLockedBadge")}</span>
            </Badge>
            <Badge variant="outline" className="text-[11px]">
              <Lock className="h-3 w-3 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("copilot.piiProtectedBadge")}</span>
            </Badge>
            {pageContext?.jobSlug ? (
              <Badge
                variant="secondary"
                data-testid="copilot-context-badge"
                className="text-[11px] text-[var(--accent-primary)]"
              >
                <Briefcase className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("copilot.contextBadgeJob")}</span>
              </Badge>
            ) : pageContext?.companySlug ? (
              <Badge
                variant="secondary"
                data-testid="copilot-context-badge"
                className="text-[11px] text-[var(--accent-sky-text)]"
              >
                <Building2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("copilot.contextBadgeCompany")}</span>
              </Badge>
            ) : null}
          </div>
        </SheetHeader>

        <div
          aria-live="polite"
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4"
        >
          {messages.length === 0 ? (
            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("copilot.samplePromptsTitle")}
              </p>
              {(pageContext?.jobSlug ? SAMPLE_JOB_PROMPT_KEYS : SAMPLE_PROMPT_KEYS).map(
                (promptKey) => {
                  const promptText = t(promptKey);
                  return (
                    <button
                      key={promptKey}
                      type="button"
                      disabled={isSending}
                      onClick={() => void sendMessage(promptText)}
                      className="group flex min-h-[44px] w-full cursor-pointer items-start justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left text-sm leading-snug text-[var(--text-secondary)] shadow-[var(--shadow-crisp)] transition-colors duration-150 hover:border-[#7dd3fc] hover:bg-[var(--accent-sky-soft)]/35 hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>{promptText}</span>
                      <ArrowUpRight
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)] transition-colors duration-150 group-hover:text-[var(--accent-sky)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  );
                }
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-xl rounded-tr-sm bg-[var(--accent-sky)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--on-primary)]">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const res = msg.response;
                const isBlocked = Boolean(res?.blocked);
                const quickActions =
                  res?.quickActions && res.quickActions.length > 0
                    ? res.quickActions
                    : defaultQuickActions;

                return (
                  <div key={msg.id} className="flex flex-col gap-2.5">
                    {isBlocked ? (
                      <div
                        role="alert"
                        data-testid="copilot-domain-refusal"
                        className="rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3.5 text-sm text-[var(--status-warning-text)]"
                      >
                        <div className="flex items-start gap-2">
                          <ShieldAlert
                            className="mt-0.5 h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <div className="flex flex-col gap-1">
                            <p className="font-semibold">{t("copilot.blockedTitle")}</p>
                            <p className="whitespace-pre-wrap text-xs leading-relaxed">
                              {msg.content}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          {quickActions.map((action) => (
                            <Link
                              key={action.href}
                              href={action.href}
                              onClick={closeDrawer}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                            >
                              {action.href === "/salary" ? (
                                <Calculator className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              ) : (
                                <Briefcase className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              )}
                              <span>{action.label}</span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        <div className="rounded-xl rounded-tl-sm border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                          {renderInlineFormattedText(
                            stripRedundantSalaryBullets(msg.content, Boolean(res?.salarySummary)),
                            closeDrawer
                          )}
                        </div>

                        {res?.salarySummary ? (
                          <CopilotSalarySummaryCard
                            summary={res.salarySummary}
                            onNavigate={closeDrawer}
                            intlLocale={intlLocale}
                            t={t}
                          />
                        ) : null}

                        {res && res.jobs.length > 0 ? (
                          <div className="flex flex-col gap-2">
                            {res.jobs.map((job) => (
                              <CopilotJobCardItem
                                key={job.id}
                                job={job}
                                onNavigate={closeDrawer}
                                t={t}
                              />
                            ))}
                          </div>
                        ) : null}

                        {res && res.companies.length > 0 ? (
                          <div className="flex flex-col gap-2">
                            {res.companies.map((company) => (
                              <CopilotCompanyTrustCardItem
                                key={company.id}
                                company={company}
                                onNavigate={closeDrawer}
                                t={t}
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {isSending ? (
            <div
              role="status"
              className="inline-flex items-center gap-2 self-start rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 px-3.5 py-2 text-xs font-medium text-[var(--accent-sky-text)]"
            >
              <Loader2
                className="h-3.5 w-3.5 text-[var(--accent-sky)] motion-safe:animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("copilot.sending")}</span>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div ref={scrollAnchorRef} />
        </div>

        <form
          onSubmit={handleFormSubmit}
          className="border-t border-[var(--border-default)] bg-[var(--bg-canvas)] px-5 py-3.5"
        >
          <div className="flex items-center gap-2">
            <Input
              id="copilot-drawer-input"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              disabled={isSending}
              maxLength={COPILOT_MAX_MESSAGE_CHARS}
              aria-label={t("copilot.title")}
              placeholder={t("copilot.placeholder")}
              className="min-h-[44px] flex-1"
            />
            <Button
              type="submit"
              disabled={isSending || inputValue.trim().length === 0}
              aria-label={t("copilot.sendAction")}
              className={cn(
                "min-h-[44px] min-w-[44px] shrink-0 bg-[var(--accent-sky)] px-3 hover:bg-[var(--accent-sky-hover)]"
              )}
            >
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

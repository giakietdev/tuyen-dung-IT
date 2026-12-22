"use client";

import * as React from "react";
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  Globe,
  Loader2,
  Search,
  ShieldAlert,
  Undo2,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  blockCompanyAction,
  blockDomainAction,
  searchOrganizationsForBlockAction,
  unblockCompanyAction,
  unblockDomainAction,
} from "@/features/candidate/privacy/actions";
import type {
  BlockedCompanyItem,
  BlockedDomainItem,
  CandidatePrivacyBlocks,
} from "@/features/candidate/privacy/service";
import { FREE_WEBMAIL_DOMAINS } from "@/lib/constants";
import { cn } from "@/lib/utils";

export interface VerifiedCompanyOption {
  id: string;
  name: string;
  slug: string;
  verifiedEmailDomains: string[];
}

export interface PrivacyBlockManagerProps {
  initialBlocks: CandidatePrivacyBlocks;
  verifiedCompanies: VerifiedCompanyOption[];
}

type PrivacyFeedback =
  | { type: "success"; message: string }
  | { type: "error"; message: string }
  | null;

function extractDomainCandidate(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return "";
  }
  const withoutAt = trimmed.includes("@") ? (trimmed.split("@").pop() ?? "") : trimmed;
  return withoutAt
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    ?.trim() ?? "";
}

export function PrivacyBlockManager({
  initialBlocks,
  verifiedCompanies,
}: PrivacyBlockManagerProps) {
  const t = useT();
  const [blockedCompanies, setBlockedCompanies] = React.useState<BlockedCompanyItem[]>(
    initialBlocks.companies
  );
  const [blockedDomains, setBlockedDomains] = React.useState<BlockedDomainItem[]>(
    initialBlocks.domains
  );
  const [companyQuery, setCompanyQuery] = React.useState("");
  const [serverSearchState, setServerSearchState] = React.useState<{
    query: string;
    items: VerifiedCompanyOption[];
  } | null>(null);
  const [isSearchingCompanies, setIsSearchingCompanies] = React.useState(false);
  const [domainInput, setDomainInput] = React.useState("");
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<PrivacyFeedback>(null);

  const trimmedCompanyQuery = companyQuery.trim();
  const serverSearchResults =
    trimmedCompanyQuery.length > 0 && serverSearchState?.query === trimmedCompanyQuery
      ? serverSearchState.items
      : null;

  React.useEffect(() => {
    if (!trimmedCompanyQuery) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchOrganizationsForBlockAction(trimmedCompanyQuery);
        if (!cancelled && res.ok) {
          setServerSearchState({ query: trimmedCompanyQuery, items: res.items });
        }
      } finally {
        if (!cancelled) {
          setIsSearchingCompanies(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedCompanyQuery]);

  function handleCompanyQueryChange(nextValue: string) {
    setCompanyQuery(nextValue);
    if (!nextValue.trim()) {
      setServerSearchState(null);
      setIsSearchingCompanies(false);
    } else {
      setIsSearchingCompanies(true);
    }
  }

  const blockedCompanyIds = React.useMemo(
    () => new Set(blockedCompanies.map((item) => item.organizationId)),
    [blockedCompanies]
  );

  const filteredCompanies = React.useMemo(() => {
    const q = companyQuery.trim().toLowerCase();
    const source = serverSearchResults ?? verifiedCompanies;
    return source
      .filter((company) => {
        if (blockedCompanyIds.has(company.id)) {
          return false;
        }
        if (!q || serverSearchResults !== null) {
          return true;
        }
        return (
          company.name.toLowerCase().includes(q) ||
          company.slug.toLowerCase().includes(q) ||
          company.verifiedEmailDomains.some((d) => d.toLowerCase().includes(q))
        );
      })
      .slice(0, 12);
  }, [verifiedCompanies, serverSearchResults, blockedCompanyIds, companyQuery]);

  const normalizedDomainPreview = extractDomainCandidate(domainInput);
  const isFreeWebmailWarning =
    normalizedDomainPreview.length > 0 && FREE_WEBMAIL_DOMAINS.has(normalizedDomainPreview);

  async function handleBlockCompany(company: VerifiedCompanyOption) {
    setBusyKey(`company:${company.id}`);
    setFeedback(null);
    try {
      const res = await blockCompanyAction(company.id);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }

      setBlockedCompanies((prev) => {
        if (prev.some((item) => item.organizationId === company.id)) {
          return prev;
        }
        return [
          {
            organizationId: company.id,
            name: company.name,
            slug: company.slug,
            logoUrl: null,
            verifiedEmailDomains: company.verifiedEmailDomains,
            createdAt: new Date(),
          },
          ...prev,
        ];
      });

      const cancelNote =
        res.result.cancelledInvitesCount > 0
          ? t("candidateUi.privacy.cancelledInvitesSuffix", {
              count: res.result.cancelledInvitesCount,
            })
          : "";
      setFeedback({
        type: "success",
        message: t("candidateUi.privacy.blockedCompanySuccess", {
          name: res.result.organizationName,
          cancelNote,
        }),
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUnblockCompany(organizationId: string, name: string) {
    setBusyKey(`unblock-company:${organizationId}`);
    setFeedback(null);
    try {
      const res = await unblockCompanyAction(organizationId);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setBlockedCompanies((prev) =>
        prev.filter((item) => item.organizationId !== organizationId)
      );
      setFeedback({
        type: "success",
        message: t("candidateUi.privacy.unblockedCompanySuccess", { name }),
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleBlockDomain(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = domainInput.trim();
    if (!raw) {
      setFeedback({ type: "error", message: t("candidateUi.privacy.domainRequiredError") });
      return;
    }

    if (isFreeWebmailWarning) {
      setFeedback({
        type: "error",
        message: t("candidateUi.privacy.freeWebmailError"),
      });
      return;
    }

    setBusyKey("block-domain");
    setFeedback(null);
    try {
      const res = await blockDomainAction(raw);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }

      setBlockedDomains((prev) => {
        if (prev.some((item) => item.emailDomain === res.result.emailDomain)) {
          return prev;
        }
        return [
          { emailDomain: res.result.emailDomain, createdAt: new Date() },
          ...prev,
        ];
      });
      setDomainInput("");

      const cancelNote =
        res.result.cancelledInvitesCount > 0
          ? t("candidateUi.privacy.cancelledInvitesSuffix", {
              count: res.result.cancelledInvitesCount,
            })
          : "";
      setFeedback({
        type: "success",
        message: t("candidateUi.privacy.blockedDomainSuccess", {
          domain: res.result.emailDomain,
          cancelNote,
        }),
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUnblockDomain(emailDomain: string) {
    setBusyKey(`unblock-domain:${emailDomain}`);
    setFeedback(null);
    try {
      const res = await unblockDomainAction(emailDomain);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setBlockedDomains((prev) => prev.filter((item) => item.emailDomain !== emailDomain));
      setFeedback({
        type: "success",
        message: t("candidateUi.privacy.unblockedDomainSuccess", { domain: emailDomain }),
      });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Explicit Auto-Cancel & Talent Pool Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning-text)]">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <p className="leading-relaxed font-medium">{t("privacy.autoCancelNote")}</p>
      </div>

      {/* Feedback Banner */}
      <div aria-live="polite" className="min-h-0">
        {feedback ? (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium",
              feedback.type === "error"
                ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
                : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
            )}
          >
            {feedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}
      </div>

      {/* Add Blocks Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Block by Verified Company */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("privacy.blockCompanyTitle")}</span>
            </CardTitle>
            <CardDescription>{t("candidateUi.privacy.blockCompanyDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="relative">
              {isSearchingCompanies ? (
                <Loader2
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <label htmlFor="privacy-company-search" className="sr-only">
                {t("privacy.blockCompanyPlaceholder")}
              </label>
              <Input
                id="privacy-company-search"
                value={companyQuery}
                onChange={(e) => handleCompanyQueryChange(e.target.value)}
                placeholder={t("privacy.blockCompanyPlaceholder")}
                className="pl-9"
              />
            </div>

            {filteredCompanies.length === 0 ? (
              <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-4 text-center text-sm text-[var(--text-muted)]">
                {t("candidateUi.privacy.noMatchingCompanies")}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)]">
                {filteredCompanies.map((company) => {
                  const isBusy = busyKey === `company:${company.id}`;
                  return (
                    <li
                      key={company.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {company.name}
                        </div>
                        {company.verifiedEmailDomains.length > 0 ? (
                          <div className="truncate font-mono text-xs text-[var(--text-muted)]">
                            {company.verifiedEmailDomains.join(", ")}
                          </div>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => handleBlockCompany(company)}
                        className="shrink-0 text-[var(--status-danger)] hover:border-[var(--status-danger)]/40 hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                      >
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Ban className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{t("privacy.blockCompanyButton")}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Block by Corporate Email Domain */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("privacy.blockDomainTitle")}</span>
            </CardTitle>
            <CardDescription>{t("privacy.blockDomainHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleBlockDomain} className="flex flex-col gap-3">
              <div>
                <label
                  htmlFor="privacy-domain-input"
                  className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
                >
                  {t("candidateUi.privacy.domainInputLabel")}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="privacy-domain-input"
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value)}
                    placeholder={t("privacy.blockDomainPlaceholder")}
                    className="font-mono"
                    disabled={busyKey === "block-domain"}
                  />
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={busyKey !== null || !domainInput.trim()}
                    className="shrink-0"
                  >
                    {busyKey === "block-domain" ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Ban className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{t("privacy.blockDomainButton")}</span>
                  </Button>
                </div>
              </div>

              {isFreeWebmailWarning ? (
                <p
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {t("candidateUi.privacy.freeWebmailWarning", {
                      domain: normalizedDomainPreview,
                    })}
                  </span>
                </p>
              ) : (
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {t("candidateUi.privacy.domainMatchHint")}
                </p>
              )}
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Current Blocked Lists */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 text-base">
              <span>{t("privacy.blockedCompaniesList")}</span>
              <Badge variant="secondary" className="tabular-nums">
                {blockedCompanies.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {blockedCompanies.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">{t("privacy.emptyCompanies")}</p>
            ) : (
              <ul className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)]">
                {blockedCompanies.map((item) => {
                  const isBusy = busyKey === `unblock-company:${item.organizationId}`;
                  return (
                    <li
                      key={item.organizationId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {item.name}
                        </div>
                        {item.verifiedEmailDomains.length > 0 ? (
                          <div className="truncate font-mono text-xs text-[var(--text-muted)]">
                            {item.verifiedEmailDomains.join(", ")}
                          </div>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => handleUnblockCompany(item.organizationId, item.name)}
                      >
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{t("privacy.unblockAction")}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 text-base">
              <span>{t("privacy.blockedDomainsList")}</span>
              <Badge variant="secondary" className="tabular-nums">
                {blockedDomains.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {blockedDomains.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">{t("privacy.emptyDomains")}</p>
            ) : (
              <ul className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)]">
                {blockedDomains.map((item) => {
                  const isBusy = busyKey === `unblock-domain:${item.emailDomain}`;
                  return (
                    <li
                      key={item.emailDomain}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <span className="truncate font-mono text-sm font-medium text-[var(--text-primary)]">
                        {item.emailDomain}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => handleUnblockDomain(item.emailDomain)}
                      >
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{t("privacy.unblockAction")}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

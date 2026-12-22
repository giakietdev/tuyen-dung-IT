"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JOB_LEVELS, WORKING_FORMS } from "@/db/schema";
import {
  SendTalentInviteDialog,
  type ActiveJobOption,
} from "@/features/talent-pool/components/send-talent-invite-dialog";
import { SentInvitesTable } from "@/features/talent-pool/components/sent-invites-table";
import type {
  AnonymizedTalentCard,
  DailyTalentInviteQuota,
  OrgSentTalentInviteItem,
  SendTalentInviteResult,
  TalentPoolSearchResult,
} from "@/features/talent-pool/schemas";
import type { Translator } from "@/lib/i18n";
import { formatCityLabel, getLocationDisplayName, VN_LOCATIONS } from "@/lib/locations";

export interface TalentPoolFilterState {
  q?: string;
  skill?: string;
  level?: string;
  citySlug?: string;
  workingForm?: string;
  maxSalaryVndGross?: string;
}

export interface TalentPoolExplorerProps {
  orgSlug: string;
  orgName: string;
  searchResult: TalentPoolSearchResult;
  sentInvites: readonly OrgSentTalentInviteItem[];
  activeJobs: readonly ActiveJobOption[];
  skillsCatalog: readonly { canonicalSlug: string; name: string }[];
  initialFilters?: TalentPoolFilterState;
  initialTab?: "browse" | "sent";
}

function formatExpectedSalaryVnd(amount: number | null, t: Translator): string {
  if (amount === null || amount <= 0) {
    return t("jobs.salaryNegotiable");
  }
  const millions = amount / 1_000_000;
  const formatted = Number.isInteger(millions)
    ? String(millions)
    : millions.toFixed(1).replace(/\.0$/, "");
  return t("candidateUi.talentPool.salaryVndGross", { value: formatted });
}

export function TalentPoolExplorer({
  orgSlug,
  orgName,
  searchResult,
  sentInvites,
  activeJobs,
  skillsCatalog,
  initialFilters = {},
  initialTab = "browse",
}: TalentPoolExplorerProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [activeTab, setActiveTab] = React.useState<"browse" | "sent">(initialTab);
  const [quotaOverride, setQuotaOverride] = React.useState<DailyTalentInviteQuota | null>(null);
  const [optimisticPendingByCandidate, setOptimisticPendingByCandidate] = React.useState<
    Record<string, string>
  >({});
  const [cancelledInviteIds, setCancelledInviteIds] = React.useState<Record<string, true>>({});
  const [inviteTarget, setInviteTarget] = React.useState<AnonymizedTalentCard | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);

  // Filter form inputs
  const [q, setQ] = React.useState(initialFilters.q ?? "");
  const [skill, setSkill] = React.useState(initialFilters.skill ?? "");
  const [level, setLevel] = React.useState(initialFilters.level ?? "");
  const [citySlug, setCitySlug] = React.useState(initialFilters.citySlug ?? "");
  const [workingForm, setWorkingForm] = React.useState(initialFilters.workingForm ?? "");
  const [maxSalaryVndGross, setMaxSalaryVndGross] = React.useState(
    initialFilters.maxSalaryVndGross ?? ""
  );

  const dailyQuota = quotaOverride ?? searchResult.dailyQuota;
  const candidates = React.useMemo(
    () =>
      searchResult.items.map((item) => {
        const optimisticInviteId = optimisticPendingByCandidate[item.candidateId];
        if (!optimisticInviteId || item.orgInviteState.status !== null) {
          return item;
        }
        return {
          ...item,
          orgInviteState: {
            status: "pending" as const,
            inviteId: optimisticInviteId,
            cooldownUntil: null,
          },
        };
      }),
    [searchResult.items, optimisticPendingByCandidate]
  );

  const localSentInvites = React.useMemo(
    () =>
      sentInvites.map((item) =>
        cancelledInviteIds[item.id]
          ? { ...item, status: "cancelled_by_employer" as const }
          : item
      ),
    [sentInvites, cancelledInviteIds]
  );

  const quotaPct =
    dailyQuota.cap > 0 ? Math.min(100, Math.round((dailyQuota.used / dailyQuota.cap) * 100)) : 100;
  const quotaBarColor =
    dailyQuota.remaining === 0
      ? "bg-[var(--status-danger)]"
      : dailyQuota.remaining <= 2
        ? "bg-[var(--status-warning)]"
        : "bg-[var(--status-success)]";

  function buildFilterUrl(nextPage: number, overrides?: Partial<TalentPoolFilterState>): string {
    const params = new URLSearchParams();
    const effective = {
      q,
      skill,
      level,
      citySlug,
      workingForm,
      maxSalaryVndGross,
      ...overrides,
    };

    if (effective.q.trim()) params.set("q", effective.q.trim());
    if (effective.skill.trim()) params.set("skill", effective.skill.trim());
    if (effective.level.trim()) params.set("level", effective.level.trim());
    if (effective.citySlug.trim()) params.set("citySlug", effective.citySlug.trim());
    if (effective.workingForm.trim()) params.set("workingForm", effective.workingForm.trim());
    if (effective.maxSalaryVndGross.trim()) {
      params.set("maxSalaryVndGross", effective.maxSalaryVndGross.trim());
    }
    if (nextPage > 1) params.set("page", String(nextPage));

    const queryString = params.toString();
    return queryString
      ? `/workspace/${orgSlug}/talent?${queryString}`
      : `/workspace/${orgSlug}/talent`;
  }

  function handleFilterSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(buildFilterUrl(1));
  }

  function handleResetFilters() {
    setQ("");
    setSkill("");
    setLevel("");
    setCitySlug("");
    setWorkingForm("");
    setMaxSalaryVndGross("");
    router.push(`/workspace/${orgSlug}/talent`);
  }

  function handleOpenInvite(candidate: AnonymizedTalentCard) {
    setInviteTarget(candidate);
    setDialogOpen(true);
  }

  function handleInviteSuccess(result: SendTalentInviteResult, candidateId: string) {
    setQuotaOverride(result.dailyQuota);
    setOptimisticPendingByCandidate((prev) => ({
      ...prev,
      [candidateId]: result.inviteId,
    }));
  }

  function handleInviteCancelled(inviteId: string) {
    setCancelledInviteIds((prev) => ({
      ...prev,
      [inviteId]: true,
    }));
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Daily Quota Meter + PDPL Notice */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="flex items-start gap-3 p-4">
            <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-primary)]/20 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t("candidateUi.talentPool.optInHeaderTitle", { org: orgName })}
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {t("talentPool.anonymizedNotice")}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="daily-quota-meter">
          <CardContent className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                {t("candidateUi.talentPool.dailyQuotaTitle")}
              </span>
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                {t("candidateUi.talentPool.dailyQuotaUsage", {
                  used: dailyQuota.used,
                  cap: dailyQuota.cap,
                })}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <div
                className={`h-full rounded-full transition-colors duration-200 ${quotaBarColor}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t("candidateUi.talentPool.dailyQuotaRemaining", {
                remaining: dailyQuota.remaining,
              })}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabs: Browse Anonymized Pool & Sent Invites */}
      <Tabs
        defaultValue={initialTab}
        value={activeTab}
        onValueChange={(val) => setActiveTab(val === "sent" ? "sent" : "browse")}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="browse">
              <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("talentPool.tabBrowse")}</span>
              <span className="ml-1 rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs tabular-nums">
                {searchResult.total}
              </span>
            </TabsTrigger>
            <TabsTrigger value="sent">
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("talentPool.tabSent")}</span>
              <span className="ml-1 rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs tabular-nums">
                {localSentInvites.length}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="browse" className="flex flex-col gap-5">
          {/* Filter Bar */}
          <Card>
            <CardContent className="p-4">
              <form
                onSubmit={handleFilterSubmit}
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
              >
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <Label htmlFor="tp-filter-q" className="text-xs">
                    {t("candidateUi.talentPool.filterKeywordLabel")}
                  </Label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <Input
                      id="tp-filter-q"
                      value={q}
                      onChange={(event) => setQ(event.target.value)}
                      placeholder={t("candidateUi.talentPool.filterKeywordPlaceholder")}
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="tp-filter-skill" className="text-xs">
                    {t("candidateUi.talentPool.filterSkillLabel")}
                  </Label>
                  <select
                    id="tp-filter-skill"
                    value={skill}
                    onChange={(event) => setSkill(event.target.value)}
                    className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15"
                  >
                    <option value="">{t("candidateUi.talentPool.filterAllSkills")}</option>
                    {skillsCatalog.map((item) => (
                      <option key={item.canonicalSlug} value={item.canonicalSlug}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="tp-filter-level" className="text-xs">
                    {t("candidateUi.talentPool.filterLevelLabel")}
                  </Label>
                  <select
                    id="tp-filter-level"
                    value={level}
                    onChange={(event) => setLevel(event.target.value)}
                    className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15"
                  >
                    <option value="">{t("candidateUi.talentPool.filterAllLevels")}</option>
                    {JOB_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {t(`jobs.levels.${lvl}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="tp-filter-city" className="text-xs">
                    {t("candidateUi.talentPool.filterCityLabel")}
                  </Label>
                  <select
                    id="tp-filter-city"
                    value={citySlug}
                    onChange={(event) => setCitySlug(event.target.value)}
                    className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15"
                  >
                    <option value="">{t("candidateUi.talentPool.filterAllCities")}</option>
                    {VN_LOCATIONS.map((loc) => (
                      <option key={loc.slug} value={loc.slug}>
                        {getLocationDisplayName(loc, locale)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="tp-filter-working-form" className="text-xs">
                    {t("candidateUi.talentPool.filterWorkingFormLabel")}
                  </Label>
                  <select
                    id="tp-filter-working-form"
                    value={workingForm}
                    onChange={(event) => setWorkingForm(event.target.value)}
                    className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15"
                  >
                    <option value="">{t("candidateUi.talentPool.filterAllWorkingForms")}</option>
                    {WORKING_FORMS.map((wf) => (
                      <option key={wf} value={wf}>
                        {t(`jobs.workingForms.${wf}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-2">
                  <Label htmlFor="tp-filter-max-salary" className="text-xs">
                    {t("candidateUi.talentPool.filterMaxSalaryLabel")}
                  </Label>
                  <Input
                    id="tp-filter-max-salary"
                    type="number"
                    min={0}
                    step={1000000}
                    value={maxSalaryVndGross}
                    onChange={(event) => setMaxSalaryVndGross(event.target.value)}
                    placeholder={t("candidateUi.talentPool.filterMaxSalaryPlaceholder")}
                    className="tabular-nums"
                  />
                </div>

                <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4 lg:justify-end">
                  <Button type="button" variant="outline" onClick={handleResetFilters}>
                    <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("jobs.resetFilters")}</span>
                  </Button>
                  <Button type="submit">
                    <Filter className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("candidateUi.talentPool.filterSubmitAction")}</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Anonymized Candidate Cards */}
          {candidates.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                  <Users className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {t("talentPool.emptyResults")}
                </p>
                <p className="max-w-md text-xs text-[var(--text-secondary)]">
                  {t("candidateUi.talentPool.emptyResultsHint")}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {candidates.map((card) => {
                const visibleSkills = card.skills.slice(0, 8);
                const overflowSkillsCount = Math.max(0, card.skills.length - visibleSkills.length);
                const inviteState = card.orgInviteState.status;

                return (
                  <Card
                    key={card.candidateId}
                    data-testid={`anonymized-candidate-card-${card.candidateId}`}
                    className="flex flex-col justify-between"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--accent-primary)] tabular-nums">
                              {card.anonymizedLabel}
                            </span>
                            {card.level ? (
                              <Badge variant="default">{t(`jobs.levels.${card.level}`)}</Badge>
                            ) : null}
                            {card.yearsOfExperience !== null ? (
                              <Badge variant="outline" className="tabular-nums">
                                {t("candidateUi.talentPool.yoeShortBadge", {
                                  years: card.yearsOfExperience,
                                })}
                              </Badge>
                            ) : null}
                          </div>
                          <CardTitle className="mt-1">
                            {card.headline ?? t("candidateUi.talentPool.defaultHeadline")}
                          </CardTitle>
                        </div>

                        <Badge variant="secondary" className="shrink-0 tabular-nums">
                          {t("candidateUi.talentPool.profileScoreBadge", {
                            score: card.profileCompletenessScore,
                          })}
                        </Badge>
                      </div>
                    </CardHeader>

                    <CardContent className="flex flex-col gap-3 pb-4">
                      {card.bioSummary ? (
                        <p className="line-clamp-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                          {card.bioSummary}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                        {card.preferredCitySlug ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{formatCityLabel(card.preferredCitySlug, locale)}</span>
                          </span>
                        ) : null}
                        {card.preferredWorkingForm ? (
                          <span className="inline-flex items-center gap-1">
                            <Briefcase
                              className="h-3.5 w-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>{t(`jobs.workingForms.${card.preferredWorkingForm}`)}</span>
                          </span>
                        ) : null}
                        {card.noticePeriod ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>
                              {t("candidateUi.talentPool.noticePeriodPrefix", {
                                period: card.noticePeriod,
                              })}
                            </span>
                          </span>
                        ) : null}
                      </div>

                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
                        <span className="text-[var(--text-muted)]">
                          {t("candidateUi.talentPool.expectedSalaryPrefix")}
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          {formatExpectedSalaryVnd(card.expectedSalaryVndGross, t)}
                        </span>
                      </div>

                      {visibleSkills.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {visibleSkills.map((s) => (
                            <Badge key={s.slug} variant="secondary">
                              {s.name}
                            </Badge>
                          ))}
                          {overflowSkillsCount > 0 ? (
                            <Badge variant="outline" className="tabular-nums">
                              +{overflowSkillsCount}
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                    </CardContent>

                    <CardFooter className="justify-between gap-2 border-t border-[var(--border-default)] pt-4">
                      {inviteState === "pending" ? (
                        <Badge variant="warning">
                          {t("candidateUi.talentPool.invitePendingBadge")}
                        </Badge>
                      ) : inviteState === "accepted" ? (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("candidateUi.talentPool.inviteAcceptedBadge")}</span>
                        </Badge>
                      ) : inviteState === "cooldown" ? (
                        <Badge variant="secondary">
                          {t("candidateUi.talentPool.inviteCooldownBadge")}
                        </Badge>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">
                          {t("candidateUi.talentPool.anonymousOptInLabel")}
                        </span>
                      )}

                      {inviteState === null ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={dailyQuota.remaining <= 0}
                          onClick={() => handleOpenInvite(card)}
                        >
                          <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("talentPool.sendInviteAction")}</span>
                        </Button>
                      ) : null}
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {searchResult.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-4 text-sm">
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                {t("candidateUi.talentPool.paginationSummary", {
                  page: searchResult.page,
                  totalPages: searchResult.totalPages,
                  total: searchResult.total,
                })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={searchResult.page <= 1}
                  onClick={() => router.push(buildFilterUrl(searchResult.page - 1))}
                >
                  {t("common.previousPage")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={searchResult.page >= searchResult.totalPages}
                  onClick={() => router.push(buildFilterUrl(searchResult.page + 1))}
                >
                  {t("common.nextPage")}
                </Button>
              </div>
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="sent">
          <SentInvitesTable
            orgSlug={orgSlug}
            invites={localSentInvites}
            onInviteCancelled={handleInviteCancelled}
          />
        </TabsContent>
      </Tabs>

      <SendTalentInviteDialog
        key={inviteTarget?.candidateId ?? "closed"}
        orgSlug={orgSlug}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        candidate={inviteTarget}
        activeJobs={activeJobs}
        dailyQuota={dailyQuota}
        onSuccess={(result, candidateId) => handleInviteSuccess(result, candidateId)}
      />
    </div>
  );
}

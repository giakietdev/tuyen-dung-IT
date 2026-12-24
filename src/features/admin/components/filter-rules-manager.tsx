"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MODERATION_FILTER_CATEGORIES,
  MODERATION_FILTER_SEVERITIES,
  type ModerationFilterCategory,
  type ModerationFilterSeverity,
} from "@/db/schema";
import {
  createModerationFilterRuleAction,
  deleteModerationFilterRuleAction,
  testModerationFilterSampleAction,
  updateModerationFilterRuleAction,
  updateTrustGraduationAction,
} from "@/features/admin/filter-settings-actions";
import type {
  FilterSampleTestResult,
  ModerationFilterRuleRecord,
} from "@/features/moderation/filter-rules-service";
import {
  MAX_FIRST_N_JOBS_REQUIRE_REVIEW,
  MODERATION_FILTER_SMART_UNACCENT_MIN_CHARS,
} from "@/lib/constants";

export interface FilterRulesManagerProps {
  initialRules: ModerationFilterRuleRecord[];
  initialFirstNJobsRequireReview: number;
}

interface RuleFormState {
  id: string | null;
  term: string;
  category: ModerationFilterCategory;
  severity: ModerationFilterSeverity;
  matchUnaccented: boolean;
  matchUnaccentedOverridden: boolean;
  reasonTemplate: string;
  isActive: boolean;
}

function predictUnaccentedMode(term: string): boolean {
  const trimmed = term.trim();
  return trimmed.length >= MODERATION_FILTER_SMART_UNACCENT_MIN_CHARS || /\s/.test(trimmed);
}

function createEmptyRuleForm(): RuleFormState {
  return {
    id: null,
    term: "",
    category: "discrimination",
    severity: "severe",
    matchUnaccented: true,
    matchUnaccentedOverridden: false,
    reasonTemplate: "",
    isActive: true,
  };
}

export function FilterRulesManager({
  initialRules,
  initialFirstNJobsRequireReview,
}: FilterRulesManagerProps) {
  const t = useT();

  // Trust Graduation state
  const [thresholdInput, setThresholdInput] = React.useState(
    String(initialFirstNJobsRequireReview)
  );
  const [savedThreshold, setSavedThreshold] = React.useState(initialFirstNJobsRequireReview);
  const [thresholdSaving, setThresholdSaving] = React.useState(false);
  const [thresholdFeedback, setThresholdFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Dynamic Filter Rules state
  const [rules, setRules] = React.useState<ModerationFilterRuleRecord[]>(initialRules);
  const [categoryFilter, setCategoryFilter] = React.useState<ModerationFilterCategory | "all">(
    "all"
  );
  const [severityFilter, setSeverityFilter] = React.useState<ModerationFilterSeverity | "all">(
    "all"
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [formOpen, setFormOpen] = React.useState(false);
  const [ruleForm, setRuleForm] = React.useState<RuleFormState>(createEmptyRuleForm);
  const [ruleSaving, setRuleSaving] = React.useState(false);
  const [busyRuleId, setBusyRuleId] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [ruleFeedback, setRuleFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Sandbox Tester state
  const [sampleText, setSampleText] = React.useState("");
  const [sandboxRunning, setSandboxRunning] = React.useState(false);
  const [sandboxResult, setSandboxResult] = React.useState<FilterSampleTestResult | null>(null);
  const [sandboxError, setSandboxError] = React.useState<string | null>(null);

  const filteredRules = React.useMemo(() => {
    const normalizedQ = searchQuery.trim().toLowerCase();
    return rules.filter((rule) => {
      if (categoryFilter !== "all" && rule.category !== categoryFilter) {
        return false;
      }
      if (severityFilter !== "all" && rule.severity !== severityFilter) {
        return false;
      }
      if (normalizedQ) {
        const hay = `${rule.term} ${rule.normalizedTerm} ${rule.reasonTemplate ?? ""}`.toLowerCase();
        return hay.includes(normalizedQ);
      }
      return true;
    });
  }, [rules, categoryFilter, severityFilter, searchQuery]);

  async function handleSaveTrustGraduation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const numeric = Number(thresholdInput);
    if (
      !Number.isInteger(numeric) ||
      numeric < 0 ||
      numeric > MAX_FIRST_N_JOBS_REQUIRE_REVIEW
    ) {
      setThresholdFeedback({
        type: "error",
        message: t("adminSettings.trustGraduationUpdatedError"),
      });
      return;
    }

    setThresholdSaving(true);
    setThresholdFeedback(null);
    try {
      const res = await updateTrustGraduationAction({ firstNJobsRequireReview: numeric });
      if (!res.ok) {
        setThresholdFeedback({
          type: "error",
          message: res.error || t("adminSettings.trustGraduationUpdatedError"),
        });
        return;
      }
      setSavedThreshold(res.firstNJobsRequireReview);
      setThresholdInput(String(res.firstNJobsRequireReview));
      setThresholdFeedback({
        type: "success",
        message: t("adminSettings.trustGraduationUpdatedSuccess"),
      });
    } catch {
      setThresholdFeedback({
        type: "error",
        message: t("adminSettings.trustGraduationUpdatedError"),
      });
    } finally {
      setThresholdSaving(false);
    }
  }

  function handleOpenAddForm() {
    setRuleFeedback(null);
    setRuleForm(createEmptyRuleForm());
    setFormOpen(true);
  }

  function handleOpenEditForm(rule: ModerationFilterRuleRecord) {
    setRuleFeedback(null);
    setRuleForm({
      id: rule.id,
      term: rule.term,
      category: rule.category,
      severity: rule.severity,
      matchUnaccented: rule.matchUnaccented,
      matchUnaccentedOverridden: true,
      reasonTemplate: rule.reasonTemplate ?? "",
      isActive: rule.isActive,
    });
    setFormOpen(true);
  }

  async function handleSaveRule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTerm = ruleForm.term.trim();
    if (trimmedTerm.length < 2) {
      setRuleFeedback({
        type: "error",
        message: t("adminSettings.ruleActionError"),
      });
      return;
    }

    setRuleSaving(true);
    setRuleFeedback(null);
    try {
      if (ruleForm.id) {
        const res = await updateModerationFilterRuleAction({
          id: ruleForm.id,
          term: trimmedTerm,
          category: ruleForm.category,
          severity: ruleForm.severity,
          matchUnaccented: ruleForm.matchUnaccented,
          reasonTemplate: ruleForm.reasonTemplate.trim() || null,
          isActive: ruleForm.isActive,
        });
        if (!res.ok) {
          setRuleFeedback({ type: "error", message: res.error });
          return;
        }
        setRules((prev) => prev.map((item) => (item.id === res.rule.id ? res.rule : item)));
        setRuleFeedback({ type: "success", message: t("adminSettings.ruleUpdatedSuccess") });
        setFormOpen(false);
      } else {
        const res = await createModerationFilterRuleAction({
          term: trimmedTerm,
          category: ruleForm.category,
          severity: ruleForm.severity,
          matchUnaccented: ruleForm.matchUnaccented,
          reasonTemplate: ruleForm.reasonTemplate.trim() || null,
          isActive: ruleForm.isActive,
        });
        if (!res.ok) {
          setRuleFeedback({ type: "error", message: res.error });
          return;
        }
        setRules((prev) => [res.rule, ...prev]);
        setRuleFeedback({ type: "success", message: t("adminSettings.ruleCreatedSuccess") });
        setFormOpen(false);
      }
    } catch {
      setRuleFeedback({ type: "error", message: t("adminSettings.ruleActionError") });
    } finally {
      setRuleSaving(false);
    }
  }

  async function handleToggleActive(rule: ModerationFilterRuleRecord) {
    setBusyRuleId(rule.id);
    setRuleFeedback(null);
    try {
      const res = await updateModerationFilterRuleAction({
        id: rule.id,
        isActive: !rule.isActive,
      });
      if (!res.ok) {
        setRuleFeedback({ type: "error", message: res.error });
        return;
      }
      setRules((prev) => prev.map((item) => (item.id === res.rule.id ? res.rule : item)));
      setRuleFeedback({ type: "success", message: t("adminSettings.ruleUpdatedSuccess") });
    } catch {
      setRuleFeedback({ type: "error", message: t("adminSettings.ruleActionError") });
    } finally {
      setBusyRuleId(null);
    }
  }

  async function handleDeleteRule(ruleId: string) {
    setBusyRuleId(ruleId);
    setRuleFeedback(null);
    try {
      const res = await deleteModerationFilterRuleAction({ id: ruleId });
      if (!res.ok) {
        setRuleFeedback({ type: "error", message: res.error });
        return;
      }
      setRules((prev) => prev.filter((item) => item.id !== ruleId));
      setConfirmDeleteId(null);
      setRuleFeedback({ type: "success", message: t("adminSettings.ruleDeletedSuccess") });
    } catch {
      setRuleFeedback({ type: "error", message: t("adminSettings.ruleActionError") });
    } finally {
      setBusyRuleId(null);
    }
  }

  async function handleRunSandbox(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = sampleText.trim();
    if (!trimmed) {
      return;
    }
    setSandboxRunning(true);
    setSandboxError(null);
    try {
      const res = await testModerationFilterSampleAction({ sampleText: trimmed });
      if (!res.ok) {
        setSandboxError(res.error);
        return;
      }
      setSandboxResult(res.result);
    } catch {
      setSandboxError(t("adminSettings.ruleActionError"));
    } finally {
      setSandboxRunning(false);
    }
  }

  const autoPredictedUnaccented = predictUnaccentedMode(ruleForm.term);

  return (
    <div className="flex flex-col gap-6">
      {/* Trust Graduation Section */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
                <ShieldCheck className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <CardTitle className="text-base">
                  {t("adminSettings.trustGraduationTitle")}
                </CardTitle>
                <CardDescription>{t("adminSettings.trustGraduationDesc")}</CardDescription>
              </div>
            </div>
            <Badge variant="success" className="tabular-nums">
              {t("adminSettings.trustGraduationCurrentSummary", { count: savedThreshold })}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSaveTrustGraduation}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="flex flex-1 flex-col gap-1.5 sm:max-w-xs">
              <Label htmlFor="trust-graduation-threshold">
                {t("adminSettings.trustGraduationFieldLabel")}
              </Label>
              <Input
                id="trust-graduation-threshold"
                type="number"
                min={0}
                max={MAX_FIRST_N_JOBS_REQUIRE_REVIEW}
                step={1}
                disabled={thresholdSaving}
                value={thresholdInput}
                onChange={(event) => {
                  setThresholdInput(event.target.value);
                  if (thresholdFeedback) {
                    setThresholdFeedback(null);
                  }
                }}
                className="tabular-nums"
              />
              <p className="text-xs text-[var(--text-muted)]">
                {t("adminSettings.trustGraduationFieldHint")}
              </p>
            </div>
            <Button type="submit" disabled={thresholdSaving} className="sm:mb-5">
              {thresholdSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{t("adminSettings.trustGraduationSaving")}</span>
                </>
              ) : (
                <span>{t("adminSettings.trustGraduationSaveAction")}</span>
              )}
            </Button>
          </form>

          {thresholdFeedback ? (
            <div
              role="status"
              className={
                thresholdFeedback.type === "success"
                  ? "mt-3 flex items-center gap-2 rounded-lg border border-[#a7f3d0] bg-[var(--accent-primary-soft)] px-3 py-2 text-xs font-medium text-[var(--status-success-text)]"
                  : "mt-3 flex items-center gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#b91c1c]"
              }
            >
              {thresholdFeedback.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{thresholdFeedback.message}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Dynamic Filter Rules CRUD Section */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]">
                <SlidersHorizontal className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <CardTitle className="text-base">{t("adminSettings.filterRulesTitle")}</CardTitle>
                <CardDescription>{t("adminSettings.filterRulesDesc")}</CardDescription>
              </div>
            </div>
            <Button type="button" size="sm" onClick={handleOpenAddForm}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
              <span>{t("adminSettings.addRuleAction")}</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {ruleFeedback ? (
            <div
              role="status"
              className={
                ruleFeedback.type === "success"
                  ? "flex items-center gap-2 rounded-lg border border-[#a7f3d0] bg-[var(--accent-primary-soft)] px-3 py-2 text-xs font-medium text-[var(--status-success-text)]"
                  : "flex items-center gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#b91c1c]"
              }
            >
              {ruleFeedback.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{ruleFeedback.message}</span>
            </div>
          ) : null}

          {formOpen ? (
            <form
              onSubmit={handleSaveRule}
              className="flex flex-col gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4"
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="filter-rule-term">{t("adminSettings.termLabel")}</Label>
                  <Input
                    id="filter-rule-term"
                    required
                    minLength={2}
                    maxLength={120}
                    disabled={ruleSaving}
                    placeholder={t("adminSettings.termPlaceholder")}
                    value={ruleForm.term}
                    onChange={(event) => {
                      const nextTerm = event.target.value;
                      setRuleForm((prev) => ({
                        ...prev,
                        term: nextTerm,
                        matchUnaccented: prev.matchUnaccentedOverridden
                          ? prev.matchUnaccented
                          : predictUnaccentedMode(nextTerm),
                      }));
                    }}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="filter-rule-category">{t("adminSettings.categoryLabel")}</Label>
                  <select
                    id="filter-rule-category"
                    disabled={ruleSaving}
                    value={ruleForm.category}
                    onChange={(event) =>
                      setRuleForm((prev) => ({
                        ...prev,
                        category: event.target.value as ModerationFilterCategory,
                      }))
                    }
                    className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    {MODERATION_FILTER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {t(`adminSettings.categories.${cat}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="filter-rule-severity">{t("adminSettings.severityLabel")}</Label>
                  <select
                    id="filter-rule-severity"
                    disabled={ruleSaving}
                    value={ruleForm.severity}
                    onChange={(event) =>
                      setRuleForm((prev) => ({
                        ...prev,
                        severity: event.target.value as ModerationFilterSeverity,
                      }))
                    }
                    className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
                  >
                    {MODERATION_FILTER_SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {t(`adminSettings.severities.${sev}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="filter-rule-reason">{t("adminSettings.reasonTemplateLabel")}</Label>
                <Input
                  id="filter-rule-reason"
                  maxLength={300}
                  disabled={ruleSaving}
                  placeholder={t("adminSettings.reasonTemplatePlaceholder")}
                  value={ruleForm.reasonTemplate}
                  onChange={(event) =>
                    setRuleForm((prev) => ({ ...prev, reasonTemplate: event.target.value }))
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={ruleForm.matchUnaccented}
                    disabled={ruleSaving}
                    onChange={(event) =>
                      setRuleForm((prev) => ({
                        ...prev,
                        matchUnaccented: event.target.checked,
                        matchUnaccentedOverridden: true,
                      }))
                    }
                    className="h-4 w-4 rounded border-[var(--border-strong)]"
                  />
                  <span>{t("adminSettings.matchUnaccentedLabel")}</span>
                </label>
                <span className="text-[var(--text-muted)]">
                  {autoPredictedUnaccented
                    ? t("adminSettings.matchUnaccentedAutoHint")
                    : t("adminSettings.matchAccentedAutoHint")}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={ruleForm.isActive}
                    disabled={ruleSaving}
                    onChange={(event) =>
                      setRuleForm((prev) => ({ ...prev, isActive: event.target.checked }))
                    }
                    className="h-4 w-4 rounded border-[var(--border-strong)]"
                  />
                  <span>{t("adminSettings.toggleActiveLabel")}</span>
                </label>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={ruleSaving}
                    onClick={() => setFormOpen(false)}
                  >
                    {t("adminSettings.cancelAction")}
                  </Button>
                  <Button type="submit" size="sm" disabled={ruleSaving}>
                    {ruleSaving ? (
                      <>
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>{t("adminSettings.savingRule")}</span>
                      </>
                    ) : (
                      <span>{t("adminSettings.saveRuleAction")}</span>
                    )}
                  </Button>
                </div>
              </div>
            </form>
          ) : null}

          {/* Filter controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("adminSettings.searchPlaceholder")}
                className="h-9 pl-9"
              />
            </div>

            <select
              aria-label={t("adminSettings.categoryLabel")}
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(event.target.value as ModerationFilterCategory | "all")
              }
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)]"
            >
              <option value="all">{t("adminSettings.filterCategoryAll")}</option>
              {MODERATION_FILTER_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {t(`adminSettings.categories.${cat}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("adminSettings.severityLabel")}
              value={severityFilter}
              onChange={(event) =>
                setSeverityFilter(event.target.value as ModerationFilterSeverity | "all")
              }
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)]"
            >
              <option value="all">{t("adminSettings.filterSeverityAll")}</option>
              {MODERATION_FILTER_SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  {t(`adminSettings.severities.${sev}`)}
                </option>
              ))}
            </select>
          </div>

          {/* Rules Table */}
          {filteredRules.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--border-default)] px-4 py-8 text-center text-sm text-[var(--text-muted)]">
              {t("adminSettings.emptyRules")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-default)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <th className="px-3.5 py-2.5 font-semibold">{t("adminSettings.colTerm")}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{t("adminSettings.colCategory")}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{t("adminSettings.colSeverity")}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{t("adminSettings.colMatchMode")}</th>
                    <th className="px-3.5 py-2.5 font-semibold">{t("adminSettings.colStatus")}</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">
                      {t("adminSettings.colActions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)] bg-[var(--bg-surface)]">
                  {filteredRules.map((rule) => {
                    const isBusy = busyRuleId === rule.id;
                    const isConfirmingDelete = confirmDeleteId === rule.id;
                    return (
                      <tr key={rule.id} className="align-top hover:bg-[var(--bg-subtle)]/50">
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-[var(--text-primary)]">{rule.term}</div>
                          {rule.reasonTemplate ? (
                            <p className="mt-0.5 max-w-xs text-[11px] text-[var(--text-muted)]">
                              {rule.reasonTemplate}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Badge variant="outline" className="text-[11px]">
                            {t(`adminSettings.categories.${rule.category}`)}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Badge
                            variant={rule.severity === "severe" ? "danger" : "warning"}
                            className="text-[11px]"
                          >
                            {t(`adminSettings.severities.${rule.severity}`)}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Badge variant="sky" className="text-[11px]">
                            {rule.matchUnaccented
                              ? t("adminSettings.matchModeUnaccented")
                              : t("adminSettings.matchModeAccented")}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(rule)}
                            className="cursor-pointer disabled:opacity-50"
                          >
                            <Badge variant={rule.isActive ? "success" : "secondary"}>
                              {rule.isActive
                                ? t("adminSettings.activeBadge")
                                : t("adminSettings.inactiveBadge")}
                            </Badge>
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          {isConfirmingDelete ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                disabled={isBusy}
                                onClick={() => handleDeleteRule(rule.id)}
                                className="h-7 px-2 text-[11px]"
                              >
                                {t("adminSettings.deleteRuleAction")}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-7 px-2 text-[11px]"
                              >
                                {t("adminSettings.cancelAction")}
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isBusy}
                                onClick={() => handleOpenEditForm(rule)}
                                className="h-7 px-2 text-[11px]"
                              >
                                <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />
                                <span>{t("adminSettings.editRuleAction")}</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(rule.id)}
                                className="h-7 px-2 text-[11px] text-[var(--status-danger)] hover:text-[var(--status-danger)]"
                              >
                                <Trash2 className="mr-1 h-3 w-3" aria-hidden="true" />
                                <span>{t("adminSettings.deleteRuleAction")}</span>
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Sandbox Tester Section */}
      <Card>
        <CardHeader>
          <div className="flex items-start gap-3">
            <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]">
              <FlaskConical className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <CardTitle className="text-base">{t("adminSettings.sandboxTitle")}</CardTitle>
              <CardDescription>{t("adminSettings.sandboxDesc")}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form onSubmit={handleRunSandbox} className="flex flex-col gap-3">
            <textarea
              rows={3}
              value={sampleText}
              onChange={(event) => setSampleText(event.target.value)}
              placeholder={t("adminSettings.sandboxPlaceholder")}
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <div className="flex items-center justify-end">
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={sandboxRunning || !sampleText.trim()}
              >
                {sandboxRunning ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>{t("adminSettings.sandboxRunning")}</span>
                  </>
                ) : (
                  <span>{t("adminSettings.sandboxRunAction")}</span>
                )}
              </Button>
            </div>
          </form>

          {sandboxError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs text-[#b91c1c]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{sandboxError}</span>
            </div>
          ) : null}

          {sandboxResult ? (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 text-xs">
              {sandboxResult.baselineMatches.length === 0 &&
              sandboxResult.dynamicMatches.length === 0 ? (
                <div className="flex items-center gap-2 font-medium text-[var(--status-success-text)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("adminSettings.sandboxNoMatches")}</span>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={sandboxResult.riskLevel === "high" ? "danger" : "warning"}>
                      {t("adminSettings.sandboxMatchesFound", {
                        count:
                          sandboxResult.baselineMatches.length +
                          sandboxResult.dynamicMatches.length,
                      })}
                    </Badge>
                    {sandboxResult.baselineMatches.map((ruleId) => (
                      <Badge key={ruleId} variant="danger" className="font-mono text-[11px]">
                        {ruleId}
                      </Badge>
                    ))}
                    {sandboxResult.dynamicMatches.map((match) => (
                      <Badge
                        key={match.ruleId}
                        variant={match.severity === "severe" ? "danger" : "warning"}
                        className="text-[11px]"
                      >
                        {match.term}
                      </Badge>
                    ))}
                  </div>
                  {sandboxResult.reasons.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4 text-[var(--text-primary)]">
                      {sandboxResult.reasons.map((reason, idx) => (
                        <li key={`${idx}-${reason}`}>{reason}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import * as React from "react";
import { AlertCircle, ArrowUpDown, Plus, Tag, Target } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DeterministicSkillMatchResult } from "@/features/ai/skill-matcher";
import type { TailorJobContext } from "@/features/candidate/cvs/builder-types";
import { cn } from "@/lib/utils";

export interface CvTailorPanelProps {
  tailorJobs: TailorJobContext[];
  selectedJobSlug: string | null;
  onSelectJobSlug: (slug: string | null) => void;
  matchResult: DeterministicSkillMatchResult | null;
  requestedJobUnavailable: boolean;
  onReorderSkills: () => void;
  onAddMissingSkill: (skillName: string) => void;
  onApplySuggestedLabel: () => void;
}

function resolveScoreTone(score: number): { barClass: string; textClass: string } {
  if (score >= 70) {
    return {
      barClass: "bg-[var(--accent-primary)]",
      textClass: "text-[var(--accent-primary)]",
    };
  }
  if (score >= 40) {
    return {
      barClass: "bg-[var(--accent-sky)]",
      textClass: "text-[var(--accent-sky-text)]",
    };
  }
  return {
    barClass: "bg-[var(--accent-coral)]",
    textClass: "text-[var(--accent-coral-text)]",
  };
}

export function CvTailorPanel({
  tailorJobs,
  selectedJobSlug,
  onSelectJobSlug,
  matchResult,
  requestedJobUnavailable,
  onReorderSkills,
  onAddMissingSkill,
  onApplySuggestedLabel,
}: CvTailorPanelProps) {
  const t = useT();
  const selectId = React.useId();

  const savedJobs = React.useMemo(
    () => tailorJobs.filter((job) => job.isSaved),
    [tailorJobs]
  );
  const recentJobs = React.useMemo(
    () => tailorJobs.filter((job) => !job.isSaved),
    [tailorJobs]
  );

  const selectedJob = React.useMemo(
    () => tailorJobs.find((job) => job.slug === selectedJobSlug) ?? null,
    [tailorJobs, selectedJobSlug]
  );

  const matchedSkills = React.useMemo(() => {
    if (!matchResult) {
      return [];
    }
    return [...matchResult.mustHaveMatched, ...matchResult.niceToHaveMatched];
  }, [matchResult]);

  const hasMissingSkills = Boolean(
    matchResult &&
      (matchResult.mustHaveMissing.length > 0 || matchResult.niceToHaveMissing.length > 0)
  );

  const scoreTone = matchResult ? resolveScoreTone(matchResult.score) : null;

  return (
    <Card className="shadow-[var(--shadow-crisp)]">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Target
            className="h-4 w-4 text-[var(--accent-sky)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("cvBuilder.tailor.title")}</span>
        </CardTitle>
        <CardDescription className="text-xs leading-relaxed">
          {t("cvBuilder.tailor.subtitle")}
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {requestedJobUnavailable ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--status-warning-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.tailor.unavailableJobNotice")}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={selectId} className="text-xs font-semibold text-[var(--text-primary)]">
            {t("cvBuilder.tailor.selectJobLabel")}
          </label>
          <select
            id={selectId}
            data-testid="cv-tailor-job-select"
            value={selectedJobSlug ?? ""}
            onChange={(event) => onSelectJobSlug(event.target.value || null)}
            className="flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
          >
            <option value="">{t("cvBuilder.tailor.noJobOption")}</option>
            {savedJobs.length > 0 ? (
              <optgroup label={t("cvBuilder.tailor.savedGroupLabel")}>
                {savedJobs.map((job) => (
                  <option key={job.id} value={job.slug}>
                    {job.title} — {job.organizationName}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {recentJobs.length > 0 ? (
              <optgroup label={t("cvBuilder.tailor.recentGroupLabel")}>
                {recentJobs.map((job) => (
                  <option key={job.id} value={job.slug}>
                    {job.title} — {job.organizationName}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>

        {tailorJobs.length === 0 ? (
          <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
            {t("cvBuilder.tailor.emptyTailorJobsNotice")}
          </p>
        ) : null}

        {selectedJob && selectedJob.skills.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
            <p className="text-xs text-[var(--text-secondary)]">
              {t("cvBuilder.tailor.noSkillsInJobNotice")}
            </p>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="cv-tailor-apply-label-btn"
                onClick={onApplySuggestedLabel}
              >
                <Tag className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("cvBuilder.tailor.applySuggestedLabelAction")}</span>
              </Button>
            </div>
          </div>
        ) : null}

        {selectedJob && selectedJob.skills.length > 0 && matchResult && scoreTone ? (
          <div className="flex flex-col gap-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5">
            {/* Match Score & Progress Bar */}
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.tailor.matchScoreLabel")}
                </span>
                <span
                  data-testid="cv-tailor-match-score"
                  className={cn(
                    "font-display text-xl font-bold tabular-nums",
                    scoreTone.textClass
                  )}
                >
                  {matchResult.score}%
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-default)]">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-200",
                    scoreTone.barClass
                  )}
                  style={{ width: `${matchResult.score}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                <Badge variant="outline">
                  {t("cvBuilder.tailor.mustHaveLabel", {
                    matched: matchResult.matchedMustCount,
                    total: matchResult.totalMustCount,
                  })}
                </Badge>
                <Badge variant="outline">
                  {t("cvBuilder.tailor.niceToHaveLabel", {
                    matched: matchResult.matchedNiceCount,
                    total: matchResult.totalNiceCount,
                  })}
                </Badge>
              </div>
            </div>

            {/* Matched Skills */}
            {matchedSkills.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {t("cvBuilder.tailor.matchedLabel")}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {matchedSkills.map((skillName) => (
                    <Badge key={skillName} variant="success">
                      {skillName}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Missing Skills */}
            {hasMissingSkills ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {t("cvBuilder.tailor.missingLabel")}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {matchResult.mustHaveMissing.map((skillName) => (
                    <button
                      key={`must-${skillName}`}
                      type="button"
                      onClick={() => onAddMissingSkill(skillName)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-coral-text)] transition-colors duration-150 hover:border-[var(--accent-coral)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                      <span>{skillName}</span>
                    </button>
                  ))}
                  {matchResult.niceToHaveMissing.map((skillName) => (
                    <button
                      key={`nice-${skillName}`}
                      type="button"
                      onClick={() => onAddMissingSkill(skillName)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                      <span>{skillName}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="cv-tailor-reorder-btn"
                onClick={onReorderSkills}
              >
                <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("cvBuilder.tailor.reorderSkillsAction")}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="cv-tailor-apply-label-btn"
                onClick={onApplySuggestedLabel}
              >
                <Tag className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("cvBuilder.tailor.applySuggestedLabelAction")}</span>
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

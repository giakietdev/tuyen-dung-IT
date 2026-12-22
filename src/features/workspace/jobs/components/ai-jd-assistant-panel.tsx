"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Info,
  ListChecks,
  Loader2,
  Plus,
  Wand2,
} from "lucide-react";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import type { JobLevel, SalaryCurrency, SalaryType, WorkingForm } from "@/db/schema/jobs";
import type {
  JdGenerationResult,
  JdGenerationSource,
  JdLintGrade,
  JdLintResult,
  JdLintSeverity,
  KnockoutAllowedAnswerType,
  SuggestedKnockoutQuestion,
} from "@/features/ai/jd-assistant";
import {
  generateJdFromBulletsAction,
  lintJdQualityAction,
  suggestKnockoutQuestionsAction,
} from "@/features/ai/jd-assistant-actions";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export interface AiJdCurrentFormValues {
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  descriptionHtml: string;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  mustHaveSkillIds: string[];
  niceToHaveSkillIds: string[];
  benefits: string[];
}

export interface AiJdApplyPayload {
  descriptionHtml: string;
  mustHaveSkillIds: string[];
  niceToHaveSkillIds: string[];
  benefits: string[];
}

export interface AppendScreeningQuestionsResult {
  added: number;
  skippedDuplicate: number;
  skippedCap: number;
}

export interface AiJdAssistantPanelProps {
  orgSlug: string;
  currentFormValues: AiJdCurrentFormValues;
  onApplyGenerated: (payload: AiJdApplyPayload) => void;
  onAppendScreeningQuestions?: (
    questions: readonly SuggestedKnockoutQuestion[]
  ) => AppendScreeningQuestionsResult;
  existingQuestionTexts?: readonly string[];
}

const KNOCKOUT_TYPE_LABELS: Record<KnockoutAllowedAnswerType, string> = {
  yes_no: "Có / Không",
  number: "Số năm / Số lượng",
  single_choice: "Chọn 1 đáp án",
};

function formatKnockoutExpectedLabel(q: SuggestedKnockoutQuestion): string {
  if (q.answerType === "yes_no") {
    return q.knockoutExpectedAnswer === "no" ? "Không (no)" : "Có (yes)";
  }
  if (q.answerType === "number") {
    return `>= ${q.knockoutExpectedAnswer}`;
  }
  return q.knockoutExpectedAnswer;
}

const GRADE_BADGE_VARIANT: Record<JdLintGrade, BadgeProps["variant"]> = {
  A: "success",
  B: "sky",
  C: "warning",
  D: "danger",
};

const WARNING_BOX_STYLES: Record<JdLintSeverity, string> = {
  error:
    "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]",
  warning:
    "border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] text-[var(--status-warning-text)]",
  info: "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]",
};

function normalizeQuestionKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseBulletLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length > 0);
}

function WarningIcon({ severity }: { severity: JdLintSeverity }) {
  if (severity === "error") {
    return (
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
    );
  }
  if (severity === "warning") {
    return (
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
    );
  }
  return (
    <Info
      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-sky)]"
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}

export function AiJdAssistantPanel({
  orgSlug,
  currentFormValues,
  onApplyGenerated,
  onAppendScreeningQuestions,
  existingQuestionTexts = [],
}: AiJdAssistantPanelProps) {
  const t = useT();
  const [bulletsText, setBulletsText] = React.useState("");
  const [generating, setGenerating] = React.useState(false);
  const [linting, setLinting] = React.useState(false);
  const [suggestingKnockout, setSuggestingKnockout] = React.useState(false);
  const [generatedResult, setGeneratedResult] = React.useState<JdGenerationResult | null>(null);
  const [knockoutSuggestions, setKnockoutSuggestions] = React.useState<SuggestedKnockoutQuestion[]>(
    []
  );
  const [knockoutSource, setKnockoutSource] = React.useState<JdGenerationSource | null>(null);
  const [knockoutNotice, setKnockoutNotice] = React.useState<string | null>(null);
  const [lintResult, setLintResult] = React.useState<JdLintResult | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = React.useState(false);

  const existingQuestionKeySet = React.useMemo(
    () =>
      new Set(
        existingQuestionTexts.map(normalizeQuestionKey).filter((key) => key.length > 0)
      ),
    [existingQuestionTexts]
  );

  const remainingKnockoutCount = React.useMemo(
    () =>
      knockoutSuggestions.filter(
        (q) => !existingQuestionKeySet.has(normalizeQuestionKey(q.questionText))
      ).length,
    [knockoutSuggestions, existingQuestionKeySet]
  );

  const handleGenerateJd = async () => {
    if (generating) return;
    setErrorMessage(null);
    setAppliedNotice(false);

    const bullets = parseBulletLines(bulletsText);
    if (bullets.length < 3 || bullets.length > 5) {
      setErrorMessage("Vui lòng nhập từ 3 đến 5 gạch đầu dòng (mỗi dòng 1 ý) trước khi sinh JD.");
      return;
    }

    const effectiveTitle = currentFormValues.title.trim();
    if (effectiveTitle.length < 3) {
      setErrorMessage("Vui lòng nhập tiêu đề công việc (tối thiểu 3 ký tự) trước khi sinh JD.");
      return;
    }

    setGenerating(true);
    try {
      const res = await generateJdFromBulletsAction(orgSlug, {
        title: effectiveTitle,
        level: currentFormValues.level,
        workingForm: currentFormValues.workingForm,
        citySlug: currentFormValues.citySlug,
        bullets,
        salaryCurrency: currentFormValues.salaryCurrency,
        salaryType: currentFormValues.salaryType,
        salaryMin: currentFormValues.salaryMin,
        salaryMax: currentFormValues.salaryMax,
        isNegotiable: currentFormValues.isNegotiable,
      });

      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }

      setGeneratedResult(res.data);
      setLintResult(res.data.lintResult);
      if (res.data.suggestedKnockoutQuestions && res.data.suggestedKnockoutQuestions.length > 0) {
        setKnockoutSuggestions(res.data.suggestedKnockoutQuestions);
        setKnockoutSource(res.data.source);
        setKnockoutNotice(null);
      }
    } catch {
      setErrorMessage("Không thể sinh JD bằng AI lúc này. Vui lòng thử lại.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSuggestKnockout = async () => {
    if (suggestingKnockout) return;
    setErrorMessage(null);
    setKnockoutNotice(null);

    const effectiveTitle = currentFormValues.title.trim();
    if (effectiveTitle.length < 3) {
      setErrorMessage(
        "Vui lòng nhập tiêu đề công việc (tối thiểu 3 ký tự) trước khi gợi ý câu hỏi Knockout."
      );
      return;
    }

    setSuggestingKnockout(true);
    try {
      const res = await suggestKnockoutQuestionsAction(orgSlug, {
        title: effectiveTitle,
        level: currentFormValues.level,
        workingForm: currentFormValues.workingForm,
        citySlug: currentFormValues.citySlug,
        descriptionHtml: currentFormValues.descriptionHtml,
        mustHaveSkillIds: currentFormValues.mustHaveSkillIds,
        existingQuestionTexts: [...existingQuestionTexts],
      });

      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }

      setKnockoutSuggestions(res.data.questions);
      setKnockoutSource(res.data.source);
      if (res.data.questions.length === 0) {
        setKnockoutNotice(t("aiJd.knockoutEmptyNotice"));
      }
    } catch {
      setErrorMessage("Không thể gợi ý câu hỏi Knockout lúc này. Vui lòng thử lại.");
    } finally {
      setSuggestingKnockout(false);
    }
  };

  const handleAppendKnockouts = (items: readonly SuggestedKnockoutQuestion[]) => {
    if (!onAppendScreeningQuestions || items.length === 0) {
      return;
    }
    const outcome = onAppendScreeningQuestions(items);
    if (outcome.added > 0) {
      setKnockoutNotice(t("aiJd.knockoutAddedNotice", { added: outcome.added }));
    } else {
      setKnockoutNotice(t("aiJd.knockoutEmptyNotice"));
    }
  };

  const handleApplyToForm = () => {
    if (!generatedResult) return;
    onApplyGenerated({
      descriptionHtml: generatedResult.descriptionHtml,
      mustHaveSkillIds: generatedResult.suggestedMustHaveSkillIds,
      niceToHaveSkillIds: generatedResult.suggestedNiceToHaveSkillIds,
      benefits: generatedResult.suggestedBenefits,
    });
    setAppliedNotice(true);
  };

  const handleLintQuality = async () => {
    if (linting) return;
    setErrorMessage(null);
    setLinting(true);

    try {
      const res = await lintJdQualityAction(orgSlug, {
        title: currentFormValues.title,
        level: currentFormValues.level,
        workingForm: currentFormValues.workingForm,
        citySlug: currentFormValues.citySlug,
        descriptionHtml: currentFormValues.descriptionHtml,
        salaryCurrency: currentFormValues.salaryCurrency,
        salaryType: currentFormValues.salaryType,
        salaryMin: currentFormValues.salaryMin,
        salaryMax: currentFormValues.salaryMax,
        isNegotiable: currentFormValues.isNegotiable,
        mustHaveSkillIds: currentFormValues.mustHaveSkillIds,
        niceToHaveSkillIds: currentFormValues.niceToHaveSkillIds,
        benefits: currentFormValues.benefits,
      });

      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }

      setLintResult(res.data);
    } catch {
      setErrorMessage("Không thể kiểm tra chất lượng JD lúc này. Vui lòng thử lại.");
    } finally {
      setLinting(false);
    }
  };

  return (
    <Card
      data-testid="ai-jd-assistant-panel"
      className="border-[var(--border-default)] bg-[var(--bg-surface)]"
    >
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]">
              <CopilotCompassMark className="h-4 w-4" />
            </span>
            <CardTitle className="text-base">{t("aiJd.title")}</CardTitle>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={suggestingKnockout}
              onClick={() => void handleSuggestKnockout()}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {suggestingKnockout ? (
                <Loader2
                  className="h-4 w-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <ListChecks
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <span>
                {suggestingKnockout
                  ? t("aiJd.knockoutSuggesting")
                  : t("aiJd.knockoutSuggestAction")}
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={linting}
              onClick={() => void handleLintQuality()}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {linting ? (
                <Loader2
                  className="h-4 w-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <ClipboardCheck
                  className="h-4 w-4 text-[var(--accent-sky)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <span>{linting ? t("aiJd.linting") : t("aiJd.lintAction")}</span>
            </Button>
          </div>
        </div>
        <CardDescription>{t("aiJd.subtitle")}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ai-jd-bullets">{t("aiJd.bulletsLabel")}</Label>
          <textarea
            id="ai-jd-bullets"
            rows={4}
            value={bulletsText}
            onChange={(event) => setBulletsText(event.target.value)}
            placeholder={t("aiJd.bulletsPlaceholder")}
            className="flex w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-xs text-[var(--text-muted)]">
              Mỗi dòng 1 ý (3–5 ý), hệ thống tự đối chiếu danh mục kỹ năng chuẩn hóa.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={generating}
              onClick={() => void handleGenerateJd()}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {generating ? (
                <Loader2
                  className="h-4 w-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Wand2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{generating ? t("aiJd.generating") : t("aiJd.generateAction")}</span>
            </Button>
          </div>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {appliedNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3 text-xs text-[var(--status-success-text)]"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("aiJd.appliedNotice")}</span>
          </div>
        ) : null}

        {generatedResult ? (
          <div
            data-testid="ai-jd-generated-preview"
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.02em] text-[var(--text-primary)]">
                  Bản nháp JD gợi ý
                </p>
                <Badge
                  data-testid="ai-jd-source-badge"
                  variant={generatedResult.source === "gemini" ? "sky" : "outline"}
                >
                  {generatedResult.source === "gemini"
                    ? t("aiJd.geminiSourceBadge")
                    : t("aiJd.fallbackSourceBadge")}
                </Badge>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleApplyToForm}
                className="min-h-[44px] sm:min-h-[36px]"
              >
                <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("aiJd.applyToFormAction")}</span>
              </Button>
            </div>

            <div
              className="prose prose-sm max-h-56 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-sm leading-relaxed text-[var(--text-secondary)] [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:font-semibold [&_h3]:text-[var(--text-primary)] [&_li]:ml-4 [&_li]:list-disc"
              dangerouslySetInnerHTML={{ __html: generatedResult.descriptionHtml }}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              {generatedResult.suggestedMustHaveSkills.length > 0 ? (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                  <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {t("aiJd.suggestedMustHaveLabel")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {generatedResult.suggestedMustHaveSkills.map((skill) => (
                      <Badge key={skill.id} variant="default">
                        {skill.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              {generatedResult.suggestedNiceToHaveSkills.length > 0 ? (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                  <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {t("aiJd.suggestedNiceToHaveLabel")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {generatedResult.suggestedNiceToHaveSkills.map((skill) => (
                      <Badge key={skill.id} variant="secondary">
                        {skill.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {generatedResult.suggestedBenefits.length > 0 ? (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  {t("aiJd.suggestedBenefitsLabel")}
                </p>
                <ul className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  {generatedResult.suggestedBenefits.map((benefit, idx) => (
                    <li key={`${idx}-${benefit}`}>• {benefit}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        {knockoutSuggestions.length > 0 ? (
          <div
            data-testid="ai-jd-knockout-preview"
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.02em] text-[var(--text-primary)]">
                    {t("aiJd.knockoutTitle")}
                  </p>
                  {knockoutSource ? (
                    <Badge
                      data-testid="ai-jd-knockout-source-badge"
                      variant={knockoutSource === "gemini" ? "sky" : "outline"}
                    >
                      {knockoutSource === "gemini"
                        ? t("aiJd.geminiSourceBadge")
                        : t("aiJd.fallbackSourceBadge")}
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-[var(--text-muted)]">{t("aiJd.knockoutSubtitle")}</p>
              </div>

              {onAppendScreeningQuestions ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={remainingKnockoutCount === 0}
                  onClick={() => handleAppendKnockouts(knockoutSuggestions)}
                  className={cn(
                    "min-h-[40px] sm:min-h-[34px]",
                    remainingKnockoutCount === 0 &&
                      "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)] opacity-90"
                  )}
                >
                  {remainingKnockoutCount === 0 ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {remainingKnockoutCount === 0
                      ? t("aiJd.knockoutAllAddedAction")
                      : t("aiJd.knockoutAddAllAction")}
                  </span>
                </Button>
              ) : null}
            </div>

            {knockoutNotice ? (
              <div
                role="status"
                data-testid="ai-jd-knockout-notice"
                className="flex items-start gap-2 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-3 py-2 text-xs text-[var(--status-success-text)]"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{knockoutNotice}</span>
              </div>
            ) : null}

            <ul className="flex flex-col gap-2.5">
              {knockoutSuggestions.map((question, idx) => {
                const isAlreadyAdded = existingQuestionKeySet.has(
                  normalizeQuestionKey(question.questionText)
                );
                return (
                  <li
                    key={`${idx}-${question.questionText}`}
                    data-testid={`ai-knockout-item-${idx + 1}`}
                    className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="text-sm font-medium text-[var(--text-primary)]">
                          {question.questionText}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge variant="outline">
                            {KNOCKOUT_TYPE_LABELS[question.answerType]}
                          </Badge>
                          <Badge variant="danger">Knockout</Badge>
                          <span className="text-[var(--text-secondary)]">
                            {t("aiJd.knockoutExpectedLabel")}:{" "}
                            <strong className="font-semibold text-[var(--text-primary)]">
                              {formatKnockoutExpectedLabel(question)}
                            </strong>
                          </span>
                        </div>
                      </div>

                      {onAppendScreeningQuestions ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isAlreadyAdded}
                          onClick={() => handleAppendKnockouts([question])}
                          className={cn(
                            "shrink-0",
                            isAlreadyAdded &&
                              "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)] opacity-90"
                          )}
                        >
                          {isAlreadyAdded ? (
                            <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                          ) : null}
                          <span>
                            {isAlreadyAdded
                              ? t("aiJd.knockoutAddedState")
                              : t("aiJd.knockoutAddOneAction")}
                          </span>
                        </Button>
                      ) : null}
                    </div>

                    {question.answerType === "single_choice" && question.options ? (
                      <div className="flex flex-wrap gap-1.5">
                        {question.options.map((opt) => (
                          <span
                            key={opt}
                            className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                          >
                            {opt}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <p className="text-xs text-[var(--text-muted)]">{question.rationale}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : knockoutNotice ? (
          <div
            role="status"
            data-testid="ai-jd-knockout-notice"
            className="flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{knockoutNotice}</span>
          </div>
        ) : null}

        {lintResult ? (
          <div
            data-testid="ai-jd-lint-result"
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("aiJd.qualityScoreLabel")}:
                </span>
                <span
                  data-testid="jd-lint-score"
                  className="font-display text-base font-bold tabular-nums text-[var(--text-primary)]"
                >
                  {lintResult.qualityScore}/100
                </span>
              </div>

              <Badge
                data-testid="jd-lint-grade"
                variant={GRADE_BADGE_VARIANT[lintResult.grade]}
                className="tabular-nums"
              >
                Hạng {lintResult.grade}
              </Badge>
            </div>

            {lintResult.warnings.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-3 py-2 text-xs text-[var(--status-success-text)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("aiJd.noWarnings")}</span>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("aiJd.warningsTitle")} ({lintResult.warnings.length})
                </p>
                <ul className="flex flex-col gap-2">
                  {lintResult.warnings.map((warning) => (
                    <li
                      key={`${warning.code}-${warning.message}`}
                      className={cn(
                        "flex items-start gap-2 rounded-lg border p-2.5 text-xs",
                        WARNING_BOX_STYLES[warning.severity]
                      )}
                    >
                      <WarningIcon severity={warning.severity} />
                      <div className="flex flex-col gap-0.5">
                        <p className="font-semibold">{warning.message}</p>
                        <p className="opacity-90">{warning.suggestion}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

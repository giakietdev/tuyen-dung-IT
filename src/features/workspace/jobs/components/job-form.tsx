"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
  X,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  JOB_LEVELS,
  SALARY_CURRENCIES,
  SALARY_TYPES,
  SCREENING_ANSWER_TYPES,
  WORKING_FORMS,
  type JobLevel,
  type SalaryCurrency,
  type SalaryType,
  type ScreeningAnswerType,
  type SkillCategory,
  type WorkingForm,
} from "@/db/schema/jobs";
import {
  grossToNet2026,
  netToGross2026,
  normalizeJobSalaryToVndGrossEquiv,
} from "@/features/salary/calculator-2026";
import {
  htmlToEditableMarkdown,
  plainTextToSafeHtml,
  RichTextToolbarTextarea,
} from "@/features/workspace/components/rich-text-toolbar-textarea";
import {
  checkDuplicateJobAction,
  createWorkspaceJobAction,
  publishWorkspaceJobAction,
  updateWorkspaceJobAction,
} from "@/features/workspace/jobs/actions";
import type { SuggestedKnockoutQuestion } from "@/features/ai/jd-assistant";
import {
  AiJdAssistantPanel,
  type AiJdApplyPayload,
  type AppendScreeningQuestionsResult,
} from "@/features/workspace/jobs/components/ai-jd-assistant-panel";
import {
  JobCandidatePreviewDialog,
  type JobCandidatePreviewModel,
} from "@/features/workspace/jobs/components/job-candidate-preview-dialog";
import { SalaryBenchmarkHint } from "@/features/workspace/jobs/components/salary-benchmark-hint";
import type { ScreeningQuestionInput } from "@/features/workspace/jobs/schemas";
import type {
  DuplicateActiveJobSummary,
  WorkspaceJobDetail,
} from "@/features/workspace/jobs/service";
import { formatSalaryInput, parseSalaryInput } from "@/features/workspace/salary-input";
import { DEFAULT_USD_TO_VND_RATE } from "@/lib/constants";
import { useI18n } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";
import { formatCityLabel, getLocationBySlug, VN_LOCATIONS } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface SkillOption {
  id: string;
  name: string;
  canonicalSlug: string;
  category: SkillCategory;
}

export interface JobFormProps {
  orgSlug: string;
  mode: "create" | "edit";
  skillsCatalog: readonly SkillOption[];
  initialJob?: WorkspaceJobDetail | null;
  usdToVndRate?: number;
  orgName?: string;
  orgLogoUrl?: string | null;
  hasVerifiedDomain?: boolean;
}

interface ScreeningQuestionDraft {
  clientId: string;
  questionText: string;
  answerType: ScreeningAnswerType;
  optionsText: string;
  isRequired: boolean;
  isKnockout: boolean;
  knockoutExpectedAnswer: string;
}

const LEVEL_LABEL_KEYS: Record<JobLevel, MessageKey> = {
  intern: "jobs.levels.intern",
  fresher: "jobs.levels.fresher",
  junior: "jobs.levels.junior",
  middle: "jobs.levels.middle",
  senior: "jobs.levels.senior",
  lead: "jobs.levels.lead",
  manager: "jobs.levels.manager",
};

const WORKING_FORM_LABEL_KEYS: Record<WorkingForm, MessageKey> = {
  onsite: "jobs.workingForms.onsite",
  hybrid: "jobs.workingForms.hybrid",
  remote: "jobs.workingForms.remote",
};

const SCREENING_TYPE_LABEL_KEYS: Record<ScreeningAnswerType, MessageKey> = {
  yes_no: "wsFull.jobForm.screeningTypes.yes_no",
  single_choice: "wsFull.jobForm.screeningTypes.single_choice",
  short_text: "wsFull.jobForm.screeningTypes.short_text",
  number: "wsFull.jobForm.screeningTypes.number",
};

const SELECT_CLASS =
  "flex h-10 w-full items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-0 text-sm leading-normal text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60";

const TEXTAREA_CLASS =
  "flex w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60";

/**
 * Popular Vietnamese IT hiring skills surfaced first in the 44-skill picker
 * so recruiters do not have to scroll past niche items for core stacks.
 */
const POPULAR_SKILL_RANK = new Map<string, number>(
  [
    "typescript",
    "javascript",
    "react",
    "nextjs",
    "nodejs",
    "java",
    "python",
    "go",
    "spring-boot",
    "nestjs",
    "postgresql",
    "mysql",
    "redis",
    "mongodb",
    "docker",
    "kubernetes",
    "aws",
    "ci-cd",
    "csharp",
    "dotnet-core",
    "php",
    "laravel",
    "vuejs",
    "angular",
    "flutter",
    "react-native",
    "ai-llm",
    "sql",
    "microservices",
    "graphql",
    "linux",
    "gcp",
    "terraform",
    "fastapi",
    "kafka",
    "elasticsearch",
    "rust",
    "swift",
    "kotlin",
    "playwright",
    "automation-testing",
    "pytorch",
    "data-engineering",
    "cpp",
  ].map((slug, index) => [slug, index]),
);

function formatDateInputValue(date: Date | string | null | undefined): string {
  if (!date) {
    return "";
  }
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  return d.toISOString().slice(0, 10);
}

function toInitialQuestions(job: WorkspaceJobDetail | null | undefined): ScreeningQuestionDraft[] {
  if (!job || job.screeningQuestions.length === 0) {
    return [];
  }
  return job.screeningQuestions.map((q, index) => ({
    clientId: q.id || `q-${index}`,
    questionText: q.questionText,
    answerType: q.answerType,
    optionsText: (q.options ?? []).join("\n"),
    isRequired: q.isRequired,
    isKnockout: q.isKnockout,
    knockoutExpectedAnswer: q.knockoutExpectedAnswer ?? (q.answerType === "yes_no" ? "yes" : ""),
  }));
}

function parseOptionsLines(optionsText: string): string[] {
  return optionsText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function buildSalaryPreview(params: {
  isNegotiable: boolean;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  citySlug: string;
  usdToVndRate: number;
}) {
  if (params.isNegotiable || (params.salaryMin === null && params.salaryMax === null)) {
    return null;
  }

  const region = getLocationBySlug(params.citySlug)?.region ?? 1;
  const toVnd = (val: number) =>
    params.salaryCurrency === "USD" ? Math.round(val * params.usdToVndRate) : val;

  const minVnd = params.salaryMin !== null ? toVnd(params.salaryMin) : null;
  const maxVnd = params.salaryMax !== null ? toVnd(params.salaryMax) : null;

  const compute = (vnd: number) =>
    params.salaryType === "gross"
      ? grossToNet2026({ grossVnd: vnd, dependents: 0, region })
      : netToGross2026({ netVnd: vnd, dependents: 0, region });

  const minBreakdown = minVnd !== null ? compute(minVnd) : null;
  const maxBreakdown = maxVnd !== null ? compute(maxVnd) : null;

  const normalizedGross = normalizeJobSalaryToVndGrossEquiv({
    salaryCurrency: params.salaryCurrency,
    salaryType: params.salaryType,
    salaryMin: params.salaryMin,
    salaryMax: params.salaryMax,
    isNegotiable: false,
    usdToVndRate: params.usdToVndRate,
    region,
  });

  return {
    minBreakdown,
    maxBreakdown,
    normalizedGross,
    region,
  };
}

export function JobForm({
  orgSlug,
  mode,
  skillsCatalog,
  initialJob = null,
  usdToVndRate = DEFAULT_USD_TO_VND_RATE,
  orgName,
  orgLogoUrl = null,
  hasVerifiedDomain = false,
}: JobFormProps) {
  const { t, locale, intlLocale } = useI18n();
  const vndFormatter = React.useMemo(() => new Intl.NumberFormat(intlLocale), [intlLocale]);
  const formatVnd = React.useCallback(
    (amount: number) => `${vndFormatter.format(Math.round(amount))} ₫`,
    [vndFormatter]
  );
  const router = useRouter();
  const roleEditLocked = mode === "edit" && Boolean(initialJob?.roleEditLocked);
  const screeningLocked =
    mode === "edit" && Boolean(initialJob && initialJob.applicationsCount > 0);
  const canPublishFromForm =
    mode === "create" ||
    initialJob?.status === "draft" ||
    initialJob?.status === "rejected_moderation";

  const [title, setTitle] = React.useState(initialJob?.title ?? "");
  const [level, setLevel] = React.useState<JobLevel>(initialJob?.level ?? "senior");
  const [workingForm, setWorkingForm] = React.useState<WorkingForm>(
    initialJob?.workingForm ?? "hybrid"
  );
  const [citySlug, setCitySlug] = React.useState(initialJob?.citySlug ?? "ho-chi-minh");
  const [address, setAddress] = React.useState(initialJob?.address ?? "");
  const [headcount, setHeadcount] = React.useState(String(initialJob?.headcount ?? 1));
  const [deadlineAt, setDeadlineAt] = React.useState(formatDateInputValue(initialJob?.deadlineAt));

  const [isNegotiable, setIsNegotiable] = React.useState(initialJob?.isNegotiable ?? false);
  const [salaryCurrency, setSalaryCurrency] = React.useState<SalaryCurrency>(
    initialJob?.salaryCurrency ?? "VND"
  );
  const [salaryType, setSalaryType] = React.useState<SalaryType>(
    initialJob?.salaryType ?? "gross"
  );
  const [salaryMinText, setSalaryMinText] = React.useState(
    initialJob?.salaryMin != null ? formatSalaryInput(initialJob.salaryMin) : ""
  );
  const [salaryMaxText, setSalaryMaxText] = React.useState(
    initialJob?.salaryMax != null ? formatSalaryInput(initialJob.salaryMax) : ""
  );

  const [mustHaveSkillIds, setMustHaveSkillIds] = React.useState<string[]>(
    initialJob?.mustHaveSkillIds ?? []
  );
  const [niceToHaveSkillIds, setNiceToHaveSkillIds] = React.useState<string[]>(
    initialJob?.niceToHaveSkillIds ?? []
  );
  const [skillQuery, setSkillQuery] = React.useState("");

  const [benefitsText, setBenefitsText] = React.useState((initialJob?.benefits ?? []).join("\n"));
  const [descriptionHtml, setDescriptionHtml] = React.useState(() =>
    htmlToEditableMarkdown(initialJob?.descriptionHtml ?? ""),
  );

  const [questions, setQuestions] = React.useState<ScreeningQuestionDraft[]>(() =>
    toInitialQuestions(initialJob)
  );
  const questionsRef = React.useRef<ScreeningQuestionDraft[]>(questions);
  React.useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);
  const nextQuestionIdRef = React.useRef(questions.length + 1);

  const [touchedFields, setTouchedFields] = React.useState<Record<string, boolean>>({});
  const [submitIntent, setSubmitIntent] = React.useState<"save" | "publish" | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [duplicateMatches, setDuplicateMatches] = React.useState<DuplicateActiveJobSummary[]>([]);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = React.useState(false);
  const [checkingDuplicate, setCheckingDuplicate] = React.useState(false);

  const parsedSalaryMin = parseSalaryInput(salaryMinText);
  const parsedSalaryMax = parseSalaryInput(salaryMaxText);

  const salaryPreview = React.useMemo(
    () =>
      buildSalaryPreview({
        isNegotiable,
        salaryCurrency,
        salaryType,
        salaryMin: parsedSalaryMin,
        salaryMax: parsedSalaryMax,
        citySlug,
        usdToVndRate,
      }),
    [isNegotiable, salaryCurrency, salaryType, parsedSalaryMin, parsedSalaryMax, citySlug, usdToVndRate]
  );

  const skillById = React.useMemo(
    () => new Map(skillsCatalog.map((skill) => [skill.id, skill])),
    [skillsCatalog]
  );

  const primaryMustHaveSkillSlug = React.useMemo(() => {
    const firstId = mustHaveSkillIds[0];
    return firstId ? (skillById.get(firstId)?.canonicalSlug ?? null) : null;
  }, [mustHaveSkillIds, skillById]);

  const currentSalaryVndGrossMidpoint = React.useMemo(() => {
    if (isNegotiable || !salaryPreview) {
      return null;
    }
    const { minVndGrossEquiv, maxVndGrossEquiv } = salaryPreview.normalizedGross;
    if (minVndGrossEquiv !== null && maxVndGrossEquiv !== null) {
      return Math.round((minVndGrossEquiv + maxVndGrossEquiv) / 2);
    }
    return minVndGrossEquiv ?? maxVndGrossEquiv;
  }, [isNegotiable, salaryPreview]);

  const sortedSkillsCatalog = React.useMemo(
    () =>
      [...skillsCatalog].sort((a, b) => {
        const rankA = POPULAR_SKILL_RANK.get(a.canonicalSlug) ?? Number.MAX_SAFE_INTEGER;
        const rankB = POPULAR_SKILL_RANK.get(b.canonicalSlug) ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) {
          return rankA - rankB;
        }
        return a.name.localeCompare(b.name, "vi");
      }),
    [skillsCatalog],
  );

  const filteredSkills = React.useMemo(() => {
    const query = skillQuery.trim().toLowerCase();
    if (!query) {
      return sortedSkillsCatalog;
    }
    return sortedSkillsCatalog.filter(
      (skill) =>
        skill.name.toLowerCase().includes(query) ||
        skill.canonicalSlug.toLowerCase().includes(query)
    );
  }, [sortedSkillsCatalog, skillQuery]);

  const markTouched = (field: string) => {
    setTouchedFields((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const toggleMustHaveSkill = (skillId: string) => {
    if (mustHaveSkillIds.includes(skillId)) {
      setMustHaveSkillIds((prev) => prev.filter((id) => id !== skillId));
      return;
    }
    if (mustHaveSkillIds.length >= 15) {
      return;
    }
    setMustHaveSkillIds((prev) => [...prev, skillId]);
    setNiceToHaveSkillIds((prev) => prev.filter((id) => id !== skillId));
  };

  const toggleNiceToHaveSkill = (skillId: string) => {
    if (niceToHaveSkillIds.includes(skillId)) {
      setNiceToHaveSkillIds((prev) => prev.filter((id) => id !== skillId));
      return;
    }
    if (niceToHaveSkillIds.length >= 15) {
      return;
    }
    setNiceToHaveSkillIds((prev) => [...prev, skillId]);
    setMustHaveSkillIds((prev) => prev.filter((id) => id !== skillId));
  };

  const addScreeningQuestion = () => {
    if (questions.length >= 15) {
      return;
    }
    const clientId = `q-${nextQuestionIdRef.current}`;
    nextQuestionIdRef.current += 1;
    setQuestions((prev) => [
      ...prev,
      {
        clientId,
        questionText: "",
        answerType: "yes_no",
        optionsText: "",
        isRequired: true,
        isKnockout: false,
        knockoutExpectedAnswer: "yes",
      },
    ]);
  };

  const updateQuestion = (clientId: string, patch: Partial<ScreeningQuestionDraft>) => {
    setQuestions((prev) =>
      prev.map((item) => {
        if (item.clientId !== clientId) {
          return item;
        }
        const next = { ...item, ...patch };
        if (patch.answerType === "yes_no" && next.knockoutExpectedAnswer !== "no") {
          next.knockoutExpectedAnswer = "yes";
        }
        if (patch.isKnockout === true && next.answerType === "yes_no" && !next.knockoutExpectedAnswer) {
          next.knockoutExpectedAnswer = "yes";
        }
        return next;
      })
    );
  };

  const removeQuestion = (clientId: string) => {
    setQuestions((prev) => prev.filter((item) => item.clientId !== clientId));
  };

  const handleAppendScreeningQuestions = (
    suggested: readonly SuggestedKnockoutQuestion[]
  ): AppendScreeningQuestionsResult => {
    const current = questionsRef.current;
    const seen = new Set(
      current
        .map((q) => q.questionText.trim().toLowerCase().replace(/\s+/g, " "))
        .filter((k) => k.length > 0)
    );

    const toAppend: ScreeningQuestionDraft[] = [];
    let skippedDuplicate = 0;
    let skippedCap = 0;

    for (const item of suggested) {
      const normalizedKey = item.questionText.trim().toLowerCase().replace(/\s+/g, " ");
      if (!normalizedKey || seen.has(normalizedKey)) {
        skippedDuplicate += 1;
        continue;
      }
      if (current.length + toAppend.length >= 15) {
        skippedCap += 1;
        continue;
      }
      seen.add(normalizedKey);
      const clientId = `q-${nextQuestionIdRef.current}`;
      nextQuestionIdRef.current += 1;
      toAppend.push({
        clientId,
        questionText: item.questionText.trim(),
        answerType: item.answerType,
        optionsText:
          item.answerType === "single_choice" ? (item.options ?? []).join("\n") : "",
        isRequired: item.isRequired,
        isKnockout: true,
        knockoutExpectedAnswer: item.knockoutExpectedAnswer,
      });
    }

    if (toAppend.length > 0) {
      const nextList = [...current, ...toAppend];
      questionsRef.current = nextList;
      setQuestions(nextList);
    }

    return {
      added: toAppend.length,
      skippedDuplicate,
      skippedCap,
    };
  };

  const handleApplyAiJd = (generated: AiJdApplyPayload) => {
    setDescriptionHtml(htmlToEditableMarkdown(generated.descriptionHtml));

    const validSkillIds = new Set(skillsCatalog.map((skill) => skill.id));
    const mergedMust: string[] = [];
    for (const id of [...mustHaveSkillIds, ...generated.mustHaveSkillIds]) {
      if (validSkillIds.has(id) && !mergedMust.includes(id) && mergedMust.length < 15) {
        mergedMust.push(id);
      }
    }

    const mustSet = new Set(mergedMust);
    const mergedNice: string[] = [];
    for (const id of [...niceToHaveSkillIds, ...generated.niceToHaveSkillIds]) {
      if (
        validSkillIds.has(id) &&
        !mustSet.has(id) &&
        !mergedNice.includes(id) &&
        mergedNice.length < 15
      ) {
        mergedNice.push(id);
      }
    }

    setMustHaveSkillIds(mergedMust);
    setNiceToHaveSkillIds(mergedNice);

    if (generated.benefits.length > 0) {
      const existingLines = benefitsText
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const mergedBenefits = Array.from(new Set([...existingLines, ...generated.benefits]));
      setBenefitsText(mergedBenefits.join("\n"));
    }
  };

  const buildPayload = () => {
    const benefits = benefitsText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const parsedHeadcount = Number.parseInt(headcount, 10);

    const screeningQuestions: ScreeningQuestionInput[] = questions.map((q) => {
      const options = q.answerType === "single_choice" ? parseOptionsLines(q.optionsText) : null;
      return {
        questionText: q.questionText.trim(),
        answerType: q.answerType,
        options,
        isRequired: q.isRequired,
        isKnockout: q.isKnockout,
        knockoutExpectedAnswer: q.isKnockout ? q.knockoutExpectedAnswer.trim() || null : null,
      };
    });

    return {
      title: title.trim(),
      level,
      workingForm,
      citySlug,
      address: address.trim() || null,
      salaryCurrency,
      salaryType,
      salaryMin: isNegotiable ? null : parsedSalaryMin,
      salaryMax: isNegotiable ? null : parsedSalaryMax,
      isNegotiable,
      benefits,
      descriptionHtml: plainTextToSafeHtml(descriptionHtml),
      headcount: Number.isFinite(parsedHeadcount) && parsedHeadcount >= 1 ? parsedHeadcount : 1,
      deadlineAt: deadlineAt ? new Date(`${deadlineAt}T23:59:59+07:00`) : null,
      mustHaveSkillIds,
      niceToHaveSkillIds,
      screeningQuestions,
    };
  };

  const livePreviewModel = React.useMemo<JobCandidatePreviewModel>(() => {
    const benefits = benefitsText
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const parsedHeadcount = Number.parseInt(headcount, 10);

    return {
      title: title.trim(),
      level,
      workingForm,
      citySlug,
      address: address.trim() || null,
      headcount: Number.isFinite(parsedHeadcount) && parsedHeadcount >= 1 ? parsedHeadcount : 1,
      salaryCurrency,
      salaryType,
      salaryMin: isNegotiable ? null : parsedSalaryMin,
      salaryMax: isNegotiable ? null : parsedSalaryMax,
      isNegotiable,
      descriptionHtml: plainTextToSafeHtml(descriptionHtml),
      benefits,
      mustHaveSkillNames: mustHaveSkillIds
        .map((id) => skillById.get(id)?.name)
        .filter((name): name is string => Boolean(name)),
      niceToHaveSkillNames: niceToHaveSkillIds
        .map((id) => skillById.get(id)?.name)
        .filter((name): name is string => Boolean(name)),
      screeningQuestions: questions
        .filter((q) => q.questionText.trim().length > 0)
        .map((q) => ({
          questionText: q.questionText.trim(),
          answerType: q.answerType,
          options: q.answerType === "single_choice" ? parseOptionsLines(q.optionsText) : null,
          isRequired: q.isRequired,
          isKnockout: q.isKnockout,
        })),
      organization: {
        name: orgName || orgSlug,
        slug: orgSlug,
        logoUrl: orgLogoUrl,
        hasVerifiedDomain,
      },
    };
  }, [
    title,
    level,
    workingForm,
    citySlug,
    address,
    headcount,
    salaryCurrency,
    salaryType,
    isNegotiable,
    parsedSalaryMin,
    parsedSalaryMax,
    descriptionHtml,
    benefitsText,
    mustHaveSkillIds,
    niceToHaveSkillIds,
    skillById,
    questions,
    orgName,
    orgSlug,
    orgLogoUrl,
    hasVerifiedDomain,
  ]);

  const handleSave = async (
    shouldPublish: boolean,
    saveOptions: { skipDuplicateCheck?: boolean } = {}
  ) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (shouldPublish && !saveOptions.skipDuplicateCheck && title.trim().length > 0) {
      setCheckingDuplicate(true);
      try {
        const dupRes = await checkDuplicateJobAction({
          orgSlug,
          title: title.trim(),
          citySlug,
          excludeJobId: initialJob?.id ?? null,
        });
        if (dupRes.ok && dupRes.duplicates.length > 0) {
          setDuplicateMatches(dupRes.duplicates);
          setDuplicateDialogOpen(true);
          return;
        }
      } finally {
        setCheckingDuplicate(false);
      }
    }

    setSubmitIntent(shouldPublish ? "publish" : "save");

    try {
      const payload = buildPayload();

      if (mode === "create") {
        const created = await createWorkspaceJobAction(orgSlug, payload);
        if (!created.ok) {
          setErrorMessage(created.error);
          return;
        }
        if (shouldPublish) {
          const published = await publishWorkspaceJobAction(orgSlug, created.job.id);
          if (!published.ok) {
            setErrorMessage(
              t("wsFull.jobForm.draftSavedPublishError", { error: published.error })
            );
            return;
          }
          setSuccessMessage(
            published.result.status === "published"
              ? t("wsFull.jobForm.createdPublishedSuccess")
              : t("wsFull.jobForm.createdModerationSuccess")
          );
        } else {
          setSuccessMessage(t("wsFull.jobForm.draftSavedSuccess"));
        }
        router.push(`/workspace/${orgSlug}/jobs`);
        router.refresh();
        return;
      }

      if (!initialJob) {
        setErrorMessage(t("wsFull.jobForm.missingJobDataError"));
        return;
      }

      const baseUpdatePayload = roleEditLocked
        ? {
            workingForm: payload.workingForm,
            citySlug: payload.citySlug,
            address: payload.address,
            salaryCurrency: payload.salaryCurrency,
            salaryType: payload.salaryType,
            salaryMin: payload.salaryMin,
            salaryMax: payload.salaryMax,
            isNegotiable: payload.isNegotiable,
            benefits: payload.benefits,
            descriptionHtml: payload.descriptionHtml,
            headcount: payload.headcount,
            deadlineAt: payload.deadlineAt,
            mustHaveSkillIds: payload.mustHaveSkillIds,
            niceToHaveSkillIds: payload.niceToHaveSkillIds,
            ...(screeningLocked ? {} : { screeningQuestions: payload.screeningQuestions }),
          }
        : screeningLocked
          ? {
              title: payload.title,
              level: payload.level,
              workingForm: payload.workingForm,
              citySlug: payload.citySlug,
              address: payload.address,
              salaryCurrency: payload.salaryCurrency,
              salaryType: payload.salaryType,
              salaryMin: payload.salaryMin,
              salaryMax: payload.salaryMax,
              isNegotiable: payload.isNegotiable,
              benefits: payload.benefits,
              descriptionHtml: payload.descriptionHtml,
              headcount: payload.headcount,
              deadlineAt: payload.deadlineAt,
              mustHaveSkillIds: payload.mustHaveSkillIds,
              niceToHaveSkillIds: payload.niceToHaveSkillIds,
            }
          : payload;

      const updated = await updateWorkspaceJobAction(orgSlug, initialJob.id, baseUpdatePayload);
      if (!updated.ok) {
        setErrorMessage(updated.error);
        return;
      }

      if (shouldPublish) {
        const published = await publishWorkspaceJobAction(orgSlug, initialJob.id);
        if (!published.ok) {
          setErrorMessage(
            t("wsFull.jobForm.changesSavedPublishError", { error: published.error })
          );
          return;
        }
        setSuccessMessage(
          published.result.status === "published"
            ? t("wsFull.jobForm.savedPublishedSuccess")
            : t("wsFull.jobForm.savedModerationSuccess")
        );
        router.push(`/workspace/${orgSlug}/jobs`);
        router.refresh();
        return;
      }

      setSuccessMessage(t("wsFull.jobForm.updatedSuccess"));
      router.refresh();
    } finally {
      setSubmitIntent(null);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void handleSave(false);
  };

  const titleInvalid = Boolean(touchedFields.title) && title.trim().length < 5;
  const descriptionInvalid = Boolean(touchedFields.descriptionHtml) && descriptionHtml.trim().length < 10;
  const salaryRangeInvalid =
    !isNegotiable &&
    parsedSalaryMin !== null &&
    parsedSalaryMax !== null &&
    parsedSalaryMax < parsedSalaryMin;

  const isSubmitting = submitIntent !== null || checkingDuplicate;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
      {roleEditLocked ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning-text)]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <div>
            <p className="font-semibold">{t("wsFull.jobForm.roleLockedTitle")}</p>
            <p className="mt-0.5 leading-relaxed">{t("jobs.roleLockNotice")}</p>
          </div>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-4 text-sm text-[var(--status-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 text-sm text-[var(--status-success-text)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("wsFull.jobForm.basicInfoTitle")}</CardTitle>
          <CardDescription>
            {t("wsFull.jobForm.basicInfoDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="job-title">{t("wsFull.jobForm.jobTitleLabel")}</Label>
            <Input
              id="job-title"
              name="title"
              required
              minLength={5}
              maxLength={160}
              disabled={roleEditLocked}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => markTouched("title")}
              aria-invalid={titleInvalid}
              placeholder={t("wsFull.jobForm.jobTitlePlaceholder")}
              className="user-invalid:border-[var(--status-danger)]"
            />
            {titleInvalid ? (
              <p className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("wsFull.jobForm.jobTitleMinError")}</span>
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-level">{t("jobs.levelLabel")} *</Label>
            <select
              id="job-level"
              name="level"
              disabled={roleEditLocked}
              value={level}
              onChange={(e) => setLevel(e.target.value as JobLevel)}
              className={SELECT_CLASS}
            >
              {JOB_LEVELS.map((lv) => (
                <option key={lv} value={lv}>
                  {t(LEVEL_LABEL_KEYS[lv])}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-working-form">{t("jobs.workingFormLabel")} *</Label>
            <select
              id="job-working-form"
              name="workingForm"
              value={workingForm}
              onChange={(e) => setWorkingForm(e.target.value as WorkingForm)}
              className={SELECT_CLASS}
            >
              {WORKING_FORMS.map((form) => (
                <option key={form} value={form}>
                  {t(WORKING_FORM_LABEL_KEYS[form])}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-city">{t("jobs.cityLabel")} *</Label>
            <select
              id="job-city"
              name="citySlug"
              value={citySlug}
              onChange={(e) => setCitySlug(e.target.value)}
              className={SELECT_CLASS}
            >
              {VN_LOCATIONS.map((loc) => (
                <option key={loc.slug} value={loc.slug}>
                  {formatCityLabel(loc.slug, locale)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-address">{t("wsFull.jobForm.officeAddressLabel")}</Label>
            <Input
              id="job-address"
              name="address"
              maxLength={240}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t("wsFull.jobForm.officeAddressPlaceholder")}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-headcount">{t("jobs.headcountLabel")} *</Label>
            <Input
              id="job-headcount"
              name="headcount"
              type="number"
              min={1}
              max={500}
              value={headcount}
              onChange={(e) => setHeadcount(e.target.value)}
              className="tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-deadline">{t("jobs.deadlineLabel")}</Label>
            <Input
              id="job-deadline"
              name="deadlineAt"
              type="date"
              value={deadlineAt}
              onChange={(e) => setDeadlineAt(e.target.value)}
              className="tabular-nums"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("wsFull.jobForm.salaryCardTitle")}</CardTitle>
          <CardDescription>
            {t("wsFull.jobForm.salaryCardDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={isNegotiable}
              onChange={(e) => setIsNegotiable(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
            />
            <span>
              {t("jobs.salaryNegotiable")} {t("wsFull.jobForm.negotiableSuffix")}
            </span>
          </label>

          {!isNegotiable ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="salary-currency">{t("wsFull.jobForm.currencyLabel")}</Label>
                <select
                  id="salary-currency"
                  name="salaryCurrency"
                  value={salaryCurrency}
                  onChange={(e) => setSalaryCurrency(e.target.value as SalaryCurrency)}
                  className={SELECT_CLASS}
                >
                  {SALARY_CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="salary-type">{t("wsFull.jobForm.salaryTypeLabel")}</Label>
                <select
                  id="salary-type"
                  name="salaryType"
                  value={salaryType}
                  onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                  className={SELECT_CLASS}
                >
                  {SALARY_TYPES.map((st) => (
                    <option key={st} value={st}>
                      {st === "gross"
                        ? t("wsFull.jobForm.salaryTypeGross")
                        : t("wsFull.jobForm.salaryTypeNet")}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="salary-min">
                  {t("wsFull.jobForm.salaryMinLabel", { currency: salaryCurrency })}
                </Label>
                <Input
                  id="salary-min"
                  name="salaryMin"
                  inputMode="numeric"
                  value={salaryMinText}
                  onChange={(e) => setSalaryMinText(formatSalaryInput(e.target.value))}
                  placeholder={salaryCurrency === "VND" ? "35.000.000" : "2.000"}
                  className="tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="salary-max">
                  {t("wsFull.jobForm.salaryMaxLabel", { currency: salaryCurrency })}
                </Label>
                <Input
                  id="salary-max"
                  name="salaryMax"
                  inputMode="numeric"
                  value={salaryMaxText}
                  onChange={(e) => setSalaryMaxText(formatSalaryInput(e.target.value))}
                  aria-invalid={salaryRangeInvalid}
                  placeholder={salaryCurrency === "VND" ? "55.000.000" : "3.500"}
                  className="tabular-nums"
                />
                {salaryRangeInvalid ? (
                  <p className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("wsFull.jobForm.salaryRangeError")}</span>
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {salaryPreview ? (
            <div
              data-testid="salary-preview-2026"
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Calculator
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  {salaryType === "gross"
                    ? t("wsFull.jobForm.estimateNetTitle")
                    : t("wsFull.jobForm.estimateGrossTitle")}
                </span>
                <Badge variant="outline" className="ml-auto">
                  {t("wsFull.jobForm.regionBadge", { region: salaryPreview.region })}
                </Badge>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {salaryPreview.minBreakdown ? (
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("wsFull.jobForm.minLevelLabel")}
                    </p>
                    <p className="mt-1 text-base font-semibold text-[var(--status-success-text)] tabular-nums">
                      {salaryType === "gross"
                        ? formatVnd(salaryPreview.minBreakdown.netVnd)
                        : formatVnd(salaryPreview.minBreakdown.grossVnd)}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                      {t("wsFull.jobForm.insuranceAndPit", {
                        insurance: formatVnd(salaryPreview.minBreakdown.totalInsuranceVnd),
                        pit: formatVnd(salaryPreview.minBreakdown.pitVnd),
                      })}
                    </p>
                  </div>
                ) : null}

                {salaryPreview.maxBreakdown ? (
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("wsFull.jobForm.maxLevelLabel")}
                    </p>
                    <p className="mt-1 text-base font-semibold text-[var(--status-success-text)] tabular-nums">
                      {salaryType === "gross"
                        ? formatVnd(salaryPreview.maxBreakdown.netVnd)
                        : formatVnd(salaryPreview.maxBreakdown.grossVnd)}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                      {t("wsFull.jobForm.insuranceAndPit", {
                        insurance: formatVnd(salaryPreview.maxBreakdown.totalInsuranceVnd),
                        pit: formatVnd(salaryPreview.maxBreakdown.pitVnd),
                      })}
                    </p>
                  </div>
                ) : null}
              </div>

              {salaryCurrency === "USD" &&
              (salaryPreview.normalizedGross.minVndGrossEquiv !== null ||
                salaryPreview.normalizedGross.maxVndGrossEquiv !== null) ? (
                <p className="mt-2.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  {t("wsFull.jobForm.usdFilterEquiv", {
                    rate: vndFormatter.format(usdToVndRate),
                  })}{" "}
                  {salaryPreview.normalizedGross.minVndGrossEquiv !== null
                    ? formatVnd(salaryPreview.normalizedGross.minVndGrossEquiv)
                    : "—"}
                  {" – "}
                  {salaryPreview.normalizedGross.maxVndGrossEquiv !== null
                    ? formatVnd(salaryPreview.normalizedGross.maxVndGrossEquiv)
                    : "—"}
                </p>
              ) : null}

              <p className="mt-2 text-xs text-[var(--text-muted)]">
                {t("jobs.salaryEstimateNote")}
              </p>
            </div>
          ) : null}

          <SalaryBenchmarkHint
            level={level}
            citySlug={citySlug}
            primarySkillSlug={primaryMustHaveSkillSlug}
            currentSalaryVndGrossMidpoint={currentSalaryVndGrossMidpoint}
            isNegotiable={isNegotiable}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("wsFull.jobForm.skillsCardTitle")}</CardTitle>
          <CardDescription>
            {t("wsFull.jobForm.skillsCardDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                <span>{t("jobs.mustHaveSkills")}</span>
                <span className="text-[var(--text-muted)] tabular-nums">
                  {mustHaveSkillIds.length}/15
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {mustHaveSkillIds.length === 0 ? (
                  <span className="text-xs text-[var(--text-muted)]">
                    {t("wsFull.jobForm.noMustHaveSkills")}
                  </span>
                ) : (
                  mustHaveSkillIds.map((id) => {
                    const skill = skillById.get(id);
                    if (!skill) return null;
                    return (
                      <Badge key={id} variant="default" className="gap-1 pr-1">
                        <span>{skill.name}</span>
                        <button
                          type="button"
                          onClick={() => toggleMustHaveSkill(id)}
                          aria-label={t("wsFull.jobForm.removeMustHaveAria", {
                            name: skill.name,
                          })}
                          className="rounded-full p-0.5 hover:bg-[var(--accent-primary)]/15"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </Badge>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                <span>{t("jobs.niceToHaveSkills")}</span>
                <span className="text-[var(--text-muted)] tabular-nums">
                  {niceToHaveSkillIds.length}/15
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {niceToHaveSkillIds.length === 0 ? (
                  <span className="text-xs text-[var(--text-muted)]">
                    {t("wsFull.jobForm.noNiceToHaveSkills")}
                  </span>
                ) : (
                  niceToHaveSkillIds.map((id) => {
                    const skill = skillById.get(id);
                    if (!skill) return null;
                    return (
                      <Badge key={id} variant="secondary" className="gap-1 pr-1">
                        <span>{skill.name}</span>
                        <button
                          type="button"
                          onClick={() => toggleNiceToHaveSkill(id)}
                          aria-label={t("wsFull.jobForm.removeNiceToHaveAria", {
                            name: skill.name,
                          })}
                          className="rounded-full p-0.5 hover:bg-[var(--border-default)]"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </Badge>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              aria-label={t("wsFull.jobForm.searchSkillsAria")}
              value={skillQuery}
              onChange={(e) => setSkillQuery(e.target.value)}
              placeholder={t("wsFull.jobForm.searchSkillsPlaceholder")}
              className="pl-9"
            />
          </div>

          <div className="grid max-h-56 gap-2 overflow-y-auto rounded-lg border border-[var(--border-default)] p-2 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSkills.length === 0 ? (
              <p className="col-span-full py-4 text-center text-xs text-[var(--text-muted)]">
                {t("wsFull.jobForm.noMatchingSkills")}
              </p>
            ) : (
              filteredSkills.map((skill) => {
                const isMust = mustHaveSkillIds.includes(skill.id);
                const isNice = niceToHaveSkillIds.includes(skill.id);
                return (
                  <div
                    key={skill.id}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors duration-150",
                      isMust
                        ? "border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)]/50"
                        : isNice
                          ? "border-[var(--border-strong)] bg-[var(--bg-subtle)]"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)]"
                    )}
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {skill.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => toggleMustHaveSkill(skill.id)}
                        aria-pressed={isMust}
                        className={cn(
                          "cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150",
                          isMust
                            ? "bg-[var(--accent-primary)] text-[var(--on-primary)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--border-default)]"
                        )}
                      >
                        {isMust ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                            {t("wsFull.jobForm.mustHaveButton")}
                          </span>
                        ) : (
                          t("wsFull.jobForm.mustHaveButton")
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleNiceToHaveSkill(skill.id)}
                        aria-pressed={isNice}
                        className={cn(
                          "cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150",
                          isNice
                            ? "bg-[var(--text-primary)] text-[var(--on-primary)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--border-default)]"
                        )}
                      >
                        {t("wsFull.jobForm.niceToHaveButton")}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      <AiJdAssistantPanel
        orgSlug={orgSlug}
        currentFormValues={{
          title,
          level,
          workingForm,
          citySlug,
          descriptionHtml,
          salaryCurrency,
          salaryType,
          salaryMin: isNegotiable ? null : parsedSalaryMin,
          salaryMax: isNegotiable ? null : parsedSalaryMax,
          isNegotiable,
          mustHaveSkillIds,
          niceToHaveSkillIds,
          benefits: benefitsText
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line.length > 0),
        }}
        onApplyGenerated={handleApplyAiJd}
        onAppendScreeningQuestions={screeningLocked ? undefined : handleAppendScreeningQuestions}
        existingQuestionTexts={questions
          .map((q) => q.questionText.trim())
          .filter((text) => text.length > 0)}
      />

      <Card>
        <CardHeader>
          <CardTitle>{t("wsFull.jobForm.descriptionCardTitle")}</CardTitle>
          <CardDescription>
            {t("wsFull.jobForm.descriptionCardDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-description">{t("jobs.descriptionTitle")} *</Label>
            <RichTextToolbarTextarea
              id="job-description"
              name="descriptionHtml"
              required
              minLength={10}
              rows={8}
              value={descriptionHtml}
              onChange={setDescriptionHtml}
              onBlur={() => markTouched("descriptionHtml")}
              ariaInvalid={descriptionInvalid}
              placeholder={t("wsFull.jobForm.descriptionPlaceholder")}
            />
            {descriptionInvalid ? (
              <p className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("wsFull.jobForm.descriptionMinError")}</span>
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="job-benefits">
              {t("jobs.benefitsTitle")} {t("wsFull.jobForm.benefitsPerLineHint")}
            </Label>
            <textarea
              id="job-benefits"
              name="benefits"
              rows={4}
              value={benefitsText}
              onChange={(e) => setBenefitsText(e.target.value)}
              placeholder={t("wsFull.jobForm.benefitsPlaceholder")}
              className={TEXTAREA_CLASS}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>{t("jobs.screeningBuilderTitle")}</CardTitle>
              {screeningLocked && initialJob ? (
                <Badge variant="warning" className="gap-1">
                  <Lock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {t("jobQuality.screeningLockedBadge", {
                      count: initialJob.applicationsCount,
                    })}
                  </span>
                </Badge>
              ) : null}
            </div>
            <CardDescription>
              {t("wsFull.jobForm.screeningDescription")}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addScreeningQuestion}
            disabled={screeningLocked || questions.length >= 15}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("jobs.addQuestion")}</span>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {screeningLocked && initialJob ? (
            <div
              role="status"
              data-testid="screening-locked-banner"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3.5 text-sm text-[var(--status-warning-text)]"
            >
              <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <div>
                <p className="font-semibold">{t("jobQuality.screeningLockedTitle")}</p>
                <p className="mt-0.5 text-xs leading-relaxed">
                  {t("jobQuality.screeningLockedDescription", {
                    count: initialJob.applicationsCount,
                  })}
                </p>
              </div>
            </div>
          ) : null}
          {questions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-strong)] p-6 text-center text-sm text-[var(--text-muted)]">
              {t("wsFull.jobForm.screeningEmpty", { addAction: t("jobs.addQuestion") })}
            </div>
          ) : (
            questions.map((question, index) => {
              const parsedOptions = parseOptionsLines(question.optionsText);
              return (
                <div
                  key={question.clientId}
                  className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                        {t("wsFull.jobForm.questionNumber", { index: index + 1 })}
                      </span>
                      {question.isKnockout ? (
                        <Badge variant="danger" className="gap-1">
                          <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("jobs.knockoutBadge")}</span>
                        </Badge>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={screeningLocked}
                      onClick={() => removeQuestion(question.clientId)}
                      aria-label={t("wsFull.jobForm.deleteQuestionAria", { index: index + 1 })}
                      className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("wsFull.common.delete")}</span>
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="flex flex-col gap-1.5 sm:col-span-2">
                      <Label htmlFor={`q-text-${question.clientId}`}>
                        {t("wsFull.jobForm.questionTextLabel")}
                      </Label>
                      <Input
                        id={`q-text-${question.clientId}`}
                        disabled={screeningLocked}
                        value={question.questionText}
                        onChange={(e) =>
                          updateQuestion(question.clientId, { questionText: e.target.value })
                        }
                        placeholder={t("wsFull.jobForm.questionTextPlaceholder")}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`q-type-${question.clientId}`}>
                        {t("wsFull.jobForm.answerTypeLabel")}
                      </Label>
                      <select
                        id={`q-type-${question.clientId}`}
                        disabled={screeningLocked}
                        value={question.answerType}
                        onChange={(e) =>
                          updateQuestion(question.clientId, {
                            answerType: e.target.value as ScreeningAnswerType,
                          })
                        }
                        className={SELECT_CLASS}
                      >
                        {SCREENING_ANSWER_TYPES.map((typeOption) => (
                          <option key={typeOption} value={typeOption}>
                            {t(SCREENING_TYPE_LABEL_KEYS[typeOption])}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {question.answerType === "single_choice" ? (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`q-options-${question.clientId}`}>
                        {t("wsFull.jobForm.optionsListLabel")}
                      </Label>
                      <textarea
                        id={`q-options-${question.clientId}`}
                        rows={3}
                        disabled={screeningLocked}
                        value={question.optionsText}
                        onChange={(e) =>
                          updateQuestion(question.clientId, { optionsText: e.target.value })
                        }
                        placeholder={t("wsFull.jobForm.optionsListPlaceholder")}
                        className={TEXTAREA_CLASS}
                      />
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-5 pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        disabled={screeningLocked}
                        checked={question.isRequired}
                        onChange={(e) =>
                          updateQuestion(question.clientId, { isRequired: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                      />
                      <span>{t("wsFull.jobForm.requiredAnswerLabel")}</span>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        disabled={screeningLocked}
                        checked={question.isKnockout}
                        onChange={(e) =>
                          updateQuestion(question.clientId, { isKnockout: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--status-danger)]"
                      />
                      <span>{t("wsFull.jobForm.enableKnockoutLabel")}</span>
                    </label>
                  </div>

                  {question.isKnockout ? (
                    <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--status-danger)]/20 bg-[var(--bg-surface)] p-3">
                      <Label htmlFor={`q-knockout-${question.clientId}`}>
                        {t("wsFull.jobForm.knockoutExpectedLabel")}
                      </Label>
                      {question.answerType === "yes_no" ? (
                        <select
                          id={`q-knockout-${question.clientId}`}
                          disabled={screeningLocked}
                          value={question.knockoutExpectedAnswer || "yes"}
                          onChange={(e) =>
                            updateQuestion(question.clientId, {
                              knockoutExpectedAnswer: e.target.value,
                            })
                          }
                          className={SELECT_CLASS}
                        >
                          <option value="yes">{t("wsFull.common.yesOption")}</option>
                          <option value="no">{t("wsFull.common.noOption")}</option>
                        </select>
                      ) : question.answerType === "single_choice" && parsedOptions.length > 0 ? (
                        <select
                          id={`q-knockout-${question.clientId}`}
                          disabled={screeningLocked}
                          value={question.knockoutExpectedAnswer}
                          onChange={(e) =>
                            updateQuestion(question.clientId, {
                              knockoutExpectedAnswer: e.target.value,
                            })
                          }
                          className={SELECT_CLASS}
                        >
                          <option value="">{t("wsFull.jobForm.selectExpectedPlaceholder")}</option>
                          {parsedOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          id={`q-knockout-${question.clientId}`}
                          disabled={screeningLocked}
                          value={question.knockoutExpectedAnswer}
                          onChange={(e) =>
                            updateQuestion(question.clientId, {
                              knockoutExpectedAnswer: e.target.value,
                            })
                          }
                          placeholder={
                            question.answerType === "number"
                              ? t("wsFull.jobForm.knockoutNumberPlaceholder")
                              : t("wsFull.jobForm.knockoutTextPlaceholder")
                          }
                        />
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] pt-4">
        <Link
          href={`/workspace/${orgSlug}/jobs`}
          className={buttonVariants({ variant: "outline" })}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("wsFull.jobForm.backToJobsList")}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("jobQuality.previewButton")}</span>
          </Button>

          <Button type="submit" variant={canPublishFromForm ? "outline" : "default"} disabled={isSubmitting}>
            <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>
              {submitIntent === "save"
                ? t("wsFull.common.saving")
                : mode === "create"
                  ? t("wsFull.jobForm.saveDraftButton")
                  : t("common.save")}
            </span>
          </Button>

          {canPublishFromForm ? (
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleSave(true)}
            >
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {checkingDuplicate
                  ? t("jobQuality.duplicateChecking")
                  : submitIntent === "publish"
                    ? t("wsFull.jobForm.publishing")
                    : t("wsFull.jobForm.saveAndPublishButton")}
              </span>
            </Button>
          ) : null}
        </div>
      </div>

      <JobCandidatePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        preview={livePreviewModel}
        usdToVndRate={usdToVndRate}
      />

      <Dialog open={duplicateDialogOpen} onOpenChange={setDuplicateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle
                className="h-4 w-4 text-[var(--status-warning)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("jobQuality.duplicateDialogTitle")}</span>
            </DialogTitle>
            <DialogDescription>{t("jobQuality.duplicateDialogDescription")}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 py-2">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              {t("jobQuality.duplicateDialogListLabel")}
            </p>
            <ul className="flex flex-col gap-1.5">
              {duplicateMatches.map((dup) => (
                <li
                  key={dup.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                >
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {dup.title}
                  </span>
                  <Badge
                    variant={dup.status === "published" ? "success" : "warning"}
                    className="shrink-0"
                  >
                    {dup.status === "published"
                      ? t("jobQuality.duplicateStatusPublished")
                      : t("jobQuality.duplicateStatusPending")}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              onClick={() => setDuplicateDialogOpen(false)}
            >
              {t("jobQuality.duplicateBackButton")}
            </Button>
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setDuplicateDialogOpen(false);
                void handleSave(true, { skipDuplicateCheck: true });
              }}
            >
              {t("jobQuality.duplicateProceedButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

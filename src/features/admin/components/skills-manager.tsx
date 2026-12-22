"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GitMerge,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
} from "lucide-react";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { SKILL_CATEGORIES, type SkillCategory } from "@/db/schema";
import {
  createSkillAction,
  deleteSkillAction,
  mergeSkillsAction,
  updateSkillAction,
} from "@/features/admin/ops-actions";
import type { AdminSkillItem } from "@/features/admin/ops-service";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export interface SkillsManagerProps {
  skills: AdminSkillItem[];
  allSkillsForMerge?: AdminSkillItem[];
  initialQuery?: string;
  initialCategory?: SkillCategory | "all";
  total?: number;
  page?: number;
  pageSize?: number;
  canManageDestructiveSkills?: boolean;
}

interface SkillFormState {
  mode: "create" | "edit";
  skillId?: string;
  name: string;
  canonicalSlug: string;
  slugTouched: boolean;
  category: SkillCategory;
  aliasesText: string;
  isFeaturedSeo: boolean;
  error: string | null;
}

interface MergeFormState {
  sourceSkillId: string;
  targetSkillId: string;
  error: string | null;
}

interface BannerFeedback {
  type: "success" | "error";
  message: string;
}

const SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:opacity-50";

function slugifySkillName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseAliasesInput(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function buildSkillsHref(params: {
  query?: string;
  category?: SkillCategory | "all";
  page?: number;
}): string {
  const qs = new URLSearchParams();
  if (params.query?.trim()) {
    qs.set("q", params.query.trim());
  }
  if (params.category && params.category !== "all") {
    qs.set("category", params.category);
  }
  if (params.page && params.page > 1) {
    qs.set("page", String(params.page));
  }
  const str = qs.toString();
  return str ? `/admin/skills?${str}` : "/admin/skills";
}

export function SkillsManager({
  skills,
  allSkillsForMerge,
  initialQuery = "",
  initialCategory = "all",
  total,
  page = 1,
  pageSize = 30,
  canManageDestructiveSkills = false,
}: SkillsManagerProps) {
  const t = useT();
  const router = useRouter();
  const categoryLabels = React.useMemo<Record<SkillCategory, string>>(
    () => ({
      language: t("adminUi.skillCatLanguage"),
      framework: t("adminUi.skillCatFramework"),
      database: t("adminUi.skillCatDatabase"),
      cloud_devops: "Cloud & DevOps",
      ai_data: t("adminUi.skillCatAiData"),
      mobile: "Mobile",
      qa: t("adminUi.skillCatQa"),
      architecture: t("adminUi.skillCatArchitecture"),
      other: t("adminUi.skillCatOther"),
    }),
    [t],
  );
  const isServerPaginated = total !== undefined;
  const [searchQuery, setSearchQuery] = React.useState(initialQuery);
  const [categoryFilter, setCategoryFilter] = React.useState<SkillCategory | "all">(
    initialCategory
  );
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<BannerFeedback | null>(null);
  const [skillDialog, setSkillDialog] = React.useState<SkillFormState | null>(null);
  const [mergeDialog, setMergeDialog] = React.useState<MergeFormState | null>(null);
  const [deleteConfirmSkill, setDeleteConfirmSkill] = React.useState<AdminSkillItem | null>(null);

  const mergePool = allSkillsForMerge ?? skills;
  const effectiveTotal = total ?? skills.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  const filteredSkills = React.useMemo(() => {
    if (isServerPaginated) {
      return skills;
    }
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return skills.filter((skill) => {
      if (categoryFilter !== "all" && skill.category !== categoryFilter) {
        return false;
      }
      if (!normalizedQuery) {
        return true;
      }
      const inName = skill.name.toLowerCase().includes(normalizedQuery);
      const inSlug = skill.canonicalSlug.toLowerCase().includes(normalizedQuery);
      const inAliases = skill.aliases.some((alias) =>
        alias.toLowerCase().includes(normalizedQuery)
      );
      return inName || inSlug || inAliases;
    });
  }, [isServerPaginated, skills, searchQuery, categoryFilter]);

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isServerPaginated) {
      router.push(
        buildSkillsHref({ query: searchQuery, category: categoryFilter, page: 1 })
      );
    }
  }

  function handleCategoryChange(nextCategory: SkillCategory | "all") {
    setCategoryFilter(nextCategory);
    if (isServerPaginated) {
      router.push(buildSkillsHref({ query: searchQuery, category: nextCategory, page: 1 }));
    }
  }

  function handleResetFilters() {
    setSearchQuery("");
    setCategoryFilter("all");
    if (isServerPaginated) {
      router.push("/admin/skills");
    }
  }

  function openCreateDialog() {
    setSkillDialog({
      mode: "create",
      name: "",
      canonicalSlug: "",
      slugTouched: false,
      category: "language",
      aliasesText: "",
      isFeaturedSeo: false,
      error: null,
    });
  }

  function openEditDialog(skill: AdminSkillItem) {
    setSkillDialog({
      mode: "edit",
      skillId: skill.id,
      name: skill.name,
      canonicalSlug: skill.canonicalSlug,
      slugTouched: true,
      category: skill.category,
      aliasesText: skill.aliases.join(", "),
      isFeaturedSeo: skill.isFeaturedSeo,
      error: null,
    });
  }

  function openMergeDialog(preselectedSourceId?: string) {
    if (!canManageDestructiveSkills) {
      return;
    }
    const sourceId = preselectedSourceId ?? mergePool[0]?.id ?? "";
    setMergeDialog({
      sourceSkillId: sourceId,
      targetSkillId: "",
      error: null,
    });
  }

  async function handleSubmitSkillForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!skillDialog) {
      return;
    }

    const name = skillDialog.name.trim();
    const canonicalSlug = skillDialog.canonicalSlug.trim().toLowerCase();
    const aliases = parseAliasesInput(skillDialog.aliasesText);

    if (!name || !canonicalSlug) {
      setSkillDialog({
        ...skillDialog,
        error: "Vui lòng nhập đầy đủ tên kỹ năng và canonical slug.",
      });
      return;
    }

    setBusyKey("skill-form");
    try {
      const result =
        skillDialog.mode === "create"
          ? await createSkillAction({
              name,
              canonicalSlug,
              category: skillDialog.category,
              aliases,
              isFeaturedSeo: skillDialog.isFeaturedSeo,
            })
          : await updateSkillAction({
              skillId: skillDialog.skillId ?? "",
              name,
              canonicalSlug,
              category: skillDialog.category,
              aliases,
              isFeaturedSeo: skillDialog.isFeaturedSeo,
            });

      if (!result.ok) {
        setSkillDialog({ ...skillDialog, error: result.error });
        return;
      }

      setSkillDialog(null);
      setFeedback({
        type: "success",
        message:
          skillDialog.mode === "create"
            ? `Đã thêm kỹ năng "${result.skill.name}" vào danh mục.`
            : `Đã cập nhật kỹ năng "${result.skill.name}".`,
      });
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmDeleteSkill() {
    if (!canManageDestructiveSkills || !deleteConfirmSkill) {
      return;
    }
    const skill = deleteConfirmSkill;
    setBusyKey(`delete-${skill.id}`);
    setFeedback(null);
    try {
      const result = await deleteSkillAction({ skillId: skill.id });
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        setDeleteConfirmSkill(null);
        return;
      }
      setDeleteConfirmSkill(null);
      setFeedback({
        type: "success",
        message: `Đã xóa kỹ năng "${skill.name}" khỏi danh mục.`,
      });
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmMerge(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageDestructiveSkills || !mergeDialog) {
      return;
    }

    if (!mergeDialog.sourceSkillId || !mergeDialog.targetSkillId) {
      setMergeDialog({
        ...mergeDialog,
        error: "Vui lòng chọn cả kỹ năng nguồn và kỹ năng đích.",
      });
      return;
    }

    if (mergeDialog.sourceSkillId === mergeDialog.targetSkillId) {
      setMergeDialog({
        ...mergeDialog,
        error: "Không thể gộp một kỹ năng vào chính nó.",
      });
      return;
    }

    setBusyKey("merge-form");
    try {
      const result = await mergeSkillsAction({
        sourceSkillId: mergeDialog.sourceSkillId,
        targetSkillId: mergeDialog.targetSkillId,
      });

      if (!result.ok) {
        setMergeDialog({ ...mergeDialog, error: result.error });
        return;
      }

      setMergeDialog(null);
      setFeedback({
        type: "success",
        message: `Đã gộp thành công vào "${result.targetSkill.name}" (${result.stats.migratedJobCount} tin chuyển tiếp, ${result.stats.deduplicatedJobCount} tin khử trùng).`,
      });
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  const selectedSourceSkill = mergeDialog
    ? mergePool.find((item) => item.id === mergeDialog.sourceSkillId) ?? null
    : null;
  const selectedTargetSkill = mergeDialog
    ? mergePool.find((item) => item.id === mergeDialog.targetSkillId) ?? null
    : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Tìm kiếm kỹ năng"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t("adminOps.searchSkillsPlaceholder")}
              className="pl-9"
            />
          </div>

          <div className="w-full sm:w-56">
            <select
              aria-label="Lọc theo nhóm kỹ năng"
              value={categoryFilter}
              onChange={(event) =>
                handleCategoryChange(event.target.value as SkillCategory | "all")
              }
              className={SELECT_CLASS}
            >
              <option value="all">Tất cả nhóm kỹ năng</option>
              {SKILL_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {categoryLabels[category]}
                </option>
              ))}
            </select>
          </div>

          {isServerPaginated ? (
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" variant="outline">
                <span>Lọc</span>
              </Button>
              {initialQuery || initialCategory !== "all" ? (
                <Button type="button" size="sm" variant="ghost" onClick={handleResetFilters}>
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Đặt lại</span>
                </Button>
              ) : null}
            </div>
          ) : null}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canManageDestructiveSkills || mergePool.length < 2}
            title={
              !canManageDestructiveSkills
                ? t("adminOps.superadminOnlySkillDestructive")
                : undefined
            }
            onClick={() => openMergeDialog()}
          >
            <GitMerge className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminOps.mergeSkillAction")}</span>
          </Button>

          <Button type="button" size="sm" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminOps.createSkillAction")}</span>
          </Button>
        </div>
      </div>

      {!canManageDestructiveSkills ? (
        <div
          role="note"
          className="flex items-start gap-2 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 px-4 py-2.5 text-xs font-medium text-[var(--accent-sky-text)]"
        >
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("adminOps.superadminOnlySkillDestructive")}</span>
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium",
            feedback.type === "error"
              ? "border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success)]/25 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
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

      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span className="tabular-nums">
          {isServerPaginated
            ? t("adminOps.paginationSummary", { page, totalPages, total: effectiveTotal })
            : `Hiển thị ${filteredSkills.length} / ${skills.length} kỹ năng`}
        </span>
      </div>

      {filteredSkills.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Tag className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Không tìm thấy kỹ năng nào phù hợp bộ lọc.
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Thử đổi từ khóa tìm kiếm hoặc tạo kỹ năng mới vào danh mục chuẩn hóa.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredSkills.map((skill) => {
            const isDeleting = busyKey === `delete-${skill.id}`;
            const canDelete = skill.jobReferencesCount === 0;

            return (
              <Card
                key={skill.id}
                className="transition-colors duration-150 hover:border-[var(--border-strong)]"
              >
                <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {skill.name}
                      </h2>
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        {skill.canonicalSlug}
                      </span>
                      <Badge variant="outline">{categoryLabels[skill.category]}</Badge>
                      {skill.isFeaturedSeo ? (
                        <Badge variant="sky" className="gap-1">
                          <VerifiedSealIcon className="h-3.5 w-3.5" />
                          <span>SEO nổi bật</span>
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="tabular-nums">
                        {skill.jobsCountCached} tin đang mở · {skill.jobReferencesCount} liên kết tin
                      </span>
                      {skill.aliases.length > 0 ? (
                        <span className="text-[var(--text-muted)]">
                          Bí danh:{" "}
                          <span className="font-mono text-[var(--text-secondary)]">
                            {skill.aliases.join(", ")}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Chưa có bí danh</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEditDialog(skill)}
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Sửa</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!canManageDestructiveSkills || mergePool.length < 2}
                      title={
                        !canManageDestructiveSkills
                          ? t("adminOps.superadminOnlySkillDestructive")
                          : undefined
                      }
                      onClick={() => openMergeDialog(skill.id)}
                    >
                      <GitMerge className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Gộp</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!canManageDestructiveSkills || !canDelete || isDeleting}
                      title={
                        !canManageDestructiveSkills
                          ? t("adminOps.superadminOnlySkillDestructive")
                          : canDelete
                            ? "Xóa kỹ năng chưa được dùng"
                            : "Kỹ năng đang gắn với tin tuyển dụng — hãy dùng Gộp kỹ năng"
                      }
                      onClick={() => {
                        if (canManageDestructiveSkills) {
                          setDeleteConfirmSkill(skill);
                        }
                      }}
                      className={
                        canManageDestructiveSkills && canDelete
                          ? "text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]"
                          : undefined
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Xóa</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {isServerPaginated && totalPages > 1 ? (
        <nav
          aria-label="Phân trang danh mục kỹ năng"
          className="flex items-center justify-between gap-2"
        >
          <Link
            href={buildSkillsHref({
              query: initialQuery,
              category: initialCategory,
              page: Math.max(1, page - 1),
            })}
            aria-disabled={page <= 1}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page <= 1 ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminOps.paginationPrev")}</span>
          </Link>

          <span className="text-xs text-[var(--text-secondary)] tabular-nums">
            {t("adminOps.paginationSummary", { page, totalPages, total: effectiveTotal })}
          </span>

          <Link
            href={buildSkillsHref({
              query: initialQuery,
              category: initialCategory,
              page: Math.min(totalPages, page + 1),
            })}
            aria-disabled={page >= totalPages}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page >= totalPages ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <span>{t("adminOps.paginationNext")}</span>
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </nav>
      ) : null}

      <Dialog
        open={skillDialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSkillDialog(null);
          }
        }}
      >
        <DialogContent>
          {skillDialog ? (
            <form onSubmit={handleSubmitSkillForm} className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>
                  {skillDialog.mode === "create"
                    ? t("adminOps.createSkillAction")
                    : `Chỉnh sửa kỹ năng: ${skillDialog.name}`}
                </DialogTitle>
                <DialogDescription>
                  Chuẩn hóa tên, slug và các bí danh (aliases) giúp tìm kiếm và bộ lọc kỹ năng chính xác hơn.
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="skill-name-input">Tên kỹ năng</Label>
                  <Input
                    id="skill-name-input"
                    value={skillDialog.name}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      setSkillDialog({
                        ...skillDialog,
                        name: nextName,
                        canonicalSlug:
                          skillDialog.mode === "create" && !skillDialog.slugTouched
                            ? slugifySkillName(nextName)
                            : skillDialog.canonicalSlug,
                        error: null,
                      });
                    }}
                    placeholder="VD: TypeScript, Spring Boot, Kubernetes..."
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="skill-slug-input">Canonical Slug</Label>
                  <Input
                    id="skill-slug-input"
                    value={skillDialog.canonicalSlug}
                    onChange={(event) =>
                      setSkillDialog({
                        ...skillDialog,
                        canonicalSlug: event.target.value,
                        slugTouched: true,
                        error: null,
                      })
                    }
                    placeholder="vd: spring-boot"
                    className="font-mono"
                    required
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="skill-category-select">Nhóm kỹ năng</Label>
                  <select
                    id="skill-category-select"
                    value={skillDialog.category}
                    onChange={(event) =>
                      setSkillDialog({
                        ...skillDialog,
                        category: event.target.value as SkillCategory,
                        error: null,
                      })
                    }
                    className={SELECT_CLASS}
                  >
                    {SKILL_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {categoryLabels[category]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="skill-aliases-input">
                    Bí danh / Aliases (phân tách bởi dấu phẩy)
                  </Label>
                  <Input
                    id="skill-aliases-input"
                    value={skillDialog.aliasesText}
                    onChange={(event) =>
                      setSkillDialog({
                        ...skillDialog,
                        aliasesText: event.target.value,
                        error: null,
                      })
                    }
                    placeholder="VD: ts, typescript-lang"
                  />
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={skillDialog.isFeaturedSeo}
                    onChange={(event) =>
                      setSkillDialog({
                        ...skillDialog,
                        isFeaturedSeo: event.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <span>Hiển thị nổi bật trên trang SEO kỹ năng</span>
                </label>

                {skillDialog.error ? (
                  <p
                    role="alert"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                  >
                    <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{skillDialog.error}</span>
                  </p>
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busyKey === "skill-form"}
                  onClick={() => setSkillDialog(null)}
                >
                  <span>{t("common.cancel")}</span>
                </Button>
                <Button type="submit" disabled={busyKey === "skill-form"}>
                  <span>
                    {skillDialog.mode === "create"
                      ? t("adminOps.createSkillAction")
                      : t("common.save")}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={mergeDialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMergeDialog(null);
          }
        }}
      >
        <DialogContent>
          {mergeDialog ? (
            <form onSubmit={handleConfirmMerge} className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>{t("adminOps.mergeDialogTitle")}</DialogTitle>
                <DialogDescription>
                  Toàn bộ tin tuyển dụng đang gắn kỹ năng này sẽ được chuyển đồng bộ sang kỹ năng
                  đích (ưu tiên giữ mức kỹ năng bắt buộc nếu trùng), gộp tên/slug/bí danh nguồn
                  vào kỹ năng đích và xóa bản ghi nguồn.
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="merge-source-select">{t("adminOps.mergeSourceLabel")}</Label>
                  <select
                    id="merge-source-select"
                    value={mergeDialog.sourceSkillId}
                    onChange={(event) => {
                      const nextSourceId = event.target.value;
                      setMergeDialog({
                        ...mergeDialog,
                        sourceSkillId: nextSourceId,
                        targetSkillId:
                          mergeDialog.targetSkillId === nextSourceId
                            ? ""
                            : mergeDialog.targetSkillId,
                        error: null,
                      });
                    }}
                    className={SELECT_CLASS}
                  >
                    {mergePool.map((skill) => (
                      <option key={skill.id} value={skill.id}>
                        {skill.name} ({skill.canonicalSlug}) — {skill.jobReferencesCount} tin
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="merge-target-select">{t("adminOps.mergeTargetLabel")}</Label>
                  <select
                    id="merge-target-select"
                    value={mergeDialog.targetSkillId}
                    onChange={(event) =>
                      setMergeDialog({
                        ...mergeDialog,
                        targetSkillId: event.target.value,
                        error: null,
                      })
                    }
                    className={SELECT_CLASS}
                  >
                    <option value="">-- Chọn kỹ năng đích cần giữ lại --</option>
                    {mergePool
                      .filter((skill) => skill.id !== mergeDialog.sourceSkillId)
                      .map((skill) => (
                        <option key={skill.id} value={skill.id}>
                          {skill.name} ({skill.canonicalSlug}) — {skill.jobReferencesCount} tin
                        </option>
                      ))}
                  </select>
                </div>

                {selectedSourceSkill &&
                selectedTargetSkill &&
                selectedSourceSkill.id !== selectedTargetSkill.id ? (
                  <div className="rounded-lg border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs text-[var(--status-warning-text)]">
                    Gộp <strong>{selectedSourceSkill.name}</strong> →{" "}
                    <strong>{selectedTargetSkill.name}</strong>. Kỹ năng nguồn sẽ bị xóa vĩnh viễn
                    và trở thành alias của kỹ năng đích.
                  </div>
                ) : null}

                {mergeDialog.error ? (
                  <p
                    role="alert"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                  >
                    <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{mergeDialog.error}</span>
                  </p>
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busyKey === "merge-form"}
                  onClick={() => setMergeDialog(null)}
                >
                  <span>{t("common.cancel")}</span>
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={
                    busyKey === "merge-form" ||
                    !mergeDialog.sourceSkillId ||
                    !mergeDialog.targetSkillId ||
                    mergeDialog.sourceSkillId === mergeDialog.targetSkillId
                  }
                >
                  <GitMerge className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("adminOps.mergeConfirmAction")}</span>
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteConfirmSkill !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteConfirmSkill(null);
          }
        }}
      >
        <DialogContent>
          {deleteConfirmSkill ? (
            <div className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>Xác nhận xóa kỹ năng</DialogTitle>
                <DialogDescription>
                  Bạn có chắc chắn muốn xóa vĩnh viễn kỹ năng{" "}
                  <strong className="text-[var(--text-primary)]">{deleteConfirmSkill.name}</strong>{" "}
                  (<span className="font-mono">{deleteConfirmSkill.canonicalSlug}</span>) khỏi danh
                  mục chuẩn hóa? Hành động này không thể hoàn tác.
                </DialogDescription>
              </DialogHeader>

              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busyKey === `delete-${deleteConfirmSkill.id}`}
                  onClick={() => setDeleteConfirmSkill(null)}
                >
                  <span>{t("common.cancel")}</span>
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busyKey === `delete-${deleteConfirmSkill.id}`}
                  onClick={handleConfirmDeleteSkill}
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Xác nhận xóa</span>
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

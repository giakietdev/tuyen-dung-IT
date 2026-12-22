import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Tag } from "lucide-react";
import { SkillsManager } from "@/features/admin/components/skills-manager";
import { listSkillsAdminFilterSchema } from "@/features/admin/ops-schemas";
import {
  listSkillsForAdmin,
  listSkillsForAdminPaginated,
} from "@/features/admin/ops-service";
import {
  ForbiddenError,
  requirePlatformAdmin,
  UnauthorizedError,
} from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: `${t("adminOps.navSkills")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AdminSkillsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ q?: string; category?: string; page?: string }>;
}>) {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Fskills");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const canManageDestructiveSkills = session.user.platformRole === "superadmin";

  const rawParams = await searchParams;
  const parsed = listSkillsAdminFilterSchema.safeParse({
    query: rawParams.q,
    category: rawParams.category,
    page: rawParams.page,
    pageSize: 30,
  });

  const initialQuery = parsed.success ? parsed.data.query ?? "" : "";
  const initialCategory = parsed.success ? parsed.data.category ?? "all" : "all";
  const page = parsed.success ? parsed.data.page : 1;

  const [skillsResult, allSkillsForMerge] = await Promise.all([
    listSkillsForAdminPaginated({
      query: initialQuery || undefined,
      category: initialCategory,
      page,
      pageSize: 30,
    }),
    listSkillsForAdmin({ limit: 500 }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-start gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <Tag
            className="mt-0.5 h-6 w-6 shrink-0 text-[var(--accent-sky)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("adminOps.skillsTitle")}</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("adminOps.skillsSubtitle")}
        </p>
      </div>

      <SkillsManager
        skills={skillsResult.items}
        allSkillsForMerge={allSkillsForMerge}
        initialQuery={initialQuery}
        initialCategory={initialCategory}
        total={skillsResult.total}
        page={skillsResult.page}
        pageSize={skillsResult.pageSize}
        canManageDestructiveSkills={canManageDestructiveSkills}
      />
    </div>
  );
}

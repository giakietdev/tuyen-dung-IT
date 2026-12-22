import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { members, organizations } from "@/db/schema";
import { ForbiddenError, requireSession, UnauthorizedError } from "@/features/auth/guards";
import { resolveDefaultPostLoginPath } from "@/features/auth/post-login";
import { getServerI18n } from "@/lib/i18n-server";
import { appendWelcomeQuery, WELCOME_QUERY_PARAM } from "@/lib/welcome-splash";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("authUi.pages.postLoginTitle"),
    robots: {
      index: false,
      follow: false,
    },
  };
}

interface PostLoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PostLoginPage({ searchParams }: PostLoginPageProps) {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in");
    }
    if (error instanceof ForbiddenError) {
      redirect("/auth/sign-in");
    }
    throw error;
  }

  const [firstOrg] = await db
    .select({
      slug: organizations.slug,
    })
    .from(members)
    .innerJoin(organizations, eq(organizations.id, members.organizationId))
    .where(
      and(
        eq(members.userId, session.user.id),
        isNull(organizations.deletedAt),
        isNull(organizations.bannedAt),
      ),
    )
    .orderBy(asc(members.createdAt), asc(organizations.name))
    .limit(1);

  const target = resolveDefaultPostLoginPath({
    platformRole: session.user.platformRole,
    twoFactorEnabled: session.user.twoFactorEnabled,
    firstOrgSlug: firstOrg?.slug ?? null,
  });

  const params = await searchParams;
  const rawWelcome = params[WELCOME_QUERY_PARAM];
  const hasWelcome =
    rawWelcome === "1" || (Array.isArray(rawWelcome) && rawWelcome.includes("1"));

  redirect(hasWelcome ? appendWelcomeQuery(target) : target);
}

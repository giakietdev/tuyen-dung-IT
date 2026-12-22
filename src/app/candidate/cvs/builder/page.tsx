import type { Metadata } from "next";
import { requireSession } from "@/features/auth/guards";
import { saveBuiltCvToVaultAction } from "@/features/candidate/cvs/actions";
import { getCvBuilderInitialData } from "@/features/candidate/cvs/builder-service";
import { CvBuilderStudio } from "@/features/candidate/cvs/components/cv-builder-studio";
import { CV_TEMPLATE_IDS, type CvTemplateId } from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("cvBuilder.pageTitle"),
    robots: {
      index: false,
      follow: false,
    },
  };
}

function parseTemplateParam(raw: string | string[] | undefined): CvTemplateId | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) {
    return undefined;
  }
  return (CV_TEMPLATE_IDS as readonly string[]).includes(value)
    ? (value as CvTemplateId)
    : undefined;
}

function parseSingleParam(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export default async function CandidateCvBuilderPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, searchParams] = await Promise.all([requireSession(), props.searchParams]);
  const jobSlug = parseSingleParam(searchParams.jobSlug);
  const templateId = parseTemplateParam(searchParams.template);

  const initialData = await getCvBuilderInitialData(session.user.id, {
    jobSlug,
    templateId,
  });

  return (
    <CvBuilderStudio
      initialData={initialData}
      onSaveToVault={saveBuiltCvToVaultAction}
    />
  );
}

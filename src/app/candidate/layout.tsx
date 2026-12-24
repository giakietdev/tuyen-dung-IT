import * as React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LocaleNamespaceProvider } from "@/components/i18n/locale-provider";
import { CandidateShell } from "@/components/layouts/candidate-shell";
import { ForbiddenError, requireSession, UnauthorizedError } from "@/features/auth/guards";
import { getUnreadNotificationsCount } from "@/features/notifications/service";
import { CANDIDATE_CLIENT_NAMESPACES } from "@/lib/i18n-namespaces";
import { getClientMessages, getServerI18n } from "@/lib/i18n-server";
import { WELCOME_HEADER_NAME } from "@/lib/welcome-splash";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CandidateLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fcandidate");
    }
    if (error instanceof ForbiddenError) {
      const { t } = await getServerI18n();
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 text-center">
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t("candidateUi.pages.accountSuspended")}
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  const [reqHeaders, initialUnreadNotificationsCount, candidateMessages] = await Promise.all([
    headers(),
    getUnreadNotificationsCount(session.user.id),
    getClientMessages(CANDIDATE_CLIENT_NAMESPACES),
  ]);
  const initialWelcomeOpen = reqHeaders.get(WELCOME_HEADER_NAME) === "1";

  return (
    <LocaleNamespaceProvider messages={candidateMessages}>
      <CandidateShell
        user={{
          name: session.user.name,
          email: session.user.email,
        }}
        initialWelcomeOpen={initialWelcomeOpen}
        initialUnreadNotificationsCount={initialUnreadNotificationsCount}
      >
        {children}
      </CandidateShell>
    </LocaleNamespaceProvider>
  );
}

import * as React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CandidateShell } from "@/components/layouts/candidate-shell";
import { ForbiddenError, requireSession, UnauthorizedError } from "@/features/auth/guards";
import { getUnreadNotificationsCount } from "@/features/notifications/service";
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
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 text-center">
          <h1 className="text-xl font-bold text-[var(--text-primary)]">Tài khoản bị tạm khóa</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  const [reqHeaders, initialUnreadNotificationsCount] = await Promise.all([
    headers(),
    getUnreadNotificationsCount(session.user.id),
  ]);
  const initialWelcomeOpen = reqHeaders.get(WELCOME_HEADER_NAME) === "1";

  return (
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
  );
}

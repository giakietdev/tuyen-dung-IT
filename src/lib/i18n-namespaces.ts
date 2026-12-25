import type { MessageNamespace, MessageSlice } from "@/lib/i18n-core";

/**
 * Single Source of Truth mapping each Next.js App Router layout boundary to the
 * exact client i18n slices it ships over RSC props.
 *
 * RootLayout passes `ROOT_CLIENT_NAMESPACES` once on initial document load
 * (<= 95 KB raw VI, ~20 KB brotli). Portal layouts overlay only their own
 * namespaces via `<LocaleNamespaceProvider>`.
 */
export const ROOT_CLIENT_NAMESPACES = [
  "common",
  "nav",
  "footer",
  "shellUi",
  "motion",
  "miscFull",
  "home",
  "homeUi",
  "publicUi",
  "jobs",
  "companies",
  "compare",
  "copilot",
  "copilotUi",
  "recommendations",
  "salaryPage",
  "salaryBenchmark",
  "reviews",
  "map",
  "apply",
  "cvVault",
  "jdCvFit",
  "engagement",
  "jobAlerts",
  "staticPages",
  "staticUi",
  "cvBuilder",
  "candidate",
  // Public-route subsets of `candidateUi` consumed by `/search` (`JobAlertForm`)
  // and `/jobs/[slug]` (`ApplyJobDrawer`, `JdCvFitPanel`), avoiding shipping the
  // full 32 KB `candidateUi` dictionary to anonymous public visitors.
  "candidateUi.alerts",
  "candidateUi.applications.aiConsentCheckboxAria",
  "candidateUi.applications.answerNo",
  "candidateUi.applications.answerYes",
  "candidateUi.applications.applySuccessSubtext",
  "candidateUi.applications.blockedConfirmRequiredError",
  "candidateUi.applications.fitHigh",
  "candidateUi.applications.fitLow",
  "candidateUi.applications.fitMedium",
  "candidateUi.applications.numberPlaceholder",
  "candidateUi.applications.pdplRequiredError",
  "candidateUi.applications.piiRedactedBadge",
  "candidateUi.applications.reapplyFromPrefix",
  "candidateUi.applications.selectAnswerPlaceholder",
  "candidateUi.applications.selectCvForJobAria",
  "candidateUi.applications.textAnswerPlaceholder",
  "candidateUi.applications.viewApplicationTimeline",
] as const satisfies readonly MessageSlice[];

export const AUTH_CLIENT_NAMESPACES = [
  "auth",
  "authUi",
  "securityHub",
] as const satisfies readonly MessageNamespace[];

export const CANDIDATE_CLIENT_NAMESPACES = [
  "candidate",
  "candidateUi",
  "candidateProfile",
  "cvBuilder",
  "cvAutofill",
  "githubSync",
  "securityHub",
  "authUi",
  "applications",
  "scheduling",
  "offer",
  "chat",
  "invites",
  "interviewPrep",
  "privacy",
  "privacyOps",
  "notifications",
] as const satisfies readonly MessageNamespace[];

export const WORKSPACE_CLIENT_NAMESPACES = [
  "workspace",
  "workspaceUi",
  "wsFull",
  "ats",
  "jobQuality",
  "aiJd",
  "aiScreening",
  "aiDrafter",
  "jobAnalytics",
  "verification",
  "vietqr",
  "scorecard",
  "talentPool",
  "applications",
  "scheduling",
  "offer",
  "chat",
  "notifications",
  "securityHub",
  "candidateUi",
  "invites",
] as const satisfies readonly MessageNamespace[];

export const ADMIN_CLIENT_NAMESPACES = [
  "adminUi",
  "adminFull",
  "adminOps",
  "adminSettings",
  "adminUsers",
  "adminSanctions",
  "adminStepUp",
  "adminAi",
  "moderation",
  "securityWarnings",
  "verification",
  "vietqrAdmin",
  "notifications",
  "securityHub",
] as const satisfies readonly MessageNamespace[];

export const EMPLOYERS_CLIENT_NAMESPACES = [
  "employersPage",
] as const satisfies readonly MessageNamespace[];

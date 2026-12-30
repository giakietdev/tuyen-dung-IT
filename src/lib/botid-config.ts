export interface BotIdProtectedRoute {
  readonly path: string;
  readonly method: "POST";
  readonly advancedOptions: {
    readonly checkLevel: "basic";
  };
}

/**
 * Pure client-safe list of routes protected by Vercel BotID Basic.
 * Keep ZERO server-only imports in this module so `src/instrumentation-client.ts`
 * can import it directly without pulling server bundles into the client.
 */
export const BOTID_PROTECTED_ROUTES = [
  { path: "/api/ai/copilot", method: "POST", advancedOptions: { checkLevel: "basic" as const } },
  {
    path: "/api/auth/sign-up/email",
    method: "POST",
    advancedOptions: { checkLevel: "basic" as const },
  },
  { path: "/api/auth/sign-in/*", method: "POST", advancedOptions: { checkLevel: "basic" as const } },
  {
    path: "/api/auth/email-otp/*",
    method: "POST",
    advancedOptions: { checkLevel: "basic" as const },
  },
  {
    path: "/api/auth/forget-password",
    method: "POST",
    advancedOptions: { checkLevel: "basic" as const },
  },
  {
    path: "/api/auth/request-password-reset",
    method: "POST",
    advancedOptions: { checkLevel: "basic" as const },
  },
  {
    path: "/api/auth/send-verification-email",
    method: "POST",
    advancedOptions: { checkLevel: "basic" as const },
  },
  { path: "/contact", method: "POST", advancedOptions: { checkLevel: "basic" as const } },
  { path: "/search", method: "POST", advancedOptions: { checkLevel: "basic" as const } },
  {
    path: "/candidate/alerts",
    method: "POST",
    advancedOptions: { checkLevel: "basic" as const },
  },
  { path: "/jobs/*", method: "POST", advancedOptions: { checkLevel: "basic" as const } },
] as const;

const EXACT_PROTECTED_AUTH_PATHS: ReadonlySet<string> = new Set([
  "/api/auth/sign-up/email",
  "/api/auth/forget-password",
  "/api/auth/request-password-reset",
  "/api/auth/send-verification-email",
]);

const PREFIX_PROTECTED_AUTH_PATHS = ["/api/auth/sign-in/", "/api/auth/email-otp/"] as const;

/**
 * Checks whether a normalized pathname matches one of the 6 BotID-protected
 * Better Auth POST endpoints.
 */
export function isBotIdProtectedAuthPath(normalizedPath: string): boolean {
  if (EXACT_PROTECTED_AUTH_PATHS.has(normalizedPath)) {
    return true;
  }

  return PREFIX_PROTECTED_AUTH_PATHS.some((prefix) => normalizedPath.startsWith(prefix));
}

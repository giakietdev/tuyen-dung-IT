import { type NextRequest, NextResponse } from "next/server";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import { auth } from "@/lib/auth";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

/**
 * Issues a short-lived (15m) ES256 JWT for Supabase Realtime private channels.
 * Requires a verified, non-banned Better Auth session.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireSession({ headers: request.headers });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Authentication required", code: "UNAUTHORIZED" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let tokenResult: Awaited<ReturnType<typeof auth.api.getToken>>;
  try {
    tokenResult = await auth.api.getToken({
      headers: request.headers,
    });
  } catch (error) {
    const statusCode =
      error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    if (statusCode === 403) {
      return NextResponse.json(
        { error: "Account is no longer active or has been suspended", code: "ACCOUNT_INACTIVE" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Failed to mint realtime token", code: "TOKEN_ERROR" },
      { status: statusCode === 401 ? 401 : 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!tokenResult?.token) {
    return NextResponse.json(
      { error: "Failed to mint realtime token", code: "TOKEN_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      token: tokenResult.token,
      expiresIn: 15 * 60,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

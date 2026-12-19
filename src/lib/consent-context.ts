import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env";

export interface RequestConsentMeta {
  ipHash: string | null;
  userAgent: string | null;
}

const MAX_USER_AGENT_LEN = 512;

function extractClientIp(reqHeaders?: Headers): string | null {
  if (!reqHeaders) {
    return null;
  }

  // Prioritize Vercel edge-injected client IP to prevent x-forwarded-for spoofing (P2-02)
  const vercelForwarded = reqHeaders.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const firstIp = vercelForwarded.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const forwarded = reqHeaders.get("x-forwarded-for");
  if (forwarded) {
    const firstIp = forwarded.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const realIp = reqHeaders.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const cfIp = reqHeaders.get("cf-connecting-ip")?.trim();
  if (cfIp) {
    return cfIp;
  }

  return null;
}

/**
 * Extracts privacy-safe request metadata for append-only PDPL `data_consent_logs`.
 * Never stores raw IP addresses — hashes with BETTER_AUTH_SECRET via HMAC-SHA256.
 */
export function extractRequestConsentMeta(reqHeaders?: Headers): RequestConsentMeta {
  const clientIp = extractClientIp(reqHeaders);
  const ipHash = clientIp
    ? crypto
        .createHmac("sha256", getServerEnv().BETTER_AUTH_SECRET)
        .update(clientIp)
        .digest("hex")
    : null;

  const rawUa = reqHeaders?.get("user-agent")?.trim();
  const userAgent = rawUa ? rawUa.slice(0, MAX_USER_AGENT_LEN) : null;

  return { ipHash, userAgent };
}

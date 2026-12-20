import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { extractTrustedClientIp } from "@/lib/request-ip";

export interface RequestConsentMeta {
  ipHash: string | null;
  userAgent: string | null;
}

const MAX_USER_AGENT_LEN = 512;

/**
 * Extracts privacy-safe request metadata for append-only PDPL `data_consent_logs` and `audit_logs`.
 * Never stores raw IP addresses — hashes with BETTER_AUTH_SECRET via HMAC-SHA256.
 */
export function extractRequestConsentMeta(reqHeaders?: Headers): RequestConsentMeta {
  const clientIp = extractTrustedClientIp(reqHeaders);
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

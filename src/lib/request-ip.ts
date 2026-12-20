/**
 * Single Source of Truth for extracting a trusted client IP from HTTP headers.
 *
 * Precedence:
 * 1. `x-vercel-forwarded-for` (first valid IP — always overwritten by Vercel Edge)
 * 2. `cf-connecting-ip` (Cloudflare edge-injected client IP)
 * 3. `x-real-ip` (reverse-proxy real client IP)
 * 4. `x-forwarded-for` (rightmost valid non-empty IP — resists leftmost client spoofing)
 */

const MAX_IP_HEADER_TOKEN_LENGTH = 64;
const IPV4_OCTET_REGEX = /^(?:0|[1-9]\d{0,2})$/;
const IPV6_HEX_GROUP_REGEX = /^[0-9a-fA-F]{1,4}$/;
const BRACKETED_IPV6_REGEX = /^\[([^\]]+)\](?::(\d{1,5}))?$/;
const IPV4_WITH_PORT_REGEX = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/;

function isValidPort(rawPort: string): boolean {
  const port = Number(rawPort);
  return Number.isInteger(port) && port >= 1 && port <= 65_535;
}

function isValidIpv4(candidate: string): boolean {
  const parts = candidate.split(".");
  if (parts.length !== 4) {
    return false;
  }

  for (const part of parts) {
    if (!IPV4_OCTET_REGEX.test(part)) {
      return false;
    }
    if (Number(part) > 255) {
      return false;
    }
  }

  return true;
}

function countIpv6HalfGroups(half: string, allowEmbeddedIpv4: boolean): number | null {
  if (half === "") {
    return 0;
  }

  const parts = half.split(":");
  let groupCount = 0;

  for (let idx = 0; idx < parts.length; idx += 1) {
    const segment = parts[idx] ?? "";
    const isLast = idx === parts.length - 1;
    if (allowEmbeddedIpv4 && isLast && segment.includes(".")) {
      if (!isValidIpv4(segment)) {
        return null;
      }
      groupCount += 2;
      continue;
    }

    if (!IPV6_HEX_GROUP_REGEX.test(segment)) {
      return null;
    }
    groupCount += 1;
  }

  return groupCount;
}

function isValidIpv6(candidate: string): boolean {
  if (!candidate.includes(":") || candidate.length > 45) {
    return false;
  }

  // Reject zone identifiers or unexpected characters.
  if (!/^[0-9a-fA-F:.]+$/.test(candidate)) {
    return false;
  }

  const doubleColonParts = candidate.split("::");
  if (doubleColonParts.length > 2) {
    return false;
  }

  if (doubleColonParts.length === 1) {
    const total = countIpv6HalfGroups(doubleColonParts[0] ?? "", true);
    return total === 8;
  }

  const leftCount = countIpv6HalfGroups(doubleColonParts[0] ?? "", false);
  const rightCount = countIpv6HalfGroups(doubleColonParts[1] ?? "", true);
  if (leftCount === null || rightCount === null) {
    return false;
  }

  return leftCount + rightCount < 8;
}

function normalizeValidIp(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim().replace(/^"+|"+$/g, "");
  if (!trimmed || trimmed.length > MAX_IP_HEADER_TOKEN_LENGTH) {
    return null;
  }

  if (trimmed.startsWith("[")) {
    const match = BRACKETED_IPV6_REGEX.exec(trimmed);
    if (!match) {
      return null;
    }
    const innerIp = match[1] ?? "";
    const port = match[2];
    if (port !== undefined && !isValidPort(port)) {
      return null;
    }
    return isValidIpv6(innerIp) ? innerIp : null;
  }

  const ipv4WithPortMatch = IPV4_WITH_PORT_REGEX.exec(trimmed);
  if (ipv4WithPortMatch) {
    const host = ipv4WithPortMatch[1] ?? "";
    const port = ipv4WithPortMatch[2] ?? "";
    return isValidPort(port) && isValidIpv4(host) ? host : null;
  }

  if (isValidIpv4(trimmed) || isValidIpv6(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Extracts a validated, spoofing-resistant client IP address from request headers.
 * Returns `null` when headers are absent or contain no valid IP literal.
 */
export function extractTrustedClientIp(reqHeaders?: Headers): string | null {
  if (!reqHeaders) {
    return null;
  }

  const vercelForwarded = reqHeaders.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    for (const entry of vercelForwarded.split(",")) {
      const validIp = normalizeValidIp(entry);
      if (validIp) {
        return validIp;
      }
    }
  }

  const cfIp = normalizeValidIp(reqHeaders.get("cf-connecting-ip"));
  if (cfIp) {
    return cfIp;
  }

  const realIp = normalizeValidIp(reqHeaders.get("x-real-ip"));
  if (realIp) {
    return realIp;
  }

  const forwardedFor = reqHeaders.get("x-forwarded-for");
  if (forwardedFor) {
    const entries = forwardedFor.split(",");
    for (let idx = entries.length - 1; idx >= 0; idx -= 1) {
      const validIp = normalizeValidIp(entries[idx]);
      if (validIp) {
        return validIp;
      }
    }
  }

  return null;
}

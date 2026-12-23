import crypto from "node:crypto";

export type DeviceType = "desktop" | "mobile" | "tablet" | "unknown";

export interface UserAgentSummary {
  browser: string;
  os: string;
  deviceType: DeviceType;
  label: string;
}

const IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/;
const IPV6_HEX_GROUP_RE = /^[0-9a-f]{1,4}$/i;

function detectBrowser(ua: string): string {
  if (/\b(?:Edg|EdgA|EdgiOS|Edge)\//i.test(ua)) return "Edge";
  if (/\b(?:OPR|Opera)\//i.test(ua) || /\bOpera\b/i.test(ua)) return "Opera";
  if (/\b(?:Firefox|FxiOS)\//i.test(ua)) return "Firefox";
  if (/\bSamsungBrowser\//i.test(ua)) return "Samsung Internet";
  if (/\b(?:Chrome|CriOS)\//i.test(ua)) return "Chrome";
  if (/\bSafari\//i.test(ua)) return "Safari";
  return "Unknown";
}

function detectOsAndDevice(ua: string): { os: string; deviceType: DeviceType } {
  if (/\biPad\b/i.test(ua)) {
    return { os: "iPadOS", deviceType: "tablet" };
  }
  if (/\b(?:iPhone|iPod)\b/i.test(ua)) {
    return { os: "iOS", deviceType: "mobile" };
  }
  if (/\bAndroid\b/i.test(ua)) {
    const isMobile = /\bMobile\b/i.test(ua);
    return { os: "Android", deviceType: isMobile ? "mobile" : "tablet" };
  }
  if (/\bWindows\b/i.test(ua)) {
    return { os: "Windows", deviceType: "desktop" };
  }
  if (/\b(?:Macintosh|Mac OS X|Mac_PowerPC)\b/i.test(ua)) {
    return { os: "macOS", deviceType: "desktop" };
  }
  if (/\bCrOS\b/i.test(ua)) {
    return { os: "ChromeOS", deviceType: "desktop" };
  }
  if (/\bLinux\b/i.test(ua)) {
    return { os: "Linux", deviceType: "desktop" };
  }
  return { os: "Unknown", deviceType: "unknown" };
}

/**
 * Pure TypeScript User-Agent parser (zero external packages).
 * Produces concise, locale-neutral labels such as `"Chrome · Windows"` or `"Safari · iOS"`.
 */
export function parseUserAgentSummary(userAgent: string | null | undefined): UserAgentSummary {
  const ua = userAgent?.trim() ?? "";
  if (!ua) {
    return { browser: "Unknown", os: "Unknown", deviceType: "unknown", label: "Unknown" };
  }

  const browser = detectBrowser(ua);
  const { os, deviceType } = detectOsAndDevice(ua);

  let label = "Unknown";
  if (browser !== "Unknown" && os !== "Unknown") {
    label = `${browser} · ${os}`;
  } else if (browser !== "Unknown") {
    label = browser;
  } else if (os !== "Unknown") {
    label = os;
  }

  return { browser, os, deviceType, label };
}

function parseIpv4Octets(candidate: string): string[] | null {
  const parts = candidate.split(".");
  if (parts.length !== 4) {
    return null;
  }
  for (const part of parts) {
    if (!IPV4_OCTET_RE.test(part) || Number(part) > 255) {
      return null;
    }
  }
  return parts;
}

function expandIpv6Groups(candidate: string): string[] | null {
  if (!candidate.includes(":") || candidate.length > 45 || !/^[0-9a-fA-F:]+$/.test(candidate)) {
    return null;
  }
  const halves = candidate.split("::");
  if (halves.length > 2) {
    return null;
  }

  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];

  if (halves.length === 1 && left.length !== 8) {
    return null;
  }
  if (halves.length === 2 && left.length + right.length >= 8) {
    return null;
  }

  for (const group of [...left, ...right]) {
    if (!IPV6_HEX_GROUP_RE.test(group)) {
      return null;
    }
  }

  const fillCount = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  const full = [...left, ...Array<string>(fillCount).fill("0"), ...right];
  return full.map((g) => g.toLowerCase().replace(/^0+(?=[0-9a-f])/i, ""));
}

/**
 * Masks an IPv4 address to `/24` (`a.b.c.xxx`) or an IPv6 address to `/48` (`g1:g2:g3::`).
 * Returns `null` when input is empty or not a valid IP literal.
 */
export function maskIpAddress(ip: string | null | undefined): string | null {
  if (!ip) {
    return null;
  }

  let normalized = ip.trim().replace(/^"+|"+$/g, "");
  if (!normalized) {
    return null;
  }

  // Strip bracketed IPv6 with optional port: `[2001:db8::1]:443`
  const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(normalized);
  if (bracketed?.[1]) {
    normalized = bracketed[1];
  } else {
    // Strip IPv4 port: `14.161.22.5:12345`
    const ipv4Port = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(normalized);
    if (ipv4Port?.[1]) {
      normalized = ipv4Port[1];
    }
  }

  // Unwrap IPv4-mapped IPv6 `::ffff:a.b.c.d`
  const v4Mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(normalized);
  if (v4Mapped?.[1]) {
    normalized = v4Mapped[1];
  }

  const ipv4Octets = parseIpv4Octets(normalized);
  if (ipv4Octets) {
    return `${ipv4Octets[0]}.${ipv4Octets[1]}.${ipv4Octets[2]}.xxx`;
  }

  const ipv6Groups = expandIpv6Groups(normalized);
  if (ipv6Groups) {
    return `${ipv6Groups[0]}:${ipv6Groups[1]}:${ipv6Groups[2]}::`;
  }

  return null;
}

/**
 * Computes a deterministic SHA-256 device fingerprint from parsed UA fields and masked IP prefix.
 */
export function computeDeviceFingerprint(
  userAgent: string | null | undefined,
  ip: string | null | undefined,
): string {
  const summary = parseUserAgentSummary(userAgent);
  const maskedIp = maskIpAddress(ip) ?? "unknown-ip";
  return crypto
    .createHash("sha256")
    .update(`${summary.browser}|${summary.os}|${summary.deviceType}|${maskedIp}`)
    .digest("hex");
}

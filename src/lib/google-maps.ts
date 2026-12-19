import { getLocationBySlug } from "@/lib/locations";

export const GOOGLE_MAPS_EMBED_HOSTS: ReadonlySet<string> = new Set([
  "www.google.com",
  "maps.google.com",
  "www.google.com.vn",
  "maps.google.com.vn",
]);

export const GOOGLE_MAPS_SHORTLINK_HOSTS: ReadonlySet<string> = new Set([
  "maps.app.goo.gl",
  "goo.gl",
]);

// Matches ASCII control characters (0x00-0x1F and 0x7F) to prevent header/HTML/URL smuggling.
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

// Extracts the `src` attribute from a pasted Google Maps `<iframe ... src="...">` snippet.
const IFRAME_TAG_RE = /<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))[^>]*>/i;

const MAX_GOOGLE_MAPS_INPUT_LENGTH = 2048;

export type GoogleMapsValidationResult =
  | {
      ok: true;
      normalizedUrl: string;
      parsedUrl: URL;
      isShortlink: boolean;
      isDirectEmbed: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export type MapLocationSource =
  | "google_maps_embed"
  | "google_maps_link"
  | "address_fallback"
  | "branch_override"
  | "remote"
  | "none";

export interface CompanyMapLocationInput {
  name: string;
  address?: string | null;
  citySlug?: string | null;
  googleMapsUrl?: string | null;
}

export interface JobBranchMapLocationInput {
  workingForm?: string | null;
  citySlug?: string | null;
  address?: string | null;
  organization: CompanyMapLocationInput;
}

export interface ResolvedMapLocation {
  mode: "map" | "remote" | "empty";
  displayAddress: string | null;
  cityLabel: string | null;
  embedUrl: string | null;
  directionsUrl: string | null;
  source: MapLocationSource;
  isBranchOverride: boolean;
}

function decodeHtmlAmpersands(raw: string): string {
  return raw
    .replace(/&amp;/gi, "&")
    .replace(/&#38;/g, "&")
    .replace(/&#x26;/gi, "&");
}

function isEmbedPathname(pathname: string): boolean {
  return pathname === "/maps/embed" || pathname.startsWith("/maps/embed/");
}

function isMapsSubdomainHost(hostname: string): boolean {
  return hostname === "maps.google.com" || hostname === "maps.google.com.vn";
}

function isAllowedGoogleMapsPath(hostname: string, pathname: string): boolean {
  // Strictly block prefix bypasses like `/maps/embedevil` on all hosts.
  if (pathname.startsWith("/maps/embed") && !isEmbedPathname(pathname)) {
    return false;
  }

  if (
    pathname === "/maps" ||
    pathname === "/maps/" ||
    isEmbedPathname(pathname) ||
    pathname.startsWith("/maps/place/") ||
    pathname.startsWith("/maps/search/") ||
    pathname.startsWith("/maps/dir/") ||
    pathname.startsWith("/maps/@")
  ) {
    return true;
  }

  // `maps.google.com/?q=...` uses root pathname `/`, whereas `www.google.com/` is web search.
  if (isMapsSubdomainHost(hostname) && pathname === "/") {
    return true;
  }

  return false;
}

/**
 * Checks whether a parsed URL is already a safe, embeddable Google Maps iframe URL
 * locked strictly to the 4 allowed Google Maps hosts and embed paths/params.
 */
function isStrictGoogleMapsEmbedUrl(parsedUrl: URL): boolean {
  if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
    return false;
  }
  const hostname = parsedUrl.hostname.toLowerCase();
  if (!GOOGLE_MAPS_EMBED_HOSTS.has(hostname)) {
    return false;
  }

  const { pathname, searchParams } = parsedUrl;
  if (isEmbedPathname(pathname)) {
    return true;
  }

  const isLegacyMapsRoot =
    pathname === "/maps" ||
    pathname === "/maps/" ||
    (isMapsSubdomainHost(hostname) && pathname === "/");

  if (isLegacyMapsRoot && searchParams.get("output") === "embed") {
    return Boolean(
      searchParams.get("q")?.trim() ||
        searchParams.get("ll")?.trim() ||
        searchParams.get("pb")?.trim()
    );
  }

  return false;
}

/**
 * Extracts a clean HTTPS URL from either a raw Google Maps link or a pasted `<iframe src="...">`
 * snippet. Decodes HTML `&amp;` entities BEFORE calling `new URL()`, and rejects control chars,
 * embedded credentials (`username`/`password`), and non-`https:` protocols.
 */
export function extractGoogleMapsUrl(rawInput: string | null | undefined): string | null {
  if (typeof rawInput !== "string") {
    return null;
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_GOOGLE_MAPS_INPUT_LENGTH) {
    return null;
  }

  if (CONTROL_CHAR_RE.test(trimmed)) {
    return null;
  }

  let candidate = trimmed;
  if (trimmed.toLowerCase().includes("<iframe")) {
    const match = IFRAME_TAG_RE.exec(trimmed);
    const extracted = match?.[1] ?? match?.[2] ?? match?.[3];
    if (!extracted) {
      return null;
    }
    candidate = decodeHtmlAmpersands(extracted.trim());
  } else {
    candidate = decodeHtmlAmpersands(trimmed);
  }

  if (candidate.length === 0 || CONTROL_CHAR_RE.test(candidate)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }

  return parsed.toString();
}

/**
 * Validates raw HR input (URL or `<iframe>` snippet) against an explicit allowlist of Google Maps
 * hosts & paths. Strictly rejects wildcard hosts (`sites.google.com`, `script.google.com`),
 * `javascript:` URIs, prefix bypasses (`/maps/embedevil`), and never calls `fetch()` (0 SSRF).
 */
export function validateGoogleMapsInput(
  rawInput: string | null | undefined
): GoogleMapsValidationResult {
  const extracted = extractGoogleMapsUrl(rawInput);
  if (!extracted) {
    return {
      ok: false,
      error:
        "Liên kết Google Maps không hợp lệ. Vui lòng dán URL https:// từ Google Maps hoặc mã nhúng <iframe> hợp lệ.",
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(extracted);
  } catch {
    return {
      ok: false,
      error: "Không thể phân tích liên kết Google Maps.",
    };
  }

  const hostname = parsedUrl.hostname.toLowerCase();

  if (GOOGLE_MAPS_SHORTLINK_HOSTS.has(hostname)) {
    if (hostname === "goo.gl") {
      if (!parsedUrl.pathname.startsWith("/maps/") || parsedUrl.pathname.length <= "/maps/".length) {
        return {
          ok: false,
          error: "Liên kết rút gọn goo.gl phải thuộc đường dẫn /maps/ của Google Maps.",
        };
      }
    } else if (parsedUrl.pathname.length <= 1) {
      return {
        ok: false,
        error: "Liên kết rút gọn maps.app.goo.gl không đầy đủ.",
      };
    }

    return {
      ok: true,
      normalizedUrl: parsedUrl.toString(),
      parsedUrl,
      isShortlink: true,
      isDirectEmbed: false,
    };
  }

  if (GOOGLE_MAPS_EMBED_HOSTS.has(hostname)) {
    if (!isAllowedGoogleMapsPath(hostname, parsedUrl.pathname)) {
      return {
        ok: false,
        error:
          "Đường dẫn Google Maps không hợp lệ. Vui lòng dùng liên kết chia sẻ hoặc mã nhúng từ Google Maps.",
      };
    }

    return {
      ok: true,
      normalizedUrl: parsedUrl.toString(),
      parsedUrl,
      isShortlink: false,
      isDirectEmbed: isStrictGoogleMapsEmbedUrl(parsedUrl),
    };
  }

  return {
    ok: false,
    error:
      "Chỉ chấp nhận liên kết từ Google Maps (google.com/maps, maps.google.com, maps.app.goo.gl).",
  };
}

function extractQueryFromGoogleMapsUrl(parsedUrl: URL): string | null {
  const qParam = parsedUrl.searchParams.get("q")?.trim();
  if (qParam) {
    return qParam;
  }

  const queryParam = parsedUrl.searchParams.get("query")?.trim();
  if (queryParam) {
    return queryParam;
  }

  const placeMatch = /^\/maps\/place\/([^/]+)/.exec(parsedUrl.pathname);
  if (placeMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
      if (decoded.length > 0) {
        return decoded;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Builds a CSP-safe Google Maps `embedUrl` locked strictly to the 4 allowed Google Maps hosts.
 * - Preserves direct `/maps/embed` or `/maps?...&output=embed` URLs.
 * - For shortlinks (`maps.app.goo.gl`, `goo.gl`) or plain addresses, generates a zero-billing
 *   `https://www.google.com/maps?q=<encoded>&output=embed` URL without ever calling `fetch()`.
 */
export function buildSafeGoogleMapsEmbedUrl(
  parsedUrl: URL | null,
  fallbackQuery?: string | null
): string | null {
  if (parsedUrl && isStrictGoogleMapsEmbedUrl(parsedUrl)) {
    return parsedUrl.toString();
  }

  const trimmedFallback = fallbackQuery?.trim() || null;

  if (parsedUrl) {
    const hostname = parsedUrl.hostname.toLowerCase();
    if (GOOGLE_MAPS_EMBED_HOSTS.has(hostname) && isAllowedGoogleMapsPath(hostname, parsedUrl.pathname)) {
      const extractedQuery = extractQueryFromGoogleMapsUrl(parsedUrl) ?? trimmedFallback;
      if (extractedQuery) {
        return `https://www.google.com/maps?q=${encodeURIComponent(extractedQuery)}&output=embed`;
      }
    }
  }

  if (trimmedFallback) {
    return `https://www.google.com/maps?q=${encodeURIComponent(trimmedFallback)}&output=embed`;
  }

  return null;
}

function buildSafeGoogleMapsDirectionsUrl(
  parsedUrl: URL | null,
  fallbackQuery?: string | null
): string | null {
  const trimmedFallback = fallbackQuery?.trim() || null;

  if (parsedUrl && !isEmbedPathname(parsedUrl.pathname)) {
    const hostname = parsedUrl.hostname.toLowerCase();
    const isAllowedShortlink =
      GOOGLE_MAPS_SHORTLINK_HOSTS.has(hostname) &&
      (hostname !== "goo.gl" || parsedUrl.pathname.startsWith("/maps/"));
    const isAllowedStandard =
      GOOGLE_MAPS_EMBED_HOSTS.has(hostname) &&
      isAllowedGoogleMapsPath(hostname, parsedUrl.pathname);

    if (isAllowedShortlink || isAllowedStandard) {
      return parsedUrl.toString();
    }
  }

  if (trimmedFallback) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmedFallback)}`;
  }

  if (parsedUrl && isStrictGoogleMapsEmbedUrl(parsedUrl)) {
    return parsedUrl.toString();
  }

  return null;
}

function resolveNonNationwideCityLabel(citySlug: string | null | undefined): string | null {
  if (!citySlug) {
    return null;
  }
  const location = getLocationBySlug(citySlug);
  if (!location || location.isNationwide) {
    return null;
  }
  return location.name;
}

function formatDisplayAddress(address: string | null, cityLabel: string | null): string | null {
  if (address && cityLabel) {
    if (address.toLowerCase().includes(cityLabel.toLowerCase())) {
      return address;
    }
    return `${address}, ${cityLabel}`;
  }
  return address ?? cityLabel;
}

// Strips parenthetical remote annotations (e.g., "(Remote)", "(Remote toàn quốc)",
// "(Làm việc từ xa)") from addresses when building Google Maps embed/directions queries,
// while preserving the raw string in `displayAddress` for UI display.
const REMOTE_ANNOTATION_RE =
  /\s*\(\s*(?:remote(?:\s+[^()]{0,40})?|(?:làm\s+việc\s+từ\s+xa|lam\s+viec\s+tu\s+xa)(?:\s+[^()]{0,40})?)\s*\)/gi;

function stripRemoteAnnotationsForMapsQuery(address: string | null): string | null {
  if (!address) {
    return null;
  }
  const cleaned = address
    .replace(REMOTE_ANNOTATION_RE, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s*,\s*,+/g, ",")
    .replace(/^[\s,-]+|[\s,-]+$/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function buildFallbackSearchQuery(
  companyName: string | null | undefined,
  address: string | null,
  cityLabel: string | null
): string | null {
  const queryAddress = stripRemoteAnnotationsForMapsQuery(address);
  if (!queryAddress && !cityLabel) {
    return null;
  }

  const parts: string[] = [];
  const trimmedName = companyName?.trim();
  if (trimmedName) {
    parts.push(trimmedName);
  }
  if (queryAddress) {
    parts.push(queryAddress);
  }
  if (cityLabel && (!queryAddress || !queryAddress.toLowerCase().includes(cityLabel.toLowerCase()))) {
    parts.push(cityLabel);
  }

  return parts.length > 0 ? parts.join(", ") : null;
}

function normalizeAddressForComparison(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Resolves the HQ map configuration for a company profile page or workspace preview.
 * Omits `cityLabel` whenever `getLocationBySlug(citySlug)?.isNationwide === true`.
 */
export function resolveCompanyMapLocation(org: CompanyMapLocationInput): ResolvedMapLocation {
  const cityLabel = resolveNonNationwideCityLabel(org.citySlug);
  const trimmedAddress = org.address?.trim() || null;
  const displayAddress = formatDisplayAddress(trimmedAddress, cityLabel);
  const fallbackQuery = buildFallbackSearchQuery(org.name, trimmedAddress, cityLabel);

  const validation = org.googleMapsUrl ? validateGoogleMapsInput(org.googleMapsUrl) : null;

  if (validation?.ok) {
    const embedUrl = buildSafeGoogleMapsEmbedUrl(validation.parsedUrl, fallbackQuery);
    const directionsUrl = buildSafeGoogleMapsDirectionsUrl(validation.parsedUrl, fallbackQuery);

    if (embedUrl || directionsUrl) {
      return {
        mode: "map",
        displayAddress: displayAddress ?? (org.name.trim() || null),
        cityLabel,
        embedUrl,
        directionsUrl,
        source: validation.isDirectEmbed ? "google_maps_embed" : "google_maps_link",
        isBranchOverride: false,
      };
    }
  }

  if (fallbackQuery) {
    const embedUrl = buildSafeGoogleMapsEmbedUrl(null, fallbackQuery);
    const directionsUrl = buildSafeGoogleMapsDirectionsUrl(null, fallbackQuery);
    return {
      mode: "map",
      displayAddress,
      cityLabel,
      embedUrl,
      directionsUrl,
      source: "address_fallback",
      isBranchOverride: false,
    };
  }

  return {
    mode: "empty",
    displayAddress: null,
    cityLabel: null,
    embedUrl: null,
    directionsUrl: null,
    source: "none",
    isBranchOverride: false,
  };
}

/**
 * Resolves the branch-aware map configuration for a job detail page.
 * Fixes the v1 HQ-pinning bug:
 * 1. Remote jobs with no explicit office address render a clean Remote card (never pin HQ).
 * 2. Jobs with a different non-nationwide `citySlug` OR a different `address` than HQ
 *    completely ignore `job.organization.googleMapsUrl` and target the branch address/city.
 * 3. Otherwise inherits `resolveCompanyMapLocation(job.organization)`.
 */
export function resolveJobBranchMapLocation(job: JobBranchMapLocationInput): ResolvedMapLocation {
  const jobAddress = job.address?.trim() || null;

  if (job.workingForm === "remote" && !jobAddress) {
    return {
      mode: "remote",
      displayAddress: "Làm việc từ xa (Remote)",
      cityLabel: null,
      embedUrl: null,
      directionsUrl: null,
      source: "remote",
      isBranchOverride: false,
    };
  }

  const jobCitySlug = job.citySlug?.trim().toLowerCase() || null;
  const orgCitySlug = job.organization.citySlug?.trim().toLowerCase() || null;
  const jobCityLabel = resolveNonNationwideCityLabel(jobCitySlug);
  const jobIsNationwide = Boolean(jobCitySlug && getLocationBySlug(jobCitySlug)?.isNationwide);
  const orgIsNationwide = Boolean(orgCitySlug && getLocationBySlug(orgCitySlug)?.isNationwide);

  const hasDifferentCity = Boolean(
    orgCitySlug && !orgIsNationwide && jobCitySlug && !jobIsNationwide && jobCitySlug !== orgCitySlug
  );
  const hasDifferentAddress = Boolean(
    jobAddress &&
      normalizeAddressForComparison(jobAddress) !==
        normalizeAddressForComparison(job.organization.address)
  );

  if (hasDifferentCity || hasDifferentAddress) {
    const branchCityLabel =
      jobCityLabel ??
      (jobIsNationwide ? null : resolveNonNationwideCityLabel(job.organization.citySlug));
    const displayAddress = formatDisplayAddress(jobAddress, branchCityLabel);
    const branchQuery = buildFallbackSearchQuery(
      job.organization.name,
      jobAddress,
      branchCityLabel
    );

    if (branchQuery) {
      return {
        mode: "map",
        displayAddress,
        cityLabel: branchCityLabel,
        embedUrl: buildSafeGoogleMapsEmbedUrl(null, branchQuery),
        directionsUrl: buildSafeGoogleMapsDirectionsUrl(null, branchQuery),
        source: "branch_override",
        isBranchOverride: true,
      };
    }
  }

  return resolveCompanyMapLocation(job.organization);
}

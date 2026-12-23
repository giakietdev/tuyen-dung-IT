// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleNewDeviceLoginAlert,
  resetInMemoryDeviceAlertStore,
} from "@/features/auth/new-device-alert";
import {
  NEW_DEVICE_ALERT_DEDUPE_SECONDS,
  NEW_DEVICE_SEEN_TTL_SECONDS,
} from "@/lib/constants";
import {
  computeDeviceFingerprint,
  maskIpAddress,
  parseUserAgentSummary,
} from "@/lib/user-agent";

const CHROME_WIN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
const EDGE_WIN_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0";
const SAFARI_IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1";
const SAFARI_IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1";
const FIREFOX_LINUX_UA =
  "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0";
const ANDROID_MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36";
const ANDROID_TABLET_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

describe("v2.14-A user-agent parsing, IP masking, and device fingerprinting", () => {
  it("parses major desktop, mobile, tablet, and unknown User-Agent strings accurately", () => {
    expect(parseUserAgentSummary(CHROME_WIN_UA)).toEqual({
      browser: "Chrome",
      os: "Windows",
      deviceType: "desktop",
      label: "Chrome · Windows",
    });

    // Edge includes Chrome/Safari tokens — must detect Edge first
    expect(parseUserAgentSummary(EDGE_WIN_UA)).toEqual({
      browser: "Edge",
      os: "Windows",
      deviceType: "desktop",
      label: "Edge · Windows",
    });

    expect(parseUserAgentSummary(SAFARI_IOS_UA)).toEqual({
      browser: "Safari",
      os: "iOS",
      deviceType: "mobile",
      label: "Safari · iOS",
    });

    expect(parseUserAgentSummary(SAFARI_IPAD_UA)).toEqual({
      browser: "Safari",
      os: "iPadOS",
      deviceType: "tablet",
      label: "Safari · iPadOS",
    });

    expect(parseUserAgentSummary(FIREFOX_LINUX_UA)).toEqual({
      browser: "Firefox",
      os: "Linux",
      deviceType: "desktop",
      label: "Firefox · Linux",
    });

    expect(parseUserAgentSummary(ANDROID_MOBILE_UA)).toEqual({
      browser: "Chrome",
      os: "Android",
      deviceType: "mobile",
      label: "Chrome · Android",
    });

    expect(parseUserAgentSummary(ANDROID_TABLET_UA)).toEqual({
      browser: "Chrome",
      os: "Android",
      deviceType: "tablet",
      label: "Chrome · Android",
    });

    expect(parseUserAgentSummary(null)).toEqual({
      browser: "Unknown",
      os: "Unknown",
      deviceType: "unknown",
      label: "Unknown",
    });
  });

  it("masks IPv4 to /24 and IPv6 to /48 while rejecting malformed addresses", () => {
    expect(maskIpAddress("14.161.22.98")).toBe("14.161.22.xxx");
    expect(maskIpAddress("14.161.22.98:54321")).toBe("14.161.22.xxx");
    expect(maskIpAddress("::ffff:103.28.36.7")).toBe("103.28.36.xxx");

    expect(maskIpAddress("2001:0db8:85a3:0000:0000:8a2e:0370:7334")).toBe("2001:db8:85a3::");
    expect(maskIpAddress("2001:ee0:4f12:1234::5")).toBe("2001:ee0:4f12::");
    expect(maskIpAddress("[2001:ee0:4f12::9]:443")).toBe("2001:ee0:4f12::");

    expect(maskIpAddress("")).toBeNull();
    expect(maskIpAddress(null)).toBeNull();
    expect(maskIpAddress("not-an-ip")).toBeNull();
    expect(maskIpAddress("999.1.2.3")).toBeNull();
  });

  it("produces stable SHA-256 fingerprints within the same masked subnet and changes across devices", () => {
    const fp1 = computeDeviceFingerprint(CHROME_WIN_UA, "14.161.22.10");
    const fp2 = computeDeviceFingerprint(CHROME_WIN_UA, "14.161.22.244");
    const fpOtherSubnet = computeDeviceFingerprint(CHROME_WIN_UA, "14.161.23.10");
    const fpOtherBrowser = computeDeviceFingerprint(EDGE_WIN_UA, "14.161.22.10");

    expect(fp1).toMatch(/^[a-f0-9]{64}$/);
    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fpOtherSubnet);
    expect(fp1).not.toBe(fpOtherBrowser);
  });
});

describe("v2.14-A handleNewDeviceLoginAlert", () => {
  beforeEach(() => {
    resetInMemoryDeviceAlertStore();
    vi.restoreAllMocks();
  });

  it("skips alerting within the 2-minute signup grace window while seeding seen_device", async () => {
    const now = new Date("2026-04-10T10:01:00.000Z");
    const createdAt = new Date("2026-04-10T10:00:00.000Z"); // 1 min ago (< 2m)
    const insertNotification = vi.fn(async () => undefined);
    const sendMail = vi.fn(async () => undefined);

    const first = await handleNewDeviceLoginAlert(
      { userId: "user-1", userAgent: CHROME_WIN_UA, ipAddress: "14.161.22.10" },
      {
        now: () => now,
        findUser: async () => ({
          id: "user-1",
          email: "dev@vnitjobs.me",
          name: "Nguyen Dev",
          createdAt,
        }),
        insertNotification,
        sendMail,
      },
    );

    expect(first.status).toBe("skipped_signup_grace");
    expect(insertNotification).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();

    // Later login (> 2m after signup) on the SAME device should be treated as already seen
    const later = new Date("2026-04-10T11:00:00.000Z");
    const second = await handleNewDeviceLoginAlert(
      { userId: "user-1", userAgent: CHROME_WIN_UA, ipAddress: "14.161.22.99" },
      {
        now: () => later,
        findUser: async () => ({
          id: "user-1",
          email: "dev@vnitjobs.me",
          name: "Nguyen Dev",
          createdAt,
        }),
        insertNotification,
        sendMail,
      },
    );

    expect(second.status).toBe("already_seen");
    expect(insertNotification).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends hybrid notification + email on new device, then dedupes 30d seen and 24h alert", async () => {
    const now = new Date("2026-04-10T12:00:00.000Z");
    const createdAt = new Date("2026-04-01T00:00:00.000Z");
    const insertNotification = vi.fn(async () => undefined);
    const sendMail = vi.fn(async () => undefined);
    const seenKeys = new Map<string, number>();

    const claimSetNx = vi.fn(async (key: string, ttlSeconds: number) => {
      if (seenKeys.has(key)) return false;
      seenKeys.set(key, ttlSeconds);
      return true;
    });

    const first = await handleNewDeviceLoginAlert(
      { userId: "user-2", userAgent: SAFARI_IOS_UA, ipAddress: "14.161.22.45" },
      {
        now: () => now,
        appOrigin: "https://vnitjobs.me",
        findUser: async () => ({
          id: "user-2",
          email: "candidate@vnitjobs.me",
          name: "Tran Candidate",
          createdAt,
        }),
        claimSetNx,
        insertNotification,
        sendMail,
      },
    );

    expect(first).toMatchObject({
      status: "alerted",
      notificationSent: true,
      emailSent: true,
    });
    expect(insertNotification).toHaveBeenCalledTimes(1);
    expect(insertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-2",
        type: "security.new_device_login",
        actionUrl: "/candidate/settings/security",
      }),
    );
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "candidate@vnitjobs.me",
      }),
    );

    const fp = computeDeviceFingerprint(SAFARI_IOS_UA, "14.161.22.45");
    expect(seenKeys.get(`vnitjobs:seen_device:user-2:${fp}`)).toBe(NEW_DEVICE_SEEN_TTL_SECONDS);
    expect(seenKeys.get(`vnitjobs:new_device_alert:user-2:${fp}`)).toBe(
      NEW_DEVICE_ALERT_DEDUPE_SECONDS,
    );

    // Repeat login on same device hits 30d seen_device dedupe
    const second = await handleNewDeviceLoginAlert(
      { userId: "user-2", userAgent: SAFARI_IOS_UA, ipAddress: "14.161.22.100" },
      {
        now: () => now,
        findUser: async () => ({
          id: "user-2",
          email: "candidate@vnitjobs.me",
          name: "Tran Candidate",
          createdAt,
        }),
        claimSetNx,
        insertNotification,
        sendMail,
      },
    );
    expect(second.status).toBe("already_seen");

    // Simulate seen_device evicted while 24h alert dedupe key still exists
    seenKeys.delete(`vnitjobs:seen_device:user-2:${fp}`);
    const third = await handleNewDeviceLoginAlert(
      { userId: "user-2", userAgent: SAFARI_IOS_UA, ipAddress: "14.161.22.45" },
      {
        now: () => now,
        findUser: async () => ({
          id: "user-2",
          email: "candidate@vnitjobs.me",
          name: "Tran Candidate",
          createdAt,
        }),
        claimSetNx,
        insertNotification,
        sendMail,
      },
    );
    expect(third.status).toBe("alert_deduped");
    expect(insertNotification).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("fails open without throwing when Redis, DB notification, or mail provider errors", async () => {
    const now = new Date("2026-04-10T12:00:00.000Z");
    const createdAt = new Date("2026-04-01T00:00:00.000Z");

    // Mail throws, notification still succeeds and hook resolves
    const insertNotification = vi.fn(async () => undefined);
    const failingMail = vi.fn(async () => {
      throw new Error("Resend 503 outage");
    });

    const partialResult = await handleNewDeviceLoginAlert(
      { userId: "user-3", userAgent: CHROME_WIN_UA, ipAddress: "14.161.22.1" },
      {
        now: () => now,
        findUser: async () => ({
          id: "user-3",
          email: "resilient@vnitjobs.me",
          name: "Resilient User",
          createdAt,
        }),
        insertNotification,
        sendMail: failingMail,
      },
    );

    expect(partialResult).toMatchObject({
      status: "alerted",
      notificationSent: true,
      emailSent: false,
    });

    // Hard failure in claimSetNx still resolves fail-open with status "error"
    const hardFailResult = await handleNewDeviceLoginAlert(
      { userId: "user-3", userAgent: EDGE_WIN_UA, ipAddress: "14.161.22.1" },
      {
        now: () => now,
        findUser: async () => ({
          id: "user-3",
          email: "resilient@vnitjobs.me",
          name: "Resilient User",
          createdAt,
        }),
        claimSetNx: async () => {
          throw new Error("Redis crashed");
        },
        insertNotification,
        sendMail: failingMail,
      },
    );

    expect(hardFailResult).toEqual({ status: "error" });
  });
});

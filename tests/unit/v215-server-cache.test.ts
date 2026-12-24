// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAINTENANCE_RAM_CACHE_TTL_MS } from "@/lib/constants";

const headersMock = vi.fn<() => Promise<Headers>>();
const getSessionMock = vi.fn();

vi.mock("next/headers", () => ({
  headers: () => headersMock(),
}));

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: (...args: unknown[]) => getSessionMock(...args),
    },
  },
}));

const VIETNAMESE_DIACRITIC_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

const ROUTE_SKELETONS = [
  {
    relPath: "src/app/search/loading.tsx",
    load: () => import("@/app/search/loading"),
  },
  {
    relPath: "src/app/jobs/[slug]/loading.tsx",
    load: () => import("@/app/jobs/[slug]/loading"),
  },
  {
    relPath: "src/app/companies/loading.tsx",
    load: () => import("@/app/companies/loading"),
  },
  {
    relPath: "src/app/companies/[slug]/loading.tsx",
    load: () => import("@/app/companies/[slug]/loading"),
  },
  {
    relPath: "src/app/salary/loading.tsx",
    load: () => import("@/app/salary/loading"),
  },
  {
    relPath: "src/app/candidate/loading.tsx",
    load: () => import("@/app/candidate/loading"),
  },
  {
    relPath: "src/app/workspace/[orgSlug]/loading.tsx",
    load: () => import("@/app/workspace/[orgSlug]/loading"),
  },
  {
    relPath: "src/app/admin/loading.tsx",
    load: () => import("@/app/admin/loading"),
  },
] as const;

describe("v2.15 Server Cache, Anonymous Fast-Path & Route Skeletons", () => {
  beforeEach(() => {
    headersMock.mockReset();
    getSessionMock.mockReset();
  });

  it("short-circuits getOptionalRequestSession() to null without calling auth.api.getSession when no session cookie is present", async () => {
    headersMock.mockResolvedValue(new Headers({ cookie: "vnitjobs_locale=vi" }));

    const { getOptionalRequestSession } = await import("@/lib/request-session");
    const session = await getOptionalRequestSession();

    expect(session).toBeNull();
    expect(getSessionMock).not.toHaveBeenCalled();
  });

  it("calls auth.api.getSession() when a Better Auth session cookie is present", async () => {
    const reqHeaders = new Headers({
      cookie: "better-auth.session_token=test-token-123",
    });
    const fakeSession = {
      session: { id: "sess-1", userId: "user-1" },
      user: { id: "user-1", email: "dev@vnitjobs.me", name: "Dev User" },
    };
    headersMock.mockResolvedValue(reqHeaders);
    getSessionMock.mockResolvedValue(fakeSession);

    const { getOptionalRequestSession } = await import("@/lib/request-session");
    const session = await getOptionalRequestSession();

    expect(session).toEqual(fakeSession);
    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(getSessionMock).toHaveBeenCalledWith({ headers: reqHeaders });
  });

  it("returns null safely when auth.api.getSession() throws", async () => {
    headersMock.mockResolvedValue(
      new Headers({ cookie: "__Secure-better-auth.session_token=secure-token-123" })
    );
    getSessionMock.mockRejectedValue(new Error("Redis unavailable"));

    const { getOptionalRequestSession } = await import("@/lib/request-session");
    const session = await getOptionalRequestSession();

    expect(session).toBeNull();
    expect(getSessionMock).toHaveBeenCalledTimes(1);
  });

  it("raises MAINTENANCE_RAM_CACHE_TTL_MS to 30_000ms", () => {
    expect(MAINTENANCE_RAM_CACHE_TTL_MS).toBe(30_000);
  });

  it("verifies all 8 route loading.tsx skeletons exist, render cleanly without client JS or Vietnamese diacritics", async () => {
    expect(ROUTE_SKELETONS).toHaveLength(8);

    for (const entry of ROUTE_SKELETONS) {
      const absPath = path.resolve(process.cwd(), entry.relPath);
      expect(fs.existsSync(absPath), `Missing ${entry.relPath}`).toBe(true);

      const source = fs.readFileSync(absPath, "utf8");
      expect(source).not.toMatch(/["']use client["']/);
      expect(VIETNAMESE_DIACRITIC_RE.test(source)).toBe(false);

      const mod = await entry.load();
      expect(typeof mod.default).toBe("function");

      const html = renderToStaticMarkup(React.createElement(mod.default));
      expect(html).toContain("animate-pulse");
      expect(VIETNAMESE_DIACRITIC_RE.test(html)).toBe(false);
    }
  });
});

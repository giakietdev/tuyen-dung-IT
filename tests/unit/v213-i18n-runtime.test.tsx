import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  LOCALE_COOKIE_NAME,
  createTranslator,
  getIntlLocale,
  normalizeLocale,
  translate,
  type Locale,
} from "@/lib/i18n";
import { formatCityLabel, getLocationBySlug, getLocationDisplayName } from "@/lib/locations";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import { getPortfolioDemoBadgeLabel } from "@/lib/demo-showcase";
import { formatAuditAction, formatAuditTargetType } from "@/features/admin/audit-formatters";
import { getModerationReasonPresets } from "@/features/admin/ai-types";
import { translateAuthError } from "@/features/auth/error-messages";
import { getCvTemplateLabels } from "@/features/candidate/cvs/builder-types";
import { CV_TEMPLATE_IDS } from "@/lib/constants";
import { LocaleProvider } from "@/components/i18n/locale-provider";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { PublicShell } from "@/components/layouts/public-shell";
import { CandidateShell } from "@/components/layouts/candidate-shell";
import { copilotRequestSchema, runCareerCopilot } from "@/features/ai/copilot";

const mockCookieSet = vi.fn();
const mockCookieGet = vi.fn();
const mockRouterPush = vi.fn();
const mockRouterRefresh = vi.fn();
const mockSetLocaleAction = vi.fn();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    set: mockCookieSet,
    get: mockCookieGet,
  })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockRouterPush,
    refresh: mockRouterRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/features/i18n/actions", () => ({
  setLocaleAction: (...args: unknown[]) => mockSetLocaleAction(...args),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signOut: vi.fn(async () => ({ data: { success: true }, error: null })),
  },
}));

afterEach(() => {
  cleanup();
  document.documentElement.lang = "";
  vi.clearAllMocks();
});

describe("VN.ITJobs v2.13 — Core i18n Engine", () => {
  it("normalizes locales safely and maps intlLocale accurately", () => {
    expect(normalizeLocale("en")).toBe("en");
    expect(normalizeLocale(" EN ")).toBe("en");
    expect(normalizeLocale("vi")).toBe("vi");
    expect(normalizeLocale("fr")).toBe("vi");
    expect(normalizeLocale("")).toBe("vi");
    expect(normalizeLocale(null)).toBe("vi");
    expect(normalizeLocale(undefined)).toBe("vi");

    expect(getIntlLocale("en")).toBe("en-US");
    expect(getIntlLocale("vi")).toBe("vi-VN");
  });

  it("translates keys in English and Vietnamese with parameter interpolation and unknown-locale fallback", () => {
    expect(translate("en", "nav.jobs")).toBe("IT Jobs");
    expect(translate("vi", "nav.jobs")).toBe("Việc làm IT");

    const tEn = createTranslator("en");
    expect(tEn("nav.companies")).toBe("Companies");
    expect(tEn("nav.salary")).toBe("2026 Salary");

    // Interpolation replaces `{count}` cleanly
    const interpolated = tEn("jobs.resultsCount", { count: 42 });
    expect(interpolated).toBe("42 open roles");
    expect(interpolated).not.toContain("{count}");

    // Fallback when an unknown locale is passed at runtime returns the key safely without throwing
    const unknownLocaleResult = translate("fr" as Locale, "nav.jobs");
    expect(unknownLocaleResult).toBe("nav.jobs");
  });
});

describe("VN.ITJobs v2.13 — Localized Formatters & Demo Badge", () => {
  it("formats city labels and location display names in English and Vietnamese", () => {
    expect(formatCityLabel("ho-chi-minh", "en")).toBe("Ho Chi Minh City");
    expect(formatCityLabel("toan-quoc", "en")).toBe("Nationwide");
    expect(formatCityLabel("ho-chi-minh", "vi")).toBe("TP. Hồ Chí Minh");
    expect(formatCityLabel("toan-quoc", "vi")).toBe("Toàn quốc");

    const hcm = getLocationBySlug("ho-chi-minh");
    expect(hcm).toBeDefined();
    expect(getLocationDisplayName(hcm!, "en")).toBe("Ho Chi Minh City");
    expect(getLocationDisplayName(hcm!, "vi")).toBe("TP. Hồ Chí Minh");
  });

  it("formats negotiable, VND range, VND min-only, VND max-only, and USD salaries in English", () => {
    expect(
      formatSalaryDisplay(
        {
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: null,
          salaryMax: null,
          isNegotiable: true,
        },
        "en"
      )
    ).toEqual({ primaryText: "Negotiable", typeLabel: "" });

    expect(
      formatSalaryDisplay(
        {
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: 30_000_000,
          salaryMax: 50_000_000,
          isNegotiable: false,
        },
        "en"
      )
    ).toEqual({ primaryText: "30 – 50M VND", typeLabel: "Gross" });

    expect(
      formatSalaryDisplay(
        {
          salaryCurrency: "VND",
          salaryType: "net",
          salaryMin: 35_000_000,
          salaryMax: null,
          isNegotiable: false,
        },
        "en"
      )
    ).toEqual({ primaryText: "From 35M VND", typeLabel: "Net" });

    expect(
      formatSalaryDisplay(
        {
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: null,
          salaryMax: 60_000_000,
          isNegotiable: false,
        },
        "en"
      )
    ).toEqual({ primaryText: "Up to 60M VND", typeLabel: "Gross" });

    expect(
      formatSalaryDisplay(
        {
          salaryCurrency: "USD",
          salaryType: "net",
          salaryMin: 2000,
          salaryMax: 3500,
          isNegotiable: false,
        },
        "en"
      )
    ).toEqual({ primaryText: "$2,000 – $3,500", typeLabel: "Net" });

    expect(
      formatSalaryDisplay(
        {
          salaryCurrency: "USD",
          salaryType: "gross",
          salaryMin: 2500,
          salaryMax: null,
          isNegotiable: false,
        },
        "en"
      )
    ).toEqual({ primaryText: "From $2,500", typeLabel: "Gross" });
  });

  it("returns localized portfolio demo badge labels", () => {
    expect(getPortfolioDemoBadgeLabel("en")).toBe("Demo");
    expect(getPortfolioDemoBadgeLabel("vi")).toBe("Mẫu minh họa");
  });

  it("returns English strings with zero Vietnamese diacritics for admin, auth, and CV builder helpers", () => {
    const vnDiacriticRe =
      /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

    const auditActions = [
      "admin.job.approved",
      "admin.organization.rejected",
      "admin.user.sanction_applied",
      "admin.security.step_up_verified",
      "job.publish",
      "ats_applicants_csv_exported",
    ] as const;
    for (const action of auditActions) {
      const display = formatAuditAction(action, "en");
      expect(display.label.length).toBeGreaterThan(0);
      expect(vnDiacriticRe.test(display.label)).toBe(false);
    }
    for (const targetType of ["organization", "job", "review", "user"] as const) {
      const label = formatAuditTargetType(targetType, "en");
      expect(label.length).toBeGreaterThan(0);
      expect(vnDiacriticRe.test(label)).toBe(false);
    }

    const presetPairs = [
      ["organization", "reject"],
      ["organization", "suspend"],
      ["job", "reject"],
      ["job", "hide"],
      ["review", "approve"],
      ["review", "reject"],
      ["review", "hide"],
      ["review", "restore"],
    ] as const;
    for (const [target, decision] of presetPairs) {
      const presets = getModerationReasonPresets(target, decision, "en");
      expect(presets.length).toBeGreaterThan(0);
      for (const preset of presets) {
        expect(preset.label.length).toBeGreaterThan(0);
        expect(preset.text.length).toBeGreaterThan(0);
        expect(vnDiacriticRe.test(preset.label)).toBe(false);
        expect(vnDiacriticRe.test(preset.text)).toBe(false);
      }
    }

    const authErrors = [
      { code: "INVALID_EMAIL_OR_PASSWORD" },
      { code: "USER_ALREADY_EXISTS" },
      { code: "OTP_EXPIRED" },
      { code: "ACCOUNT_NOT_LINKED" },
      { code: "ACCOUNT_SUSPENDED" },
      { message: "Too many requests" },
      { status: 403 },
      { status: 500 },
      null,
    ];
    for (const err of authErrors) {
      const msg = translateAuthError(err, undefined, "en");
      expect(msg.length).toBeGreaterThan(0);
      expect(vnDiacriticRe.test(msg)).toBe(false);
    }

    for (const templateId of CV_TEMPLATE_IDS) {
      const labels = getCvTemplateLabels(templateId, "en");
      expect(labels.name.length).toBeGreaterThan(0);
      expect(labels.subtitle.length).toBeGreaterThan(0);
      expect(labels.bestFor.length).toBeGreaterThan(0);
      expect(labels.name.startsWith("cvBuilder.")).toBe(false);
      expect(vnDiacriticRe.test(labels.name)).toBe(false);
      expect(vnDiacriticRe.test(labels.subtitle)).toBe(false);
      expect(vnDiacriticRe.test(labels.bestFor)).toBe(false);
    }
  });
});

describe("VN.ITJobs v2.13 — setLocaleAction Server Action", () => {
  it("sets the vnitjobs_locale cookie with secure flags and safely falls back to 'vi' on invalid input", async () => {
    const { setLocaleAction: realSetLocaleAction } = await vi.importActual<
      typeof import("@/features/i18n/actions")
    >("@/features/i18n/actions");

    const enResult = await realSetLocaleAction({ locale: "en" });
    expect(enResult).toEqual({ ok: true, locale: "en" });
    expect(mockCookieSet).toHaveBeenCalledWith(
      LOCALE_COOKIE_NAME,
      "en",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 31536000,
      })
    );

    mockCookieSet.mockClear();

    const fallbackResult = await realSetLocaleAction({ locale: "invalid-locale" as Locale });
    expect(fallbackResult).toEqual({ ok: true, locale: "vi" });
    expect(mockCookieSet).toHaveBeenCalledWith(
      LOCALE_COOKIE_NAME,
      "vi",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 31536000,
      })
    );
  });
});

describe("VN.ITJobs v2.13 — LocaleProvider & LanguageSwitcher", () => {
  it("reflects active aria-pressed state, switches locale, updates document.documentElement.lang, invokes setLocaleAction, and refreshes router", async () => {
    mockSetLocaleAction.mockResolvedValue({ ok: true, locale: "vi" });

    render(
      <LocaleProvider initialLocale="en">
        <LanguageSwitcher />
      </LocaleProvider>
    );

    expect(document.documentElement.lang).toBe("en");

    const switcher = screen.getByTestId("language-switcher");
    const viButton = switcher.querySelector<HTMLButtonElement>('[data-locale-option="vi"]');
    const enButton = switcher.querySelector<HTMLButtonElement>('[data-locale-option="en"]');

    expect(viButton).not.toBeNull();
    expect(enButton).not.toBeNull();
    expect(enButton?.getAttribute("aria-pressed")).toBe("true");
    expect(viButton?.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(viButton!);

    await waitFor(() => {
      expect(mockSetLocaleAction).toHaveBeenCalledWith({ locale: "vi" });
      expect(mockRouterRefresh).toHaveBeenCalledTimes(1);
    });

    expect(document.documentElement.lang).toBe("vi");
    expect(viButton?.getAttribute("aria-pressed")).toBe("true");
    expect(enButton?.getAttribute("aria-pressed")).toBe("false");

    mockSetLocaleAction.mockResolvedValue({ ok: true, locale: "en" });
    fireEvent.click(enButton!);

    await waitFor(() => {
      expect(mockSetLocaleAction).toHaveBeenCalledWith({ locale: "en" });
      expect(mockRouterRefresh).toHaveBeenCalledTimes(2);
    });

    expect(document.documentElement.lang).toBe("en");
    expect(enButton?.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("VN.ITJobs v2.13 — English Shell Rendering", () => {
  it("renders PublicShell nav, actions, and footer in English with zero Vietnamese shell labels", () => {
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <PublicShell>
          <div>English public page body</div>
        </PublicShell>
      </LocaleProvider>
    );

    expect(screen.getAllByRole("link", { name: "IT Jobs" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole("link", { name: "Companies" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole("link", { name: "2026 Salary" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole("link", { name: "IT Guides" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: /AI Copilot/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(
      screen.getByText("Transparent IT salaries, verified employers, and real CV response speeds.")
    ).toBeInTheDocument();

    const text = container.textContent ?? "";
    expect(text).not.toContain("Việc làm IT");
    expect(text).not.toContain("Đăng nhập");
    expect(text).not.toContain("Trợ lý AI");
    expect(text).not.toContain("Tính lương 2026");
  });

  it("renders CandidateShell navigation and sign-out button in English without Vietnamese labels", () => {
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <CandidateShell
          user={{ name: "Alex Nguyen", email: "alex@example.com" }}
          currentPath="/candidate/profile"
        >
          <div>Candidate profile content</div>
        </CandidateShell>
      </LocaleProvider>
    );

    expect(screen.getByRole("link", { name: /Overview/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Profile & CV/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /CV Vault/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Applications/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Invites/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /2FA Security/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign out/i })).toBeInTheDocument();

    const text = container.textContent ?? "";
    expect(text).not.toContain("Hồ sơ & CV");
    expect(text).not.toContain("Đơn ứng tuyển");
    expect(text).not.toContain("Đăng xuất");
    expect(text).not.toContain("Bảo mật 2FA");
  });
});

describe("VN.ITJobs v2.13 — Bilingual Career Copilot (Option A)", () => {
  it("accepts locale 'en' in copilotRequestSchema and defaults to 'vi' when omitted", () => {
    const enParsed = copilotRequestSchema.parse({ message: "Hello", locale: "en" });
    expect(enParsed.locale).toBe("en");

    const defaultParsed = copilotRequestSchema.parse({ message: "Xin chào" });
    expect(defaultParsed.locale).toBe("vi");
  });

  it("returns English greeting and English quickActions when locale is 'en', and Vietnamese by default", async () => {
    const enGreeting = await runCareerCopilot({ message: "Hello", locale: "en" });
    expect(enGreeting.blocked).toBe(false);
    expect(enGreeting.reply).toContain("AI Career Copilot");
    expect(enGreeting.reply).not.toContain("Trợ lý nghề nghiệp AI");
    expect(enGreeting.quickActions.map((a) => a.label)).toEqual(
      expect.arrayContaining(["Browse IT Jobs", "2026 Salary Calculator"])
    );

    const viGreeting = await runCareerCopilot({ message: "Xin chào" });
    expect(viGreeting.blocked).toBe(false);
    expect(viGreeting.reply).toContain("Trợ lý nghề nghiệp AI");
    expect(viGreeting.quickActions.map((a) => a.label)).toEqual(
      expect.arrayContaining(["Tìm việc IT đang mở", "Tính lương Gross ↔ Net 2026"])
    );
  });

  it("returns English out-of-domain refusal and English quickActions when locale is 'en', and Vietnamese when 'vi'", async () => {
    const enRefusal = await runCareerCopilot({
      message: "Give me a recipe to cook beef pho",
      locale: "en",
    });
    expect(enRefusal.blocked).toBe(true);
    expect(enRefusal.source).toBe("pre_router_blocked");
    expect(enRefusal.reply).toMatch(/VN\.ITJobs|IT|career|salary/i);
    expect(enRefusal.reply).not.toContain("Xin lỗi");
    expect(enRefusal.quickActions.map((a) => a.label)).toEqual(
      expect.arrayContaining(["Browse IT Jobs", "2026 Salary Calculator"])
    );

    const viRefusal = await runCareerCopilot({
      message: "Chỉ tôi cách nấu phở bò ngon nhất",
      locale: "vi",
    });
    expect(viRefusal.blocked).toBe(true);
    expect(viRefusal.source).toBe("pre_router_blocked");
    expect(viRefusal.reply).toMatch(/VN\.ITJobs|việc làm IT|lương/i);
    expect(viRefusal.quickActions.map((a) => a.label)).toEqual(
      expect.arrayContaining(["Tìm việc IT đang mở", "Tính lương Gross ↔ Net 2026"])
    );
  });
});

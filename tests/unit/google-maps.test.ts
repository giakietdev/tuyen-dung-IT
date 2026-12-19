import { describe, expect, it, vi } from "vitest";
import {
  buildSafeGoogleMapsEmbedUrl,
  extractGoogleMapsUrl,
  resolveCompanyMapLocation,
  resolveJobBranchMapLocation,
  validateGoogleMapsInput,
} from "@/lib/google-maps";
import { updateCompanyProfileSchema } from "@/features/workspace/verification/schemas";

describe("google-maps parser & security validation", () => {
  it("extracts src from <iframe> snippets and decodes &amp; before URL parsing", () => {
    const iframeSnippet =
      '<iframe src="https://www.google.com/maps/embed?pb=!1m18&amp;hl=vi&amp;q=Bitexco" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy"></iframe>';

    const extracted = extractGoogleMapsUrl(iframeSnippet);
    expect(extracted).toBe("https://www.google.com/maps/embed?pb=!1m18&hl=vi&q=Bitexco");

    const validation = validateGoogleMapsInput(iframeSnippet);
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      expect(validation.isDirectEmbed).toBe(true);
      expect(validation.parsedUrl.searchParams.get("hl")).toBe("vi");
      expect(validation.parsedUrl.searchParams.get("q")).toBe("Bitexco");
    }
  });

  it("supports single-quoted iframe src and all 4 official Google Maps hosts + shortlinks", () => {
    const validInputs = [
      "https://www.google.com/maps/place/Bitexco+Financial+Tower/@10.7716,106.7044,17z",
      "https://maps.google.com/?q=Ho+Chi+Minh&output=embed",
      "https://www.google.com.vn/maps/embed?pb=!1m18",
      "https://maps.google.com.vn/maps?q=Ha+Noi&output=embed",
      "https://maps.app.goo.gl/abcXYZ123",
      "https://goo.gl/maps/abcXYZ123",
      "<iframe src='https://www.google.com/maps/embed/v1/place?q=Hanoi&amp;key=test'></iframe>",
    ];

    for (const input of validInputs) {
      const result = validateGoogleMapsInput(input);
      expect(result.ok, `Expected valid for ${input}`).toBe(true);
    }
  });

  it("strictly rejects SSRF, XSS, wildcard Google subdomains, prefix bypasses, credentials, and control chars", () => {
    const maliciousInputs = [
      "https://sites.google.com/view/phishing",
      "https://script.google.com/macros/s/abc/exec",
      "https://docs.google.com/forms/d/e/123/viewform",
      "https://evil-google.com/maps/embed?pb=1",
      "javascript:alert(1)",
      '<iframe src="javascript:alert(1)"></iframe>',
      "http://www.google.com/maps/embed?pb=1",
      "https://user:pass@www.google.com/maps/embed?pb=1",
      "https://www.google.com/maps/embedevil?pb=1",
      "https://www.google.com/maps/embed-fake?pb=1",
      "https://www.google.com/search?q=vnitjobs",
      "https://goo.gl/not-maps/abc123",
      "https://goo.gl/maps/",
      "https://maps.app.goo.gl/",
      "https://www.google.com/maps/embed?pb=1\r\nX-Injected: true",
      "https://www.google.com/maps/embed?pb=1\u0000",
    ];

    for (const input of maliciousInputs) {
      const result = validateGoogleMapsInput(input);
      expect(result.ok, `Expected rejection for ${input}`).toBe(false);
    }
  });

  it("never calls global fetch() when validating or building embed URLs (0 SSRF)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const shortlink = validateGoogleMapsInput("https://maps.app.goo.gl/xyz789");
      expect(shortlink.ok).toBe(true);
      if (shortlink.ok) {
        const embed = buildSafeGoogleMapsEmbedUrl(
          shortlink.parsedUrl,
          "TechViet Labs, 123 Nguyễn Huệ, TP. Hồ Chí Minh"
        );
        expect(embed).toBe(
          `https://www.google.com/maps?q=${encodeURIComponent(
            "TechViet Labs, 123 Nguyễn Huệ, TP. Hồ Chí Minh"
          )}&output=embed`
        );
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("locks buildSafeGoogleMapsEmbedUrl to the 4 embed hosts and handles shortlinks via fallback query", () => {
    const direct = new URL("https://www.google.com/maps/embed?pb=!1m18");
    expect(buildSafeGoogleMapsEmbedUrl(direct, "Fallback")).toBe(
      "https://www.google.com/maps/embed?pb=!1m18"
    );

    const legacyEmbed = new URL("https://maps.google.com/maps?q=Landmark+81&output=embed");
    expect(buildSafeGoogleMapsEmbedUrl(legacyEmbed, "Fallback")).toBe(
      "https://maps.google.com/maps?q=Landmark+81&output=embed"
    );

    const shortlink = new URL("https://maps.app.goo.gl/demo123");
    expect(buildSafeGoogleMapsEmbedUrl(shortlink, "FPT Software, Hòa Lạc, Hà Nội")).toBe(
      `https://www.google.com/maps?q=${encodeURIComponent("FPT Software, Hòa Lạc, Hà Nội")}&output=embed`
    );

    // Without fallback query, shortlink cannot be directly embedded in an iframe.
    expect(buildSafeGoogleMapsEmbedUrl(shortlink, null)).toBeNull();
  });
});

describe("resolveCompanyMapLocation & nationwide suppression", () => {
  it("suppresses cityLabel when citySlug is nationwide (toan-quoc)", () => {
    const resolved = resolveCompanyMapLocation({
      name: "CloudVN",
      address: "Tầng 10, Tòa nhà Viettel",
      citySlug: "toan-quoc",
      googleMapsUrl: null,
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.cityLabel).toBeNull();
    expect(resolved.displayAddress).toBe("Tầng 10, Tòa nhà Viettel");
    expect(resolved.embedUrl).not.toContain("To%C3%A0n");
    expect(resolved.directionsUrl).not.toContain("To%C3%A0n");
  });

  it("returns empty mode when org has only nationwide citySlug and no address or maps URL", () => {
    const resolved = resolveCompanyMapLocation({
      name: "RemoteFirst Co",
      address: null,
      citySlug: "toan-quoc",
      googleMapsUrl: null,
    });

    expect(resolved.mode).toBe("empty");
    expect(resolved.embedUrl).toBeNull();
    expect(resolved.directionsUrl).toBeNull();
  });

  it("resolves shortlink with fallback embed and preserves shortlink as directionsUrl", () => {
    const resolved = resolveCompanyMapLocation({
      name: "SaigonCloud",
      address: "100 Nguyễn Văn Linh, Quận 7",
      citySlug: "ho-chi-minh",
      googleMapsUrl: "https://maps.app.goo.gl/saigoncloud",
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.source).toBe("google_maps_link");
    expect(resolved.directionsUrl).toBe("https://maps.app.goo.gl/saigoncloud");
    expect(resolved.embedUrl).toContain("https://www.google.com/maps?q=");
    expect(resolved.embedUrl).toContain("output=embed");
  });
});

describe("resolveJobBranchMapLocation (v1 branch override bug fix)", () => {
  const hqOrg = {
    name: "TechViet Corp",
    citySlug: "ho-chi-minh",
    address: "Lô E2a-7, Khu Công nghệ cao, TP. Thủ Đức",
    googleMapsUrl: "https://www.google.com/maps/embed?pb=!1m18!HQ_HCMC_ONLY",
  };

  it("ignores HQ googleMapsUrl when job is in a different city (Da Nang vs HCMC HQ)", () => {
    const resolved = resolveJobBranchMapLocation({
      workingForm: "onsite",
      citySlug: "da-nang",
      address: "123 Bạch Đằng, Quận Hải Châu",
      organization: hqOrg,
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.source).toBe("branch_override");
    expect(resolved.isBranchOverride).toBe(true);
    expect(resolved.cityLabel).toBe("Đà Nẵng");
    expect(resolved.displayAddress).toBe("123 Bạch Đằng, Quận Hải Châu, Đà Nẵng");
    expect(resolved.embedUrl).not.toContain("HQ_HCMC_ONLY");
    expect(resolved.embedUrl).toContain(encodeURIComponent("Đà Nẵng"));
    expect(resolved.directionsUrl).toContain(encodeURIComponent("123 Bạch Đằng"));
  });

  it("ignores HQ googleMapsUrl when job has a different branch address in the same city", () => {
    const resolved = resolveJobBranchMapLocation({
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      address: "Tòa nhà Bitexco, Quận 1",
      organization: hqOrg,
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.source).toBe("branch_override");
    expect(resolved.isBranchOverride).toBe(true);
    expect(resolved.embedUrl).not.toContain("HQ_HCMC_ONLY");
    expect(resolved.embedUrl).toContain(encodeURIComponent("Tòa nhà Bitexco, Quận 1"));
  });

  it("returns clean remote mode and never pins HQ when workingForm is remote without address", () => {
    const resolved = resolveJobBranchMapLocation({
      workingForm: "remote",
      citySlug: "toan-quoc",
      address: "   ",
      organization: hqOrg,
    });

    expect(resolved.mode).toBe("remote");
    expect(resolved.source).toBe("remote");
    expect(resolved.embedUrl).toBeNull();
    expect(resolved.directionsUrl).toBeNull();
  });

  it("inherits HQ googleMapsUrl when job matches HQ city and has no overriding branch address", () => {
    const resolved = resolveJobBranchMapLocation({
      workingForm: "onsite",
      citySlug: "ho-chi-minh",
      address: null,
      organization: hqOrg,
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.source).toBe("google_maps_embed");
    expect(resolved.isBranchOverride).toBe(false);
    expect(resolved.embedUrl).toBe("https://www.google.com/maps/embed?pb=!1m18!HQ_HCMC_ONLY");
  });

  it("inherits HQ when job citySlug is toan-quoc and workingForm is hybrid without branch address", () => {
    const resolved = resolveJobBranchMapLocation({
      workingForm: "hybrid",
      citySlug: "toan-quoc",
      address: null,
      organization: hqOrg,
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.isBranchOverride).toBe(false);
    expect(resolved.embedUrl).toBe("https://www.google.com/maps/embed?pb=!1m18!HQ_HCMC_ONLY");
  });

  it("P2-05: preserves HQ address and googleMapsUrl when org.citySlug is null or toan-quoc and job has no branch address", () => {
    for (const orgCitySlug of [null, "toan-quoc"] as const) {
      const resolvedWithMapsUrl = resolveJobBranchMapLocation({
        workingForm: "onsite",
        citySlug: "ho-chi-minh",
        address: null,
        organization: {
          name: "TechViet Corp",
          citySlug: orgCitySlug,
          address: "Lô E2a-7, Khu Công nghệ cao, TP. Thủ Đức",
          googleMapsUrl: "https://www.google.com/maps/embed?pb=!1m18!HQ_HCMC_ONLY",
        },
      });

      expect(resolvedWithMapsUrl.mode).toBe("map");
      expect(resolvedWithMapsUrl.isBranchOverride).toBe(false);
      expect(resolvedWithMapsUrl.source).toBe("google_maps_embed");
      expect(resolvedWithMapsUrl.embedUrl).toBe(
        "https://www.google.com/maps/embed?pb=!1m18!HQ_HCMC_ONLY"
      );
      expect(resolvedWithMapsUrl.displayAddress).toContain(
        "Lô E2a-7, Khu Công nghệ cao, TP. Thủ Đức"
      );

      const resolvedAddressOnly = resolveJobBranchMapLocation({
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        address: null,
        organization: {
          name: "TechViet Corp",
          citySlug: orgCitySlug,
          address: "123 Nguyễn Huệ, Quận 1",
          googleMapsUrl: null,
        },
      });

      expect(resolvedAddressOnly.mode).toBe("map");
      expect(resolvedAddressOnly.isBranchOverride).toBe(false);
      expect(resolvedAddressOnly.source).toBe("address_fallback");
      expect(resolvedAddressOnly.displayAddress).toContain("123 Nguyễn Huệ, Quận 1");
      expect(resolvedAddressOnly.embedUrl).toContain(encodeURIComponent("123 Nguyễn Huệ, Quận 1"));
    }
  });

  it("strips parenthetical remote annotations from embedUrl/directionsUrl while preserving displayAddress", () => {
    const resolved = resolveJobBranchMapLocation({
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      address: "Quận 4, TP. Hồ Chí Minh (Remote toàn quốc)",
      organization: hqOrg,
    });

    expect(resolved.mode).toBe("map");
    expect(resolved.isBranchOverride).toBe(true);
    expect(resolved.displayAddress).toBe("Quận 4, TP. Hồ Chí Minh (Remote toàn quốc)");
    expect(resolved.embedUrl).toBeTruthy();
    expect(resolved.directionsUrl).toBeTruthy();
    expect(decodeURIComponent(resolved.embedUrl!)).toContain("Quận 4, TP. Hồ Chí Minh");
    expect(decodeURIComponent(resolved.embedUrl!).toLowerCase()).not.toContain("remote");
    expect(decodeURIComponent(resolved.embedUrl!).toLowerCase()).not.toContain("toàn quốc");
    expect(decodeURIComponent(resolved.directionsUrl!)).toContain("Quận 4, TP. Hồ Chí Minh");
    expect(decodeURIComponent(resolved.directionsUrl!).toLowerCase()).not.toContain("remote");
    expect(decodeURIComponent(resolved.directionsUrl!).toLowerCase()).not.toContain("toàn quốc");

    const companyResolved = resolveCompanyMapLocation({
      name: "CloudVN",
      address: "Quận 4, TP. Hồ Chí Minh (Làm việc từ xa)",
      citySlug: "ho-chi-minh",
      googleMapsUrl: null,
    });
    expect(companyResolved.displayAddress).toBe("Quận 4, TP. Hồ Chí Minh (Làm việc từ xa)");
    expect(decodeURIComponent(companyResolved.embedUrl!).toLowerCase()).not.toContain(
      "làm việc từ xa"
    );
    expect(decodeURIComponent(companyResolved.directionsUrl!).toLowerCase()).not.toContain(
      "làm việc từ xa"
    );
  });
});

describe("updateCompanyProfileSchema.googleMapsUrl integration", () => {
  it("normalizes pasted <iframe> embed snippet into clean HTTPS URL", () => {
    const parsed = updateCompanyProfileSchema.safeParse({
      name: "VN.ITJobs Labs",
      googleMapsUrl:
        '<iframe src="https://www.google.com/maps/embed?pb=!1m18&amp;hl=vi" width="600"></iframe>',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.googleMapsUrl).toBe(
        "https://www.google.com/maps/embed?pb=!1m18&hl=vi"
      );
    }
  });

  it("rejects non-Google Maps URLs and prefix bypasses in company profile schema", () => {
    for (const badUrl of [
      "https://sites.google.com/view/test",
      "https://www.google.com/maps/embedevil?pb=1",
      "javascript:alert(1)",
      "https://example.com/map",
    ]) {
      const parsed = updateCompanyProfileSchema.safeParse({
        name: "VN.ITJobs Labs",
        googleMapsUrl: badUrl,
      });
      expect(parsed.success, `Expected schema rejection for ${badUrl}`).toBe(false);
    }
  });
});

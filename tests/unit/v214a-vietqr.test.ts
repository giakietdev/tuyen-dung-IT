// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  inferCitySlugFromVietQrAddress,
  isValidVnTaxCode,
  lookupBusinessByTaxCode,
  normalizeTaxCode,
  resetVietQrCacheForTests,
} from "@/features/workspace/vietqr-lookup";

describe("v2.14-A VietQR MST Lookup", () => {
  beforeEach(() => {
    resetVietQrCacheForTests();
  });

  describe("normalizeTaxCode & isValidVnTaxCode", () => {
    it("accepts valid 10-digit and 10-3 branch Vietnamese tax codes", () => {
      expect(normalizeTaxCode(" 0101 248 141 ")).toBe("0101248141");
      expect(isValidVnTaxCode("0101248141")).toBe(true);
      expect(isValidVnTaxCode(" 0101248141 - 001 ")).toBe(true);
      expect(isValidVnTaxCode("0314123456-002")).toBe(true);
    });

    it("rejects malformed tax codes", () => {
      expect(isValidVnTaxCode("")).toBe(false);
      expect(isValidVnTaxCode("123456789")).toBe(false);
      expect(isValidVnTaxCode("12345678901")).toBe(false);
      expect(isValidVnTaxCode("0101248141-01")).toBe(false);
      expect(isValidVnTaxCode("010124814A")).toBe(false);
    });
  });

  describe("inferCitySlugFromVietQrAddress", () => {
    it("maps Vietnamese business addresses to canonical VN_LOCATIONS slugs", () => {
      expect(
        inferCitySlugFromVietQrAddress("Tầng 5, 123 Lê Lợi, Quận 1, Thành phố Hồ Chí Minh")
      ).toBe("ho-chi-minh");
      expect(inferCitySlugFromVietQrAddress("Khu Công nghệ cao, TP. Thủ Đức, TP.HCM")).toBe(
        "ho-chi-minh"
      );
      expect(inferCitySlugFromVietQrAddress("Số 10 Phạm Văn Bạch, Cầu Giấy, Hà Nội")).toBe("ha-noi");
      expect(inferCitySlugFromVietQrAddress("Đường Bạch Đằng, Hải Châu, TP Đà Nẵng")).toBe(
        "da-nang"
      );
      expect(inferCitySlugFromVietQrAddress("Quận Ninh Kiều, Thành phố Cần Thơ")).toBe("can-tho");
      expect(inferCitySlugFromVietQrAddress("Quận Ngô Quyền, Hải Phòng")).toBe("hai-phong");
      expect(inferCitySlugFromVietQrAddress("KCN VSIP 1, Thuận An, Bình Dương")).toBe("binh-duong");
      expect(inferCitySlugFromVietQrAddress("Phường Vĩnh Ninh, Thành phố Huế, Thừa Thiên Huế")).toBe(
        "hue"
      );
      expect(inferCitySlugFromVietQrAddress("Đường Trần Phú, TP Nha Trang, Tỉnh Khánh Hòa")).toBe(
        "nha-trang"
      );
    });

    it("returns null for empty or unmapped provinces", () => {
      expect(inferCitySlugFromVietQrAddress(null)).toBeNull();
      expect(inferCitySlugFromVietQrAddress("")).toBeNull();
      expect(inferCitySlugFromVietQrAddress("Thành phố Vinh, Tỉnh Nghệ An")).toBeNull();
    });
  });

  describe("lookupBusinessByTaxCode", () => {
    it("parses a valid VietQR response and serves subsequent lookups from cache", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: "00",
            desc: "Success",
            data: {
              id: "0101248141",
              name: "CÔNG TY CỔ PHẦN CÔNG NGHỆ VIETTECH",
              internationalName: "VIETTECH TECHNOLOGY JSC",
              shortName: "VIETTECH",
              address: "Số 17 Duy Tân, Cầu Giấy, Hà Nội",
              status: "Đang hoạt động",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const first = await lookupBusinessByTaxCode("0101248141", { fetchImpl: fetchMock });
      expect(first.status).toBe("found");
      if (first.status === "found") {
        expect(first.cached).toBe(false);
        expect(first.business).toEqual({
          taxCode: "0101248141",
          legalName: "CÔNG TY CỔ PHẦN CÔNG NGHỆ VIETTECH",
          shortName: "VIETTECH",
          internationalName: "VIETTECH TECHNOLOGY JSC",
          address: "Số 17 Duy Tân, Cầu Giấy, Hà Nội",
          statusText: "Đang hoạt động",
          inferredCitySlug: "ha-noi",
        });
      }

      const second = await lookupBusinessByTaxCode("0101248141", { fetchImpl: fetchMock });
      expect(second.status).toBe("found");
      if (second.status === "found") {
        expect(second.cached).toBe(true);
        expect(second.business.legalName).toBe("CÔNG TY CỔ PHẦN CÔNG NGHỆ VIETTECH");
      }
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("caches negative not_found responses", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ code: "51", desc: "Not found", data: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

      const first = await lookupBusinessByTaxCode("9999999999", { fetchImpl: fetchMock });
      expect(first).toEqual({ status: "not_found", cached: false });

      const second = await lookupBusinessByTaxCode("9999999999", { fetchImpl: fetchMock });
      expect(second).toEqual({ status: "not_found", cached: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("fails open to unavailable on timeout without caching the outage", async () => {
      const slowFetch = vi.fn<typeof fetch>((_input, init) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new Error("Aborted"));
          });
        });
      });

      const first = await lookupBusinessByTaxCode("0314000001", {
        fetchImpl: slowFetch,
        timeoutMs: 30,
      });
      expect(first).toEqual({ status: "unavailable" });

      // Subsequent lookup retries instead of serving stale error
      const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: "00",
            data: {
              id: "0314000001",
              name: "CÔNG TY TNHH CLOUD VN",
              address: "Quận 1, TP. Hồ Chí Minh",
            },
          }),
          { status: 200 }
        )
      );

      const second = await lookupBusinessByTaxCode("0314000001", { fetchImpl: okFetch });
      expect(second.status).toBe("found");
      if (second.status === "found") {
        expect(second.business.inferredCitySlug).toBe("ho-chi-minh");
      }
      expect(okFetch).toHaveBeenCalledTimes(1);
    });

    it("fails open to unavailable on HTTP 500 or network error", async () => {
      const errFetch = vi.fn<typeof fetch>().mockResolvedValue(
        new Response("Upstream error", { status: 503 })
      );

      const res = await lookupBusinessByTaxCode("0314000002", { fetchImpl: errFetch });
      expect(res).toEqual({ status: "unavailable" });
    });
  });
});

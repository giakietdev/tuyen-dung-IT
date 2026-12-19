import { describe, expect, it } from "vitest";
import {
  checkSelfDoxxingWarnings,
  detectDirectPii,
  detectNamedPersonReference,
  hasProfanityOrSlur,
  validateEmployerReplyAntiDoxxing,
  validateReviewContent,
} from "@/features/reviews/content-guard";

const VALID_TITLE = "Môi trường kỹ thuật ổn định, quy trình review code rõ ràng";
const VALID_PROS =
  "Công ty lớn, các buổi phỏng vấn đi rất đúng giờ, đủ thông tin về kiến trúc hệ thống và đãi ngộ rõ ràng.";
const VALID_CONS =
  "Quy trình duyệt đề xuất công cụ mới còn hơi chậm, đôi khi cần chờ đồng bộ giữa nhiều bộ phận liên quan.";

describe("Reviews Content Guard — Balanced Structure, Profanity, PII & Context-Aware Vietnamese Names", () => {
  it("accepts constructive Vietnamese reviews without false-positiving everyday words (lớn, các, buổi, đi, đủ)", () => {
    const result = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: VALID_PROS,
      consPlain: VALID_CONS,
      orgMemberNames: ["Nguyễn Văn Hòa", "Trần Minh Anh"],
    });

    expect(result).toEqual({ ok: true });
    expect(hasProfanityOrSlur(VALID_PROS)).toBe(false);
  });

  it("enforces min 40 chars, min 8 meaningful words, unique word ratio >= 0.45, and blocks repeated-char spam", () => {
    const tooShort = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: "Lương ổn, team vui vẻ lắm.",
      consPlain: VALID_CONS,
    });
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) {
      expect(tooShort.code).toBe("INVALID_REVIEW_STRUCTURE");
      expect(tooShort.fieldErrors?.prosPlain).toBeDefined();
    }

    const lowUniqueRatio = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: VALID_PROS,
      consPlain:
        "rất tệ rất tệ rất tệ rất tệ rất tệ rất tệ rất tệ rất tệ rất tệ rất tệ rất tệ",
    });
    expect(lowUniqueRatio.ok).toBe(false);
    if (!lowUniqueRatio.ok) {
      expect(lowUniqueRatio.code).toBe("INVALID_REVIEW_STRUCTURE");
      expect(lowUniqueRatio.fieldErrors?.consPlain).toBeDefined();
    }

    const repeatedChars = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: `${VALID_PROS} aaaaaaa`,
      consPlain: VALID_CONS,
    });
    expect(repeatedChars.ok).toBe(false);
    if (!repeatedChars.ok) {
      expect(repeatedChars.code).toBe("INVALID_REVIEW_STRUCTURE");
    }
  });

  it("blocks Vietnamese/English profanity including zero-width evasion", () => {
    expect(hasProfanityOrSlur("Công ty làm ăn như đ\u200bịt mẹ toàn hứa suông")).toBe(true);
    expect(hasProfanityOrSlur("Mấy người ở đây toàn đồ chó mất dạy")).toBe(true);
    expect(hasProfanityOrSlur("This management team is complete bullshit")).toBe(true);

    const blocked = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: VALID_PROS,
      consPlain:
        "Quy trình làm việc rất thiếu minh bạch và thái độ quản lý thực sự vcl không thể chấp nhận được.",
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("CONTENT_PROFANITY_BLOCKED");
    }
  });

  it("blocks direct PII (phone, email, 12-digit CCCD, personal social URLs)", () => {
    expect(detectDirectPii("Liên hệ 0901 234 567 để biết thêm")).toBe("phone");
    expect(detectDirectPii("Mail nội bộ là hr.lead@company.vn")).toBe("email");
    expect(detectDirectPii("Số CCCD là 079099001234")).toBe("national_id");
    expect(detectDirectPii("Xem trang https://facebook.com/nguyenvana.dev")).toBe("social_url");
    expect(detectDirectPii("Link zalo.me/0909123456 hoặc t.me/abcxyz")).toBe("social_url");
    expect(detectDirectPii("Hồ sơ linkedin.com/in/techlead-vn")).toBe("social_url");
    // Salary numbers & normal text must NOT false-positive
    expect(detectDirectPii("Lương gross 45.000.000 VNĐ/tháng giai đoạn 2024-2026")).toBeNull();

    const blocked = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: VALID_PROS,
      consPlain:
        "Mình có gửi góp ý qua email personal.dev@gmail.com nhưng bộ phận nhân sự không phản hồi gì thêm.",
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("CONTENT_PII_BLOCKED");
    }
  });

  it("enforces context-aware Vietnamese member-name anti-doxxing (zero false positive on 'văn hóa' vs 'Văn Hòa')", () => {
    const members = ["Nguyễn Văn Hòa", "Văn Hòa", "Trần Thị Thu Hà"];

    // 1. Common Vietnamese nouns MUST NEVER false-positive
    expect(
      detectNamedPersonReference(
        "Môi trường có văn hóa chia sẻ kỹ thuật tốt, các bạn văn hóa công ty rất cởi mở và văn hòa.",
        members
      )
    ).toBeNull();
    expect(
      detectNamedPersonReference("Văn Hóa doanh nghiệp đề cao tính minh bạch và chủ động.", members)
    ).toBeNull();

    // 2. >= 3-syllable full name matches BOTH accented and unaccented word boundaries
    expect(
      detectNamedPersonReference("Người phỏng vấn hôm đó là nguyen van hoa phòng kỹ thuật.", members)
    ).toBe("Nguyễn Văn Hòa");
    expect(
      detectNamedPersonReference("Chị Trần Thị Thu Hà phụ trách tuyển dụng rất nghiêm khắc.", members)
    ).toBe("Trần Thị Thu Hà");

    // 3. 2-syllable name matches when accented + capitalized OR preceded by honorific
    expect(
      detectNamedPersonReference("Văn Hòa điều phối dự án khá gấp gáp vào cuối quý.", members)
    ).toBe("Nguyễn Văn Hòa");
    expect(
      detectNamedPersonReference("Làm việc với anh văn hòa thấy áp lực tiến độ cao.", members)
    ).toBe("Nguyễn Văn Hòa");
    expect(
      detectNamedPersonReference("Trao đổi cùng hr van hoa về offer chưa được rõ ràng.", members)
    ).toBe("Nguyễn Văn Hòa");
    expect(
      detectNamedPersonReference("Sếp Văn Hòa yêu cầu báo cáo hàng ngày rất chi tiết.", members)
    ).toBe("Nguyễn Văn Hòa");

    const blocked = validateReviewContent({
      titlePlain: VALID_TITLE,
      prosPlain: VALID_PROS,
      consPlain:
        "Trao đổi trực tiếp với anh Văn Hòa ở bộ phận kỹ thuật thì thấy quy trình phân bổ công việc chưa hợp lý.",
      orgMemberNames: members,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("CONTENT_MEMBER_DOXXING_BLOCKED");
    }
  });

  it("emits non-blocking self-doxxing warnings for own name, email handle, and specific dates", () => {
    const cleanWarnings = checkSelfDoxxingWarnings({
      titlePlain: VALID_TITLE,
      prosPlain: VALID_PROS,
      consPlain: VALID_CONS,
      authorName: "Lê Gia Kiệt",
      authorEmail: "giakiet.dev@gmail.com",
    });
    expect(cleanWarnings).toEqual([]);

    const riskyWarnings = checkSelfDoxxingWarnings({
      titlePlain: VALID_TITLE,
      prosPlain: "Mình là Lê Gia Kiệt, nick giakiet.dev từng phỏng vấn hôm 14/05/2026 rất ấn tượng.",
      consPlain: VALID_CONS,
      authorName: "Lê Gia Kiệt",
      authorEmail: "giakiet.dev@gmail.com",
    });
    expect(riskyWarnings).toHaveLength(3);
  });

  it("hard-blocks employer replies containing PII or candidate names/emails while allowing constructive replies", () => {
    const cleanReply = validateEmployerReplyAntiDoxxing({
      replyPlain:
        "Cảm ơn bạn đã chia sẻ góp ý thẳng thắn. Đội ngũ tuyển dụng đã ghi nhận và sẽ cải thiện quy trình phản hồi trong quý tới.",
      candidateNames: ["Phạm Minh Quân", "Văn Hòa"],
      candidateEmails: ["minhquan.backend@gmail.com"],
    });
    expect(cleanReply).toEqual({ ok: true });

    const doxByName = validateEmployerReplyAntiDoxxing({
      replyPlain:
        "Chào anh Phạm Minh Quân, hồ sơ của anh chưa đạt vòng kỹ thuật nên anh không nên đánh giá thiếu khách quan.",
      candidateNames: ["Phạm Minh Quân"],
      candidateEmails: ["minhquan.backend@gmail.com"],
    });
    expect(doxByName.ok).toBe(false);
    if (!doxByName.ok) {
      expect(doxByName.code).toBe("REPLY_CANDIDATE_DOXXING_BLOCKED");
    }

    const doxByHandle = validateEmployerReplyAntiDoxxing({
      replyPlain:
        "Chúng tôi đã kiểm tra lại lịch sử của ứng viên minhquan.backend và xác nhận quy trình đúng hạn.",
      candidateNames: ["Phạm Minh Quân"],
      candidateEmails: ["minhquan.backend@gmail.com"],
    });
    expect(doxByHandle.ok).toBe(false);
    if (!doxByHandle.ok) {
      expect(doxByHandle.code).toBe("REPLY_CANDIDATE_DOXXING_BLOCKED");
    }

    const doxByPhone = validateEmployerReplyAntiDoxxing({
      replyPlain: "Vui lòng gọi trực tiếp hotline cá nhân 0912345678 để trao đổi thêm về kết quả.",
      candidateNames: ["Phạm Minh Quân"],
      candidateEmails: ["minhquan.backend@gmail.com"],
    });
    expect(doxByPhone.ok).toBe(false);
    if (!doxByPhone.ok) {
      expect(doxByPhone.code).toBe("REPLY_PII_BLOCKED");
    }
  });
});

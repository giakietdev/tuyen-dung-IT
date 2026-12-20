import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { CandidateInterviewPicker } from "@/features/applications/components/candidate-interview-picker";
import { CandidateOfferCard } from "@/features/applications/components/candidate-offer-card";
import { CandidateChatPanel } from "@/features/applications/components/candidate-chat-panel";
import { ApplicationTimelineView } from "@/features/applications/components/application-timeline-view";
import type { CandidateApplicationDetail } from "@/features/applications/queries";
import type { ApplicationMessagesThreadResult } from "@/features/ats/messages/schemas";
import type { OfferDto } from "@/features/ats/offers/schemas";
import type { CandidateInterviewRoundItem } from "@/features/ats/scheduling/schemas";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: mockRefresh,
  }),
}));

vi.mock("@/hooks/use-realtime-channel", () => ({
  useRealtimeChannel: () => ({
    mode: "polling" as const,
    connected: false,
  }),
}));

afterEach(() => {
  cleanup();
  mockRefresh.mockReset();
});

const EMOJI_RE = /\p{Extended_Pictographic}/u;

const NOW_MS = new Date("2026-07-01T02:00:00.000Z").getTime();

function createInterviewRound(
  overrides: Partial<CandidateInterviewRoundItem> = {},
): CandidateInterviewRoundItem {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    applicationId: "66666666-6666-4666-8666-666666666666",
    roundNumber: 1,
    title: "Vòng 1 — Phỏng vấn Kỹ thuật (Backend)",
    locationType: "online",
    meetingLink: "https://meet.google.com/vnit-tech-round1",
    locationAddress: null,
    notesPlain: "Chuẩn bị trao đổi về kiến trúc PostgreSQL và hệ thống phân tán.",
    status: "awaiting_slot_pick",
    scheduledStartAt: null,
    scheduledEndAt: null,
    icsUid: "round-1@vnitjobs.me",
    icsSequence: 0,
    minNoticeHours: 24,
    invitationExpiresAt: new Date(NOW_MS + 36 * 3_600_000),
    createdAt: new Date(NOW_MS - 3_600_000),
    interviewers: [
      { userId: "u-int-1", name: "Nguyễn Tech Lead", avatarUrl: null },
      { userId: "u-int-2", name: "Trần Senior Staff", avatarUrl: null },
    ],
    slotOptions: [
      {
        id: "opt-1111-1111-4111-8111-111111111111",
        startAt: new Date("2026-07-03T02:00:00.000Z"), // 09:00 GMT+7
        endAt: new Date("2026-07-03T03:00:00.000Z"), // 10:00 GMT+7
        status: "available",
      },
      {
        id: "opt-2222-2222-4222-8222-222222222222",
        startAt: new Date("2026-07-03T07:00:00.000Z"), // 14:00 GMT+7
        endAt: new Date("2026-07-03T08:00:00.000Z"), // 15:00 GMT+7
        status: "taken_by_other",
      },
    ],
    ...overrides,
  };
}

function createOffer(overrides: Partial<OfferDto> = {}): OfferDto {
  return {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    applicationId: "66666666-6666-4666-8666-666666666666",
    createdByUserId: "u-hr-1",
    createdByName: "Lê HR Manager",
    salaryAmount: 55_000_000,
    salaryCurrency: "VND",
    salaryType: "gross",
    salarySummary: "55 triệu VND (Gross)",
    startDate: new Date("2026-08-01T00:00:00.000Z"),
    benefitsSummaryPlain: "Thưởng tháng 13, bảo hiểm PVI cao cấp, MacBook Pro M4.",
    notesPlain: "Rất mong được chào đón bạn gia nhập đội ngũ Backend Core.",
    status: "pending",
    expiresAt: new Date(NOW_MS + 20 * 3_600_000), // < 48h -> Amber warning
    respondedAt: null,
    candidateResponseNote: null,
    createdAt: new Date(NOW_MS - 3_600_000),
    ...overrides,
  };
}

function createChatThread(
  overrides: Partial<ApplicationMessagesThreadResult> = {},
): ApplicationMessagesThreadResult {
  return {
    applicationId: "66666666-6666-4666-8666-666666666666",
    messages: [
      {
        id: "msg-1",
        applicationId: "66666666-6666-4666-8666-666666666666",
        senderUserId: "u-hr-1",
        senderName: "Lê HR Manager",
        senderSide: "employer",
        bodyPlain: "Chào bạn, team đã xem CV và muốn mời bạn trao đổi thêm.",
        readAt: null,
        createdAt: new Date("2026-07-01T01:00:00.000Z"),
      },
    ],
    unreadCount: 1,
    isReadOnly: false,
    readOnlyReason: null,
    readOnlyAt: null,
    ...overrides,
  };
}

describe("CandidateInterviewPicker", () => {
  it("highlights taken_by_other options in soft Amber and handles 409 SLOT_UNAVAILABLE conflict", async () => {
    const onSelectSlot = vi.fn().mockResolvedValue({
      ok: false as const,
      error: "Khung giờ này vừa được ứng viên khác chọn. Vui lòng chọn khung giờ còn trống khác.",
      code: "SLOT_UNAVAILABLE",
      statusCode: 409,
    });

    const round = createInterviewRound();
    const { container } = render(
      <CandidateInterviewPicker
        rounds={[round]}
        onSelectSlot={onSelectSlot}
        nowMs={NOW_MS}
      />,
    );

    // Min notice hint & Asia/Ho_Chi_Minh formatted times
    expect(screen.getByText(/cách hiện tại ít nhất 24 giờ/i)).toBeInTheDocument();
    expect(screen.getByText(/09:00 – 10:00 \(GMT\+7\)/)).toBeInTheDocument();
    expect(screen.getByText(/14:00 – 15:00 \(GMT\+7\)/)).toBeInTheDocument();

    // taken_by_other option highlighted in soft Amber #FFFBEB & disabled
    const takenLabel = container.querySelector('[data-slot-status="taken_by_other"]');
    expect(takenLabel).not.toBeNull();
    expect(takenLabel?.className).toContain("bg-[#FFFBEB]");
    expect(screen.getByText("Đã có ứng viên khác chọn")).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    expect(radios[0]).toBeEnabled();
    expect(radios[1]).toBeDisabled();

    // Confirm first option -> triggers 409 SLOT_UNAVAILABLE
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận khung giờ/i }));

    await waitFor(() => {
      expect(onSelectSlot).toHaveBeenCalledWith({
        roundId: round.id,
        optionId: "opt-1111-1111-4111-8111-111111111111",
      });
    });

    expect(
      await screen.findByText(/Khung giờ này vừa được ứng viên khác chọn/i),
    ).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalled();

    // Conflicted option is immediately downgraded to taken_by_other
    expect(container.querySelectorAll('[data-slot-status="taken_by_other"]')).toHaveLength(2);
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });

  it("books a slot, renders .ics download link, and submits reschedule request", async () => {
    const round = createInterviewRound();
    const onSelectSlot = vi.fn().mockResolvedValue({
      ok: true as const,
      data: {
        roundId: round.id,
        applicationId: round.applicationId,
        optionId: "opt-1111-1111-4111-8111-111111111111",
        status: "scheduled" as const,
        scheduledStartAt: new Date("2026-07-03T02:00:00.000Z"),
        scheduledEndAt: new Date("2026-07-03T03:00:00.000Z"),
        icsUid: round.icsUid,
        icsSequence: 1,
        bookedSlotIds: ["slot-1"],
        affectedOtherRoundIds: [],
      },
    });
    const onRequestReschedule = vi.fn().mockResolvedValue({
      ok: true as const,
      data: {
        roundId: round.id,
        applicationId: round.applicationId,
        status: "reschedule_requested" as const,
      },
    });

    const { container } = render(
      <CandidateInterviewPicker
        rounds={[round]}
        onSelectSlot={onSelectSlot}
        onRequestReschedule={onRequestReschedule}
        nowMs={NOW_MS}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận khung giờ/i }));

    // Transitions to scheduled and exposes .ics download link
    const icsLink = await screen.findByRole("link", { name: /Tải lịch \.ics/i });
    expect(icsLink).toHaveAttribute("href", `/api/interviews/${round.id}/ics`);
    expect(
      screen.getByRole("link", { name: /https:\/\/meet\.google\.com\/vnit-tech-round1/i }),
    ).toBeInTheDocument();

    // Open reschedule dialog once the transition settles and button is enabled
    const rescheduleBtn = screen.getByRole("button", { name: /Đề nghị đổi lịch/i });
    await waitFor(() => {
      expect(rescheduleBtn).not.toBeDisabled();
    });
    fireEvent.click(rescheduleBtn);
    fireEvent.change(await screen.findByLabelText(/Lý do & khung giờ mong muốn/i), {
      target: { value: "Xin dời sang chiều thứ 6 giúp mình." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Xác nhận$/i }));

    await waitFor(() => {
      expect(onRequestReschedule).toHaveBeenCalledWith({
        roundId: round.id,
        reason: "Xin dời sang chiều thứ 6 giúp mình.",
      });
    });

    expect(
      await screen.findByText(/Đã gửi đề nghị đổi lịch tới nhà tuyển dụng/i),
    ).toBeInTheDocument();
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });
});

describe("CandidateOfferCard", () => {
  it("renders <48h Amber warning and accepts a Timed Offer", async () => {
    const offer = createOffer();
    const onRespond = vi.fn().mockResolvedValue({
      ok: true as const,
      data: {
        offerId: offer.id,
        applicationId: offer.applicationId,
        status: "accepted" as const,
        lifecycleState: "hired" as const,
        jobStatus: "closed_filled" as const,
        hiredCount: 1,
        headcount: 1,
        respondedAt: new Date(NOW_MS + 1_000),
      },
    });
    const onLifecycleChange = vi.fn();

    const { container } = render(
      <CandidateOfferCard
        offers={[offer]}
        onRespond={onRespond}
        onLifecycleChange={onLifecycleChange}
        nowMs={NOW_MS}
      />,
    );

    // Salary in Plus Jakarta Sans display bold tabular-nums
    const salaryHeading = screen.getByText("55 triệu VND (Gross)");
    expect(salaryHeading.className).toContain("font-display");
    expect(salaryHeading.className).toContain("tabular-nums");
    expect(salaryHeading.className).not.toContain("font-mono");

    // < 48h Amber warning badge & countdown
    expect(screen.getByTestId("offer-expiring-soon-badge")).toHaveTextContent(
      /Sắp hết hạn \(< 48h\)/i,
    );
    expect(screen.getByTestId("offer-countdown").className).toContain("text-[#D97706]");

    // Open accept dialog & confirm
    fireEvent.click(screen.getByRole("button", { name: /Chấp nhận Offer/i }));
    expect(screen.getByText(/chuyển sang trạng thái Đã nhận việc/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Lời nhắn gửi nhà tuyển dụng/i), {
      target: { value: "Mình rất vui được nhận Offer này!" },
    });

    const confirmButtons = screen.getAllByRole("button", { name: /Chấp nhận Offer/i });
    const confirmButton = confirmButtons.at(-1);
    expect(confirmButton).toBeDefined();
    fireEvent.click(confirmButton!);

    await waitFor(() => {
      expect(onRespond).toHaveBeenCalledWith({
        offerId: offer.id,
        decision: "accept",
        note: "Mình rất vui được nhận Offer này!",
      });
    });

    expect(onLifecycleChange).toHaveBeenCalledWith("hired");
    expect(await screen.findByText(/Ứng viên đã chấp nhận/i)).toBeInTheDocument();
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });

  it("declines a Timed Offer with separate offer_declined + 30-day cooldown explanation", async () => {
    const offer = createOffer({
      expiresAt: new Date(NOW_MS + 5 * 86_400_000), // > 48h -> no expiring-soon badge
    });
    const onRespond = vi.fn().mockResolvedValue({
      ok: true as const,
      data: {
        offerId: offer.id,
        applicationId: offer.applicationId,
        status: "declined" as const,
        lifecycleState: "offer_declined" as const,
        jobStatus: "published" as const,
        hiredCount: 0,
        headcount: 2,
        respondedAt: new Date(NOW_MS + 1_000),
      },
    });
    const onLifecycleChange = vi.fn();

    const { container } = render(
      <CandidateOfferCard
        offers={[offer]}
        onRespond={onRespond}
        onLifecycleChange={onLifecycleChange}
        nowMs={NOW_MS}
      />,
    );

    expect(screen.queryByTestId("offer-expiring-soon-badge")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Từ chối Offer/i }));
    expect(
      screen.getByText(/tách biệt hoàn toàn khỏi Bị từ chối.*30 ngày/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Lời nhắn gửi nhà tuyển dụng/i), {
      target: { value: "Cảm ơn công ty, hiện mình đã chọn hướng đi khác." },
    });

    const confirmButtons = screen.getAllByRole("button", { name: /Từ chối Offer/i });
    const confirmButton = confirmButtons.at(-1);
    expect(confirmButton).toBeDefined();
    fireEvent.click(confirmButton!);

    await waitFor(() => {
      expect(onRespond).toHaveBeenCalledWith({
        offerId: offer.id,
        decision: "decline",
        note: "Cảm ơn công ty, hiện mình đã chọn hướng đi khác.",
      });
    });

    expect(onLifecycleChange).toHaveBeenCalledWith("offer_declined");
    expect(await screen.findByText(/Ứng viên đã từ chối/i)).toBeInTheDocument();
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });
});

describe("CandidateChatPanel", () => {
  it("displays N/2000 char counter, sends a message, and applies soft Electric Sky highlight fade", async () => {
    const thread = createChatThread();
    const onMarkRead = vi.fn().mockResolvedValue({
      ok: true as const,
      data: {
        applicationId: thread.applicationId,
        viewerSide: "candidate" as const,
        markedCount: 1,
        readAt: new Date(NOW_MS),
      },
    });
    const onSendMessage = vi.fn().mockResolvedValue({
      ok: true as const,
      data: {
        message: {
          id: "msg-2",
          applicationId: thread.applicationId,
          senderUserId: "u-cand-1",
          senderName: "Ứng viên Test",
          senderSide: "candidate" as const,
          bodyPlain: "Chào anh/chị HR, mình đã sẵn sàng cho buổi phỏng vấn ạ.",
          readAt: null,
          createdAt: new Date(NOW_MS),
        },
      },
    });

    const { container } = render(
      <CandidateChatPanel
        applicationId={thread.applicationId}
        initialThread={thread}
        organizationName="TechViet Labs"
        onSendMessage={onSendMessage}
        onMarkRead={onMarkRead}
      />,
    );

    expect(screen.getByTestId("chat-char-counter")).toHaveTextContent("0/2000");

    const textarea = screen.getByPlaceholderText(/Nhập tin nhắn cho đối phương/i);
    fireEvent.change(textarea, {
      target: { value: "Chào anh/chị HR, mình đã sẵn sàng cho buổi phỏng vấn ạ." },
    });

    expect(screen.getByTestId("chat-char-counter")).toHaveTextContent("55/2000");

    fireEvent.click(screen.getByRole("button", { name: /Gửi tin nhắn/i }));

    await waitFor(() => {
      expect(onSendMessage).toHaveBeenCalledWith({
        applicationId: thread.applicationId,
        bodyPlain: "Chào anh/chị HR, mình đã sẵn sàng cho buổi phỏng vấn ạ.",
      });
    });

    const newMsgBubble = await screen.findByText(
      "Chào anh/chị HR, mình đã sẵn sàng cho buổi phỏng vấn ạ.",
    );
    expect(newMsgBubble.className).toContain("bg-[var(--accent-sky-soft)]");
    expect(newMsgBubble.className).toContain("motion-reduce:transition-none");
    expect(screen.getByTestId("chat-char-counter")).toHaveTextContent("0/2000");
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });

  it("locks chat composer with a clear read-only banner when closed_at + 14d has elapsed", () => {
    const thread = createChatThread({
      unreadCount: 0,
      isReadOnly: true,
      readOnlyReason: "archived_14d",
      readOnlyAt: new Date("2026-06-20T00:00:00.000Z"),
    });

    const { container } = render(
      <CandidateChatPanel
        applicationId={thread.applicationId}
        initialThread={thread}
        organizationName="TechViet Labs"
      />,
    );

    expect(screen.getByTestId("chat-readonly-banner")).toHaveTextContent(
      /Hồ sơ đã đóng quá 14 ngày\. Hội thoại đã chuyển sang chế độ chỉ đọc/i,
    );
    expect(screen.queryByRole("button", { name: /Gửi tin nhắn/i })).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText(/Nhập tin nhắn cho đối phương/i),
    ).not.toBeInTheDocument();
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });
});

describe("ApplicationTimelineView M4 integration", () => {
  it("formats M4 candidate_visible events and mounts Offer, Interview Picker, and Chat Panel", () => {
    const app: CandidateApplicationDetail = {
      id: "66666666-6666-4666-8666-666666666666",
      jobId: "44444444-4444-4444-8444-444444444444",
      jobSlug: "senior-fullstack-engineer",
      jobTitle: "Senior Fullstack Engineer",
      jobLevel: "senior",
      jobWorkingForm: "hybrid",
      jobCitySlug: "ho-chi-minh",
      salarySummary: "40 – 60 triệu (Gross)",
      organizationId: "55555555-5555-4555-8555-555555555555",
      organizationName: "TechViet Labs",
      organizationSlug: "techviet-labs",
      organizationLogoUrl: null,
      source: "direct_apply",
      lifecycleState: "active",
      currentStageId: "stage-offer",
      currentStageName: "Offer",
      currentStageType: "offer",
      cvSourceId: "cv-1",
      cvVersionNo: 1,
      cvSnapshotFilename: "backend-senior.pdf",
      hasCvSnapshot: true,
      cvSnapshotDownloadUrl: "/api/candidate/applications/66666666-6666-4666-8666-666666666666/cv",
      coverLetter: null,
      cvRetentionConsent: false,
      knockoutFailed: false,
      firstViewedAt: new Date("2026-06-11T08:00:00Z"),
      firstRespondedAt: new Date("2026-06-12T08:00:00Z"),
      rejectionReasonCode: null,
      rejectionNotePlain: null,
      closedAt: null,
      createdAt: new Date("2026-06-10T08:00:00Z"),
      updatedAt: new Date("2026-06-15T08:00:00Z"),
      canSwapCv: false,
      canWithdraw: true,
      latestEventType: "offer_sent",
      latestEventAt: new Date("2026-06-15T08:00:00Z"),
      screeningAnswers: [],
      events: [
        {
          id: "ev-1",
          eventType: "application_viewed",
          visibility: "candidate_visible",
          payloadJson: null,
          createdAt: new Date("2026-06-11T08:00:00Z"),
        },
        {
          id: "ev-2",
          eventType: "interview_invited",
          visibility: "candidate_visible",
          payloadJson: { title: "Vòng 1 — Kỹ thuật" },
          createdAt: new Date("2026-06-12T08:00:00Z"),
        },
        {
          id: "ev-3",
          eventType: "interview_booked",
          visibility: "candidate_visible",
          payloadJson: { title: "Vòng 1 — Kỹ thuật", scheduledStartAt: "2026-06-14T02:00:00Z" },
          createdAt: new Date("2026-06-12T09:00:00Z"),
        },
        {
          id: "ev-4",
          eventType: "offer_sent",
          visibility: "candidate_visible",
          payloadJson: { salarySummary: "55 triệu VND (Gross)" },
          createdAt: new Date("2026-06-15T08:00:00Z"),
        },
      ],
    };

    const { container } = render(
      <ApplicationTimelineView
        application={app}
        availableCvs={[]}
        interviewRounds={[createInterviewRound()]}
        offers={[createOffer()]}
        chatThread={createChatThread({ unreadCount: 0 })}
      />,
    );

    expect(screen.getByText("Nhà tuyển dụng đã xem hồ sơ")).toBeInTheDocument();
    expect(screen.getByText("Nhận lời mời chọn lịch phỏng vấn")).toBeInTheDocument();
    expect(screen.getByText("Đã chốt lịch phỏng vấn")).toBeInTheDocument();
    expect(screen.getByText("Nhận đề nghị tuyển dụng (Offer)")).toBeInTheDocument();
    expect(screen.getByText("Đề nghị tuyển dụng có thời hạn (Timed Offer)")).toBeInTheDocument();
    expect(screen.getByText(/Lịch phỏng vấn \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Trao đổi trực tiếp 1-1/)).toBeInTheDocument();
    expect(EMOJI_RE.test(container.textContent ?? "")).toBe(false);
  });
});

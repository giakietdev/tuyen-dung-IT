import type { PlatformRole } from "@/db/schema";
import { APP_DOMAIN, JOB_ALERT_CONFIRM_TTL_HOURS } from "@/lib/constants";
import { formatVnDateTime } from "@/lib/datetime";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Single-escape contract for plain-text values interpolated into HTML templates.
 * Call once at render time; never pass already-escaped HTML into escapeHtml().
 */
export function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

function sanitizeEmailUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    (trimmed.startsWith("/") && !trimmed.startsWith("//"))
  ) {
    return trimmed;
  }
  return `https://${APP_DOMAIN}`;
}

function wrapEditorialLayout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#fafaf8;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e7e5e4;border-radius:12px;">
    <tr>
      <td style="padding:24px 28px;border-bottom:1px solid #e7e5e4;">
        <strong style="font-size:16px;color:#1d4ed8;letter-spacing:-0.01em;">VN.ITJobs</strong>
        <span style="font-size:12px;color:#6b7280;margin-left:8px;">${APP_DOMAIN}</span>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        ${bodyHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;border-top:1px solid #e7e5e4;font-size:12px;color:#6b7280;">
        Email tự động từ <strong>VN.ITJobs</strong> (${APP_DOMAIN}). Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderOtpEmail(params: {
  otp: string;
  purpose: string;
  expiresMinutes: number;
}): RenderedEmail {
  const safeOtp = escapeHtml(params.otp);
  const safePurpose = escapeHtml(params.purpose);
  const expires = Math.max(1, Math.floor(params.expiresMinutes));

  const subject = `[VN.ITJobs] Mã xác thực OTP: ${params.otp}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Mã xác thực của bạn</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
      Mục đích: <strong>${safePurpose}</strong>
    </p>
    <div style="margin:20px 0;padding:16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;text-align:center;">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.25em;color:#1d4ed8;">${safeOtp}</span>
    </div>
    <p style="margin:0;font-size:13px;line-height:1.6;color:#4b5563;">
      Mã có hiệu lực trong <strong>${expires} phút</strong>. Tuyệt đối không chia sẻ mã này với bất kỳ ai.
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Mục đích: ${params.purpose}`,
    `Mã OTP của bạn: ${params.otp}`,
    `Mã có hiệu lực trong ${expires} phút.`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderOrgInviteEmail(params: {
  orgName: string;
  inviterName: string;
  roleLabel: string;
  acceptUrl: string;
}): RenderedEmail {
  const safeOrgName = escapeHtml(params.orgName);
  const safeInviterName = escapeHtml(params.inviterName);
  const safeRoleLabel = escapeHtml(params.roleLabel);
  const cleanUrl = sanitizeEmailUrl(params.acceptUrl);
  const safeAcceptUrl = escapeHtml(cleanUrl);

  const subject = `[VN.ITJobs] Lời mời tham gia workspace ${params.orgName}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Lời mời tham gia Workspace</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
      <strong>${safeInviterName}</strong> đã mời bạn tham gia workspace của <strong>${safeOrgName}</strong> trên <strong>VN.ITJobs</strong> với vai trò <strong>${safeRoleLabel}</strong>.
    </p>
    <p style="margin:24px 0;">
      <a href="${safeAcceptUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Chấp nhận lời mời
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeAcceptUrl}
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `${params.inviterName} đã mời bạn tham gia workspace của ${params.orgName} với vai trò ${params.roleLabel}.`,
    `Chấp nhận lời mời tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderTalentInviteEmail(params: {
  candidateName: string;
  orgName: string;
  jobTitle: string;
  salarySummary?: string | null;
  messagePlain: string;
  inviteUrl: string;
  expiresAtLabel: string;
}): RenderedEmail {
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeMessage = escapeHtml(params.messagePlain).replace(/\r?\n/g, "<br />");
  const safeExpires = escapeHtml(params.expiresAtLabel);
  const cleanUrl = sanitizeEmailUrl(params.inviteUrl);
  const safeInviteUrl = escapeHtml(cleanUrl);
  const salaryBlock = params.salarySummary
    ? `<p style="margin:0 0 12px;font-size:13px;color:#059669;font-weight:600;">Mức lương: ${escapeHtml(params.salarySummary)}</p>`
    : "";

  const subject = `[VN.ITJobs] ${params.orgName} mời bạn ứng tuyển vị trí ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Lời mời ứng tuyển từ doanh nghiệp đã xác thực</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeCandidateName}</strong>, <strong>${safeOrgName}</strong> quan tâm tới hồ sơ ẩn danh của bạn và gửi lời mời cho vị trí <strong>${safeJobTitle}</strong>.
    </p>
    ${salaryBlock}
    <div style="margin:16px 0;padding:14px 16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:14px;line-height:1.6;color:#1f2937;">
      ${safeMessage}
    </div>
    <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#4b5563;">
      Thông tin liên hệ của bạn vẫn đang được ẩn. Chỉ khi bạn chủ động đồng ý và chọn CV, nhà tuyển dụng mới thấy tên, email và số điện thoại của bạn. Lời mời hết hạn vào <strong>${safeExpires}</strong>.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeInviteUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem lời mời &amp; phản hồi
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.candidateName},`,
    `${params.orgName} đã gửi lời mời ứng tuyển vị trí: ${params.jobTitle}`,
    ...(params.salarySummary ? [`Mức lương: ${params.salarySummary}`] : []),
    `Lời nhắn: ${params.messagePlain}`,
    `Hết hạn: ${params.expiresAtLabel}`,
    `Xem và phản hồi tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderTalentInviteAcceptedEmail(params: {
  recruiterName: string;
  candidateName: string;
  orgName: string;
  jobTitle: string;
  workspaceUrl: string;
}): RenderedEmail {
  const safeRecruiterName = escapeHtml(params.recruiterName);
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const cleanUrl = sanitizeEmailUrl(params.workspaceUrl);
  const safeWorkspaceUrl = escapeHtml(cleanUrl);

  const subject = `[VN.ITJobs] ${params.candidateName} đã chấp nhận lời mời vị trí ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Ứng viên đã chấp nhận lời mời</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeRecruiterName}</strong>, ứng viên <strong>${safeCandidateName}</strong> đã đồng ý lời mời ứng tuyển vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong> và đính kèm CV chính thức.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeWorkspaceUrl}" style="display:inline-block;padding:12px 20px;background-color:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Mở hồ sơ trong Workspace
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.recruiterName},`,
    `${params.candidateName} đã chấp nhận lời mời cho vị trí ${params.jobTitle} tại ${params.orgName}.`,
    `Xem chi tiết tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderApplicationSubmittedEmail(params: {
  candidateName: string;
  orgName: string;
  jobTitle: string;
  cvLabel: string;
  applicationUrl: string;
}): RenderedEmail {
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeCvLabel = escapeHtml(params.cvLabel);
  const cleanUrl = sanitizeEmailUrl(params.applicationUrl);
  const safeApplicationUrl = escapeHtml(cleanUrl);

  const subject = `[VN.ITJobs] Đã nộp hồ sơ vị trí ${params.jobTitle} tại ${params.orgName}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Hồ sơ ứng tuyển đã được tiếp nhận</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeCandidateName}</strong>, đơn ứng tuyển của bạn cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong> đã được gửi thành công.
    </p>
    <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#4b5563;">
      CV đã nộp: <strong>${safeCvLabel}</strong>. Bạn có thể theo dõi tiến trình phản hồi minh bạch hoặc cập nhật CV khi hồ sơ còn ở bước <em>Đã nộp</em>.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeApplicationUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Theo dõi đơn ứng tuyển
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.candidateName},`,
    `Bạn đã nộp hồ sơ thành công vị trí ${params.jobTitle} tại ${params.orgName}.`,
    `CV đã nộp: ${params.cvLabel}`,
    `Theo dõi tiến trình tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderApplicationWithdrawnEmail(params: {
  recipientName: string;
  candidateName: string;
  orgName: string;
  jobTitle: string;
  reason?: string | null;
  detailUrl: string;
}): RenderedEmail {
  const safeRecipientName = escapeHtml(params.recipientName);
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const cleanUrl = sanitizeEmailUrl(params.detailUrl);
  const safeDetailUrl = escapeHtml(cleanUrl);
  const reasonBlock = params.reason
    ? `<p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#4b5563;">Lý do: <strong>${escapeHtml(params.reason)}</strong></p>`
    : "";

  const subject = `[VN.ITJobs] Cập nhật rút hồ sơ vị trí ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Đơn ứng tuyển đã được rút</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeRecipientName}</strong>, đơn ứng tuyển của <strong>${safeCandidateName}</strong> cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong> đã chuyển sang trạng thái <strong>Đã rút</strong>.
    </p>
    ${reasonBlock}
    <p style="margin:20px 0;">
      <a href="${safeDetailUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem chi tiết đơn
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.recipientName},`,
    `Đơn ứng tuyển của ${params.candidateName} cho vị trí ${params.jobTitle} tại ${params.orgName} đã được rút.`,
    ...(params.reason ? [`Lý do: ${params.reason}`] : []),
    `Xem chi tiết tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export interface JobAlertDigestItem {
  title: string;
  orgName: string;
  salarySummary: string;
  locationLabel: string;
  url: string;
}

export function renderJobAlertConfirmEmail(params: {
  confirmUrl: string;
  frequencyLabel: string;
}): RenderedEmail {
  const safeFreq = escapeHtml(params.frequencyLabel);
  const cleanUrl = sanitizeEmailUrl(params.confirmUrl);
  const safeConfirmUrl = escapeHtml(cleanUrl);
  const ttlHours = JOB_ALERT_CONFIRM_TTL_HOURS;

  const subject = `[VN.ITJobs] Xác nhận đăng ký thông báo việc làm IT (${params.frequencyLabel})`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Xác nhận đăng ký Job Alert</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
      Bạn vừa đăng ký nhận thông báo việc làm IT (<strong>${safeFreq}</strong>) trên <strong>VN.ITJobs</strong>. Vui lòng bấm nút bên dưới để xác nhận địa chỉ email và kích hoạt Job Alert.
    </p>
    <p style="margin:24px 0;">
      <a href="${safeConfirmUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xác nhận kích hoạt Job Alert
      </a>
    </p>
    <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#4b5563;">
      Liên kết xác nhận có hiệu lực trong <strong>${ttlHours} giờ</strong>. Nếu bạn không thực hiện đăng ký này, vui lòng bỏ qua email — Job Alert sẽ không được kích hoạt.
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeConfirmUrl}
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN}) — Xác nhận đăng ký Job Alert (${params.frequencyLabel})`,
    `Vui lòng mở liên kết sau trong vòng ${ttlHours} giờ để kích hoạt thông báo việc làm IT:`,
    cleanUrl,
    `Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderJobAlertDigestEmail(params: {
  frequencyLabel: string;
  filterSummary: string;
  jobs: readonly JobAlertDigestItem[];
  unsubscribeUrl: string;
}): RenderedEmail {
  const safeFreq = escapeHtml(params.frequencyLabel);
  const safeFilter = escapeHtml(params.filterSummary);
  const cleanUnsub = sanitizeEmailUrl(params.unsubscribeUrl);
  const safeUnsub = escapeHtml(cleanUnsub);

  const itemsHtml = params.jobs
    .map((job) => {
      const safeTitle = escapeHtml(job.title);
      const safeOrg = escapeHtml(job.orgName);
      const safeSalary = escapeHtml(job.salarySummary);
      const safeLocation = escapeHtml(job.locationLabel);
      const safeJobUrl = escapeHtml(sanitizeEmailUrl(job.url));
      return `<li style="margin:0 0 12px;padding:12px 14px;border:1px solid #e7e5e4;border-radius:8px;list-style:none;">
        <a href="${safeJobUrl}" style="font-size:15px;font-weight:600;color:#1d4ed8;text-decoration:none;">${safeTitle}</a>
        <div style="margin-top:4px;font-size:13px;color:#374151;">${safeOrg} · ${safeLocation}</div>
        <div style="margin-top:4px;font-size:13px;font-weight:600;color:#059669;">${safeSalary}</div>
      </li>`;
    })
    .join("");

  const subject = `[VN.ITJobs] ${params.jobs.length} việc làm IT mới phù hợp (${params.frequencyLabel})`;
  const bodyHtml = `
    <h1 style="margin:0 0 10px;font-size:20px;color:#111827;">Thông báo việc làm IT (${safeFreq})</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
      Bộ lọc đã lưu: <strong>${safeFilter}</strong>
    </p>
    <ul style="margin:0 0 16px;padding:0;">${itemsHtml}</ul>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">
      Không muốn nhận thông báo này nữa? <a href="${safeUnsub}" style="color:#1d4ed8;">Hủy đăng ký Job Alert</a>.
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN}) — Thông báo việc làm IT (${params.frequencyLabel})`,
    `Bộ lọc: ${params.filterSummary}`,
    ...params.jobs.map(
      (job) =>
        `- ${job.title} | ${job.orgName} (${job.locationLabel}) | ${job.salarySummary} -> ${sanitizeEmailUrl(job.url)}`
    ),
    `Hủy đăng ký: ${cleanUnsub}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

function escapeMultilinePlainText(raw: string): string {
  return escapeHtml(raw).replace(/\r?\n/g, "<br />");
}

export function renderApplicationRejectedEmail(params: {
  candidateName: string;
  orgName: string;
  jobTitle: string;
  reasonLabel: string;
  notePlain?: string | null;
  detailUrl: string;
}): RenderedEmail {
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeReasonLabel = escapeHtml(params.reasonLabel);
  const cleanUrl = sanitizeEmailUrl(params.detailUrl);
  const safeDetailUrl = escapeHtml(cleanUrl);
  const noteBlock = params.notePlain
    ? `<div style="margin:16px 0;padding:14px 16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:14px;line-height:1.6;color:#1f2937;">
        ${escapeMultilinePlainText(params.notePlain)}
      </div>`
    : "";

  const subject = `[VN.ITJobs] Cập nhật kết quả hồ sơ vị trí ${params.jobTitle} tại ${params.orgName}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Cập nhật kết quả ứng tuyển</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeCandidateName}</strong>, cảm ơn bạn đã quan tâm và nộp hồ sơ cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong>.
    </p>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Sau khi xem xét kỹ lưỡng, doanh nghiệp chưa thể tiếp tục đồng hành cùng hồ sơ của bạn trong đợt tuyển dụng này. Lý do chính: <strong>${safeReasonLabel}</strong>.
    </p>
    ${noteBlock}
    <p style="margin:20px 0;">
      <a href="${safeDetailUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem chi tiết đơn ứng tuyển
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.candidateName},`,
    `Hồ sơ của bạn cho vị trí ${params.jobTitle} tại ${params.orgName} chưa phù hợp trong đợt tuyển dụng này.`,
    `Lý do chính: ${params.reasonLabel}`,
    ...(params.notePlain ? [`Ghi chú từ nhà tuyển dụng: ${params.notePlain}`] : []),
    `Xem chi tiết tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderInterviewInviteEmail(params: {
  candidateName: string;
  orgName: string;
  jobTitle: string;
  roundTitle: string;
  expiresAtLabel: string;
  minNoticeHours: number;
  slotCount: number;
  pickSlotUrl: string;
}): RenderedEmail {
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeRoundTitle = escapeHtml(params.roundTitle);
  const safeExpires = escapeHtml(params.expiresAtLabel);
  const cleanUrl = sanitizeEmailUrl(params.pickSlotUrl);
  const safePickUrl = escapeHtml(cleanUrl);
  const noticeHours = Math.max(1, Math.floor(params.minNoticeHours));
  const slotCount = Math.max(1, Math.floor(params.slotCount));

  const subject = `[VN.ITJobs] Mời chọn lịch phỏng vấn: ${params.roundTitle} — ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Lời mời chọn khung giờ phỏng vấn</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeCandidateName}</strong>, <strong>${safeOrgName}</strong> trân trọng mời bạn tham gia vòng <strong>${safeRoundTitle}</strong> cho vị trí <strong>${safeJobTitle}</strong>.
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:13px;line-height:1.6;color:#374151;">
      <div>Số khung giờ có thể chọn: <strong>${slotCount} khung giờ</strong></div>
      <div>Hạn chọn lịch: <strong>${safeExpires}</strong></div>
      <div>Lưu ý: Cần chọn khung giờ cách thời điểm hiện tại tối thiểu <strong>${noticeHours} giờ</strong>.</div>
    </div>
    <p style="margin:20px 0;">
      <a href="${safePickUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Chọn khung giờ phỏng vấn
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.candidateName},`,
    `${params.orgName} mời bạn chọn lịch phỏng vấn vòng "${params.roundTitle}" cho vị trí ${params.jobTitle}.`,
    `Số khung giờ khả dụng: ${slotCount}`,
    `Hạn chọn lịch: ${params.expiresAtLabel} (trước giờ phỏng vấn tối thiểu ${noticeHours} giờ).`,
    `Chọn lịch tại: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderInterviewConfirmedEmail(params: {
  recipientName: string;
  candidateName: string;
  orgName: string;
  jobTitle: string;
  roundTitle: string;
  scheduledTimeLabel: string;
  locationLabel: string;
  meetingLink?: string | null;
  notesPlain?: string | null;
  detailUrl: string;
}): RenderedEmail {
  const safeRecipientName = escapeHtml(params.recipientName);
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeRoundTitle = escapeHtml(params.roundTitle);
  const safeTime = escapeHtml(params.scheduledTimeLabel);
  const safeLocation = escapeHtml(params.locationLabel);
  const cleanDetailUrl = sanitizeEmailUrl(params.detailUrl);
  const safeDetailUrl = escapeHtml(cleanDetailUrl);

  const cleanMeetingLink = params.meetingLink ? sanitizeEmailUrl(params.meetingLink) : null;
  const meetingRow = cleanMeetingLink
    ? `<div style="margin-top:6px;">Liên kết họp: <a href="${escapeHtml(cleanMeetingLink)}" style="color:#1d4ed8;">${escapeHtml(cleanMeetingLink)}</a></div>`
    : "";
  const notesBlock = params.notesPlain
    ? `<div style="margin:16px 0;padding:14px 16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:13px;line-height:1.6;color:#1f2937;">
        <strong>Ghi chú:</strong><br />${escapeMultilinePlainText(params.notesPlain)}
      </div>`
    : "";

  const subject = `[VN.ITJobs] Đã xác nhận lịch phỏng vấn: ${params.roundTitle} — ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#059669;">Lịch phỏng vấn đã được xác nhận</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeRecipientName}</strong>, lịch phỏng vấn vòng <strong>${safeRoundTitle}</strong> cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong> (ứng viên: <strong>${safeCandidateName}</strong>) đã được chốt.
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;font-size:13px;line-height:1.6;color:#065f46;">
      <div><strong>Thời gian:</strong> ${safeTime}</div>
      <div style="margin-top:6px;"><strong>Địa điểm / Hình thức:</strong> ${safeLocation}</div>
      ${meetingRow}
    </div>
    ${notesBlock}
    <p style="margin:0 0 16px;font-size:13px;color:#4b5563;">
      Tệp lịch mời chuẩn <code>.ics</code> đã được đính kèm theo email này để bạn thêm nhanh vào Google Calendar / Outlook.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeDetailUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem chi tiết lịch phỏng vấn
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.recipientName},`,
    `Lịch phỏng vấn vòng "${params.roundTitle}" cho vị trí ${params.jobTitle} tại ${params.orgName} (ứng viên: ${params.candidateName}) đã được xác nhận.`,
    `Thời gian: ${params.scheduledTimeLabel}`,
    `Địa điểm: ${params.locationLabel}`,
    ...(cleanMeetingLink ? [`Liên kết họp: ${cleanMeetingLink}`] : []),
    ...(params.notesPlain ? [`Ghi chú: ${params.notesPlain}`] : []),
    `Xem chi tiết tại: ${cleanDetailUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderInterviewCancelledEmail(params: {
  recipientName: string;
  candidateName: string;
  orgName: string;
  jobTitle: string;
  roundTitle: string;
  scheduledTimeLabel?: string | null;
  reasonPlain?: string | null;
  detailUrl: string;
}): RenderedEmail {
  const safeRecipientName = escapeHtml(params.recipientName);
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeRoundTitle = escapeHtml(params.roundTitle);
  const cleanDetailUrl = sanitizeEmailUrl(params.detailUrl);
  const safeDetailUrl = escapeHtml(cleanDetailUrl);
  const timeRow = params.scheduledTimeLabel
    ? `<p style="margin:0 0 12px;font-size:13px;color:#4b5563;">Khung giờ trước đó: <strong>${escapeHtml(params.scheduledTimeLabel)}</strong></p>`
    : "";
  const reasonBlock = params.reasonPlain
    ? `<div style="margin:16px 0;padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.6;color:#991b1b;">
        <strong>Lý do hủy:</strong> ${escapeMultilinePlainText(params.reasonPlain)}
      </div>`
    : "";

  const subject = `[VN.ITJobs] Hủy lịch phỏng vấn: ${params.roundTitle} — ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#dc2626;">Lịch phỏng vấn đã bị hủy</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeRecipientName}</strong>, vòng phỏng vấn <strong>${safeRoundTitle}</strong> cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong> (ứng viên: <strong>${safeCandidateName}</strong>) đã được hủy.
    </p>
    ${timeRow}
    ${reasonBlock}
    <p style="margin:20px 0;">
      <a href="${safeDetailUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem chi tiết hồ sơ
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.recipientName},`,
    `Vòng phỏng vấn "${params.roundTitle}" cho vị trí ${params.jobTitle} tại ${params.orgName} (ứng viên: ${params.candidateName}) đã bị hủy.`,
    ...(params.scheduledTimeLabel ? [`Khung giờ trước đó: ${params.scheduledTimeLabel}`] : []),
    ...(params.reasonPlain ? [`Lý do hủy: ${params.reasonPlain}`] : []),
    `Xem chi tiết tại: ${cleanDetailUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderInterviewReminderEmail(params: {
  recipientName: string;
  candidateName: string;
  orgName: string;
  jobTitle: string;
  roundTitle: string;
  reminderWindowLabel: string;
  scheduledTimeLabel: string;
  locationLabel: string;
  meetingLink?: string | null;
  detailUrl: string;
}): RenderedEmail {
  const safeRecipientName = escapeHtml(params.recipientName);
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeRoundTitle = escapeHtml(params.roundTitle);
  const safeWindow = escapeHtml(params.reminderWindowLabel);
  const safeTime = escapeHtml(params.scheduledTimeLabel);
  const safeLocation = escapeHtml(params.locationLabel);
  const cleanDetailUrl = sanitizeEmailUrl(params.detailUrl);
  const safeDetailUrl = escapeHtml(cleanDetailUrl);
  const cleanMeetingLink = params.meetingLink ? sanitizeEmailUrl(params.meetingLink) : null;
  const meetingRow = cleanMeetingLink
    ? `<div style="margin-top:6px;">Liên kết họp: <a href="${escapeHtml(cleanMeetingLink)}" style="color:#1d4ed8;">${escapeHtml(cleanMeetingLink)}</a></div>`
    : "";

  const subject = `[VN.ITJobs] Nhắc lịch phỏng vấn (${params.reminderWindowLabel}): ${params.roundTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#d97706;">Nhắc lịch phỏng vấn sắp diễn ra (${safeWindow})</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeRecipientName}</strong>, bạn có buổi phỏng vấn vòng <strong>${safeRoundTitle}</strong> cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong> (ứng viên: <strong>${safeCandidateName}</strong>).
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;line-height:1.6;color:#92400e;">
      <div><strong>Thời gian:</strong> ${safeTime}</div>
      <div style="margin-top:6px;"><strong>Địa điểm / Hình thức:</strong> ${safeLocation}</div>
      ${meetingRow}
    </div>
    <p style="margin:20px 0;">
      <a href="${safeDetailUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Mở chi tiết buổi phỏng vấn
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.recipientName},`,
    `Nhắc lịch phỏng vấn (${params.reminderWindowLabel}): vòng "${params.roundTitle}" cho vị trí ${params.jobTitle} tại ${params.orgName} (ứng viên: ${params.candidateName}).`,
    `Thời gian: ${params.scheduledTimeLabel}`,
    `Địa điểm: ${params.locationLabel}`,
    ...(cleanMeetingLink ? [`Liên kết họp: ${cleanMeetingLink}`] : []),
    `Xem chi tiết tại: ${cleanDetailUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderOfferSentEmail(params: {
  candidateName: string;
  orgName: string;
  jobTitle: string;
  salarySummary: string;
  startDateLabel?: string | null;
  expiresAtLabel: string;
  benefitsSummaryPlain?: string | null;
  notesPlain?: string | null;
  offerUrl: string;
}): RenderedEmail {
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const safeSalary = escapeHtml(params.salarySummary);
  const safeExpires = escapeHtml(params.expiresAtLabel);
  const cleanOfferUrl = sanitizeEmailUrl(params.offerUrl);
  const safeOfferUrl = escapeHtml(cleanOfferUrl);
  const startDateRow = params.startDateLabel
    ? `<div style="margin-top:6px;"><strong>Ngày dự kiến nhận việc:</strong> ${escapeHtml(params.startDateLabel)}</div>`
    : "";
  const benefitsBlock = params.benefitsSummaryPlain
    ? `<div style="margin:12px 0;padding:12px 14px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:13px;line-height:1.6;color:#1f2937;">
        <strong>Phúc lợi nổi bật:</strong><br />${escapeMultilinePlainText(params.benefitsSummaryPlain)}
      </div>`
    : "";
  const notesBlock = params.notesPlain
    ? `<div style="margin:12px 0;padding:12px 14px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:13px;line-height:1.6;color:#1f2937;">
        <strong>Ghi chú kèm theo:</strong><br />${escapeMultilinePlainText(params.notesPlain)}
      </div>`
    : "";

  const subject = `[VN.ITJobs] Thư mời nhận việc (Offer): ${params.jobTitle} tại ${params.orgName}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#059669;">Chúc mừng! Bạn nhận được đề nghị tuyển dụng (Offer)</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeCandidateName}</strong>, <strong>${safeOrgName}</strong> trân trọng gửi đến bạn thư mời nhận việc cho vị trí <strong>${safeJobTitle}</strong>.
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;font-size:13px;line-height:1.6;color:#065f46;">
      <div><strong>Mức lương đề nghị:</strong> ${safeSalary}</div>
      ${startDateRow}
      <div style="margin-top:6px;"><strong>Hạn phản hồi Offer:</strong> ${safeExpires}</div>
    </div>
    ${benefitsBlock}
    ${notesBlock}
    <p style="margin:20px 0;">
      <a href="${safeOfferUrl}" style="display:inline-block;padding:12px 20px;background-color:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem chi tiết &amp; Phản hồi Offer
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.candidateName},`,
    `${params.orgName} đã gửi thư mời nhận việc (Offer) cho vị trí ${params.jobTitle}.`,
    `Mức lương đề nghị: ${params.salarySummary}`,
    ...(params.startDateLabel ? [`Ngày dự kiến nhận việc: ${params.startDateLabel}`] : []),
    `Hạn phản hồi: ${params.expiresAtLabel}`,
    ...(params.benefitsSummaryPlain ? [`Phúc lợi: ${params.benefitsSummaryPlain}`] : []),
    ...(params.notesPlain ? [`Ghi chú: ${params.notesPlain}`] : []),
    `Xem và phản hồi tại: ${cleanOfferUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderOfferRespondedEmail(params: {
  recipientName: string;
  candidateName: string;
  orgName: string;
  jobTitle: string;
  decision: "accepted" | "declined";
  responseNotePlain?: string | null;
  workspaceUrl: string;
}): RenderedEmail {
  const safeRecipientName = escapeHtml(params.recipientName);
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const cleanWorkspaceUrl = sanitizeEmailUrl(params.workspaceUrl);
  const safeWorkspaceUrl = escapeHtml(cleanWorkspaceUrl);
  const isAccepted = params.decision === "accepted";
  const decisionLabel = isAccepted ? "Chấp nhận Offer" : "Từ chối Offer";
  const headingColor = isAccepted ? "#059669" : "#d97706";
  const noteBlock = params.responseNotePlain
    ? `<div style="margin:16px 0;padding:14px 16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:13px;line-height:1.6;color:#1f2937;">
        <strong>Lời nhắn từ ứng viên:</strong><br />${escapeMultilinePlainText(params.responseNotePlain)}
      </div>`
    : "";

  const subject = `[VN.ITJobs] ${params.candidateName} đã ${isAccepted ? "chấp nhận" : "từ chối"} Offer — ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:${headingColor};">Ứng viên đã phản hồi Offer: ${decisionLabel}</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeRecipientName}</strong>, ứng viên <strong>${safeCandidateName}</strong> đã chọn <strong>${decisionLabel}</strong> cho vị trí <strong>${safeJobTitle}</strong> tại <strong>${safeOrgName}</strong>.
    </p>
    ${noteBlock}
    <p style="margin:20px 0;">
      <a href="${safeWorkspaceUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Mở hồ sơ trong Mini-ATS
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.recipientName},`,
    `Ứng viên ${params.candidateName} đã ${isAccepted ? "chấp nhận" : "từ chối"} Offer cho vị trí ${params.jobTitle} tại ${params.orgName}.`,
    ...(params.responseNotePlain ? [`Lời nhắn từ ứng viên: ${params.responseNotePlain}`] : []),
    `Xem trong Workspace: ${cleanWorkspaceUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderOfferWithdrawnEmail(params: {
  candidateName: string;
  orgName: string;
  jobTitle: string;
  reasonPlain?: string | null;
  detailUrl: string;
}): RenderedEmail {
  const safeCandidateName = escapeHtml(params.candidateName);
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const cleanDetailUrl = sanitizeEmailUrl(params.detailUrl);
  const safeDetailUrl = escapeHtml(cleanDetailUrl);
  const reasonBlock = params.reasonPlain
    ? `<div style="margin:16px 0;padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.6;color:#991b1b;">
        <strong>Lý do thu hồi:</strong> ${escapeMultilinePlainText(params.reasonPlain)}
      </div>`
    : "";

  const subject = `[VN.ITJobs] Thu hồi đề nghị tuyển dụng (Offer) — ${params.jobTitle}`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#dc2626;">Đề nghị tuyển dụng đã được thu hồi</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeCandidateName}</strong>, <strong>${safeOrgName}</strong> đã thu hồi thư mời nhận việc (Offer) đang chờ phản hồi cho vị trí <strong>${safeJobTitle}</strong>.
    </p>
    ${reasonBlock}
    <p style="margin:20px 0;">
      <a href="${safeDetailUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xem chi tiết đơn ứng tuyển
      </a>
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.candidateName},`,
    `${params.orgName} đã thu hồi đề nghị tuyển dụng (Offer) cho vị trí ${params.jobTitle}.`,
    ...(params.reasonPlain ? [`Lý do thu hồi: ${params.reasonPlain}`] : []),
    `Xem chi tiết tại: ${cleanDetailUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderAccountDeletedEmail(params: {
  userName: string;
  deletedAtLabel: string;
}): RenderedEmail {
  const safeUserName = escapeHtml(params.userName);
  const safeDeletedAt = escapeHtml(params.deletedAtLabel);

  const subject = `[VN.ITJobs] Xác nhận xóa tài khoản theo Luật 91/2025/QH15`;
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Tài khoản của bạn đã được xóa</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeUserName}</strong>, yêu cầu xóa tài khoản của bạn trên <strong>VN.ITJobs</strong> (${APP_DOMAIN}) đã được xử lý hoàn tất vào lúc <strong>${safeDeletedAt}</strong>.
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#fafaf8;border:1px solid #e7e5e4;border-radius:8px;font-size:13px;line-height:1.6;color:#374151;">
      <p style="margin:0 0 8px;"><strong>Các dữ liệu đã được xử lý theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15:</strong></p>
      <ul style="margin:0;padding-left:18px;">
        <li>Thu hồi toàn bộ phiên đăng nhập và khóa xác thực hai lớp (2FA).</li>
        <li>Xóa toàn bộ tệp CV cá nhân trong Kho CV và ẩn danh hồ sơ ứng viên.</li>
        <li>Rút các đơn ứng tuyển đang xử lý, hủy lời mời Talent Pool đang chờ và tắt Job Alerts.</li>
      </ul>
    </div>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">
      Nếu bạn không thực hiện yêu cầu này, vui lòng liên hệ ngay tới đội ngũ hỗ trợ tại <strong>${APP_DOMAIN}</strong>.
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.userName},`,
    `Tài khoản của bạn trên VN.ITJobs đã được xóa hoàn tất vào lúc ${params.deletedAtLabel}.`,
    `Toàn bộ phiên đăng nhập đã bị thu hồi, tệp CV cá nhân đã được xóa và hồ sơ đã được ẩn danh theo Luật 91/2025/QH15.`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

function resolveAbsoluteEmailActionUrl(rawUrl: string): string {
  const cleanUrl = sanitizeEmailUrl(rawUrl);
  if (cleanUrl.startsWith("/")) {
    return `https://${APP_DOMAIN}${cleanUrl}`;
  }
  return cleanUrl;
}

export type OrgModerationEmailDecision = "approved" | "rejected" | "suspended" | "unbanned";

export interface RenderOrgModerationEmailParams {
  recipientName?: string | null;
  orgName: string;
  decision: OrgModerationEmailDecision;
  /**
   * Public-facing reason (`rejected` / `suspended`) or safe status summary (`unbanned`).
   * Intentionally ignored for `"approved"` so internal Admin notes never leak to employers.
   */
  reasonOrSummary?: string | null;
  actionUrl: string;
  reactivatedCount?: number;
}

export function renderOrgModerationEmail(params: RenderOrgModerationEmailParams): RenderedEmail {
  const safeOrgName = escapeHtml(params.orgName);
  const greetingName = params.recipientName?.trim() || null;
  const greetingHtml = greetingName ? `Xin chào <strong>${escapeHtml(greetingName)}</strong>, ` : "";
  const greetingText = greetingName ? `Xin chào ${greetingName},\n` : "";
  const cleanUrl = resolveAbsoluteEmailActionUrl(params.actionUrl);
  const safeActionUrl = escapeHtml(cleanUrl);
  const reactivatedCount =
    typeof params.reactivatedCount === "number" && params.reactivatedCount > 0
      ? Math.floor(params.reactivatedCount)
      : 0;

  // Never include internal Admin note on "approved".
  const trimmedReasonOrSummary =
    params.decision === "approved" ? null : params.reasonOrSummary?.trim() || null;

  let subject: string;
  let heading: string;
  let headingColor: string;
  let introHtml: string;
  let introText: string;
  let detailHtml = "";
  let detailTextLines: string[] = [];
  let ctaLabel: string;
  let ctaBg: string;

  switch (params.decision) {
    case "approved": {
      subject = `[VN.ITJobs] Doanh nghiệp ${params.orgName} đã được phê duyệt xác thực`;
      heading = "Hồ sơ doanh nghiệp đã được phê duyệt";
      headingColor = "#059669";
      introHtml = `${greetingHtml}hồ sơ doanh nghiệp <strong>${safeOrgName}</strong> trên <strong>VN.ITJobs</strong> đã được quản trị viên phê duyệt xác thực.`;
      introText = `${greetingText}Hồ sơ doanh nghiệp ${params.orgName} trên VN.ITJobs đã được quản trị viên phê duyệt xác thực.`;
      if (reactivatedCount > 0) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;font-size:13px;line-height:1.6;color:#065f46;">
          Đã tự động khôi phục hiển thị <strong>${reactivatedCount} tin tuyển dụng</strong> đủ điều kiện theo hạn mức hiện tại.
        </div>`;
        detailTextLines = [
          `Đã tự động khôi phục hiển thị ${reactivatedCount} tin tuyển dụng đủ điều kiện theo hạn mức hiện tại.`,
        ];
      }
      ctaLabel = "Mở Workspace doanh nghiệp";
      ctaBg = "#059669";
      break;
    }
    case "rejected": {
      subject = `[VN.ITJobs] Hồ sơ doanh nghiệp ${params.orgName} cần bổ sung thông tin`;
      heading = "Yêu cầu xác thực doanh nghiệp chưa được phê duyệt";
      headingColor = "#dc2626";
      introHtml = `${greetingHtml}hồ sơ xác thực doanh nghiệp <strong>${safeOrgName}</strong> trên <strong>VN.ITJobs</strong> tạm thời chưa được phê duyệt. Bạn vui lòng rà soát thông tin theo góp ý bên dưới và gửi xét duyệt lại.`;
      introText = `${greetingText}Hồ sơ xác thực doanh nghiệp ${params.orgName} tạm thời chưa được phê duyệt. Vui lòng rà soát thông tin và gửi xét duyệt lại.`;
      if (trimmedReasonOrSummary) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.6;color:#991b1b;">
          <strong>Lý do từ chối:</strong><br />${escapeMultilinePlainText(trimmedReasonOrSummary)}
        </div>`;
        detailTextLines = [`Lý do từ chối: ${trimmedReasonOrSummary}`];
      }
      ctaLabel = "Cập nhật hồ sơ doanh nghiệp";
      ctaBg = "#1d4ed8";
      break;
    }
    case "suspended": {
      subject = `[VN.ITJobs] Workspace ${params.orgName} đã bị tạm khóa`;
      heading = "Workspace doanh nghiệp đã bị tạm khóa";
      headingColor = "#dc2626";
      introHtml = `${greetingHtml}workspace doanh nghiệp <strong>${safeOrgName}</strong> trên <strong>VN.ITJobs</strong> hiện đã bị quản trị viên tạm khóa. Toàn bộ tin tuyển dụng đang hiển thị đã được tạm dừng và các tương tác đơn ứng tuyển liên quan đang tạm đóng băng cho tới khi có quyết định mở khóa.`;
      introText = `${greetingText}Workspace doanh nghiệp ${params.orgName} hiện đã bị quản trị viên tạm khóa. Toàn bộ tin tuyển dụng đang hiển thị đã được tạm dừng và các tương tác đơn ứng tuyển liên quan đang tạm đóng băng.`;
      if (trimmedReasonOrSummary) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.6;color:#991b1b;">
          <strong>Lý do tạm khóa:</strong><br />${escapeMultilinePlainText(trimmedReasonOrSummary)}
        </div>`;
        detailTextLines = [`Lý do tạm khóa: ${trimmedReasonOrSummary}`];
      }
      ctaLabel = "Xem trạng thái Workspace";
      ctaBg = "#1d4ed8";
      break;
    }
    case "unbanned": {
      subject = `[VN.ITJobs] Workspace ${params.orgName} đã được mở khóa`;
      heading = "Workspace doanh nghiệp đã được mở khóa";
      headingColor = "#059669";
      introHtml = `${greetingHtml}workspace doanh nghiệp <strong>${safeOrgName}</strong> trên <strong>VN.ITJobs</strong> đã được quản trị viên mở khóa.`;
      introText = `${greetingText}Workspace doanh nghiệp ${params.orgName} trên VN.ITJobs đã được quản trị viên mở khóa.`;
      const summaryPartsHtml: string[] = [];
      if (trimmedReasonOrSummary) {
        summaryPartsHtml.push(`<div>${escapeMultilinePlainText(trimmedReasonOrSummary)}</div>`);
        detailTextLines.push(trimmedReasonOrSummary);
      }
      if (reactivatedCount > 0) {
        summaryPartsHtml.push(
          `<div style="margin-top:${trimmedReasonOrSummary ? "6px" : "0"};">Đã khôi phục hiển thị <strong>${reactivatedCount} tin tuyển dụng</strong> đủ điều kiện theo hạn mức hiện tại.</div>`
        );
        detailTextLines.push(
          `Đã khôi phục hiển thị ${reactivatedCount} tin tuyển dụng đủ điều kiện theo hạn mức hiện tại.`
        );
      }
      if (summaryPartsHtml.length > 0) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;font-size:13px;line-height:1.6;color:#065f46;">
          ${summaryPartsHtml.join("")}
        </div>`;
      }
      ctaLabel = "Mở Workspace doanh nghiệp";
      ctaBg = "#059669";
      break;
    }
  }

  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:${headingColor};">${heading}</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      ${introHtml}
    </p>
    ${detailHtml}
    <p style="margin:20px 0;">
      <a href="${safeActionUrl}" style="display:inline-block;padding:12px 20px;background-color:${ctaBg};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        ${ctaLabel}
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeActionUrl}
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    introText,
    ...detailTextLines,
    `${ctaLabel}: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export type JobModerationEmailDecision = "approved" | "rejected" | "hidden" | "restored";

export interface RenderJobModerationEmailParams {
  recipientName?: string | null;
  orgName: string;
  jobTitle: string;
  decision: JobModerationEmailDecision;
  /**
   * Public-facing reason for `"rejected"` or `"hidden"`.
   * Intentionally ignored for `"approved"` and `"restored"` so internal Admin notes never leak.
   */
  reason?: string | null;
  actionUrl: string;
}

export function renderJobModerationEmail(params: RenderJobModerationEmailParams): RenderedEmail {
  const safeOrgName = escapeHtml(params.orgName);
  const safeJobTitle = escapeHtml(params.jobTitle);
  const greetingName = params.recipientName?.trim() || null;
  const greetingHtml = greetingName ? `Xin chào <strong>${escapeHtml(greetingName)}</strong>, ` : "";
  const greetingText = greetingName ? `Xin chào ${greetingName},\n` : "";
  const cleanUrl = resolveAbsoluteEmailActionUrl(params.actionUrl);
  const safeActionUrl = escapeHtml(cleanUrl);

  // Never include internal Admin note on "approved" or "restored".
  const trimmedReason =
    params.decision === "approved" || params.decision === "restored"
      ? null
      : params.reason?.trim() || null;

  let subject: string;
  let heading: string;
  let headingColor: string;
  let introHtml: string;
  let introText: string;
  let detailHtml = "";
  let detailTextLines: string[] = [];
  let ctaLabel: string;
  let ctaBg: string;

  switch (params.decision) {
    case "approved": {
      subject = `[VN.ITJobs] Tin tuyển dụng đã được duyệt: ${params.jobTitle}`;
      heading = "Tin tuyển dụng đã được phê duyệt";
      headingColor = "#059669";
      introHtml = `${greetingHtml}tin tuyển dụng <strong>${safeJobTitle}</strong> của <strong>${safeOrgName}</strong> đã vượt qua kiểm duyệt và đang hiển thị công khai trên <strong>VN.ITJobs</strong>.`;
      introText = `${greetingText}Tin tuyển dụng "${params.jobTitle}" của ${params.orgName} đã vượt qua kiểm duyệt và đang hiển thị công khai trên VN.ITJobs.`;
      ctaLabel = "Xem tin trong Workspace";
      ctaBg = "#059669";
      break;
    }
    case "rejected": {
      subject = `[VN.ITJobs] Tin tuyển dụng chưa đạt kiểm duyệt: ${params.jobTitle}`;
      heading = "Tin tuyển dụng bị từ chối kiểm duyệt";
      headingColor = "#dc2626";
      introHtml = `${greetingHtml}tin tuyển dụng <strong>${safeJobTitle}</strong> của <strong>${safeOrgName}</strong> chưa đạt tiêu chuẩn kiểm duyệt trên <strong>VN.ITJobs</strong>. Bạn có thể chỉnh sửa nội dung theo lý do bên dưới và gửi duyệt lại.`;
      introText = `${greetingText}Tin tuyển dụng "${params.jobTitle}" của ${params.orgName} chưa đạt tiêu chuẩn kiểm duyệt. Bạn có thể chỉnh sửa nội dung và gửi duyệt lại.`;
      if (trimmedReason) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.6;color:#991b1b;">
          <strong>Lý do từ chối:</strong><br />${escapeMultilinePlainText(trimmedReason)}
        </div>`;
        detailTextLines = [`Lý do từ chối: ${trimmedReason}`];
      }
      ctaLabel = "Chỉnh sửa & gửi duyệt lại";
      ctaBg = "#1d4ed8";
      break;
    }
    case "hidden": {
      subject = `[VN.ITJobs] Tin tuyển dụng đã bị tạm ẩn: ${params.jobTitle}`;
      heading = "Tin tuyển dụng đã bị quản trị viên tạm ẩn";
      headingColor = "#d97706";
      introHtml = `${greetingHtml}tin tuyển dụng <strong>${safeJobTitle}</strong> của <strong>${safeOrgName}</strong> đã bị quản trị viên tạm ẩn khỏi danh sách công khai và tạm đóng băng các thao tác tương tác của ứng viên. Bạn có thể chỉnh sửa nội dung để khắc phục và bấm <strong>Gửi kiểm duyệt lại</strong>.`;
      introText = `${greetingText}Tin tuyển dụng "${params.jobTitle}" của ${params.orgName} đã bị quản trị viên tạm ẩn. Bạn có thể chỉnh sửa nội dung và bấm "Gửi kiểm duyệt lại".`;
      if (trimmedReason) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;line-height:1.6;color:#92400e;">
          <strong>Lý do tạm ẩn:</strong><br />${escapeMultilinePlainText(trimmedReason)}
        </div>`;
        detailTextLines = [`Lý do tạm ẩn: ${trimmedReason}`];
      }
      ctaLabel = "Kiểm tra & khắc phục tin";
      ctaBg = "#1d4ed8";
      break;
    }
    case "restored": {
      subject = `[VN.ITJobs] Tin tuyển dụng đã được khôi phục: ${params.jobTitle}`;
      heading = "Tin tuyển dụng đã hiển thị trở lại";
      headingColor = "#059669";
      introHtml = `${greetingHtml}tin tuyển dụng <strong>${safeJobTitle}</strong> của <strong>${safeOrgName}</strong> đã được quản trị viên khôi phục và hiển thị công khai trở lại trên <strong>VN.ITJobs</strong>.`;
      introText = `${greetingText}Tin tuyển dụng "${params.jobTitle}" của ${params.orgName} đã được quản trị viên khôi phục và hiển thị công khai trở lại trên VN.ITJobs.`;
      ctaLabel = "Quản lý tin tuyển dụng";
      ctaBg = "#059669";
      break;
    }
  }

  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:${headingColor};">${heading}</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      ${introHtml}
    </p>
    ${detailHtml}
    <p style="margin:20px 0;">
      <a href="${safeActionUrl}" style="display:inline-block;padding:12px 20px;background-color:${ctaBg};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        ${ctaLabel}
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeActionUrl}
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    introText,
    ...detailTextLines,
    `${ctaLabel}: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export type UserModerationEmailDecision = "banned" | "unbanned" | "role_updated";

export interface RenderUserModerationEmailParams {
  recipientName?: string | null;
  decision: UserModerationEmailDecision;
  reasonPlain?: string | null;
  banExpiresAt?: Date | null;
  newRole?: PlatformRole;
  actionUrl: string;
}

const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  user: "Người dùng (User)",
  admin: "Quản trị viên (Admin)",
  superadmin: "Quản trị cấp cao (Superadmin)",
};

export function renderUserModerationEmail(
  params: RenderUserModerationEmailParams
): RenderedEmail {
  const greetingName = params.recipientName?.trim() || null;
  const greetingHtml = greetingName ? `Xin chào <strong>${escapeHtml(greetingName)}</strong>, ` : "";
  const greetingText = greetingName ? `Xin chào ${greetingName},\n` : "";
  const cleanUrl = resolveAbsoluteEmailActionUrl(params.actionUrl);
  const safeActionUrl = escapeHtml(cleanUrl);
  const trimmedReason = params.reasonPlain?.trim() || null;

  let subject: string;
  let heading: string;
  let headingColor: string;
  let introHtml: string;
  let introText: string;
  let detailHtml = "";
  let detailTextLines: string[] = [];
  let ctaLabel: string;
  let ctaBg: string;

  switch (params.decision) {
    case "banned": {
      const banExpiryLabel = params.banExpiresAt ? formatVnDateTime(params.banExpiresAt) : null;
      subject = "[VN.ITJobs] Tài khoản của bạn đã bị tạm khóa";
      heading = "Tài khoản của bạn đã bị tạm khóa";
      headingColor = "#dc2626";
      introHtml = banExpiryLabel
        ? `${greetingHtml}tài khoản của bạn trên <strong>VN.ITJobs</strong> hiện đã bị quản trị viên tạm khóa có thời hạn đến <strong>${escapeHtml(banExpiryLabel)}</strong>. Toàn bộ phiên đăng nhập hiện tại đã được thu hồi và tài khoản sẽ tự động mở khóa sau thời điểm này.`
        : `${greetingHtml}tài khoản của bạn trên <strong>VN.ITJobs</strong> hiện đã bị quản trị viên tạm khóa. Toàn bộ phiên đăng nhập hiện tại đã được thu hồi và bạn sẽ không thể đăng nhập cho tới khi tài khoản được mở khóa.`;
      introText = banExpiryLabel
        ? `${greetingText}Tài khoản của bạn trên VN.ITJobs hiện đã bị quản trị viên tạm khóa có thời hạn đến ${banExpiryLabel}. Toàn bộ phiên đăng nhập hiện tại đã được thu hồi và tài khoản sẽ tự động mở khóa sau thời điểm này.`
        : `${greetingText}Tài khoản của bạn trên VN.ITJobs hiện đã bị quản trị viên tạm khóa. Toàn bộ phiên đăng nhập hiện tại đã được thu hồi và bạn sẽ không thể đăng nhập cho tới khi tài khoản được mở khóa.`;

      const detailPartsHtml: string[] = [];
      if (banExpiryLabel) {
        detailPartsHtml.push(
          `<div><strong>Thời hạn tạm khóa:</strong> Đến <strong>${escapeHtml(banExpiryLabel)}</strong> (tự động mở khóa sau thời điểm này)</div>`
        );
        detailTextLines.push(
          `Thời hạn tạm khóa: Đến ${banExpiryLabel} (tự động mở khóa sau thời điểm này)`
        );
      } else {
        detailPartsHtml.push(`<div><strong>Thời hạn tạm khóa:</strong> Vô thời hạn</div>`);
        detailTextLines.push("Thời hạn tạm khóa: Vô thời hạn");
      }
      if (trimmedReason) {
        detailPartsHtml.push(
          `<div style="margin-top:6px;"><strong>Lý do tạm khóa:</strong><br />${escapeMultilinePlainText(trimmedReason)}</div>`
        );
        detailTextLines.push(`Lý do tạm khóa: ${trimmedReason}`);
      }
      detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:13px;line-height:1.6;color:#991b1b;">
        ${detailPartsHtml.join("")}
      </div>`;
      ctaLabel = "Liên hệ bộ phận hỗ trợ";
      ctaBg = "#1d4ed8";
      break;
    }
    case "unbanned": {
      subject = "[VN.ITJobs] Tài khoản của bạn đã được mở khóa";
      heading = "Tài khoản của bạn đã được mở khóa";
      headingColor = "#059669";
      introHtml = `${greetingHtml}tài khoản của bạn trên <strong>VN.ITJobs</strong> đã được quản trị viên mở khóa. Bạn có thể đăng nhập lại và tiếp tục sử dụng hệ thống bình thường.`;
      introText = `${greetingText}Tài khoản của bạn trên VN.ITJobs đã được quản trị viên mở khóa. Bạn có thể đăng nhập lại và tiếp tục sử dụng hệ thống bình thường.`;
      if (trimmedReason) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;font-size:13px;line-height:1.6;color:#065f46;">
          <strong>Ghi chú từ quản trị viên:</strong><br />${escapeMultilinePlainText(trimmedReason)}
        </div>`;
        detailTextLines = [`Ghi chú từ quản trị viên: ${trimmedReason}`];
      }
      ctaLabel = "Đăng nhập VN.ITJobs";
      ctaBg = "#059669";
      break;
    }
    case "role_updated": {
      const resolvedRole: PlatformRole = params.newRole ?? "user";
      const roleLabel = PLATFORM_ROLE_LABELS[resolvedRole];
      const safeRoleLabel = escapeHtml(roleLabel);
      const isPrivilegedRole = resolvedRole === "admin" || resolvedRole === "superadmin";

      subject = "[VN.ITJobs] Vai trò hệ thống tài khoản của bạn đã được cập nhật";
      heading = "Cập nhật vai trò hệ thống";
      headingColor = "#d97706";
      introHtml = `${greetingHtml}vai trò hệ thống tài khoản của bạn trên <strong>VN.ITJobs</strong> đã được Quản trị cấp cao cập nhật thành <strong>${safeRoleLabel}</strong>.`;
      introText = `${greetingText}Vai trò hệ thống tài khoản của bạn trên VN.ITJobs đã được Quản trị cấp cao cập nhật thành ${roleLabel}.`;

      const detailPartsHtml: string[] = [];
      if (isPrivilegedRole) {
        detailPartsHtml.push(
          `<div><strong>Lưu ý bảo mật:</strong> Để truy cập khu vực Quản trị hệ thống (/admin), tài khoản của bạn bắt buộc phải kích hoạt xác thực hai lớp (2FA).</div>`
        );
        detailTextLines.push(
          "Lưu ý bảo mật: Để truy cập khu vực Quản trị hệ thống (/admin), tài khoản của bạn bắt buộc phải kích hoạt xác thực hai lớp (2FA)."
        );
      }
      if (trimmedReason) {
        detailPartsHtml.push(
          `<div style="margin-top:${isPrivilegedRole ? "8px" : "0"};"><strong>Lý do cập nhật:</strong><br />${escapeMultilinePlainText(trimmedReason)}</div>`
        );
        detailTextLines.push(`Lý do cập nhật: ${trimmedReason}`);
      }
      if (detailPartsHtml.length > 0) {
        detailHtml = `<div style="margin:16px 0;padding:14px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;line-height:1.6;color:#92400e;">
          ${detailPartsHtml.join("")}
        </div>`;
      }
      ctaLabel = isPrivilegedRole ? "Kiểm tra bảo mật & 2FA" : "Truy cập VN.ITJobs";
      ctaBg = "#1d4ed8";
      break;
    }
  }

  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:${headingColor};">${heading}</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      ${introHtml}
    </p>
    ${detailHtml}
    <p style="margin:20px 0;">
      <a href="${safeActionUrl}" style="display:inline-block;padding:12px 20px;background-color:${ctaBg};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        ${ctaLabel}
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeActionUrl}
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    introText,
    ...detailTextLines,
    `${ctaLabel}: ${cleanUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderChangeEmailConfirmationEmail(params: {
  userName: string;
  currentEmail: string;
  newEmail: string;
  confirmUrl: string;
}): RenderedEmail {
  const safeUserName = escapeHtml(params.userName);
  const safeCurrentEmail = escapeHtml(params.currentEmail);
  const safeNewEmail = escapeHtml(params.newEmail);
  const cleanConfirmUrl = resolveAbsoluteEmailActionUrl(params.confirmUrl);
  const safeConfirmUrl = escapeHtml(cleanConfirmUrl);

  const subject = "[VN.ITJobs] Xác nhận yêu cầu thay đổi địa chỉ email tài khoản";
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#111827;">Xác nhận đổi địa chỉ email (Bước 1/2)</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeUserName}</strong>, chúng tôi nhận được yêu cầu thay đổi địa chỉ email tài khoản <strong>VN.ITJobs</strong> của bạn:
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;line-height:1.6;color:#92400e;">
      <div><strong>Email hiện tại:</strong> ${safeCurrentEmail}</div>
      <div style="margin-top:6px;"><strong>Email mới dự kiến:</strong> ${safeNewEmail}</div>
    </div>
    <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#4b5563;">
      Sau khi bạn xác nhận ở bước này, hệ thống sẽ gửi tiếp một liên kết xác minh tới địa chỉ email mới để hoàn tất quá trình đổi email.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeConfirmUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xác nhận đổi địa chỉ email
      </a>
    </p>
    <p style="margin:0 0 12px;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeConfirmUrl}
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#991b1b;">
      Nếu bạn <strong>không</strong> thực hiện yêu cầu này, tuyệt đối không bấm vào liên kết trên và hãy đổi mật khẩu ngay trong mục Bảo mật tài khoản.
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.userName},`,
    `Yêu cầu đổi email tài khoản từ ${params.currentEmail} sang ${params.newEmail} (Bước 1/2).`,
    `Xác nhận yêu cầu tại: ${cleanConfirmUrl}`,
    `Sau khi xác nhận, một liên kết xác minh sẽ được gửi tới địa chỉ email mới.`,
    `Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email và đổi mật khẩu ngay lập tức.`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderChangeEmailVerificationEmail(params: {
  userName: string;
  newEmail: string;
  verifyUrl: string;
}): RenderedEmail {
  const safeUserName = escapeHtml(params.userName);
  const safeNewEmail = escapeHtml(params.newEmail);
  const cleanVerifyUrl = resolveAbsoluteEmailActionUrl(params.verifyUrl);
  const safeVerifyUrl = escapeHtml(cleanVerifyUrl);

  const subject = "[VN.ITJobs] Xác minh địa chỉ email mới để hoàn tất thay đổi";
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#059669;">Xác minh địa chỉ email mới (Bước 2/2)</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeUserName}</strong>, vui lòng xác minh địa chỉ email mới <strong>${safeNewEmail}</strong> để hoàn tất việc cập nhật tài khoản <strong>VN.ITJobs</strong> của bạn.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeVerifyUrl}" style="display:inline-block;padding:12px 20px;background-color:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Xác minh email mới
      </a>
    </p>
    <p style="margin:0 0 12px;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeVerifyUrl}
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;">
      Nếu bạn không thực hiện yêu cầu này, bạn có thể bỏ qua email — địa chỉ email hiện tại của tài khoản sẽ không thay đổi.
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.userName},`,
    `Vui lòng xác minh địa chỉ email mới ${params.newEmail} (Bước 2/2) để hoàn tất thay đổi tài khoản:`,
    cleanVerifyUrl,
    `Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

export function renderNewDeviceLoginEmail(params: {
  userName: string;
  deviceLabel: string;
  maskedIp: string;
  loginTimeVi: string;
  securityUrl: string;
}): RenderedEmail {
  const safeUserName = escapeHtml(params.userName);
  const safeDeviceLabel = escapeHtml(params.deviceLabel);
  const safeMaskedIp = escapeHtml(params.maskedIp);
  const safeLoginTime = escapeHtml(params.loginTimeVi);
  const cleanSecurityUrl = resolveAbsoluteEmailActionUrl(params.securityUrl);
  const safeSecurityUrl = escapeHtml(cleanSecurityUrl);

  const subject = "[VN.ITJobs] Cảnh báo đăng nhập từ thiết bị mới";
  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:20px;color:#d97706;">Phát hiện đăng nhập từ thiết bị mới</h1>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#374151;">
      Xin chào <strong>${safeUserName}</strong>, tài khoản <strong>VN.ITJobs</strong> của bạn vừa được đăng nhập từ một thiết bị hoặc trình duyệt mới:
    </p>
    <div style="margin:16px 0;padding:14px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;line-height:1.6;color:#92400e;">
      <div><strong>Thiết bị / Trình duyệt:</strong> ${safeDeviceLabel}</div>
      <div style="margin-top:6px;"><strong>Địa chỉ IP (đã che):</strong> ${safeMaskedIp}</div>
      <div style="margin-top:6px;"><strong>Thời gian:</strong> ${safeLoginTime}</div>
    </div>
    <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#4b5563;">
      Nếu đây là bạn, không cần thực hiện thêm thao tác nào. Nếu bạn không nhận ra hoạt động này, hãy mở Trung tâm Bảo mật để đăng xuất thiết bị lạ và đổi mật khẩu ngay lập tức.
    </p>
    <p style="margin:20px 0;">
      <a href="${safeSecurityUrl}" style="display:inline-block;padding:12px 20px;background-color:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
        Kiểm tra thiết bị &amp; Bảo mật tài khoản
      </a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;word-break:break-all;">
      Hoặc mở liên kết: ${safeSecurityUrl}
    </p>`;

  const text = [
    `VN.ITJobs (${APP_DOMAIN})`,
    `Xin chào ${params.userName},`,
    `Tài khoản VN.ITJobs của bạn vừa đăng nhập từ thiết bị mới:`,
    `- Thiết bị / Trình duyệt: ${params.deviceLabel}`,
    `- Địa chỉ IP (đã che): ${params.maskedIp}`,
    `- Thời gian: ${params.loginTimeVi}`,
    `Nếu không phải bạn, hãy thu hồi phiên đăng nhập và đổi mật khẩu ngay tại: ${cleanSecurityUrl}`,
  ].join("\n");

  return {
    subject,
    html: wrapEditorialLayout(subject, bodyHtml),
    text,
  };
}

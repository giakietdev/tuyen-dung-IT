export type AuditBadgeVariant = "success" | "warning" | "danger" | "sky" | "outline";

export interface AuditActionDisplay {
  label: string;
  variant: AuditBadgeVariant;
}

const AUDIT_ACTION_MAP: Record<string, AuditActionDisplay> = {
  "admin.job.approved": { label: "Phê duyệt tin tuyển dụng", variant: "success" },
  "admin.job.restored": { label: "Khôi phục tin tuyển dụng", variant: "success" },
  "admin.job.hidden": { label: "Tạm ẩn tin tuyển dụng", variant: "warning" },
  "admin.job.rejected": { label: "Từ chối tin tuyển dụng", variant: "danger" },
  "admin.job.ai_rescanned": { label: "Quét lại AI an toàn tin tuyển dụng", variant: "sky" },
  "admin.job.restore_routed_moderation": {
    label: "Chuyển tin khôi phục sang chờ duyệt",
    variant: "warning",
  },
  "admin.organization.approved": { label: "Phê duyệt doanh nghiệp", variant: "success" },
  "admin.organization.unbanned": { label: "Mở khóa doanh nghiệp", variant: "success" },
  "admin.organization.rejected": { label: "Từ chối doanh nghiệp", variant: "danger" },
  "admin.organization.suspended": { label: "Tạm khóa doanh nghiệp", variant: "danger" },
  "admin.user.banned": { label: "Tạm khóa tài khoản người dùng", variant: "danger" },
  "admin.user.unbanned": { label: "Mở khóa tài khoản người dùng", variant: "success" },
  "admin.user.role_updated": { label: "Cập nhật vai trò hệ thống", variant: "warning" },
  "admin.user.sanction_applied": { label: "Áp dụng hạn chế theo phạm vi", variant: "danger" },
  "admin.user.sanction_revoked": { label: "Gỡ bỏ hạn chế theo phạm vi", variant: "success" },
  "admin.security.step_up_verified": {
    label: "Xác thực lại 2FA quản trị (Step-Up)",
    variant: "sky",
  },
  "admin.filter_rule.created": { label: "Thêm luật lọc kiểm duyệt", variant: "success" },
  "admin.filter_rule.updated": { label: "Cập nhật luật lọc kiểm duyệt", variant: "warning" },
  "admin.filter_rule.deleted": { label: "Xóa luật lọc kiểm duyệt", variant: "danger" },
  "admin.settings.trust_graduation_updated": {
    label: "Cập nhật ngưỡng duyệt tin doanh nghiệp mới",
    variant: "warning",
  },
  "admin.system.maintenance_updated": {
    label: "Cập nhật chế độ bảo trì hệ thống",
    variant: "danger",
  },
  "system.user.ban_expired": { label: "Tự động hết hạn khóa tài khoản", variant: "success" },
  "system.user.sanction_expired": {
    label: "Tự động hết hạn chế tài phạm vi",
    variant: "success",
  },
  "system.job.report_threshold_alerted": {
    label: "Cảnh báo tin tuyển dụng đạt ngưỡng báo cáo",
    variant: "warning",
  },
  "admin.review.approved": { label: "Phê duyệt đánh giá công ty", variant: "success" },
  "admin.review.rejected": { label: "Từ chối đánh giá công ty", variant: "danger" },
  "admin.review.hidden": { label: "Tạm ẩn đánh giá công ty", variant: "warning" },
  "admin.review.restored": { label: "Khôi phục đánh giá công ty", variant: "success" },
  "admin.review.ai_rescanned": { label: "Quét lại AI văn bản đánh giá", variant: "sky" },
  "review.employer_replied": { label: "Doanh nghiệp phản hồi đánh giá", variant: "sky" },
  "organization.quota_updated": { label: "Điều chỉnh hạn mức doanh nghiệp", variant: "warning" },
  "organization.update_profile": { label: "Cập nhật hồ sơ doanh nghiệp", variant: "warning" },
  "organization.submit_verification": { label: "Gửi yêu cầu xác thực doanh nghiệp", variant: "warning" },
  "organization.verify_domain": { label: "Xác minh tên miền doanh nghiệp", variant: "success" },
  "organization.request_domain_otp": { label: "Gửi mã OTP tên miền", variant: "sky" },
  "organization.upload_logo": { label: "Tải lên logo doanh nghiệp", variant: "warning" },
  "organization.remove_logo": { label: "Xóa logo doanh nghiệp", variant: "danger" },
  "job.create": { label: "Tạo tin tuyển dụng", variant: "success" },
  "job.update": { label: "Cập nhật tin tuyển dụng", variant: "warning" },
  "job.publish": { label: "Xuất bản tin tuyển dụng", variant: "success" },
  "job.submit_moderation": { label: "Gửi tin chờ kiểm duyệt", variant: "warning" },
  "job.pause": { label: "Tạm dừng tin tuyển dụng", variant: "warning" },
  "job.resume": { label: "Mở lại tin tuyển dụng", variant: "success" },
  "job.close": { label: "Đóng tin tuyển dụng", variant: "warning" },
  "job.moderation_downgrade": { label: "Chuyển tin về chờ kiểm duyệt", variant: "warning" },
  "workspace.member_role_updated": { label: "Cập nhật vai trò thành viên", variant: "warning" },
  "workspace.member_removed": { label: "Xóa thành viên khỏi Workspace", variant: "danger" },
  "skill.created": { label: "Thêm kỹ năng mới", variant: "success" },
  "skill.updated": { label: "Cập nhật kỹ năng", variant: "warning" },
  "skill.merged": { label: "Gộp kỹ năng", variant: "warning" },
  "skill.deleted": { label: "Xóa kỹ năng", variant: "danger" },
  "report.status_updated": { label: "Cập nhật trạng thái báo cáo", variant: "warning" },
  "report.bulk_status_updated": {
    label: "Đóng hàng loạt báo cáo cùng mục tiêu",
    variant: "warning",
  },
  "user.account_deleted": { label: "Xóa tài khoản người dùng", variant: "danger" },
  ats_applicants_csv_exported: { label: "Xuất danh sách ứng viên (CSV)", variant: "sky" },
};

const AUDIT_TARGET_TYPE_MAP: Record<string, string> = {
  organization: "Doanh nghiệp",
  job: "Tin tuyển dụng",
  job_skills: "Kỹ năng trên tin tuyển dụng",
  skill: "Kỹ năng",
  report_feedback: "Báo cáo & Góp ý",
  review: "Đánh giá công ty",
  member: "Thành viên Workspace",
  user: "Người dùng",
  application: "Đơn ứng tuyển",
  offer: "Thư mời nhận việc",
  filter_rule: "Luật lọc kiểm duyệt",
  user_sanction: "Hạn chế người dùng",
  platform_setting: "Cài đặt hệ thống",
  admin_security: "Bảo mật quản trị",
};

function inferAuditVariant(action: string): AuditBadgeVariant {
  const lower = action.toLowerCase();
  if (
    lower.includes("reject") ||
    lower.includes("ban") ||
    lower.includes("suspend") ||
    lower.includes("delete") ||
    lower.includes("remove")
  ) {
    return "danger";
  }
  if (
    lower.includes("approve") ||
    lower.includes("create") ||
    lower.includes("restore") ||
    lower.includes("unban") ||
    lower.includes("verify") ||
    lower.includes("resume")
  ) {
    return "success";
  }
  if (
    lower.includes("update") ||
    lower.includes("pause") ||
    lower.includes("hide") ||
    lower.includes("hidden") ||
    lower.includes("merge") ||
    lower.includes("downgrade") ||
    lower.includes("close")
  ) {
    return "warning";
  }
  return "sky";
}

export function formatAuditAction(action: string): AuditActionDisplay {
  const known = AUDIT_ACTION_MAP[action];
  if (known) {
    return known;
  }
  return {
    label: action.replace(/[._]+/g, " "),
    variant: inferAuditVariant(action),
  };
}

export function formatAuditTargetType(targetType: string): string {
  return AUDIT_TARGET_TYPE_MAP[targetType] ?? targetType;
}

function normalizeVietnameseForSearch(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

/**
 * Resolves audit action keys whose Vietnamese display label matches a search query
 * (supports both accented and unaccented Vietnamese substring queries).
 */
export function findAuditActionKeysByLabel(query: string): string[] {
  const normalizedQuery = normalizeVietnameseForSearch(query);
  if (!normalizedQuery) {
    return [];
  }

  const matchedKeys: string[] = [];
  for (const [key, display] of Object.entries(AUDIT_ACTION_MAP)) {
    const lowerLabel = display.label.toLowerCase();
    const asciiLabel = normalizeVietnameseForSearch(display.label);
    if (lowerLabel.includes(query.trim().toLowerCase()) || asciiLabel.includes(normalizedQuery)) {
      matchedKeys.push(key);
    }
  }
  return matchedKeys;
}

export function formatShortUuid(id: string | null | undefined): string | null {
  if (!id) {
    return null;
  }
  const trimmed = id.trim();
  if (!trimmed) {
    return null;
  }
  return `#${trimmed.slice(0, 8)}`;
}

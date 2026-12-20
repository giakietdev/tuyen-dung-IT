import type { JobStatus, OrgVerificationStatus } from "@/db/schema";

export type InFlightFreezeReasonCode =
  | "ORG_SUSPENDED"
  | "ORG_UNVERIFIED"
  | "JOB_ADMIN_HIDDEN"
  | "JOB_DELETED";

export interface InFlightModerationTarget {
  orgVerificationStatus: OrgVerificationStatus;
  orgBannedAt: Date | null;
  orgDeletedAt: Date | null;
  jobStatus: JobStatus;
  jobPausedByEmployer: boolean;
  jobDeletedAt: Date | null;
}

export interface InFlightFreezeStatus {
  isFrozen: boolean;
  reasonCode: InFlightFreezeReasonCode | null;
  message: string | null;
}

const SOFT_FREEZE_MESSAGES: Record<InFlightFreezeReasonCode, string> = {
  ORG_SUSPENDED:
    "Doanh nghiệp này hiện đang bị quản trị viên tạm khóa hoặc ngừng hoạt động. Các thao tác tương tác với đơn ứng tuyển đang tạm đóng băng để bảo vệ bạn; bạn vẫn có thể rút hồ sơ hoặc từ chối Offer.",
  ORG_UNVERIFIED:
    "Doanh nghiệp này hiện chưa hoàn tất xác thực hoặc đang được rà soát lại. Các thao tác tương tác với đơn ứng tuyển đang tạm đóng băng; bạn vẫn có thể rút hồ sơ hoặc từ chối Offer.",
  JOB_DELETED:
    "Tin tuyển dụng này đã bị gỡ bỏ khỏi hệ thống. Các thao tác tương tác với đơn ứng tuyển đang tạm đóng băng; bạn vẫn có thể rút hồ sơ hoặc từ chối Offer.",
  JOB_ADMIN_HIDDEN:
    "Tin tuyển dụng này đang bị quản trị viên tạm ẩn để kiểm tra. Các thao tác tương tác với đơn ứng tuyển đang tạm đóng băng; bạn vẫn có thể rút hồ sơ hoặc từ chối Offer.",
};

/**
 * Pure predicate shared across all 8 in-flight candidate/ATS interaction flows (Soft Freeze).
 *
 * Freeze rules (in priority order):
 * 1. `ORG_SUSPENDED` — organization is banned, soft-deleted, or has `verificationStatus === "suspended"`.
 * 2. `ORG_UNVERIFIED` — organization is not `"verified"`.
 * 3. `JOB_DELETED` — job is soft-deleted.
 * 4. `JOB_ADMIN_HIDDEN` — job is paused by an admin (`status === "paused" && !pausedByEmployer`).
 *
 * Candidate escape hatches (`withdraw` application and `decline` offer) remain allowed by callers.
 */
export function getInFlightFreezeStatus(target: InFlightModerationTarget): InFlightFreezeStatus {
  if (
    target.orgBannedAt !== null ||
    target.orgDeletedAt !== null ||
    target.orgVerificationStatus === "suspended"
  ) {
    return {
      isFrozen: true,
      reasonCode: "ORG_SUSPENDED",
      message: SOFT_FREEZE_MESSAGES.ORG_SUSPENDED,
    };
  }

  if (target.orgVerificationStatus !== "verified") {
    return {
      isFrozen: true,
      reasonCode: "ORG_UNVERIFIED",
      message: SOFT_FREEZE_MESSAGES.ORG_UNVERIFIED,
    };
  }

  if (target.jobDeletedAt !== null) {
    return {
      isFrozen: true,
      reasonCode: "JOB_DELETED",
      message: SOFT_FREEZE_MESSAGES.JOB_DELETED,
    };
  }

  if (target.jobStatus === "paused" && !target.jobPausedByEmployer) {
    return {
      isFrozen: true,
      reasonCode: "JOB_ADMIN_HIDDEN",
      message: SOFT_FREEZE_MESSAGES.JOB_ADMIN_HIDDEN,
    };
  }

  return {
    isFrozen: false,
    reasonCode: null,
    message: null,
  };
}

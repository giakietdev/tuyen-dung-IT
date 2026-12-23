import { and, eq, isNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { applications, companyFollows, jobPipelineStages, notifications, users } from "@/db/schema";
import { sanitizeNotificationActionUrl } from "./service";

const NOTIFICATION_BATCH_SIZE = 200;

export const MATERIAL_JOB_EDIT_FIELDS = ["salary", "location", "working_form"] as const;
export type MaterialJobEditField = (typeof MATERIAL_JOB_EDIT_FIELDS)[number];

const MATERIAL_JOB_EDIT_FIELD_LABELS: Readonly<Record<MaterialJobEditField, string>> = {
  salary: "mức lương",
  location: "địa điểm làm việc",
  working_form: "hình thức làm việc",
};

export interface NotifyCompanyFollowersOfNewJobParams {
  organizationId: string;
  organizationName: string;
  jobId: string;
  jobSlug: string;
  jobTitle: string;
  now?: Date;
}

export interface NotifyApplicantsOfMaterialJobEditParams {
  jobId: string;
  jobSlug: string;
  jobTitle: string;
  organizationName: string;
  changedFields: readonly MaterialJobEditField[];
  now?: Date;
}

export interface JobEventNotificationResult {
  notifiedCount: number;
}

/**
 * Inserts notifications sequentially in chunks of 200 rows.
 * Sequential awaits avoid pipelining issues on Supavisor Transaction Pooler (:6543).
 */
async function insertNotificationsInBatches(
  rows: Array<typeof notifications.$inferInsert>
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  for (let i = 0; i < rows.length; i += NOTIFICATION_BATCH_SIZE) {
    const chunk = rows.slice(i, i + NOTIFICATION_BATCH_SIZE);
    await db.insert(notifications).values(chunk);
  }

  return rows.length;
}

/**
 * Notifies all active users following `organizationId` when a job is published for the first time.
 * Deduplicates against existing `company.new_job` notifications for the same `jobId` (idempotent).
 */
export async function notifyCompanyFollowersOfNewJob(
  params: NotifyCompanyFollowersOfNewJobParams
): Promise<JobEventNotificationResult> {
  const now = params.now ?? new Date();

  const followerRows = await db
    .select({ userId: companyFollows.candidateUserId })
    .from(companyFollows)
    .innerJoin(users, eq(companyFollows.candidateUserId, users.id))
    .where(
      and(
        eq(companyFollows.organizationId, params.organizationId),
        isNull(users.deletedAt),
        isNull(users.bannedAt)
      )
    );

  if (followerRows.length === 0) {
    return { notifiedCount: 0 };
  }

  const existingRows = await db
    .select({ userId: notifications.userId })
    .from(notifications)
    .where(
      and(
        eq(notifications.type, "company.new_job"),
        sql`${notifications.payloadJson}->>'jobId' = ${params.jobId}`
      )
    );

  const alreadyNotified = new Set(existingRows.map((row) => row.userId));
  const targetUserIds: string[] = [];
  const seenTargets = new Set<string>();

  for (const row of followerRows) {
    if (alreadyNotified.has(row.userId) || seenTargets.has(row.userId)) {
      continue;
    }
    seenTargets.add(row.userId);
    targetUserIds.push(row.userId);
  }

  if (targetUserIds.length === 0) {
    return { notifiedCount: 0 };
  }

  const actionUrl = sanitizeNotificationActionUrl(`/jobs/${params.jobSlug}`);
  const title = `${params.organizationName} vừa đăng tin tuyển dụng mới`;
  const bodyPlain = `${params.organizationName} đang tuyển vị trí "${params.jobTitle}". Xem chi tiết và ứng tuyển sớm trên VN.ITJobs.`;

  const insertRows: Array<typeof notifications.$inferInsert> = targetUserIds.map((userId) => ({
    userId,
    type: "company.new_job",
    title,
    bodyPlain,
    actionUrl,
    payloadJson: {
      organizationId: params.organizationId,
      jobId: params.jobId,
      jobSlug: params.jobSlug,
    },
    createdAt: now,
  }));

  const notifiedCount = await insertNotificationsInBatches(insertRows);
  return { notifiedCount };
}

/**
 * Notifies active applicants (in non-terminal stages) when material terms of a published job change
 * (salary, location, or working form).
 */
export async function notifyApplicantsOfMaterialJobEdit(
  params: NotifyApplicantsOfMaterialJobEditParams
): Promise<JobEventNotificationResult> {
  const uniqueFields = Array.from(new Set(params.changedFields));
  if (uniqueFields.length === 0) {
    return { notifiedCount: 0 };
  }

  const now = params.now ?? new Date();

  const activeApplicantRows = await db
    .selectDistinct({ userId: applications.candidateUserId })
    .from(applications)
    .innerJoin(jobPipelineStages, eq(applications.currentStageId, jobPipelineStages.id))
    .innerJoin(users, eq(applications.candidateUserId, users.id))
    .where(
      and(
        eq(applications.jobId, params.jobId),
        eq(applications.lifecycleState, "active"),
        notInArray(jobPipelineStages.stageType, ["rejected", "withdrawn", "hired"]),
        isNull(users.deletedAt),
        isNull(users.bannedAt)
      )
    );

  if (activeApplicantRows.length === 0) {
    return { notifiedCount: 0 };
  }

  const changedLabels = uniqueFields
    .map((field) => MATERIAL_JOB_EDIT_FIELD_LABELS[field])
    .join(", ");
  const actionUrl = sanitizeNotificationActionUrl(`/jobs/${params.jobSlug}`);
  const title = `Cập nhật thông tin vị trí ${params.jobTitle}`;
  const bodyPlain = `${params.organizationName} vừa cập nhật ${changedLabels} cho vị trí "${params.jobTitle}" mà bạn đang ứng tuyển.`;

  const insertRows: Array<typeof notifications.$inferInsert> = activeApplicantRows.map((row) => ({
    userId: row.userId,
    type: "job.material_updated",
    title,
    bodyPlain,
    actionUrl,
    payloadJson: {
      jobId: params.jobId,
      jobSlug: params.jobSlug,
      changedFields: uniqueFields,
    },
    createdAt: now,
  }));

  const notifiedCount = await insertNotificationsInBatches(insertRows);
  return { notifiedCount };
}

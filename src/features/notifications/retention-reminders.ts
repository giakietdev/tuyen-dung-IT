import { and, eq, gt, gte, inArray, isNotNull, isNull, lte, notExists, sql } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  applications,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  organizations,
  savedJobs,
  users,
} from "@/db/schema";
import { sanitizeNotificationActionUrl } from "@/features/notifications/service";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEDUPE_WINDOW_DAYS = 7;
const NOTIFICATION_BATCH_SIZE = 200;

export const RETENTION_NOTIFICATION_TYPES = {
  JOB_EXPIRING_3D: "retention.job_expiring_3d",
  UNREVIEWED_APPS_7D: "retention.unreviewed_apps_7d",
  SAVED_JOB_CLOSING_2D: "retention.saved_job_closing_2d",
} as const;

export interface RetentionRemindersResult {
  expiringJobsNotified: number;
  unreviewedAppsNotified: number;
  savedJobsNotified: number;
}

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

async function getRecentlyNotifiedUserJobKeys(type: string, since: Date): Promise<Set<string>> {
  const existingRows = await db
    .select({
      userId: notifications.userId,
      jobId: sql<string | null>`${notifications.payloadJson}->>'jobId'`,
    })
    .from(notifications)
    .where(and(eq(notifications.type, type), gte(notifications.createdAt, since)));

  const keys = new Set<string>();
  for (const row of existingRows) {
    if (row.jobId) {
      keys.add(`${row.userId}:${row.jobId}`);
    }
  }
  return keys;
}

async function dispatchExpiringJobReminders(now: Date, dedupeSince: Date): Promise<number> {
  const threeDaysFromNow = new Date(now.getTime() + 3 * DAY_MS);

  const expiringJobs = await db
    .select({
      jobId: jobs.id,
      jobSlug: jobs.slug,
      jobTitle: jobs.title,
      organizationId: jobs.organizationId,
      orgSlug: organizations.slug,
      createdByUserId: jobs.createdByUserId,
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(
      and(
        activeJobWhere(now),
        isNotNull(jobs.deadlineAt),
        gt(jobs.deadlineAt, now),
        lte(jobs.deadlineAt, threeDaysFromNow)
      )
    );

  if (expiringJobs.length === 0) {
    return 0;
  }

  const orgIds = Array.from(new Set(expiringJobs.map((j) => j.organizationId)));

  const activeMembers = await db
    .select({
      organizationId: members.organizationId,
      userId: members.userId,
      role: members.role,
    })
    .from(members)
    .innerJoin(users, eq(members.userId, users.id))
    .where(
      and(
        inArray(members.organizationId, orgIds),
        isNull(users.deletedAt),
        isNull(users.bannedAt)
      )
    );

  const adminsByOrg = new Map<string, Set<string>>();
  const allActiveMembersByOrg = new Map<string, Set<string>>();

  for (const member of activeMembers) {
    let allSet = allActiveMembersByOrg.get(member.organizationId);
    if (!allSet) {
      allSet = new Set<string>();
      allActiveMembersByOrg.set(member.organizationId, allSet);
    }
    allSet.add(member.userId);

    if (member.role === "owner" || member.role === "company_admin") {
      let adminSet = adminsByOrg.get(member.organizationId);
      if (!adminSet) {
        adminSet = new Set<string>();
        adminsByOrg.set(member.organizationId, adminSet);
      }
      adminSet.add(member.userId);
    }
  }

  const dedupeKeys = await getRecentlyNotifiedUserJobKeys(
    RETENTION_NOTIFICATION_TYPES.JOB_EXPIRING_3D,
    dedupeSince
  );

  const insertRows: Array<typeof notifications.$inferInsert> = [];

  for (const job of expiringJobs) {
    const recipients = new Set<string>(adminsByOrg.get(job.organizationId) ?? []);
    if (
      job.createdByUserId &&
      allActiveMembersByOrg.get(job.organizationId)?.has(job.createdByUserId)
    ) {
      recipients.add(job.createdByUserId);
    }

    const actionUrl = sanitizeNotificationActionUrl(`/workspace/${job.orgSlug}/jobs`);

    for (const userId of recipients) {
      const key = `${userId}:${job.jobId}`;
      if (dedupeKeys.has(key)) {
        continue;
      }
      dedupeKeys.add(key);

      insertRows.push({
        userId,
        type: RETENTION_NOTIFICATION_TYPES.JOB_EXPIRING_3D,
        title: "Tin tuyển dụng sắp hết hạn nộp hồ sơ",
        bodyPlain: `Tin "${job.jobTitle}" sẽ hết hạn trong vòng 3 ngày tới. Bạn có thể gia hạn hoặc đóng tin trong Workspace.`,
        actionUrl,
        payloadJson: {
          organizationId: job.organizationId,
          jobId: job.jobId,
          jobSlug: job.jobSlug,
        },
        createdAt: now,
      });
    }
  }

  return insertNotificationsInBatches(insertRows);
}

async function dispatchUnreviewedAppsReminders(now: Date, dedupeSince: Date): Promise<number> {
  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);

  const staleJobGroups = await db
    .select({
      jobId: jobs.id,
      jobSlug: jobs.slug,
      jobTitle: jobs.title,
      organizationId: jobs.organizationId,
      orgSlug: organizations.slug,
      unreviewedCount: sql<number>`count(*)::int`,
    })
    .from(applications)
    .innerJoin(jobPipelineStages, eq(applications.currentStageId, jobPipelineStages.id))
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(
      and(
        activeJobWhere(now),
        eq(applications.lifecycleState, "active"),
        eq(jobPipelineStages.stageType, "applied"),
        isNull(applications.firstRespondedAt),
        lte(applications.createdAt, sevenDaysAgo)
      )
    )
    .groupBy(jobs.id, jobs.slug, jobs.title, jobs.organizationId, organizations.slug);

  if (staleJobGroups.length === 0) {
    return 0;
  }

  const orgIds = Array.from(new Set(staleJobGroups.map((g) => g.organizationId)));

  const recipientMembers = await db
    .select({
      organizationId: members.organizationId,
      userId: members.userId,
    })
    .from(members)
    .innerJoin(users, eq(members.userId, users.id))
    .where(
      and(
        inArray(members.organizationId, orgIds),
        inArray(members.role, ["owner", "company_admin", "recruiter"]),
        isNull(users.deletedAt),
        isNull(users.bannedAt)
      )
    );

  const recipientsByOrg = new Map<string, Set<string>>();
  for (const row of recipientMembers) {
    let set = recipientsByOrg.get(row.organizationId);
    if (!set) {
      set = new Set<string>();
      recipientsByOrg.set(row.organizationId, set);
    }
    set.add(row.userId);
  }

  const dedupeKeys = await getRecentlyNotifiedUserJobKeys(
    RETENTION_NOTIFICATION_TYPES.UNREVIEWED_APPS_7D,
    dedupeSince
  );

  const insertRows: Array<typeof notifications.$inferInsert> = [];

  for (const group of staleJobGroups) {
    const recipients = recipientsByOrg.get(group.organizationId);
    if (!recipients || recipients.size === 0) {
      continue;
    }

    const actionUrl = sanitizeNotificationActionUrl(
      `/workspace/${group.orgSlug}/jobs/${group.jobId}/ats`
    );

    for (const userId of recipients) {
      const key = `${userId}:${group.jobId}`;
      if (dedupeKeys.has(key)) {
        continue;
      }
      dedupeKeys.add(key);

      insertRows.push({
        userId,
        type: RETENTION_NOTIFICATION_TYPES.UNREVIEWED_APPS_7D,
        title: "Có hồ sơ quá 7 ngày chưa được phản hồi",
        bodyPlain: `Tin "${group.jobTitle}" đang có ${group.unreviewedCount} hồ sơ quá 7 ngày chưa mở. Phản hồi sớm giúp cải thiện chỉ số tin cậy doanh nghiệp.`,
        actionUrl,
        payloadJson: {
          organizationId: group.organizationId,
          jobId: group.jobId,
          jobSlug: group.jobSlug,
          unreviewedCount: group.unreviewedCount,
        },
        createdAt: now,
      });
    }
  }

  return insertNotificationsInBatches(insertRows);
}

async function dispatchSavedJobClosingReminders(now: Date, dedupeSince: Date): Promise<number> {
  const twoDaysFromNow = new Date(now.getTime() + 2 * DAY_MS);

  const candidatesToNotify = await db
    .select({
      userId: savedJobs.candidateUserId,
      jobId: jobs.id,
      jobSlug: jobs.slug,
      jobTitle: jobs.title,
      organizationId: jobs.organizationId,
      orgName: organizations.name,
    })
    .from(savedJobs)
    .innerJoin(jobs, eq(savedJobs.jobId, jobs.id))
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .innerJoin(users, eq(savedJobs.candidateUserId, users.id))
    .where(
      and(
        activeJobWhere(now),
        isNotNull(jobs.deadlineAt),
        gt(jobs.deadlineAt, now),
        lte(jobs.deadlineAt, twoDaysFromNow),
        isNull(users.deletedAt),
        isNull(users.bannedAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(applications)
            .where(
              and(
                eq(applications.jobId, savedJobs.jobId),
                eq(applications.candidateUserId, savedJobs.candidateUserId)
              )
            )
        )
      )
    );

  if (candidatesToNotify.length === 0) {
    return 0;
  }

  const dedupeKeys = await getRecentlyNotifiedUserJobKeys(
    RETENTION_NOTIFICATION_TYPES.SAVED_JOB_CLOSING_2D,
    dedupeSince
  );

  const insertRows: Array<typeof notifications.$inferInsert> = [];

  for (const row of candidatesToNotify) {
    const key = `${row.userId}:${row.jobId}`;
    if (dedupeKeys.has(key)) {
      continue;
    }
    dedupeKeys.add(key);

    insertRows.push({
      userId: row.userId,
      type: RETENTION_NOTIFICATION_TYPES.SAVED_JOB_CLOSING_2D,
      title: "Việc làm bạn đã lưu sắp hết hạn",
      bodyPlain: `Vị trí "${row.jobTitle}" tại ${row.orgName} sẽ đóng nhận hồ sơ trong vòng 2 ngày tới. Xem lại và ứng tuyển ngay nếu bạn quan tâm.`,
      actionUrl: sanitizeNotificationActionUrl(`/jobs/${row.jobSlug}`),
      payloadJson: {
        organizationId: row.organizationId,
        jobId: row.jobId,
        jobSlug: row.jobSlug,
      },
      createdAt: now,
    });
  }

  return insertNotificationsInBatches(insertRows);
}

/**
 * Dispatches 100% In-App retention reminders (0 Resend quota) with 7-day idempotent dedupe (PM-004).
 */
export async function dispatchRetentionReminders(
  now: Date = new Date()
): Promise<RetentionRemindersResult> {
  const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_DAYS * DAY_MS);

  const expiringJobsNotified = await dispatchExpiringJobReminders(now, dedupeSince);
  const unreviewedAppsNotified = await dispatchUnreviewedAppsReminders(now, dedupeSince);
  const savedJobsNotified = await dispatchSavedJobClosingReminders(now, dedupeSince);

  return {
    expiringJobsNotified,
    unreviewedAppsNotified,
    savedJobsNotified,
  };
}

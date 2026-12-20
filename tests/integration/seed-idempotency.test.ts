// @vitest-environment node
import { symmetricDecrypt, verifyPassword } from "better-auth/crypto";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import { accounts, jobs, members, organizations, twoFactors, users } from "@/db/schema";
import { runSeed } from "@/db/seed";
import { SEED_ACTIVE_VERIFIED_JOB_IDS, SEED_JOB_IDS } from "@/db/seed/jobs.seed";
import {
  SEED_ADMIN_TOTP_SECRET,
  SEED_DEFAULT_PASSWORD,
  SEED_ORG_IDS,
  SEED_USER_IDS,
} from "@/db/seed/users-orgs.seed";
import { getServerEnv } from "@/lib/env";

afterAll(async () => {
  await closeDb();
});

describe("Vietnamese IT seed idempotency, credentials, and production guard", () => {
  it("refuses to run when NODE_ENV is production without allowProduction override", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(runSeed()).rejects.toThrow(/NODE_ENV=production/i);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("produces exact, duplicate-free counts when runSeed() is executed twice", async () => {
    const firstSummary = await runSeed();
    const secondSummary = await runSeed();

    expect(secondSummary).toEqual(firstSummary);
    expect(firstSummary.skills).toBeGreaterThanOrEqual(40);
    expect(firstSummary.users).toBeGreaterThanOrEqual(6);
    expect(firstSummary.accounts).toBeGreaterThanOrEqual(6);
    expect(firstSummary.twoFactors).toBeGreaterThanOrEqual(1);
    expect(firstSummary.organizations).toBeGreaterThanOrEqual(3);
    expect(firstSummary.members).toBeGreaterThanOrEqual(4);
    expect(firstSummary.companyTrustMetrics).toBeGreaterThanOrEqual(2);
    expect(firstSummary.candidateProfiles).toBeGreaterThanOrEqual(2);
    expect(firstSummary.jobs).toBeGreaterThanOrEqual(10);
    expect(firstSummary.jobPipelineStages).toBeGreaterThanOrEqual(70);
  });

  it("hashes credential passwords with better-auth scrypt and seeds 2FA + multi-org memberships", async () => {
    const seededAccounts = await db
      .select({
        accountId: accounts.accountId,
        providerId: accounts.providerId,
        password: accounts.password,
      })
      .from(accounts)
      .where(inArray(accounts.userId, Object.values(SEED_USER_IDS)));

    expect(seededAccounts).toHaveLength(6);

    for (const account of seededAccounts) {
      expect(account.providerId).toBe("credential");
      expect(account.password).toBeTruthy();
      const isValid = await verifyPassword({
        hash: account.password ?? "",
        password: SEED_DEFAULT_PASSWORD,
      });
      expect(isValid).toBe(true);

      const isInvalid = await verifyPassword({
        hash: account.password ?? "",
        password: "WrongPassword#999",
      });
      expect(isInvalid).toBe(false);
    }

    const [adminUser] = await db
      .select({ platformRole: users.platformRole, twoFactorEnabled: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, SEED_USER_IDS.admin));
    expect(adminUser).toEqual({ platformRole: "superadmin", twoFactorEnabled: true });

    const [adminTwoFactor] = await db
      .select({ secret: twoFactors.secret, verified: twoFactors.verified })
      .from(twoFactors)
      .where(eq(twoFactors.userId, SEED_USER_IDS.admin));
    expect(adminTwoFactor).toBeDefined();
    expect(adminTwoFactor?.verified).toBe(true);
    expect(adminTwoFactor?.secret).not.toBe(SEED_ADMIN_TOTP_SECRET);
    const decryptedSecret = await symmetricDecrypt({
      key: getServerEnv().BETTER_AUTH_SECRET,
      data: adminTwoFactor?.secret ?? "",
    });
    expect(decryptedSecret).toBe(`base32:${SEED_ADMIN_TOTP_SECRET}`);

    const techLeadOrgs = await db
      .select({ organizationId: members.organizationId, role: members.role })
      .from(members)
      .where(eq(members.userId, SEED_USER_IDS.techLead));
    expect(techLeadOrgs.map((row) => row.organizationId).sort()).toEqual(
      [SEED_ORG_IDS.techvietLabs, SEED_ORG_IDS.saigonCloud].sort()
    );
    expect(techLeadOrgs.every((row) => row.role === "hiring_manager")).toBe(true);
  });

  it("returns only the 8 published jobs on verified orgs when queried with activeJobWhere()", async () => {
    const allSeedJobIds = Object.values(SEED_JOB_IDS);

    const activeJobs = await db
      .select({ id: jobs.id })
      .from(jobs)
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(and(inArray(jobs.id, allSeedJobIds), activeJobWhere()));

    const returnedIds = activeJobs.map((row) => row.id).sort();
    const expectedIds = [...SEED_ACTIVE_VERIFIED_JOB_IDS].sort();

    expect(returnedIds).toHaveLength(8);
    expect(returnedIds).toEqual(expectedIds);
    expect(returnedIds).not.toContain(SEED_JOB_IDS.hanoiPendingAiLlm);
    expect(returnedIds).not.toContain(SEED_JOB_IDS.tvDraftRustSystems);
  });
});

import { hashPassword, symmetricEncrypt } from "better-auth/crypto";
import type { DbInstance } from "@/db";
import {
  accounts,
  candidateProfiles,
  companyTrustMetrics,
  members,
  organizations,
  twoFactors,
  users,
} from "@/db/schema";
import { getServerEnv } from "@/lib/env";

type SeedDb = DbInstance;

export const SEED_DEFAULT_PASSWORD = "VnItJobs@2026!";

// Deterministic Base32 TOTP secret for dev/E2E testing with otpauth
export const SEED_ADMIN_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
export const SEED_ADMIN_BACKUP_CODES = [
  "VNIT-1001",
  "VNIT-1002",
  "VNIT-1003",
  "VNIT-1004",
  "VNIT-1005",
] as const;

export const SEED_USER_IDS = {
  admin: "00000000-0000-4000-8000-000000200001",
  hrLead: "00000000-0000-4000-8000-000000200002",
  recruiter: "00000000-0000-4000-8000-000000200003",
  techLead: "00000000-0000-4000-8000-000000200004",
  devMinh: "00000000-0000-4000-8000-000000200005",
  devLinh: "00000000-0000-4000-8000-000000200006",
} as const;

export const SEED_ACCOUNT_IDS = {
  admin: "00000000-0000-4000-8000-000000210001",
  hrLead: "00000000-0000-4000-8000-000000210002",
  recruiter: "00000000-0000-4000-8000-000000210003",
  techLead: "00000000-0000-4000-8000-000000210004",
  devMinh: "00000000-0000-4000-8000-000000210005",
  devLinh: "00000000-0000-4000-8000-000000210006",
} as const;

export const SEED_TWO_FACTOR_IDS = {
  admin: "00000000-0000-4000-8000-000000220001",
} as const;

export const SEED_ORG_IDS = {
  techvietLabs: "00000000-0000-4000-8000-000000300001",
  saigonCloud: "00000000-0000-4000-8000-000000300002",
  hanoiAiLabs: "00000000-0000-4000-8000-000000300003",
} as const;

export const SEED_MEMBER_IDS = {
  hrLeadTechViet: "00000000-0000-4000-8000-000000310001",
  recruiterTechViet: "00000000-0000-4000-8000-000000310002",
  techLeadTechViet: "00000000-0000-4000-8000-000000310003",
  techLeadSaigonCloud: "00000000-0000-4000-8000-000000310004",
} as const;

const SEED_USERS: (typeof users.$inferInsert)[] = [
  {
    id: SEED_USER_IDS.admin,
    email: "admin@vnitjobs.me",
    emailVerified: true,
    name: "Nguyễn Minh Quân",
    phone: "+84901000001",
    platformRole: "superadmin",
    twoFactorEnabled: true,
  },
  {
    id: SEED_USER_IDS.hrLead,
    email: "hr-lead@techviet.vn",
    emailVerified: true,
    name: "Trần Thu Hà",
    phone: "+84901000002",
    platformRole: "user",
    twoFactorEnabled: false,
  },
  {
    id: SEED_USER_IDS.recruiter,
    email: "recruiter@techviet.vn",
    emailVerified: true,
    name: "Lê Hoàng Anh",
    phone: "+84901000003",
    platformRole: "user",
    twoFactorEnabled: false,
  },
  {
    id: SEED_USER_IDS.techLead,
    email: "techlead@techviet.vn",
    emailVerified: true,
    name: "Phạm Quốc Bảo",
    phone: "+84901000004",
    platformRole: "user",
    twoFactorEnabled: false,
  },
  {
    id: SEED_USER_IDS.devMinh,
    email: "dev.minh@example.com",
    emailVerified: true,
    name: "Nguyễn Đức Minh",
    phone: "+84901000005",
    platformRole: "user",
    twoFactorEnabled: false,
  },
  {
    id: SEED_USER_IDS.devLinh,
    email: "dev.linh@example.com",
    emailVerified: true,
    name: "Vũ Thị Thùy Linh",
    phone: "+84901000006",
    platformRole: "user",
    twoFactorEnabled: false,
  },
];

const SEED_ORGANIZATIONS: (typeof organizations.$inferInsert)[] = [
  {
    id: SEED_ORG_IDS.techvietLabs,
    name: "TechViet Labs",
    slug: "techviet-labs",
    logoUrl: "/logos/companies/techviet-labs.svg",
    websiteUrl: "https://techviet.vn",
    citySlug: "ho-chi-minh",
    address: "Tầng 12, Tòa nhà Lim Tower 3, Quận 1, TP. Hồ Chí Minh",
    companyModel: "product",
    companySize: "150_499",
    workingTime: "Thứ 2 - Thứ 6 (08:30 - 17:30)",
    overtimePolicy: "Không OT; chi trả 150% theo luật lao động nếu phát sinh sự cố khẩn cấp",
    descriptionHtml:
      "<p>TechViet Labs xây dựng hệ sinh thái SaaS và Fintech phục vụ hơn 20.000 doanh nghiệp vừa và nhỏ tại Việt Nam và Đông Nam Á.</p>",
    verificationStatus: "verified",
    taxCode: "0316889901",
    verifiedEmailDomains: ["techviet.vn"],
    verifiedAt: new Date("2026-01-15T08:00:00Z"),
    verifiedByUserId: SEED_USER_IDS.admin,
  },
  {
    id: SEED_ORG_IDS.saigonCloud,
    name: "SaigonCloud Outsourcing",
    slug: "saigoncloud",
    logoUrl: "/logos/companies/saigoncloud.svg",
    websiteUrl: "https://saigoncloud.vn",
    citySlug: "ho-chi-minh",
    address: "Tầng 8, Etown Central, Quận 4, TP. Hồ Chí Minh",
    companyModel: "outsourcing",
    companySize: "500_999",
    workingTime: "Thứ 2 - Thứ 6 (09:00 - 18:00)",
    overtimePolicy: "Hạn chế OT, hỗ trợ nghỉ bù và phụ cấp đầy đủ theo quy định",
    descriptionHtml:
      "<p>SaigonCloud Outsourcing chuyên tư vấn kiến trúc Cloud Native và phát triển phần mềm cho đối tác Nhật Bản, Singapore và châu Âu.</p>",
    verificationStatus: "verified",
    taxCode: "0317990012",
    verifiedEmailDomains: ["saigoncloud.vn"],
    verifiedAt: new Date("2026-01-20T08:00:00Z"),
    verifiedByUserId: SEED_USER_IDS.admin,
  },
  {
    id: SEED_ORG_IDS.hanoiAiLabs,
    name: "Hanoi AI Labs",
    slug: "hanoi-ai-labs",
    logoUrl: "/logos/companies/hanoi-ai-labs.svg",
    websiteUrl: "https://hanoiailabs.vn",
    citySlug: "ha-noi",
    address: "Tầng 6, Tòa nhà Keangnam Landmark, Nam Từ Liêm, Hà Nội",
    companyModel: "startup",
    companySize: "1_49",
    workingTime: "Linh hoạt (Core hours 10:00 - 16:00)",
    overtimePolicy: "Tự chủ thời gian, thưởng ESOP theo kết quả sản phẩm",
    descriptionHtml:
      "<p>Hanoi AI Labs nghiên cứu mô hình ngôn ngữ lớn (LLM) tối ưu cho tiếng Việt và nghiệp vụ tài chính.</p>",
    verificationStatus: "pending",
    taxCode: "0109887766",
    verifiedEmailDomains: [],
  },
];

const SEED_MEMBERS: (typeof members.$inferInsert)[] = [
  {
    id: SEED_MEMBER_IDS.hrLeadTechViet,
    organizationId: SEED_ORG_IDS.techvietLabs,
    userId: SEED_USER_IDS.hrLead,
    role: "company_admin",
    workEmail: "hr-lead@techviet.vn",
    workEmailDomain: "techviet.vn",
    workEmailVerifiedAt: new Date("2026-01-15T08:05:00Z"),
  },
  {
    id: SEED_MEMBER_IDS.recruiterTechViet,
    organizationId: SEED_ORG_IDS.techvietLabs,
    userId: SEED_USER_IDS.recruiter,
    role: "recruiter",
    workEmail: "recruiter@techviet.vn",
    workEmailDomain: "techviet.vn",
    workEmailVerifiedAt: new Date("2026-01-16T08:05:00Z"),
  },
  {
    id: SEED_MEMBER_IDS.techLeadTechViet,
    organizationId: SEED_ORG_IDS.techvietLabs,
    userId: SEED_USER_IDS.techLead,
    role: "hiring_manager",
    workEmail: "techlead@techviet.vn",
    workEmailDomain: "techviet.vn",
    workEmailVerifiedAt: new Date("2026-01-16T09:00:00Z"),
  },
  {
    // Same user is also hiring_manager at SaigonCloud for multi-org / multi-tab RBAC tests
    id: SEED_MEMBER_IDS.techLeadSaigonCloud,
    organizationId: SEED_ORG_IDS.saigonCloud,
    userId: SEED_USER_IDS.techLead,
    role: "hiring_manager",
    workEmail: "techlead@saigoncloud.vn",
    workEmailDomain: "saigoncloud.vn",
    workEmailVerifiedAt: new Date("2026-01-21T09:00:00Z"),
  },
];

const SEED_TRUST_METRICS: (typeof companyTrustMetrics.$inferInsert)[] = [
  {
    organizationId: SEED_ORG_IDS.techvietLabs,
    totalApps90d: 48,
    respondedApps14d90d: 45,
    responseRate90d: "93.75",
    medianResponseHours90d: "18.5",
    sampleQualified: true,
    computedAt: new Date("2026-02-01T00:00:00Z"),
  },
  {
    organizationId: SEED_ORG_IDS.saigonCloud,
    totalApps90d: 62,
    respondedApps14d90d: 54,
    responseRate90d: "87.10",
    medianResponseHours90d: "26.0",
    sampleQualified: true,
    computedAt: new Date("2026-02-01T00:00:00Z"),
  },
];

const SEED_CANDIDATE_PROFILES: (typeof candidateProfiles.$inferInsert)[] = [
  {
    userId: SEED_USER_IDS.devMinh,
    headline: "Senior Fullstack Engineer · TypeScript / Next.js / PostgreSQL",
    level: "senior",
    yearsOfExperience: 5,
    bio: "Kỹ sư Fullstack có 5 năm kinh nghiệm xây dựng hệ thống SaaS quy mô lớn với TypeScript, Next.js, Node.js và PostgreSQL. Quan tâm đến hiệu năng web và kiến trúc sạch.",
    githubUrl: "https://github.com/devminh-vn",
    linkedinUrl: "https://linkedin.com/in/devminh-vn",
    portfolioUrl: "https://devminh.vn",
    openToWork: true,
    expectedSalaryVndGross: 55_000_000,
    preferredCitySlug: "ho-chi-minh",
    preferredWorkingForm: "hybrid",
    noticePeriod: "30 ngày",
    skillsJson: [
      { slug: "typescript", level: "expert", years: 5 },
      { slug: "nextjs", level: "expert", years: 4 },
      { slug: "postgresql", level: "advanced", years: 5 },
      { slug: "redis", level: "intermediate", years: 3 },
    ],
    workExperienceJson: [
      {
        company: "VietPay Tech",
        title: "Senior Fullstack Engineer",
        from: "2023-03",
        to: "present",
        highlights: ["Tối ưu truy vấn PostgreSQL giảm 65% p95 latency cho cổng thanh toán"],
      },
      {
        company: "Saigon Digital",
        title: "Fullstack Developer",
        from: "2021-01",
        to: "2023-02",
        highlights: ["Xây dựng nền tảng quản trị bán hàng đa chi nhánh bằng React và NestJS"],
      },
    ],
    projectsJson: [
      {
        name: "VN Tax 2026 Calculator",
        role: "Tác giả",
        summary: "Thư viện mã nguồn mở tính lương Gross-Net theo biểu thuế Việt Nam",
      },
    ],
    educationJson: [
      {
        school: "Đại học Bách Khoa TP.HCM (HCMUT)",
        degree: "Kỹ sư Khoa học Máy tính",
        graduationYear: 2020,
      },
    ],
    certificatesJson: [{ name: "AWS Certified Solutions Architect - Associate", year: 2024 }],
    languagesJson: [
      { language: "Tiếng Việt", proficiency: "Bản ngữ" },
      { language: "Tiếng Anh", proficiency: "IELTS 7.0" },
    ],
    profileCompletenessScore: 92,
  },
  {
    userId: SEED_USER_IDS.devLinh,
    headline: "Middle Backend Engineer · Go / Kubernetes / PostgreSQL",
    level: "middle",
    yearsOfExperience: 3,
    bio: "Lập trình viên Backend chuyên Golang và hệ thống phân tán, có kinh nghiệm vận hành microservices trên Kubernetes và Kafka.",
    githubUrl: "https://github.com/devlinh-go",
    linkedinUrl: "https://linkedin.com/in/devlinh-go",
    openToWork: true,
    expectedSalaryVndGross: 38_000_000,
    preferredCitySlug: "ha-noi",
    preferredWorkingForm: "remote",
    noticePeriod: "15 ngày",
    skillsJson: [
      { slug: "go", level: "advanced", years: 3 },
      { slug: "postgresql", level: "advanced", years: 3 },
      { slug: "kubernetes", level: "intermediate", years: 2 },
      { slug: "kafka", level: "intermediate", years: 2 },
    ],
    workExperienceJson: [
      {
        company: "HaNoi Cloud Commerce",
        title: "Backend Engineer (Go)",
        from: "2023-01",
        to: "present",
        highlights: ["Thiết kế dịch vụ xử lý đơn hàng chịu tải 2.000 RPS trên Go & Kafka"],
      },
    ],
    projectsJson: [
      {
        name: "GoRateLimiter",
        role: "Maintainer",
        summary: "Middleware giới hạn lưu lượng sliding-window sử dụng Redis Lua script",
      },
    ],
    educationJson: [
      {
        school: "Đại học Công nghệ - ĐHQGHN (UET)",
        degree: "Cử nhân Công nghệ Thông tin",
        graduationYear: 2022,
      },
    ],
    certificatesJson: [{ name: "Certified Kubernetes Application Developer (CKAD)", year: 2025 }],
    languagesJson: [
      { language: "Tiếng Việt", proficiency: "Bản ngữ" },
      { language: "Tiếng Anh", proficiency: "TOEIC 820" },
    ],
    profileCompletenessScore: 88,
  },
];

function buildSeedAccounts(passwordHash: string): (typeof accounts.$inferInsert)[] {
  const accountEntries: Array<{ id: string; userId: string; email: string }> = [
    { id: SEED_ACCOUNT_IDS.admin, userId: SEED_USER_IDS.admin, email: "admin@vnitjobs.me" },
    { id: SEED_ACCOUNT_IDS.hrLead, userId: SEED_USER_IDS.hrLead, email: "hr-lead@techviet.vn" },
    {
      id: SEED_ACCOUNT_IDS.recruiter,
      userId: SEED_USER_IDS.recruiter,
      email: "recruiter@techviet.vn",
    },
    {
      id: SEED_ACCOUNT_IDS.techLead,
      userId: SEED_USER_IDS.techLead,
      email: "techlead@techviet.vn",
    },
    { id: SEED_ACCOUNT_IDS.devMinh, userId: SEED_USER_IDS.devMinh, email: "dev.minh@example.com" },
    { id: SEED_ACCOUNT_IDS.devLinh, userId: SEED_USER_IDS.devLinh, email: "dev.linh@example.com" },
  ];

  return accountEntries.map((entry) => ({
    id: entry.id,
    // Better Auth credential sign-in requires accountId === userId
    accountId: entry.userId,
    providerId: "credential",
    userId: entry.userId,
    password: passwordHash,
  }));
}

export async function encryptSeedTwoFactorPayload(secretKey: string): Promise<{
  secret: string;
  backupCodes: string;
}> {
  const [encryptedSecret, encryptedBackupCodes] = await Promise.all([
    symmetricEncrypt({
      key: secretKey,
      // Better Auth 1.7.30+ requires `base32:` prefix for RFC 6238 Base32 TOTP secrets.
      data: `base32:${SEED_ADMIN_TOTP_SECRET}`,
    }),
    symmetricEncrypt({
      key: secretKey,
      data: JSON.stringify(SEED_ADMIN_BACKUP_CODES),
    }),
  ]);
  return {
    secret: encryptedSecret,
    backupCodes: encryptedBackupCodes,
  };
}

export async function seedUsersAndOrgs(db: SeedDb): Promise<void> {
  // Better Auth native scrypt format — never use bcrypt
  const passwordHash = await hashPassword(SEED_DEFAULT_PASSWORD);
  const env = getServerEnv();
  const encryptedTwoFactor = await encryptSeedTwoFactorPayload(env.BETTER_AUTH_SECRET);

  await db.insert(users).values(SEED_USERS).onConflictDoNothing();

  await db.insert(accounts).values(buildSeedAccounts(passwordHash)).onConflictDoNothing();

  await db
    .insert(twoFactors)
    .values({
      id: SEED_TWO_FACTOR_IDS.admin,
      userId: SEED_USER_IDS.admin,
      secret: encryptedTwoFactor.secret,
      backupCodes: encryptedTwoFactor.backupCodes,
      verified: true,
      failedVerificationCount: 0,
    })
    .onConflictDoUpdate({
      target: twoFactors.id,
      set: {
        secret: encryptedTwoFactor.secret,
        backupCodes: encryptedTwoFactor.backupCodes,
        verified: true,
      },
    });

  await db.insert(organizations).values(SEED_ORGANIZATIONS).onConflictDoNothing();

  await db.insert(members).values(SEED_MEMBERS).onConflictDoNothing();

  await db.insert(companyTrustMetrics).values(SEED_TRUST_METRICS).onConflictDoNothing();

  await db.insert(candidateProfiles).values(SEED_CANDIDATE_PROFILES).onConflictDoNothing();
}

import { relations } from "drizzle-orm";
import {
  applicationEvents,
  applicationMessages,
  applications,
  interviewerAvailabilitySlots,
  interviewRoundInterviewers,
  interviewRounds,
  interviewScorecards,
  interviewSlotOptionLocks,
  interviewSlotOptions,
  offers,
  talentInvites,
} from "./ats";
import { accounts, sessions, twoFactors, users } from "./auth";
import {
  candidateBlockedCompanies,
  candidateBlockedDomains,
  candidateCvs,
  candidateProfiles,
  companyFollows,
  dataConsentLogs,
  jobAlerts,
  savedJobs,
} from "./candidate";
import {
  jobCollaborators,
  jobDailyStats,
  jobPipelineStages,
  jobs,
  jobScreeningQuestions,
  jobSkills,
  skills,
} from "./jobs";
import {
  aiAnalysisCache,
  auditLogs,
  moderationFilterRules,
  notifications,
  platformSettings,
  reportsFeedbacks,
  userSanctions,
} from "./ops";
import { companyReviewHelpfulVotes, companyReviews } from "./reviews";
import { companyTrustMetrics, invitations, members, organizations } from "./workspace";

export const usersRelations = relations(users, ({ one, many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  twoFactors: many(twoFactors),
  memberships: many(members),
  candidateProfile: one(candidateProfiles, {
    fields: [users.id],
    references: [candidateProfiles.userId],
  }),
  candidateCvs: many(candidateCvs),
  applications: many(applications),
  savedJobs: many(savedJobs),
  companyFollows: many(companyFollows),
  jobAlerts: many(jobAlerts),
  dataConsentLogs: many(dataConsentLogs),
  notifications: many(notifications),
  sanctions: many(userSanctions, { relationName: "sanctionedUser" }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const twoFactorsRelations = relations(twoFactors, ({ one }) => ({
  user: one(users, { fields: [twoFactors.userId], references: [users.id] }),
}));

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
  members: many(members),
  invitations: many(invitations),
  trustMetrics: one(companyTrustMetrics, {
    fields: [organizations.id],
    references: [companyTrustMetrics.organizationId],
  }),
  jobs: many(jobs),
  applications: many(applications),
  talentInvites: many(talentInvites),
  followers: many(companyFollows),
  reviews: many(companyReviews),
  auditLogs: many(auditLogs),
}));

export const membersRelations = relations(members, ({ one }) => ({
  organization: one(organizations, {
    fields: [members.organizationId],
    references: [organizations.id],
  }),
  user: one(users, { fields: [members.userId], references: [users.id] }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  organization: one(organizations, {
    fields: [invitations.organizationId],
    references: [organizations.id],
  }),
  inviter: one(users, { fields: [invitations.invitedBy], references: [users.id] }),
}));

export const companyTrustMetricsRelations = relations(companyTrustMetrics, ({ one }) => ({
  organization: one(organizations, {
    fields: [companyTrustMetrics.organizationId],
    references: [organizations.id],
  }),
}));

export const skillsRelations = relations(skills, ({ many }) => ({
  jobSkills: many(jobSkills),
}));

export const jobsRelations = relations(jobs, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [jobs.organizationId],
    references: [organizations.id],
  }),
  createdBy: one(users, { fields: [jobs.createdByUserId], references: [users.id] }),
  jobSkills: many(jobSkills),
  screeningQuestions: many(jobScreeningQuestions),
  pipelineStages: many(jobPipelineStages),
  collaborators: many(jobCollaborators),
  dailyStats: many(jobDailyStats),
  applications: many(applications),
  savedBy: many(savedJobs),
}));

export const jobSkillsRelations = relations(jobSkills, ({ one }) => ({
  job: one(jobs, { fields: [jobSkills.jobId], references: [jobs.id] }),
  skill: one(skills, { fields: [jobSkills.skillId], references: [skills.id] }),
}));

export const jobScreeningQuestionsRelations = relations(jobScreeningQuestions, ({ one }) => ({
  job: one(jobs, { fields: [jobScreeningQuestions.jobId], references: [jobs.id] }),
}));

export const jobPipelineStagesRelations = relations(jobPipelineStages, ({ one }) => ({
  job: one(jobs, { fields: [jobPipelineStages.jobId], references: [jobs.id] }),
}));

export const jobCollaboratorsRelations = relations(jobCollaborators, ({ one }) => ({
  job: one(jobs, { fields: [jobCollaborators.jobId], references: [jobs.id] }),
  user: one(users, { fields: [jobCollaborators.userId], references: [users.id] }),
}));

export const jobDailyStatsRelations = relations(jobDailyStats, ({ one }) => ({
  job: one(jobs, { fields: [jobDailyStats.jobId], references: [jobs.id] }),
}));

export const candidateProfilesRelations = relations(candidateProfiles, ({ one }) => ({
  user: one(users, { fields: [candidateProfiles.userId], references: [users.id] }),
}));

export const candidateCvsRelations = relations(candidateCvs, ({ one }) => ({
  candidate: one(users, { fields: [candidateCvs.candidateUserId], references: [users.id] }),
}));

export const candidateBlockedCompaniesRelations = relations(
  candidateBlockedCompanies,
  ({ one }) => ({
    candidate: one(users, {
      fields: [candidateBlockedCompanies.candidateUserId],
      references: [users.id],
    }),
    organization: one(organizations, {
      fields: [candidateBlockedCompanies.organizationId],
      references: [organizations.id],
    }),
  })
);

export const candidateBlockedDomainsRelations = relations(
  candidateBlockedDomains,
  ({ one }) => ({
    candidate: one(users, {
      fields: [candidateBlockedDomains.candidateUserId],
      references: [users.id],
    }),
  })
);

export const savedJobsRelations = relations(savedJobs, ({ one }) => ({
  candidate: one(users, { fields: [savedJobs.candidateUserId], references: [users.id] }),
  job: one(jobs, { fields: [savedJobs.jobId], references: [jobs.id] }),
}));

export const companyFollowsRelations = relations(companyFollows, ({ one }) => ({
  candidate: one(users, { fields: [companyFollows.candidateUserId], references: [users.id] }),
  organization: one(organizations, {
    fields: [companyFollows.organizationId],
    references: [organizations.id],
  }),
}));

export const jobAlertsRelations = relations(jobAlerts, ({ one }) => ({
  user: one(users, { fields: [jobAlerts.userId], references: [users.id] }),
}));

export const dataConsentLogsRelations = relations(dataConsentLogs, ({ one }) => ({
  user: one(users, { fields: [dataConsentLogs.userId], references: [users.id] }),
}));

export const applicationsRelations = relations(applications, ({ one, many }) => ({
  job: one(jobs, { fields: [applications.jobId], references: [jobs.id] }),
  organization: one(organizations, {
    fields: [applications.organizationId],
    references: [organizations.id],
  }),
  candidate: one(users, { fields: [applications.candidateUserId], references: [users.id] }),
  currentStage: one(jobPipelineStages, {
    fields: [applications.currentStageId],
    references: [jobPipelineStages.id],
  }),
  cvSource: one(candidateCvs, {
    fields: [applications.cvSourceId],
    references: [candidateCvs.id],
  }),
  events: many(applicationEvents),
  interviewRounds: many(interviewRounds),
  scorecards: many(interviewScorecards),
  messages: many(applicationMessages),
  offers: many(offers),
}));

export const talentInvitesRelations = relations(talentInvites, ({ one }) => ({
  organization: one(organizations, {
    fields: [talentInvites.organizationId],
    references: [organizations.id],
  }),
  job: one(jobs, { fields: [talentInvites.jobId], references: [jobs.id] }),
  candidate: one(users, { fields: [talentInvites.candidateUserId], references: [users.id] }),
  resultingApplication: one(applications, {
    fields: [talentInvites.resultingApplicationId],
    references: [applications.id],
  }),
}));

export const applicationEventsRelations = relations(applicationEvents, ({ one }) => ({
  application: one(applications, {
    fields: [applicationEvents.applicationId],
    references: [applications.id],
  }),
  actor: one(users, { fields: [applicationEvents.actorUserId], references: [users.id] }),
}));

export const interviewRoundsRelations = relations(interviewRounds, ({ one, many }) => ({
  application: one(applications, {
    fields: [interviewRounds.applicationId],
    references: [applications.id],
  }),
  stage: one(jobPipelineStages, {
    fields: [interviewRounds.stageId],
    references: [jobPipelineStages.id],
  }),
  interviewers: many(interviewRoundInterviewers),
  slotOptions: many(interviewSlotOptions),
  scorecards: many(interviewScorecards),
}));

export const interviewerAvailabilitySlotsRelations = relations(
  interviewerAvailabilitySlots,
  ({ one, many }) => ({
    organization: one(organizations, {
      fields: [interviewerAvailabilitySlots.organizationId],
      references: [organizations.id],
    }),
    interviewer: one(users, {
      fields: [interviewerAvailabilitySlots.interviewerUserId],
      references: [users.id],
    }),
    bookedByRound: one(interviewRounds, {
      fields: [interviewerAvailabilitySlots.bookedByRoundId],
      references: [interviewRounds.id],
    }),
    optionLocks: many(interviewSlotOptionLocks),
  })
);

export const interviewRoundInterviewersRelations = relations(
  interviewRoundInterviewers,
  ({ one }) => ({
    round: one(interviewRounds, {
      fields: [interviewRoundInterviewers.interviewRoundId],
      references: [interviewRounds.id],
    }),
    interviewer: one(users, {
      fields: [interviewRoundInterviewers.interviewerUserId],
      references: [users.id],
    }),
  })
);

export const interviewSlotOptionsRelations = relations(
  interviewSlotOptions,
  ({ one, many }) => ({
    round: one(interviewRounds, {
      fields: [interviewSlotOptions.interviewRoundId],
      references: [interviewRounds.id],
    }),
    locks: many(interviewSlotOptionLocks),
  })
);

export const interviewSlotOptionLocksRelations = relations(
  interviewSlotOptionLocks,
  ({ one }) => ({
    slotOption: one(interviewSlotOptions, {
      fields: [interviewSlotOptionLocks.slotOptionId],
      references: [interviewSlotOptions.id],
    }),
    availabilitySlot: one(interviewerAvailabilitySlots, {
      fields: [interviewSlotOptionLocks.availabilitySlotId],
      references: [interviewerAvailabilitySlots.id],
    }),
  })
);

export const interviewScorecardsRelations = relations(interviewScorecards, ({ one }) => ({
  round: one(interviewRounds, {
    fields: [interviewScorecards.interviewRoundId],
    references: [interviewRounds.id],
  }),
  application: one(applications, {
    fields: [interviewScorecards.applicationId],
    references: [applications.id],
  }),
  evaluator: one(users, {
    fields: [interviewScorecards.evaluatorUserId],
    references: [users.id],
  }),
}));

export const applicationMessagesRelations = relations(applicationMessages, ({ one }) => ({
  application: one(applications, {
    fields: [applicationMessages.applicationId],
    references: [applications.id],
  }),
  sender: one(users, {
    fields: [applicationMessages.senderUserId],
    references: [users.id],
  }),
}));

export const offersRelations = relations(offers, ({ one }) => ({
  application: one(applications, {
    fields: [offers.applicationId],
    references: [applications.id],
  }),
  createdBy: one(users, { fields: [offers.createdByUserId], references: [users.id] }),
}));

export const aiAnalysisCacheRelations = relations(aiAnalysisCache, ({ one }) => ({
  job: one(jobs, { fields: [aiAnalysisCache.jobId], references: [jobs.id] }),
  application: one(applications, {
    fields: [aiAnalysisCache.applicationId],
    references: [applications.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, { fields: [auditLogs.actorUserId], references: [users.id] }),
  organization: one(organizations, {
    fields: [auditLogs.organizationId],
    references: [organizations.id],
  }),
}));

export const reportsFeedbacksRelations = relations(reportsFeedbacks, ({ one }) => ({
  reporter: one(users, { fields: [reportsFeedbacks.reporterUserId], references: [users.id] }),
  resolvedBy: one(users, {
    fields: [reportsFeedbacks.resolvedByUserId],
    references: [users.id],
  }),
}));

export const moderationFilterRulesRelations = relations(moderationFilterRules, ({ one }) => ({
  createdBy: one(users, {
    fields: [moderationFilterRules.createdByUserId],
    references: [users.id],
    relationName: "filterRuleCreator",
  }),
  updatedBy: one(users, {
    fields: [moderationFilterRules.updatedByUserId],
    references: [users.id],
    relationName: "filterRuleUpdater",
  }),
}));

export const userSanctionsRelations = relations(userSanctions, ({ one }) => ({
  user: one(users, {
    fields: [userSanctions.userId],
    references: [users.id],
    relationName: "sanctionedUser",
  }),
  createdBy: one(users, {
    fields: [userSanctions.createdByUserId],
    references: [users.id],
    relationName: "sanctionCreator",
  }),
  revokedBy: one(users, {
    fields: [userSanctions.revokedByUserId],
    references: [users.id],
    relationName: "sanctionRevoker",
  }),
}));

export const platformSettingsRelations = relations(platformSettings, ({ one }) => ({
  updatedBy: one(users, {
    fields: [platformSettings.updatedByUserId],
    references: [users.id],
    relationName: "platformSettingUpdater",
  }),
}));

export const companyReviewsRelations = relations(companyReviews, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [companyReviews.organizationId],
    references: [organizations.id],
  }),
  moderatedBy: one(users, {
    fields: [companyReviews.moderatedByUserId],
    references: [users.id],
    relationName: "reviewModerator",
  }),
  employerReplyBy: one(users, {
    fields: [companyReviews.employerReplyByUserId],
    references: [users.id],
    relationName: "reviewEmployerReplier",
  }),
  helpfulVotes: many(companyReviewHelpfulVotes),
}));

export const companyReviewHelpfulVotesRelations = relations(
  companyReviewHelpfulVotes,
  ({ one }) => ({
    review: one(companyReviews, {
      fields: [companyReviewHelpfulVotes.reviewId],
      references: [companyReviews.id],
    }),
  })
);

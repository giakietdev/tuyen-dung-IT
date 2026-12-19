import { z } from "zod";
import {
  REVIEW_CONTENT_MAX_CHARS,
  REVIEW_CONTENT_MIN_CHARS,
  REVIEW_EMPLOYER_REPLY_MAX_CHARS,
  REVIEW_TITLE_MAX_CHARS,
  REVIEW_TITLE_MIN_CHARS,
} from "@/lib/constants";

const starRatingSchema = z.number().int().min(1).max(5);
const optionalSubRatingSchema = starRatingSchema.nullable().optional();

export const REVIEW_REPORT_REASON_CODES = [
  "doxxing_pii",
  "profanity_harassment",
  "fake_review",
  "defamation_legal",
  "conflict_of_interest",
  "other",
] as const;

export type ReviewReportReasonCode = (typeof REVIEW_REPORT_REASON_CODES)[number];

export const submitCompanyReviewSchema = z.object({
  organizationId: z.string().uuid(),
  overallRating: starRatingSchema,
  isRecommended: z.boolean(),
  ratingSalary: optionalSubRatingSchema,
  ratingTraining: optionalSubRatingSchema,
  ratingManagement: optionalSubRatingSchema,
  ratingCulture: optionalSubRatingSchema,
  ratingWorkspace: optionalSubRatingSchema,
  ratingJdAccuracy: optionalSubRatingSchema,
  ratingInterviewerRespect: optionalSubRatingSchema,
  ratingProcessTransparency: optionalSubRatingSchema,
  titlePlain: z
    .string()
    .trim()
    .min(REVIEW_TITLE_MIN_CHARS)
    .max(REVIEW_TITLE_MAX_CHARS),
  prosPlain: z
    .string()
    .trim()
    .min(REVIEW_CONTENT_MIN_CHARS)
    .max(REVIEW_CONTENT_MAX_CHARS),
  consPlain: z
    .string()
    .trim()
    .min(REVIEW_CONTENT_MIN_CHARS)
    .max(REVIEW_CONTENT_MAX_CHARS),
  burnReceiptOnSubmit: z.boolean().optional().default(false),
});

export type SubmitCompanyReviewInput = z.input<typeof submitCompanyReviewSchema>;

export const updateMyReviewSchema = z.object({
  reviewId: z.string().uuid(),
  overallRating: starRatingSchema,
  isRecommended: z.boolean(),
  ratingSalary: optionalSubRatingSchema,
  ratingTraining: optionalSubRatingSchema,
  ratingManagement: optionalSubRatingSchema,
  ratingCulture: optionalSubRatingSchema,
  ratingWorkspace: optionalSubRatingSchema,
  ratingJdAccuracy: optionalSubRatingSchema,
  ratingInterviewerRespect: optionalSubRatingSchema,
  ratingProcessTransparency: optionalSubRatingSchema,
  titlePlain: z
    .string()
    .trim()
    .min(REVIEW_TITLE_MIN_CHARS)
    .max(REVIEW_TITLE_MAX_CHARS),
  prosPlain: z
    .string()
    .trim()
    .min(REVIEW_CONTENT_MIN_CHARS)
    .max(REVIEW_CONTENT_MAX_CHARS),
  consPlain: z
    .string()
    .trim()
    .min(REVIEW_CONTENT_MIN_CHARS)
    .max(REVIEW_CONTENT_MAX_CHARS),
});

export type UpdateMyReviewInput = z.input<typeof updateMyReviewSchema>;

export const reviewIdInputSchema = z.object({
  reviewId: z.string().uuid(),
});

export type ReviewIdInput = z.input<typeof reviewIdInputSchema>;

export const submitEmployerReviewReplySchema = z.object({
  orgSlug: z.string().trim().min(1).max(120),
  reviewId: z.string().uuid(),
  replyPlain: z.string().trim().min(10).max(REVIEW_EMPLOYER_REPLY_MAX_CHARS),
});

export type SubmitEmployerReviewReplyInput = z.input<
  typeof submitEmployerReviewReplySchema
>;

export const reportCompanyReviewSchema = z.object({
  reviewId: z.string().uuid(),
  reasonCode: z.enum(REVIEW_REPORT_REASON_CODES),
  descriptionPlain: z.string().trim().min(15).max(1_000),
});

export type ReportCompanyReviewInput = z.input<typeof reportCompanyReviewSchema>;

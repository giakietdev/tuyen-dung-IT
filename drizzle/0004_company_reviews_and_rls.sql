-- Migration 0004: v2.8 Company Reviews Blind Vault (3 tables), GIN trigram index, zero-downtime enum checks, and 100% RLS (42/42 tables)

CREATE TABLE IF NOT EXISTS public.company_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proof_tier text NOT NULL,
  review_track text NOT NULL,
  status text NOT NULL DEFAULT 'pending_moderation',
  overall_rating integer NOT NULL,
  is_recommended boolean NOT NULL,

  rating_salary integer,
  rating_training integer,
  rating_management integer,
  rating_culture integer,
  rating_workspace integer,

  rating_jd_accuracy integer,
  rating_interviewer_respect integer,
  rating_process_transparency integer,

  title_plain text NOT NULL,
  pros_plain text NOT NULL,
  cons_plain text NOT NULL,
  norm_body_trgm text GENERATED ALWAYS AS (
    public.f_unaccent_vn(
      coalesce(title_plain, '') || ' ' || coalesce(pros_plain, '') || ' ' || coalesce(cons_plain, '')
    )
  ) STORED,

  user_nullifier_hash text NOT NULL,
  email_nullifier_hash text NOT NULL,
  proof_nullifier_hash text,
  author_vault_hash text,
  abuse_escrow_token_hash text,

  risk_flags text[] NOT NULL DEFAULT '{}'::text[],
  moderation_summary_json jsonb,
  moderation_note_plain text,
  moderated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  moderated_at timestamptz,

  employer_reply_plain text,
  employer_reply_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  employer_replied_at timestamptz,

  helpful_count integer NOT NULL DEFAULT 0,

  editable_until timestamptz,
  visible_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),
  updated_at timestamptz NOT NULL DEFAULT (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),

  CONSTRAINT chk_company_reviews_proof_tier CHECK (
    proof_tier IN ('verified_employee', 'verified_interviewee', 'community_declared')
  ),
  CONSTRAINT chk_company_reviews_track CHECK (
    review_track IN ('workplace', 'interview')
  ),
  CONSTRAINT chk_company_reviews_status CHECK (
    status IN ('pending_moderation', 'published', 'rejected', 'hidden', 'withdrawn', 'retracted_by_author')
  ),
  CONSTRAINT chk_company_reviews_overall_rating CHECK (
    overall_rating BETWEEN 1 AND 5
  ),
  CONSTRAINT chk_company_reviews_helpful_count_gte_0 CHECK (
    helpful_count >= 0
  ),
  CONSTRAINT chk_company_reviews_track_ratings CHECK (
    (
      proof_tier = 'verified_interviewee'
      AND review_track = 'interview'
      AND rating_salary IS NULL
      AND rating_training IS NULL
      AND rating_management IS NULL
      AND rating_culture IS NULL
      AND rating_workspace IS NULL
      AND rating_jd_accuracy IS NOT NULL AND rating_jd_accuracy BETWEEN 1 AND 5
      AND rating_interviewer_respect IS NOT NULL AND rating_interviewer_respect BETWEEN 1 AND 5
      AND rating_process_transparency IS NOT NULL AND rating_process_transparency BETWEEN 1 AND 5
    ) OR (
      proof_tier IN ('verified_employee', 'community_declared')
      AND review_track = 'workplace'
      AND rating_salary IS NOT NULL AND rating_salary BETWEEN 1 AND 5
      AND rating_training IS NOT NULL AND rating_training BETWEEN 1 AND 5
      AND rating_management IS NOT NULL AND rating_management BETWEEN 1 AND 5
      AND rating_culture IS NOT NULL AND rating_culture BETWEEN 1 AND 5
      AND rating_workspace IS NOT NULL AND rating_workspace BETWEEN 1 AND 5
      AND rating_jd_accuracy IS NULL
      AND rating_interviewer_respect IS NULL
      AND rating_process_transparency IS NULL
    )
  ),
  CONSTRAINT chk_company_reviews_no_escrow_when_published CHECK (
    status <> 'published' OR abuse_escrow_token_hash IS NULL
  ),
  CONSTRAINT chk_company_reviews_coarse_created_at CHECK (
    EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC') = 0
    AND EXTRACT(MINUTE FROM created_at AT TIME ZONE 'UTC') = 0
    AND EXTRACT(SECOND FROM created_at AT TIME ZONE 'UTC') = 0
  )
);

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.company_review_helpful_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  review_id uuid NOT NULL REFERENCES public.company_reviews(id) ON DELETE CASCADE,
  voter_nullifier_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),

  CONSTRAINT chk_company_review_helpful_votes_coarse_created_at CHECK (
    EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC') = 0
    AND EXTRACT(MINUTE FROM created_at AT TIME ZONE 'UTC') = 0
    AND EXTRACT(SECOND FROM created_at AT TIME ZONE 'UTC') = 0
  )
);

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.reviewer_moderation_tokens (
  token_hash text PRIMARY KEY NOT NULL,
  strike_count integer NOT NULL DEFAULT 0,
  cooldown_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_reviewer_moderation_tokens_strike_gte_0 CHECK (
    strike_count >= 0
  )
);

--> statement-breakpoint

-- Triple HKDF Nullifier Partial Unique Indexes (anti-Sybil, released only when withdrawn)
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_reviews_org_user_nullifier
  ON public.company_reviews (organization_id, user_nullifier_hash)
  WHERE status <> 'withdrawn';

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS uq_company_reviews_org_email_nullifier
  ON public.company_reviews (organization_id, email_nullifier_hash)
  WHERE status <> 'withdrawn';

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS uq_company_reviews_org_proof_nullifier
  ON public.company_reviews (organization_id, proof_nullifier_hash)
  WHERE status <> 'withdrawn' AND proof_nullifier_hash IS NOT NULL;

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS uq_company_review_helpful_votes_review_voter
  ON public.company_review_helpful_votes (review_id, voter_nullifier_hash);

--> statement-breakpoint

-- Query & moderation B-tree indexes
CREATE INDEX IF NOT EXISTS idx_company_reviews_org_status_visible
  ON public.company_reviews (organization_id, status, visible_at DESC);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_company_reviews_status_created
  ON public.company_reviews (status, created_at DESC);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_company_reviews_org_created
  ON public.company_reviews (organization_id, created_at DESC);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_company_reviews_author_vault
  ON public.company_reviews (author_vault_hash)
  WHERE author_vault_hash IS NOT NULL;

--> statement-breakpoint

-- GIN trigram index on norm_body_trgm (dynamic pg_trgm schema lookup for Supabase extensions schema, PM-008)
DO $$
DECLARE
  v_trgm_schema text;
BEGIN
  SELECT n.nspname
  INTO v_trgm_schema
  FROM pg_catalog.pg_extension AS e
  JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';

  IF v_trgm_schema IS NULL THEN
    RAISE EXCEPTION 'Required extension "pg_trgm" is not installed';
  END IF;

  EXECUTE format(
    'CREATE INDEX IF NOT EXISTS idx_company_reviews_norm_body_trgm ON public.company_reviews USING gin (norm_body_trgm %I.gin_trgm_ops)',
    v_trgm_schema
  );
END;
$$;

--> statement-breakpoint

-- Zero-downtime CHECK constraint expansion: ai_analysis_cache (+ 'review_moderation')
ALTER TABLE public.ai_analysis_cache
  DROP CONSTRAINT IF EXISTS chk_ai_analysis_cache_type;

--> statement-breakpoint

ALTER TABLE public.ai_analysis_cache
  ADD CONSTRAINT chk_ai_analysis_cache_type
  CHECK (
    analysis_type IN (
      'jd_cv_fit',
      'screening_summary',
      'interview_kit',
      'jd_linter',
      'scam_moderation',
      'cv_profile_autofill',
      'interview_prep',
      'review_moderation'
    )
  ) NOT VALID;

--> statement-breakpoint

ALTER TABLE public.ai_analysis_cache
  VALIDATE CONSTRAINT chk_ai_analysis_cache_type;

--> statement-breakpoint

-- Zero-downtime CHECK constraint expansion: reports_feedbacks (+ 'review_violation', 'wrong_company_location')
ALTER TABLE public.reports_feedbacks
  DROP CONSTRAINT IF EXISTS chk_reports_feedbacks_type;

--> statement-breakpoint

ALTER TABLE public.reports_feedbacks
  ADD CONSTRAINT chk_reports_feedbacks_type
  CHECK (
    type IN (
      'scam_job',
      'spam_company',
      'abuse_message',
      'bug_report',
      'feature_feedback',
      'review_violation',
      'wrong_company_location'
    )
  ) NOT VALID;

--> statement-breakpoint

ALTER TABLE public.reports_feedbacks
  VALIDATE CONSTRAINT chk_reports_feedbacks_type;

--> statement-breakpoint

-- Defense-in-depth: enable RLS (default-deny for PostgREST) on all 3 new tables (42/42 total)
ALTER TABLE public.company_reviews ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE public.company_review_helpful_votes ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE public.reviewer_moderation_tokens ENABLE ROW LEVEL SECURITY;

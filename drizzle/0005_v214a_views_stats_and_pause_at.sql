-- Migration 0005: v2.14-A Job Daily Views Stats (with RLS, 43/43 tables) and jobs.paused_at

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS paused_at timestamptz;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.job_daily_stats (
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  stat_date date NOT NULL,
  views integer NOT NULL DEFAULT 0,
  CONSTRAINT pk_job_daily_stats PRIMARY KEY (job_id, stat_date),
  CONSTRAINT chk_job_daily_stats_views_gte_0 CHECK (views >= 0)
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_job_daily_stats_stat_date
  ON public.job_daily_stats (stat_date DESC);

--> statement-breakpoint

-- Defense-in-depth: enable RLS (default-deny for PostgREST) on new table (43/43 total)
ALTER TABLE public.job_daily_stats ENABLE ROW LEVEL SECURITY;

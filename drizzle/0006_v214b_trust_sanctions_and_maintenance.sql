-- Migration 0006: v2.14-B Trust Graduation, Dynamic Filter Rules, Timed Sanctions, and Maintenance Mode (46/46 RLS tables)

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS ban_expires_at timestamptz;

--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_users_ban_expires_requires_banned'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT chk_users_ban_expires_requires_banned
      CHECK ((ban_expires_at IS NULL) OR (banned_at IS NOT NULL));
  END IF;
END $$;

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_users_ban_expires_at
  ON public.users (ban_expires_at)
  WHERE ban_expires_at IS NOT NULL;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.moderation_filter_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  term text NOT NULL,
  normalized_term text NOT NULL,
  category text NOT NULL,
  severity text NOT NULL DEFAULT 'severe',
  match_unaccented boolean NOT NULL DEFAULT true,
  reason_template text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_moderation_filter_rules_category CHECK (
    category IN ('fee_deposit', 'gambling', 'classic_scam', 'discrimination', 'custom_blocked')
  ),
  CONSTRAINT chk_moderation_filter_rules_severity CHECK (
    severity IN ('severe', 'mild')
  )
);

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS uq_moderation_filter_rules_normalized_cat
  ON public.moderation_filter_rules (normalized_term, category);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_moderation_filter_rules_active
  ON public.moderation_filter_rules (category, severity)
  WHERE is_active = true;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.user_sanctions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  scope text NOT NULL,
  reason_plain text NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  revoke_reason_plain text,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_user_sanctions_scope CHECK (
    scope IN ('apply_block', 'chat_mute', 'job_post_block')
  ),
  CONSTRAINT chk_user_sanctions_expires_after_starts CHECK (
    expires_at IS NULL OR expires_at > starts_at
  )
);

--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_sanctions_active_user_scope
  ON public.user_sanctions (user_id, scope)
  WHERE revoked_at IS NULL;

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_user_sanctions_active_lookup
  ON public.user_sanctions (user_id, scope, expires_at)
  WHERE revoked_at IS NULL;

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_user_sanctions_expires_at
  ON public.user_sanctions (expires_at)
  WHERE revoked_at IS NULL AND expires_at IS NOT NULL;

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY NOT NULL,
  value_json jsonb NOT NULL,
  updated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_platform_settings_key CHECK (
    key ~ '^[a-z0-9_]{2,64}$'
  )
);

--> statement-breakpoint

-- Defense-in-depth: enable RLS (default-deny for PostgREST) on all 3 new tables (46/46 total)
ALTER TABLE public.moderation_filter_rules ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE public.user_sanctions ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

--> statement-breakpoint

-- Idempotent seed: default platform_settings rows
INSERT INTO public.platform_settings (key, value_json)
VALUES
  (
    'maintenance_mode',
    '{"enabled":false,"messageVi":null,"messageEn":null,"estimatedEndAt":null,"retryAfterSeconds":300}'::jsonb
  ),
  (
    'trust_graduation',
    '{"firstNJobsRequireReview":2}'::jsonb
  )
ON CONFLICT (key) DO NOTHING;

--> statement-breakpoint

-- Idempotent seed: 8 Vietnamese anti-discrimination starter rules (Labor Code 2019 Art. 8)
INSERT INTO public.moderation_filter_rules (
  term,
  normalized_term,
  category,
  severity,
  match_unaccented,
  reason_template,
  is_active
)
VALUES
  (
    'chỉ tuyển nam',
    'chi tuyen nam',
    'discrimination',
    'severe',
    true,
    'Nội dung có dấu hiệu phân biệt giới tính trong tuyển dụng (Điều 8 Bộ luật Lao động 2019).',
    true
  ),
  (
    'chỉ tuyển nữ',
    'chi tuyen nu',
    'discrimination',
    'severe',
    true,
    'Nội dung có dấu hiệu phân biệt giới tính trong tuyển dụng (Điều 8 Bộ luật Lao động 2019).',
    true
  ),
  (
    'không tuyển nữ',
    'khong tuyen nu',
    'discrimination',
    'severe',
    true,
    'Nội dung có dấu hiệu phân biệt giới tính trong tuyển dụng (Điều 8 Bộ luật Lao động 2019).',
    true
  ),
  (
    'không tuyển nam',
    'khong tuyen nam',
    'discrimination',
    'severe',
    true,
    'Nội dung có dấu hiệu phân biệt giới tính trong tuyển dụng (Điều 8 Bộ luật Lao động 2019).',
    true
  ),
  (
    'không nhận ứng viên có gia đình',
    'khong nhan ung vien co gia dinh',
    'discrimination',
    'severe',
    true,
    'Nội dung có dấu hiệu phân biệt tình trạng hôn nhân hoặc gia đình (Điều 8 Bộ luật Lao động 2019).',
    true
  ),
  (
    'ưu tiên nam giới',
    'uu tien nam gioi',
    'discrimination',
    'mild',
    true,
    'Nội dung có dấu hiệu thiên vị giới tính cần quản trị viên xem xét (Điều 8 Bộ luật Lao động 2019).',
    true
  ),
  (
    'yêu cầu ngoại hình đẹp',
    'yeu cau ngoai hinh dep',
    'discrimination',
    'mild',
    true,
    'Nội dung có tiêu chí ngoại hình không liên quan trực tiếp đến vị trí IT cần quản trị viên xem xét.',
    true
  ),
  (
    'chỉ tuyển dưới 25 tuổi',
    'chi tuyen duoi 25 tuoi',
    'discrimination',
    'mild',
    true,
    'Nội dung có dấu hiệu giới hạn độ tuổi trong tuyển dụng cần quản trị viên xem xét (Điều 8 Bộ luật Lao động 2019).',
    true
  )
ON CONFLICT (normalized_term, category) DO NOTHING;

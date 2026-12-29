-- ============================================================================
-- IPNET CYBER BATTLE — CTF PLATFORM
-- Initial Normalized Database Schema, RLS Policies, Security RPCs & Storage
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- ENUMS
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('player', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.challenge_difficulty AS ENUM ('Easy', 'Medium', 'Hard', 'Insane');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.challenge_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.scoring_mode AS ENUM ('fixed', 'dynamic');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- HELPER: updated_at trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 2 AND 40 AND username ~ '^[a-zA-Z0-9_.-]+$'),
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 100),
  email text,
  avatar_url text NOT NULL DEFAULT '' CHECK (char_length(avatar_url) <= 1000),
  biography text NOT NULL DEFAULT '' CHECK (char_length(biography) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. USER ROLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL DEFAULT 'player',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);

-- Security definer helper to check role without RLS recursion
CREATE OR REPLACE FUNCTION public.has_role(p_user_id uuid, p_role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_user_id AND role = p_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role((select auth.uid()), 'admin'::public.app_role);
$$;

-- Trigger: auto-create profile + default 'player' role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_username text;
  v_username text;
  v_suffix text;
BEGIN
  v_raw_username := coalesce(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'username'), ''),
    split_part(coalesce(NEW.email, 'operator'), '@', 1)
  );
  -- Sanitize username to allowed chars
  v_username := regexp_replace(v_raw_username, '[^a-zA-Z0-9_.-]', '_', 'g');
  IF char_length(v_username) < 2 THEN
    v_username := 'op_' || substr(replace(NEW.id::text, '-', ''), 1, 6);
  END IF;
  v_username := left(v_username, 32);

  -- Ensure uniqueness if username already taken
  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = lower(v_username)) THEN
    v_suffix := substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
    v_username := left(v_username, 27) || '_' || v_suffix;
  END IF;

  INSERT INTO public.profiles (id, username, full_name, email, avatar_url)
  VALUES (
    NEW.id,
    v_username,
    left(coalesce(NEW.raw_user_meta_data ->> 'full_name', ''), 100),
    NEW.email,
    left(coalesce(NEW.raw_user_meta_data ->> 'avatar_url', ''), 1000)
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'player'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. COMPETITIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  description text NOT NULL DEFAULT '',
  flag_format text NOT NULL DEFAULT 'IPNET{...}',
  target_challenges integer NOT NULL DEFAULT 23 CHECK (target_challenges >= 0),
  target_categories integer NOT NULL DEFAULT 4 CHECK (target_categories >= 0),
  is_active boolean NOT NULL DEFAULT false,
  is_visible boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_competitions_updated_at
  BEFORE UPDATE ON public.competitions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. CATEGORIES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 2 AND 60),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'shield',
  color text NOT NULL DEFAULT '#3de5cf',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. CHALLENGE AUTHORS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.challenge_authors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 2 AND 80),
  handle text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  avatar_url text NOT NULL DEFAULT '',
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. CHALLENGES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  author_id uuid REFERENCES public.challenge_authors(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 140),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 280),
  description_md text NOT NULL DEFAULT '',
  difficulty public.challenge_difficulty NOT NULL DEFAULT 'Easy',
  points integer NOT NULL DEFAULT 100 CHECK (points > 0 AND points <= 10000),
  min_points integer NOT NULL DEFAULT 50 CHECK (min_points >= 0),
  decay integer NOT NULL DEFAULT 10 CHECK (decay >= 0),
  scoring_mode public.scoring_mode NOT NULL DEFAULT 'fixed',
  status public.challenge_status NOT NULL DEFAULT 'draft',
  is_featured boolean NOT NULL DEFAULT false,
  flag_format_override text,
  connection_info text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_challenges_competition ON public.challenges(competition_id);
CREATE INDEX IF NOT EXISTS idx_challenges_category ON public.challenges(category_id);
CREATE INDEX IF NOT EXISTS idx_challenges_status ON public.challenges(status);

CREATE TRIGGER trg_challenges_updated_at
  BEFORE UPDATE ON public.challenges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. CHALLENGE FLAGS (Strictly isolated — NEVER readable by players/anon!)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.challenge_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL UNIQUE REFERENCES public.challenges(id) ON DELETE CASCADE,
  flag_hash text NOT NULL,
  flag_salt text NOT NULL,
  case_sensitive boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_challenge_flags_updated_at
  BEFORE UPDATE ON public.challenge_flags
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. CHALLENGE FILES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.challenge_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0 AND size_bytes <= 52428800), -- max 50MB
  sha256 text NOT NULL DEFAULT '',
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_challenge_files_challenge ON public.challenge_files(challenge_id);

-- ----------------------------------------------------------------------------
-- 9. CHALLENGE HINTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.challenge_hints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Hint' CHECK (char_length(title) <= 80),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
  point_cost integer NOT NULL DEFAULT 0 CHECK (point_cost >= 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_challenge_hints_challenge ON public.challenge_hints(challenge_id);

-- ----------------------------------------------------------------------------
-- 10. SUBMISSIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  submitted_flag text NOT NULL CHECK (char_length(submitted_flag) <= 256),
  is_correct boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_submissions_user_time ON public.submissions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_challenge_user_time ON public.submissions(challenge_id, user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. SOLVES (UNIQUE prevents duplicate point awards & race conditions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.solves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  points_awarded integer NOT NULL CHECK (points_awarded >= 0),
  solved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, challenge_id)
);

CREATE INDEX IF NOT EXISTS idx_solves_user ON public.solves(user_id);
CREATE INDEX IF NOT EXISTS idx_solves_challenge ON public.solves(challenge_id);
CREATE INDEX IF NOT EXISTS idx_solves_competition ON public.solves(competition_id);

-- ----------------------------------------------------------------------------
-- 12. SCORE HISTORY (Audit ledger, extensible for dynamic scoring)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.score_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id uuid REFERENCES public.challenges(id) ON DELETE SET NULL,
  competition_id uuid REFERENCES public.competitions(id) ON DELETE SET NULL,
  delta_points integer NOT NULL,
  reason text NOT NULL DEFAULT 'challenge_solve',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_score_history_user ON public.score_history(user_id, created_at DESC);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenge_authors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenge_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenge_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenge_hints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_history ENABLE ROW LEVEL SECURITY;

-- PROFILES: users can read/update own profile; admins can read all
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated USING ((select auth.uid()) = id OR public.is_admin());

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

CREATE POLICY "profiles_admin_all" ON public.profiles
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- USER_ROLES: users can read own role; only admins can manage roles
CREATE POLICY "user_roles_select_own_or_admin" ON public.user_roles
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id OR public.is_admin());

CREATE POLICY "user_roles_admin_all" ON public.user_roles
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- COMPETITIONS: visible competitions readable by everyone; admins manage all
CREATE POLICY "competitions_select_visible" ON public.competitions
  FOR SELECT USING (is_visible = true OR public.is_admin());

CREATE POLICY "competitions_admin_all" ON public.competitions
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- CATEGORIES: readable by all; admins manage
CREATE POLICY "categories_select_all" ON public.categories
  FOR SELECT USING (true);

CREATE POLICY "categories_admin_all" ON public.categories
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- CHALLENGE_AUTHORS: readable by all; admins manage
CREATE POLICY "authors_select_all" ON public.challenge_authors
  FOR SELECT USING (true);

CREATE POLICY "authors_admin_all" ON public.challenge_authors
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- CHALLENGES: published challenges readable by everyone; admins see & manage all
CREATE POLICY "challenges_select_published" ON public.challenges
  FOR SELECT USING (
    public.is_admin()
    OR (
      status = 'published'
      AND EXISTS (
        SELECT 1 FROM public.competitions c
        WHERE c.id = competition_id AND c.is_visible = true
      )
    )
  );

CREATE POLICY "challenges_admin_all" ON public.challenges
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- CHALLENGE_FLAGS: ZERO direct read/write policies for clients!
-- Only SECURITY DEFINER RPCs and service_role can access challenge_flags.

-- CHALLENGE_FILES: readable for published challenges or admins
CREATE POLICY "challenge_files_select_published" ON public.challenge_files
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.challenges ch
      WHERE ch.id = challenge_id AND ch.status = 'published'
    )
  );

CREATE POLICY "challenge_files_admin_all" ON public.challenge_files
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- CHALLENGE_HINTS: readable for published challenges or admins
CREATE POLICY "challenge_hints_select_published" ON public.challenge_hints
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.challenges ch
      WHERE ch.id = challenge_id AND ch.status = 'published'
    )
  );

CREATE POLICY "challenge_hints_admin_all" ON public.challenge_hints
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- SUBMISSIONS: users can view own submissions; admins view all; NO direct client INSERT/UPDATE/DELETE
CREATE POLICY "submissions_select_own_or_admin" ON public.submissions
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id OR public.is_admin());

-- SOLVES: readable for leaderboard/stats (public non-sensitive link); NO direct client INSERT/UPDATE/DELETE
CREATE POLICY "solves_select_all" ON public.solves
  FOR SELECT USING (true);

-- SCORE_HISTORY: users view own score history; admins view all; NO direct client mutation
CREATE POLICY "score_history_select_own_or_admin" ON public.score_history
  FOR SELECT TO authenticated USING ((select auth.uid()) = user_id OR public.is_admin());

-- ============================================================================
-- SECURE BACKEND FUNCTIONS (RPCs)
-- ============================================================================

-- Helper: hash flag with salt
CREATE OR REPLACE FUNCTION public.hash_flag(p_flag text, p_salt text, p_case_sensitive boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, extensions
AS $$
  SELECT encode(
    extensions.digest(
      p_salt || ':' || CASE WHEN p_case_sensitive THEN trim(p_flag) ELSE lower(trim(p_flag)) END,
      'sha256'
    ),
    'hex'
  );
$$;

-- Admin-only: set or rotate a challenge's expected flag (never returns the flag!)
CREATE OR REPLACE FUNCTION public.admin_set_challenge_flag(
  p_challenge_id uuid,
  p_flag text,
  p_case_sensitive boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_salt text;
  v_hash text;
  v_clean text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;

  v_clean := trim(coalesce(p_flag, ''));
  IF char_length(v_clean) < 3 OR char_length(v_clean) > 256 THEN
    RAISE EXCEPTION 'Flag must be between 3 and 256 characters.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.challenges WHERE id = p_challenge_id) THEN
    RAISE EXCEPTION 'Challenge not found.';
  END IF;

  v_salt := encode(extensions.gen_random_bytes(16), 'hex');
  v_hash := public.hash_flag(v_clean, v_salt, p_case_sensitive);

  INSERT INTO public.challenge_flags (challenge_id, flag_hash, flag_salt, case_sensitive, updated_by)
  VALUES (p_challenge_id, v_hash, v_salt, p_case_sensitive, auth.uid())
  ON CONFLICT (challenge_id) DO UPDATE
  SET flag_hash = EXCLUDED.flag_hash,
      flag_salt = EXCLUDED.flag_salt,
      case_sensitive = EXCLUDED.case_sensitive,
      updated_by = auth.uid(),
      updated_at = now();

  RETURN jsonb_build_object('ok', true, 'challenge_id', p_challenge_id, 'configured', true);
END;
$$;

-- Admin-only: check which challenges have a flag configured (boolean only, never leaks flag)
CREATE OR REPLACE FUNCTION public.admin_get_flag_status()
RETURNS TABLE(challenge_id uuid, has_flag boolean, case_sensitive boolean, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;
  RETURN QUERY
  SELECT cf.challenge_id, true, cf.case_sensitive, cf.updated_at
  FROM public.challenge_flags cf;
END;
$$;

-- Atomic, race-condition-safe, rate-limited server-side flag submission
CREATE OR REPLACE FUNCTION public.submit_flag(
  p_challenge_id uuid,
  p_flag text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id uuid;
  v_challenge public.challenges%ROWTYPE;
  v_flag_row public.challenge_flags%ROWTYPE;
  v_submitted text;
  v_submitted_hash text;
  v_recent_challenge_attempts integer;
  v_recent_global_attempts integer;
  v_points_awarded integer;
  v_inserted_solve_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'unauthorized',
      'points', 0,
      'message', 'You must be logged in to submit a flag.'
    );
  END IF;

  v_submitted := trim(coalesce(p_flag, ''));
  IF char_length(v_submitted) = 0 OR char_length(v_submitted) > 256 THEN
    RETURN jsonb_build_object(
      'status', 'invalid',
      'points', 0,
      'message', 'Please enter a valid flag (max 256 characters).'
    );
  END IF;

  -- Serialize concurrent submissions per (user, challenge) to prevent race conditions
  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text || ':' || p_challenge_id::text));

  -- Check challenge exists & is published in an active visible competition
  SELECT ch.* INTO v_challenge
  FROM public.challenges ch
  JOIN public.competitions co ON co.id = ch.competition_id
  WHERE ch.id = p_challenge_id
    AND (ch.status = 'published' OR public.is_admin())
    AND (co.is_visible = true OR public.is_admin());

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'not_found',
      'points', 0,
      'message', 'Challenge not found or not currently published.'
    );
  END IF;

  -- Check already solved BEFORE rate limit penalty
  IF EXISTS (
    SELECT 1 FROM public.solves
    WHERE user_id = v_user_id AND challenge_id = p_challenge_id
  ) THEN
    RETURN jsonb_build_object(
      'status', 'already_solved',
      'points', 0,
      'message', 'You have already solved this challenge.'
    );
  END IF;

  -- Rate limiting: 10 attempts/min per challenge, 30 attempts/min total
  SELECT count(*) INTO v_recent_challenge_attempts
  FROM public.submissions
  WHERE user_id = v_user_id
    AND challenge_id = p_challenge_id
    AND created_at > now() - interval '1 minute';

  IF v_recent_challenge_attempts >= 10 THEN
    RETURN jsonb_build_object(
      'status', 'rate_limited',
      'points', 0,
      'message', 'Too many attempts on this challenge. Please wait 60 seconds.'
    );
  END IF;

  SELECT count(*) INTO v_recent_global_attempts
  FROM public.submissions
  WHERE user_id = v_user_id
    AND created_at > now() - interval '1 minute';

  IF v_recent_global_attempts >= 30 THEN
    RETURN jsonb_build_object(
      'status', 'rate_limited',
      'points', 0,
      'message', 'Global submission rate limit reached. Please wait a moment.'
    );
  END IF;

  -- Fetch hashed expected flag securely
  SELECT * INTO v_flag_row
  FROM public.challenge_flags
  WHERE challenge_id = p_challenge_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'error',
      'points', 0,
      'message', 'This challenge does not have a flag configured yet. Contact an administrator.'
    );
  END IF;

  v_submitted_hash := public.hash_flag(v_submitted, v_flag_row.flag_salt, v_flag_row.case_sensitive);

  IF v_submitted_hash = v_flag_row.flag_hash THEN
    -- Record correct submission
    INSERT INTO public.submissions (user_id, challenge_id, submitted_flag, is_correct)
    VALUES (v_user_id, p_challenge_id, left(v_submitted, 256), true);

    -- Fixed scoring for v1 (extensible for dynamic scoring via scoring_mode)
    v_points_awarded := v_challenge.points;

    INSERT INTO public.solves (user_id, challenge_id, competition_id, points_awarded)
    VALUES (v_user_id, p_challenge_id, v_challenge.competition_id, v_points_awarded)
    ON CONFLICT (user_id, challenge_id) DO NOTHING
    RETURNING id INTO v_inserted_solve_id;

    IF v_inserted_solve_id IS NULL THEN
      RETURN jsonb_build_object(
        'status', 'already_solved',
        'points', 0,
        'message', 'You have already solved this challenge.'
      );
    END IF;

    INSERT INTO public.score_history (user_id, challenge_id, competition_id, delta_points, reason)
    VALUES (v_user_id, p_challenge_id, v_challenge.competition_id, v_points_awarded, 'challenge_solve');

    RETURN jsonb_build_object(
      'status', 'correct',
      'points', v_points_awarded,
      'message', format('Flag accepted! +%s points awarded.', v_points_awarded)
    );
  ELSE
    -- Record incorrect submission
    INSERT INTO public.submissions (user_id, challenge_id, submitted_flag, is_correct)
    VALUES (v_user_id, p_challenge_id, left(v_submitted, 256), false);

    RETURN jsonb_build_object(
      'status', 'incorrect',
      'points', 0,
      'message', 'Incorrect flag. Keep investigating and try again!'
    );
  END IF;
END;
$$;

-- Public Leaderboard RPC (exposes only public fields: NO emails!)
CREATE OR REPLACE FUNCTION public.get_leaderboard(p_competition_id uuid DEFAULT NULL)
RETURNS TABLE(
  rank bigint,
  user_id uuid,
  username text,
  avatar_url text,
  total_points bigint,
  solves_count bigint,
  last_solve_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH player_scores AS (
    SELECT
      p.id AS user_id,
      p.username,
      p.avatar_url,
      coalesce(sum(s.points_awarded), 0)::bigint AS total_points,
      count(s.id)::bigint AS solves_count,
      max(s.solved_at) AS last_solve_at
    FROM public.profiles p
    LEFT JOIN public.solves s
      ON s.user_id = p.id
      AND (p_competition_id IS NULL OR s.competition_id = p_competition_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p.id AND ur.role = 'admin'
    )
    GROUP BY p.id, p.username, p.avatar_url
    HAVING count(s.id) > 0
  )
  SELECT
    row_number() OVER (
      ORDER BY total_points DESC, last_solve_at ASC NULLS LAST, username ASC
    ) AS rank,
    user_id,
    username,
    avatar_url,
    total_points,
    solves_count,
    last_solve_at
  FROM player_scores
  ORDER BY rank ASC;
$$;

-- Public platform statistics RPC
CREATE OR REPLACE FUNCTION public.get_public_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH active_comp AS (
    SELECT id, name, flag_format, target_challenges, target_categories
    FROM public.competitions
    WHERE is_active = true AND is_visible = true
    ORDER BY created_at DESC
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'competition_name', coalesce((SELECT name FROM active_comp), 'IPNET Cyber Battle 1'),
    'flag_format', coalesce((SELECT flag_format FROM active_comp), 'IPNET{...}'),
    'target_challenges', coalesce((SELECT target_challenges FROM active_comp), 23),
    'target_categories', coalesce((SELECT target_categories FROM active_comp), 4),
    'published_challenges', (SELECT count(*) FROM public.challenges WHERE status = 'published'),
    'categories_count', (SELECT count(*) FROM public.categories),
    'registered_players', (
      SELECT count(*) FROM public.profiles p
      WHERE NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = p.id AND ur.role = 'admin'
      )
    ),
    'total_solves', (SELECT count(*) FROM public.solves)
  );
$$;

-- Public solve counts per challenge
CREATE OR REPLACE FUNCTION public.get_challenge_solve_counts()
RETURNS TABLE(challenge_id uuid, solves_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.challenge_id, count(*)::bigint AS solves_count
  FROM public.solves s
  JOIN public.challenges c ON c.id = s.challenge_id
  WHERE c.status = 'published' OR public.is_admin()
  GROUP BY s.challenge_id;
$$;

-- Admin-only dashboard stats RPC
CREATE OR REPLACE FUNCTION public.admin_get_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;

  RETURN jsonb_build_object(
    'total_players', (SELECT count(*) FROM public.profiles),
    'total_challenges', (SELECT count(*) FROM public.challenges),
    'published_challenges', (SELECT count(*) FROM public.challenges WHERE status = 'published'),
    'draft_challenges', (SELECT count(*) FROM public.challenges WHERE status = 'draft'),
    'archived_challenges', (SELECT count(*) FROM public.challenges WHERE status = 'archived'),
    'total_solves', (SELECT count(*) FROM public.solves),
    'total_submissions', (SELECT count(*) FROM public.submissions),
    'correct_submissions', (SELECT count(*) FROM public.submissions WHERE is_correct = true),
    'most_solved', coalesce((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT c.id, c.title, c.points, c.difficulty, count(s.id) AS solves_count
        FROM public.challenges c
        LEFT JOIN public.solves s ON s.challenge_id = c.id
        GROUP BY c.id, c.title, c.points, c.difficulty
        ORDER BY solves_count DESC, c.title ASC
        LIMIT 5
      ) t
    ), '[]'::jsonb),
    'most_difficult', coalesce((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT c.id, c.title, c.points, c.difficulty,
               count(DISTINCT s.id) AS solves_count,
               (SELECT count(*) FROM public.submissions sub WHERE sub.challenge_id = c.id) AS attempts_count
        FROM public.challenges c
        LEFT JOIN public.solves s ON s.challenge_id = c.id
        WHERE c.status = 'published'
        GROUP BY c.id, c.title, c.points, c.difficulty
        ORDER BY solves_count ASC, attempts_count DESC, c.points DESC
        LIMIT 5
      ) t
    ), '[]'::jsonb)
  );
END;
$$;

-- Admin-only players overview RPC
CREATE OR REPLACE FUNCTION public.admin_get_players()
RETURNS TABLE(
  id uuid,
  username text,
  full_name text,
  email text,
  avatar_url text,
  role public.app_role,
  total_points bigint,
  solves_count bigint,
  submissions_count bigint,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.username,
    p.full_name,
    p.email,
    p.avatar_url,
    coalesce((SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = p.id ORDER BY CASE WHEN ur.role = 'admin' THEN 0 ELSE 1 END LIMIT 1), 'player'::public.app_role) AS role,
    coalesce((SELECT sum(s.points_awarded)::bigint FROM public.solves s WHERE s.user_id = p.id), 0) AS total_points,
    (SELECT count(*)::bigint FROM public.solves s WHERE s.user_id = p.id) AS solves_count,
    (SELECT count(*)::bigint FROM public.submissions sub WHERE sub.user_id = p.id) AS submissions_count,
    p.created_at
  FROM public.profiles p
  ORDER BY total_points DESC, p.created_at ASC;
END;
$$;

-- Tighten EXECUTE grants: revoke PUBLIC default on sensitive RPCs
REVOKE EXECUTE ON FUNCTION public.hash_flag(text, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.submit_flag(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_challenge_flag(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_flag_status() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_dashboard_stats() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_players() FROM PUBLIC, anon;

-- Grant execution on public & authenticated RPCs
GRANT EXECUTE ON FUNCTION public.get_leaderboard(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_stats() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_challenge_solve_counts() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_flag(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_challenge_flag(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_flag_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_dashboard_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_players() TO authenticated;

-- Enable Realtime on solves for live leaderboard updates
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.solves;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- STORAGE BUCKETS & POLICIES
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES
  ('challenge-files', 'challenge-files', false, 52428800), -- private bucket, 50MB max
  ('avatars', 'avatars', true, 5242880)                      -- public avatars, 5MB max
ON CONFLICT (id) DO NOTHING;

-- Private challenge-files: ONLY admins can upload/update/delete; downloads via signed URLs
CREATE POLICY "challenge_files_bucket_admin_all" ON storage.objects
  FOR ALL USING (bucket_id = 'challenge-files' AND public.is_admin())
  WITH CHECK (bucket_id = 'challenge-files' AND public.is_admin());

-- Allow authenticated users to sign/download ONLY files linked to published challenges
CREATE POLICY "challenge_files_bucket_read_published" ON storage.objects
  FOR SELECT USING (
    bucket_id = 'challenge-files'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.challenge_files cf
        JOIN public.challenges ch ON ch.id = cf.challenge_id
        WHERE cf.storage_path = storage.objects.name AND ch.status = 'published'
      )
    )
  );

-- Avatars bucket: users manage their own folder (<user_id>/*); everyone can view
CREATE POLICY "avatars_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'avatars');

CREATE POLICY "avatars_user_write" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'avatars'
    AND (select auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "avatars_user_update" ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id = 'avatars'
    AND (select auth.uid())::text = (storage.foldername(name))[1]
  );

CREATE POLICY "avatars_user_delete" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'avatars'
    AND (select auth.uid())::text = (storage.foldername(name))[1]
  );

-- ============================================================================
-- INITIAL SEED (ONLY competition metadata — NO invented challenge contents!)
-- ============================================================================
INSERT INTO public.competitions (
  name,
  slug,
  description,
  flag_format,
  target_challenges,
  target_categories,
  is_active,
  is_visible
)
VALUES (
  'IPNET Cyber Battle 1',
  'ipnet-cyber-battle-1',
  'Hands-on cybersecurity competition hosted on IPNET CYBER BATTLE for students, beginners, and enthusiasts. 23 challenges across 4 administrator-configured categories.',
  'IPNET{...}',
  23,
  4,
  true,
  true
)
ON CONFLICT (slug) DO NOTHING;

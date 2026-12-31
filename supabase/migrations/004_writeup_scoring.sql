-- ============================================================================
-- Migration 004: 50/50 Split Scoring (50% Flag + 50% Approved Notion Write-up)
-- - Flag submission immediately awards ceil(challenge.points / 2)
-- - Player submits a public Notion link for their write-up
-- - Admin clicks "Valider" -> awards remaining floor(challenge.points / 2)
-- - Admin clicks "Décliner" -> feedback shown, player can resubmit link
-- (Idempotent: safe to run whether or not an earlier version of 004 ran.)
-- ============================================================================

-- 1. Helpers: split challenge points cleanly (flag + writeup always == total)
CREATE OR REPLACE FUNCTION public.get_flag_points(p_total integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT ceil(p_total / 2.0)::integer;
$$;

CREATE OR REPLACE FUNCTION public.get_writeup_points(p_total integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT (p_total - ceil(p_total / 2.0)::integer);
$$;

-- 2. Enum & Table: challenge_writeups
DO $$ BEGIN
  CREATE TYPE public.writeup_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.challenge_writeups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  writeup_url text NOT NULL DEFAULT '' CHECK (char_length(writeup_url) <= 1000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  status public.writeup_status NOT NULL DEFAULT 'pending',
  points_awarded integer NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  reviewer_comment text NOT NULL DEFAULT '' CHECK (char_length(reviewer_comment) <= 1000),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, challenge_id)
);

-- If an older version of challenge_writeups existed with file columns, add writeup_url safely
ALTER TABLE public.challenge_writeups
  ADD COLUMN IF NOT EXISTS writeup_url text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_writeups_challenge ON public.challenge_writeups(challenge_id);
CREATE INDEX IF NOT EXISTS idx_writeups_status ON public.challenge_writeups(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_writeups_user ON public.challenge_writeups(user_id);

DROP TRIGGER IF EXISTS trg_challenge_writeups_updated_at ON public.challenge_writeups;
CREATE TRIGGER trg_challenge_writeups_updated_at
  BEFORE UPDATE ON public.challenge_writeups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.challenge_writeups ENABLE ROW LEVEL SECURITY;

-- Players can ONLY read their own write-ups; admins can read all.
-- All mutations go through SECURITY DEFINER RPCs to prevent tampering!
DROP POLICY IF EXISTS "writeups_select_own_or_admin" ON public.challenge_writeups;
CREATE POLICY "writeups_select_own_or_admin" ON public.challenge_writeups
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR public.is_admin());

-- 3. Update submit_flag() to award 50% (ceil) for the flag immediately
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
  v_flag_points integer;
  v_writeup_points integer;
  v_inserted_solve_id uuid;
BEGIN
  v_user_id := (select auth.uid());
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

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text || ':' || p_challenge_id::text));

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

  IF EXISTS (
    SELECT 1 FROM public.solves
    WHERE user_id = v_user_id AND challenge_id = p_challenge_id
  ) THEN
    RETURN jsonb_build_object(
      'status', 'already_solved',
      'points', 0,
      'message', 'Flag already accepted! Submit your Notion write-up link below to claim the remaining points.'
    );
  END IF;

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
    INSERT INTO public.submissions (user_id, challenge_id, submitted_flag, is_correct)
    VALUES (v_user_id, p_challenge_id, left(v_submitted, 256), true);

    v_flag_points := public.get_flag_points(v_challenge.points);
    v_writeup_points := public.get_writeup_points(v_challenge.points);

    INSERT INTO public.solves (user_id, challenge_id, competition_id, points_awarded)
    VALUES (v_user_id, p_challenge_id, v_challenge.competition_id, v_flag_points)
    ON CONFLICT (user_id, challenge_id) DO NOTHING
    RETURNING id INTO v_inserted_solve_id;

    IF v_inserted_solve_id IS NULL THEN
      RETURN jsonb_build_object(
        'status', 'already_solved',
        'points', 0,
        'message', 'Flag already accepted!'
      );
    END IF;

    INSERT INTO public.score_history (user_id, challenge_id, competition_id, delta_points, reason)
    VALUES (v_user_id, p_challenge_id, v_challenge.competition_id, v_flag_points, 'challenge_solve');

    RETURN jsonb_build_object(
      'status', 'correct',
      'points', v_flag_points,
      'message', format(
        'Flag accepted! +%s/%s pts awarded. Submit your Notion write-up link to earn the remaining %s pts after admin review.',
        v_flag_points, v_challenge.points, v_writeup_points
      )
    );
  ELSE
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

-- 4. Player RPC: Submit or resubmit a Notion write-up link (only after solving the flag)
DROP FUNCTION IF EXISTS public.submit_writeup(uuid, text, text, text, bigint, text);
DROP FUNCTION IF EXISTS public.submit_writeup(uuid, text, text);

CREATE OR REPLACE FUNCTION public.submit_writeup(
  p_challenge_id uuid,
  p_writeup_url text,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_comp_id uuid;
  v_clean_url text;
  v_existing public.challenge_writeups%ROWTYPE;
BEGIN
  v_user_id := (select auth.uid());
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  -- Ensure player actually solved the flag for this challenge
  SELECT s.competition_id INTO v_comp_id
  FROM public.solves s
  WHERE s.user_id = v_user_id AND s.challenge_id = p_challenge_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You must submit the correct flag before submitting your write-up link.';
  END IF;

  v_clean_url := trim(coalesce(p_writeup_url, ''));
  IF char_length(v_clean_url) = 0 OR char_length(v_clean_url) > 1000 THEN
    RAISE EXCEPTION 'Please provide a valid Notion link (max 1000 characters).';
  END IF;

  -- Auto-prepend https:// if user omitted the protocol (reject other schemes like javascript:)
  IF v_clean_url !~* '^[a-z][a-z0-9+.-]*://' THEN
    IF v_clean_url ~* '^[a-z][a-z0-9+.-]*:' THEN
      RAISE EXCEPTION 'Please provide a valid http(s) Notion link.';
    END IF;
    v_clean_url := 'https://' || v_clean_url;
  END IF;

  -- Accept any Notion domain/subdomain (notion.so, *.notion.site, notion.com, notion.app, notion.new, etc.)
  IF v_clean_url !~* '^https?://([a-z0-9-]+\.)*notion\.(so|site|com|app|new|page|io|me|dev|org|net)([/?#].*)?$' THEN
    RAISE EXCEPTION 'Please provide a valid Notion link (notion.so, *.notion.site, notion.com, etc.).';
  END IF;

  SELECT * INTO v_existing
  FROM public.challenge_writeups
  WHERE user_id = v_user_id AND challenge_id = p_challenge_id
  FOR UPDATE;

  IF FOUND AND v_existing.status = 'approved' THEN
    RAISE EXCEPTION 'This write-up has already been approved.';
  END IF;

  INSERT INTO public.challenge_writeups (
    user_id, challenge_id, competition_id,
    writeup_url, notes,
    status, points_awarded, reviewer_comment, reviewed_by, reviewed_at, submitted_at
  )
  VALUES (
    v_user_id, p_challenge_id, v_comp_id,
    v_clean_url,
    left(coalesce(trim(p_notes), ''), 4000),
    'pending', 0, '', NULL, NULL, now()
  )
  ON CONFLICT (user_id, challenge_id) DO UPDATE
  SET writeup_url = EXCLUDED.writeup_url,
      notes = EXCLUDED.notes,
      status = 'pending',
      reviewer_comment = '',
      reviewed_by = NULL,
      reviewed_at = NULL,
      submitted_at = now(),
      updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'status', 'pending',
    'message', 'Notion write-up submitted! An administrator will review it shortly.'
  );
END;
$$;

-- 5. Admin RPC: Approve ("Valider") or Decline ("Décliner") a write-up
CREATE OR REPLACE FUNCTION public.admin_review_writeup(
  p_writeup_id uuid,
  p_decision text,
  p_comment text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wu public.challenge_writeups%ROWTYPE;
  v_challenge_points integer;
  v_remaining_points integer;
  v_clean_comment text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be either "approved" or "rejected".';
  END IF;

  v_clean_comment := left(coalesce(trim(p_comment), ''), 1000);

  SELECT * INTO v_wu
  FROM public.challenge_writeups
  WHERE id = p_writeup_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Write-up not found.';
  END IF;

  IF p_decision = 'approved' THEN
    IF v_wu.status = 'approved' THEN
      RETURN jsonb_build_object(
        'ok', true,
        'status', 'approved',
        'points_awarded', v_wu.points_awarded,
        'message', 'Write-up was already approved.'
      );
    END IF;

    SELECT points INTO v_challenge_points
    FROM public.challenges
    WHERE id = v_wu.challenge_id;

    SELECT greatest(
      0,
      v_challenge_points - coalesce(
        (SELECT s.points_awarded FROM public.solves s WHERE s.user_id = v_wu.user_id AND s.challenge_id = v_wu.challenge_id),
        public.get_flag_points(v_challenge_points)
      )
    ) INTO v_remaining_points;

    UPDATE public.challenge_writeups
    SET status = 'approved',
        points_awarded = v_remaining_points,
        reviewer_comment = v_clean_comment,
        reviewed_by = (select auth.uid()),
        reviewed_at = now()
    WHERE id = p_writeup_id;

    IF v_remaining_points > 0 THEN
      INSERT INTO public.score_history (user_id, challenge_id, competition_id, delta_points, reason)
      VALUES (v_wu.user_id, v_wu.challenge_id, v_wu.competition_id, v_remaining_points, 'writeup_approved');
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'status', 'approved',
      'points_awarded', v_remaining_points,
      'message', format('Write-up validated! +%s pts awarded to player.', v_remaining_points)
    );
  ELSE
    IF v_wu.status = 'approved' THEN
      RAISE EXCEPTION 'Cannot decline an already approved write-up.';
    END IF;

    UPDATE public.challenge_writeups
    SET status = 'rejected',
        points_awarded = 0,
        reviewer_comment = v_clean_comment,
        reviewed_by = (select auth.uid()),
        reviewed_at = now()
    WHERE id = p_writeup_id;

    RETURN jsonb_build_object(
      'ok', true,
      'status', 'rejected',
      'points_awarded', 0,
      'message', 'Write-up declined. The player can resubmit an updated Notion link.'
    );
  END IF;
END;
$$;

-- 6. Admin RPC: List all write-ups with player & challenge details
DROP FUNCTION IF EXISTS public.admin_get_writeups();
CREATE OR REPLACE FUNCTION public.admin_get_writeups()
RETURNS TABLE(
  id uuid,
  user_id uuid,
  username text,
  email text,
  challenge_id uuid,
  challenge_title text,
  challenge_points integer,
  flag_points_awarded integer,
  writeup_points_possible integer,
  writeup_url text,
  notes text,
  status public.writeup_status,
  points_awarded integer,
  reviewer_comment text,
  submitted_at timestamptz,
  reviewed_at timestamptz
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
    w.id,
    w.user_id,
    p.username,
    p.email,
    w.challenge_id,
    ch.title AS challenge_title,
    ch.points AS challenge_points,
    coalesce(s.points_awarded, 0)::integer AS flag_points_awarded,
    greatest(0, ch.points - coalesce(s.points_awarded, public.get_flag_points(ch.points)))::integer AS writeup_points_possible,
    w.writeup_url,
    w.notes,
    w.status,
    w.points_awarded,
    w.reviewer_comment,
    w.submitted_at,
    w.reviewed_at
  FROM public.challenge_writeups w
  JOIN public.profiles p ON p.id = w.user_id
  JOIN public.challenges ch ON ch.id = w.challenge_id
  LEFT JOIN public.solves s ON s.user_id = w.user_id AND s.challenge_id = w.challenge_id
  ORDER BY
    CASE WHEN w.status = 'pending' THEN 0 WHEN w.status = 'rejected' THEN 1 ELSE 2 END,
    w.submitted_at DESC;
END;
$$;

-- 7. Update get_leaderboard() to sum BOTH flag points AND approved write-up points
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
      (
        coalesce((
          SELECT sum(s.points_awarded)
          FROM public.solves s
          WHERE s.user_id = p.id
            AND (p_competition_id IS NULL OR s.competition_id = p_competition_id)
        ), 0)
        +
        coalesce((
          SELECT sum(w.points_awarded)
          FROM public.challenge_writeups w
          WHERE w.user_id = p.id
            AND w.status = 'approved'
            AND (p_competition_id IS NULL OR w.competition_id = p_competition_id)
        ), 0)
      )::bigint AS total_points,
      (
        SELECT count(*)
        FROM public.solves s
        WHERE s.user_id = p.id
          AND (p_competition_id IS NULL OR s.competition_id = p_competition_id)
      )::bigint AS solves_count,
      greatest(
        (SELECT max(s.solved_at) FROM public.solves s WHERE s.user_id = p.id AND (p_competition_id IS NULL OR s.competition_id = p_competition_id)),
        (SELECT max(w.reviewed_at) FROM public.challenge_writeups w WHERE w.user_id = p.id AND w.status = 'approved' AND (p_competition_id IS NULL OR w.competition_id = p_competition_id))
      ) AS last_solve_at
    FROM public.profiles p
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p.id AND ur.role = 'admin'
    )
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
  WHERE solves_count > 0 OR total_points > 0
  ORDER BY rank ASC;
$$;

-- 8. Update get_score_timeline() to include BOTH flag solves AND approved write-ups
CREATE OR REPLACE FUNCTION public.get_score_timeline(
  p_competition_id uuid DEFAULT NULL,
  p_top_n integer DEFAULT 10
)
RETURNS TABLE(
  user_id uuid,
  username text,
  solved_at timestamptz,
  cumulative_points bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH top_players AS (
    SELECT lb.user_id, lb.username
    FROM public.get_leaderboard(p_competition_id) lb
    LIMIT greatest(1, least(coalesce(p_top_n, 10), 25))
  ),
  events AS (
    SELECT
      s.user_id,
      s.solved_at AS event_at,
      s.id AS event_id,
      s.points_awarded AS pts
    FROM public.solves s
    WHERE p_competition_id IS NULL OR s.competition_id = p_competition_id
    UNION ALL
    SELECT
      w.user_id,
      coalesce(w.reviewed_at, w.updated_at) AS event_at,
      w.id AS event_id,
      w.points_awarded AS pts
    FROM public.challenge_writeups w
    WHERE w.status = 'approved'
      AND w.points_awarded > 0
      AND (p_competition_id IS NULL OR w.competition_id = p_competition_id)
  )
  SELECT
    e.user_id,
    tp.username,
    e.event_at AS solved_at,
    sum(e.pts) OVER (
      PARTITION BY e.user_id
      ORDER BY e.event_at ASC, e.event_id ASC
    )::bigint AS cumulative_points
  FROM events e
  JOIN top_players tp ON tp.user_id = e.user_id
  ORDER BY e.event_at ASC, e.event_id ASC;
$$;

-- 9. Update admin_get_players() to include approved write-up points
DROP FUNCTION IF EXISTS public.admin_get_players();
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
    (
      coalesce((SELECT sum(s.points_awarded)::bigint FROM public.solves s WHERE s.user_id = p.id), 0)
      +
      coalesce((SELECT sum(w.points_awarded)::bigint FROM public.challenge_writeups w WHERE w.user_id = p.id AND w.status = 'approved'), 0)
    ) AS total_points,
    (SELECT count(*)::bigint FROM public.solves s WHERE s.user_id = p.id) AS solves_count,
    (SELECT count(*)::bigint FROM public.submissions sub WHERE sub.user_id = p.id) AS submissions_count,
    p.created_at
  FROM public.profiles p
  ORDER BY total_points DESC, p.created_at ASC;
END;
$$;

-- 10. Tight EXECUTE grants
REVOKE EXECUTE ON FUNCTION public.submit_writeup(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_review_writeup(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_writeups() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_flag_points(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_writeup_points(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_writeup(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_writeup(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_writeups() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_score_timeline(uuid, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_players() TO authenticated;

-- Enable Realtime on challenge_writeups for live leaderboard & admin updates
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.challenge_writeups;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- Migration 009: Opt-in Leaderboard & Players Visibility for Administrators
-- - Admins are hidden by default (show_on_leaderboard = false)
-- - Each admin chooses whether to appear on the leaderboard, score graph,
--   Players list, public player profiles, and registered player count.
-- - Players NEVER see who is an admin (user_roles RLS stays strictly own-or-admin).
-- ============================================================================

-- 1. Opt-in flag on profiles (default false so admins stay hidden unless they opt in)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS show_on_leaderboard boolean NOT NULL DEFAULT false;

-- 2. Admin self-service RPC to toggle own public visibility
CREATE OR REPLACE FUNCTION public.admin_set_own_leaderboard_visibility(p_show boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;

  UPDATE public.profiles
  SET show_on_leaderboard = coalesce(p_show, false),
      updated_at = now()
  WHERE id = (select auth.uid());

  RETURN jsonb_build_object(
    'ok', true,
    'show_on_leaderboard', coalesce(p_show, false)
  );
END;
$$;

-- 3. Leaderboard (regular players + admins who opted in; NEVER exposes roles)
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
      greatest(
        0,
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
        -
        coalesce((
          SELECT sum(hu.point_cost)
          FROM public.hint_unlocks hu
          WHERE hu.user_id = p.id
            AND (p_competition_id IS NULL OR hu.competition_id = p_competition_id)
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
    WHERE (
      NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = p.id AND ur.role = 'admin'
      )
      OR p.show_on_leaderboard = true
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

-- 4. Public Players directory (username only; regular players + opted-in admins)
CREATE OR REPLACE FUNCTION public.get_public_players()
RETURNS TABLE(username text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  RETURN QUERY
  SELECT p.username
  FROM public.profiles p
  WHERE (
    NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p.id AND ur.role = 'admin'
    )
    OR p.show_on_leaderboard = true
  )
  ORDER BY lower(p.username) ASC;
END;
$$;

-- 5. Public Player profile (username, total_points, solves_count, rank only — NO role or private info)
CREATE OR REPLACE FUNCTION public.get_public_player_profile(p_username text)
RETURNS TABLE(
  username text,
  total_points bigint,
  solves_count bigint,
  rank bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF char_length(trim(coalesce(p_username, ''))) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.username,
    coalesce(lb.total_points, 0)::bigint AS total_points,
    coalesce(lb.solves_count, 0)::bigint AS solves_count,
    lb.rank
  FROM public.profiles p
  LEFT JOIN public.get_leaderboard(NULL) lb
    ON lb.user_id = p.id
  WHERE lower(p.username) = lower(trim(p_username))
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = p.id AND ur.role = 'admin'
      )
      OR p.show_on_leaderboard = true
    )
  LIMIT 1;
END;
$$;

-- 6. Public stats (counts regular players + opted-in admins)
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
    'competition_name', coalesce((SELECT name FROM active_comp), 'UCAO Cyber Battle'),
    'flag_format', coalesce((SELECT flag_format FROM active_comp), 'UCAO{...}'),
    'target_challenges', coalesce((SELECT target_challenges FROM active_comp), 23),
    'target_categories', coalesce((SELECT target_categories FROM active_comp), 4),
    'published_challenges', (SELECT count(*) FROM public.challenges WHERE status = 'published'),
    'categories_count', (SELECT count(*) FROM public.categories),
    'registered_players', (
      SELECT count(*) FROM public.profiles p
      WHERE (
        NOT EXISTS (
          SELECT 1 FROM public.user_roles ur
          WHERE ur.user_id = p.id AND ur.role = 'admin'
        )
        OR p.show_on_leaderboard = true
      )
    ),
    'total_solves', (SELECT count(*) FROM public.solves)
  );
$$;

REVOKE EXECUTE ON FUNCTION public.admin_set_own_leaderboard_visibility(boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_public_players() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_public_player_profile(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_set_own_leaderboard_visibility(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_stats() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_players() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_player_profile(text) TO authenticated;

-- ============================================================================
-- Migration 005: Public Players directory & minimal public player profile
-- - Authenticated players only (revoked from PUBLIC / anon)
-- - Directory returns ONLY usernames (no emails, names, bios, IDs, or dates)
-- - Profile returns ONLY username, total_points, solves_count, and rank
-- - Excludes administrators
-- ============================================================================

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
  WHERE NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = p.id AND ur.role = 'admin'
  )
  ORDER BY lower(p.username) ASC;
END;
$$;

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
    AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p.id AND ur.role = 'admin'
    )
  LIMIT 1;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_public_players() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_public_player_profile(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_public_players() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_player_profile(text) TO authenticated;

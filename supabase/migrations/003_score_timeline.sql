-- ============================================================================
-- Optional RPC: Server-side score progression timeline for top N players
-- Exposes only public non-sensitive fields (excludes admins & emails).
-- ============================================================================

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
  )
  SELECT
    s.user_id,
    tp.username,
    s.solved_at,
    sum(s.points_awarded) OVER (
      PARTITION BY s.user_id
      ORDER BY s.solved_at ASC, s.id ASC
    )::bigint AS cumulative_points
  FROM public.solves s
  JOIN top_players tp ON tp.user_id = s.user_id
  WHERE p_competition_id IS NULL OR s.competition_id = p_competition_id
  ORDER BY s.solved_at ASC, s.id ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_score_timeline(uuid, integer) TO anon, authenticated;

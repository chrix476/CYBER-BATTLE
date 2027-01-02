-- ============================================================================
-- Migration 008: Real Paid Hint Unlocks (Server-Side Point Deduction)
-- - Protects paid hint content until unlocked by the player (or viewed by admin)
-- - Deducts hint point_cost from leaderboard, timeline, and player scores
-- - Atomic & idempotent (cannot be charged twice for the same hint)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.hint_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  hint_id uuid NOT NULL REFERENCES public.challenge_hints(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL REFERENCES public.challenges(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL REFERENCES public.competitions(id) ON DELETE CASCADE,
  point_cost integer NOT NULL CHECK (point_cost >= 0),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, hint_id)
);

CREATE INDEX IF NOT EXISTS idx_hint_unlocks_user ON public.hint_unlocks(user_id);
CREATE INDEX IF NOT EXISTS idx_hint_unlocks_challenge ON public.hint_unlocks(challenge_id);
CREATE INDEX IF NOT EXISTS idx_hint_unlocks_hint ON public.hint_unlocks(hint_id);
CREATE INDEX IF NOT EXISTS idx_hint_unlocks_competition ON public.hint_unlocks(competition_id);

ALTER TABLE public.hint_unlocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hint_unlocks_select_own_or_admin" ON public.hint_unlocks;
CREATE POLICY "hint_unlocks_select_own_or_admin" ON public.hint_unlocks
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR public.is_admin());

-- Tighten direct SELECT policy on challenge_hints so paid hint content is never leaked before unlock
DROP POLICY IF EXISTS "challenge_hints_select_published" ON public.challenge_hints;
CREATE POLICY "challenge_hints_select_published" ON public.challenge_hints
  FOR SELECT USING (
    public.is_admin()
    OR (
      EXISTS (
        SELECT 1 FROM public.challenges ch
        WHERE ch.id = challenge_id AND ch.status = 'published'
      )
      AND (
        point_cost = 0
        OR EXISTS (
          SELECT 1 FROM public.hint_unlocks hu
          WHERE hu.hint_id = challenge_hints.id
            AND hu.user_id = (select auth.uid())
        )
      )
    )
  );

-- Safe RPC: List all hints for a challenge (content masked if paid & not unlocked)
CREATE OR REPLACE FUNCTION public.get_challenge_hints(p_challenge_id uuid)
RETURNS TABLE(
  id uuid,
  challenge_id uuid,
  title text,
  content text,
  point_cost integer,
  sort_order integer,
  is_unlocked boolean,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    h.id,
    h.challenge_id,
    h.title,
    CASE
      WHEN public.is_admin()
        OR h.point_cost = 0
        OR EXISTS (
          SELECT 1 FROM public.hint_unlocks hu
          WHERE hu.hint_id = h.id AND hu.user_id = (select auth.uid())
        )
      THEN h.content
      ELSE NULL
    END AS content,
    h.point_cost,
    h.sort_order,
    (
      public.is_admin()
      OR h.point_cost = 0
      OR EXISTS (
        SELECT 1 FROM public.hint_unlocks hu
        WHERE hu.hint_id = h.id AND hu.user_id = (select auth.uid())
      )
    ) AS is_unlocked,
    h.created_at
  FROM public.challenge_hints h
  JOIN public.challenges ch ON ch.id = h.challenge_id
  WHERE h.challenge_id = p_challenge_id
    AND (public.is_admin() OR ch.status = 'published')
  ORDER BY h.sort_order ASC, h.created_at ASC;
$$;

-- Atomic RPC: Unlock a paid hint and deduct its point_cost
CREATE OR REPLACE FUNCTION public.unlock_hint(p_hint_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_hint public.challenge_hints%ROWTYPE;
  v_comp_id uuid;
  v_inserted_id uuid;
BEGIN
  v_user_id := (select auth.uid());
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'You must be logged in to unlock a hint.';
  END IF;

  SELECT h.* INTO v_hint
  FROM public.challenge_hints h
  JOIN public.challenges ch ON ch.id = h.challenge_id
  WHERE h.id = p_hint_id
    AND (ch.status = 'published' OR public.is_admin());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hint not found or challenge not published.';
  END IF;

  SELECT competition_id INTO v_comp_id
  FROM public.challenges
  WHERE id = v_hint.challenge_id;

  IF v_hint.point_cost = 0 OR public.is_admin() THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_unlocked', true,
      'cost', 0,
      'content', v_hint.content
    );
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user_id::text || ':hint:' || p_hint_id::text));

  IF EXISTS (
    SELECT 1 FROM public.hint_unlocks
    WHERE user_id = v_user_id AND hint_id = p_hint_id
  ) THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_unlocked', true,
      'cost', 0,
      'content', v_hint.content
    );
  END IF;

  INSERT INTO public.hint_unlocks (user_id, hint_id, challenge_id, competition_id, point_cost)
  VALUES (v_user_id, v_hint.id, v_hint.challenge_id, v_comp_id, v_hint.point_cost)
  ON CONFLICT (user_id, hint_id) DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NOT NULL THEN
    INSERT INTO public.score_history (user_id, challenge_id, competition_id, delta_points, reason)
    VALUES (v_user_id, v_hint.challenge_id, v_comp_id, -v_hint.point_cost, 'hint_unlock');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'already_unlocked', false,
    'cost', v_hint.point_cost,
    'content', v_hint.content
  );
END;
$$;

-- Update get_leaderboard() to deduct unlocked hint costs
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

-- Update get_score_timeline() to include hint unlock deductions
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
    UNION ALL
    SELECT
      hu.user_id,
      hu.unlocked_at AS event_at,
      hu.id AS event_id,
      -hu.point_cost AS pts
    FROM public.hint_unlocks hu
    WHERE hu.point_cost > 0
      AND (p_competition_id IS NULL OR hu.competition_id = p_competition_id)
  )
  SELECT
    e.user_id,
    tp.username,
    e.event_at AS solved_at,
    greatest(
      0,
      sum(e.pts) OVER (
        PARTITION BY e.user_id
        ORDER BY e.event_at ASC, e.event_id ASC
      )
    )::bigint AS cumulative_points
  FROM events e
  JOIN top_players tp ON tp.user_id = e.user_id
  ORDER BY e.event_at ASC, e.event_id ASC;
$$;

-- Update admin_get_players() to deduct unlocked hint costs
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
    greatest(
      0,
      coalesce((SELECT sum(s.points_awarded)::bigint FROM public.solves s WHERE s.user_id = p.id), 0)
      +
      coalesce((SELECT sum(w.points_awarded)::bigint FROM public.challenge_writeups w WHERE w.user_id = p.id AND w.status = 'approved'), 0)
      -
      coalesce((SELECT sum(hu.point_cost)::bigint FROM public.hint_unlocks hu WHERE hu.user_id = p.id), 0)
    ) AS total_points,
    (SELECT count(*)::bigint FROM public.solves s WHERE s.user_id = p.id) AS solves_count,
    (SELECT count(*)::bigint FROM public.submissions sub WHERE sub.user_id = p.id) AS submissions_count,
    p.created_at
  FROM public.profiles p
  ORDER BY total_points DESC, p.created_at ASC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.unlock_hint(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_challenge_hints(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_hint(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_score_timeline(uuid, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_players() TO authenticated;

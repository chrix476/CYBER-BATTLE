-- ============================================================================
-- Migration: Rename competition & defaults from IPNET Cyber Battle to UCAO Cyber Battle
-- Run this in Supabase SQL Editor to update the live database.
-- ============================================================================

ALTER TABLE public.competitions
  ALTER COLUMN flag_format SET DEFAULT 'UCAO{...}';

UPDATE public.competitions
SET
  name = 'UCAO Cyber Battle',
  slug = 'ucao-cyber-battle',
  description = 'Hands-on cybersecurity competition hosted on UCAO CYBER BATTLE for students, beginners, and enthusiasts. 23 challenges across 4 administrator-configured categories.',
  flag_format = 'UCAO{...}',
  updated_at = now()
WHERE slug = 'ipnet-cyber-battle-1' OR name ILIKE '%IPNET%';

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
      WHERE NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = p.id AND ur.role = 'admin'
      )
    ),
    'total_solves', (SELECT count(*) FROM public.solves)
  );
$$;

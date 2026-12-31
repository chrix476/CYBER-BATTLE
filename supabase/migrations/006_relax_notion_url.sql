-- ============================================================================
-- Migration 006: Accept all Notion URL formats for write-ups
-- Supports: http/https, missing scheme (auto-prefixed https://), any subdomain,
-- and all Notion domains (notion.so, *.notion.site, notion.com, notion.app, etc.)
-- while still blocking non-Notion domains and dangerous schemes (javascript:, etc.).
-- ============================================================================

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

  IF v_clean_url !~* '^[a-z][a-z0-9+.-]*://' THEN
    IF v_clean_url ~* '^[a-z][a-z0-9+.-]*:' THEN
      RAISE EXCEPTION 'Please provide a valid http(s) Notion link.';
    END IF;
    v_clean_url := 'https://' || v_clean_url;
  END IF;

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

REVOKE EXECUTE ON FUNCTION public.submit_writeup(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_writeup(uuid, text, text) TO authenticated;

-- ============================================================================
-- Migration 007: Admin Announcements (Notifications) & Player Support Messages
-- 1. public.announcements: Broadcast notifications created by admins for all players
-- 2. public.support_messages: Private player-to-admin messages with direct admin replies
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ENUMS
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.announcement_level AS ENUM ('info', 'challenge', 'warning', 'success');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.support_status AS ENUM ('open', 'answered', 'resolved');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 1. ANNOUNCEMENTS (Notifications sent by admins to players)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 140),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 2 AND 2000),
  level public.announcement_level NOT NULL DEFAULT 'info',
  is_pinned boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_announcements_created_at ON public.announcements(is_pinned DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_created_by ON public.announcements(created_by);

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "announcements_select_all" ON public.announcements;
CREATE POLICY "announcements_select_all" ON public.announcements
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "announcements_admin_insert" ON public.announcements;
CREATE POLICY "announcements_admin_insert" ON public.announcements
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "announcements_admin_update" ON public.announcements;
CREATE POLICY "announcements_admin_update" ON public.announcements
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "announcements_admin_delete" ON public.announcements;
CREATE POLICY "announcements_admin_delete" ON public.announcements
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 2. SUPPORT MESSAGES (Players -> Admins, with direct admin replies)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  challenge_id uuid REFERENCES public.challenges(id) ON DELETE SET NULL,
  subject text NOT NULL CHECK (char_length(trim(subject)) BETWEEN 2 AND 140),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 5 AND 2000),
  status public.support_status NOT NULL DEFAULT 'open',
  admin_reply text NOT NULL DEFAULT '' CHECK (char_length(admin_reply) <= 2000),
  replied_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_messages_user ON public.support_messages(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_status ON public.support_messages(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_challenge ON public.support_messages(challenge_id);
CREATE INDEX IF NOT EXISTS idx_support_messages_replied_by ON public.support_messages(replied_by);

DROP TRIGGER IF EXISTS trg_support_messages_updated_at ON public.support_messages;
CREATE TRIGGER trg_support_messages_updated_at
  BEFORE UPDATE ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

-- Players can ONLY read their own messages; admins read all
DROP POLICY IF EXISTS "support_messages_select_own_or_admin" ON public.support_messages;
CREATE POLICY "support_messages_select_own_or_admin" ON public.support_messages
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR public.is_admin());

-- Players can ONLY insert their own open messages (cannot spoof admin_reply or status)
DROP POLICY IF EXISTS "support_messages_insert_own" ON public.support_messages;
CREATE POLICY "support_messages_insert_own" ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    (select auth.uid()) = user_id
    AND status = 'open'
    AND admin_reply = ''
    AND replied_by IS NULL
    AND replied_at IS NULL
  );

-- Only admins can update (reply / change status) or delete support messages
DROP POLICY IF EXISTS "support_messages_admin_update" ON public.support_messages;
CREATE POLICY "support_messages_admin_update" ON public.support_messages
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "support_messages_admin_delete" ON public.support_messages;
CREATE POLICY "support_messages_admin_delete" ON public.support_messages
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. ADMIN RPC: List support messages with player username, email & challenge title
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_support_messages()
RETURNS TABLE(
  id uuid,
  user_id uuid,
  username text,
  email text,
  challenge_id uuid,
  challenge_title text,
  subject text,
  message text,
  status public.support_status,
  admin_reply text,
  replied_at timestamptz,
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
    sm.id,
    sm.user_id,
    p.username,
    p.email,
    sm.challenge_id,
    ch.title AS challenge_title,
    sm.subject,
    sm.message,
    sm.status,
    sm.admin_reply,
    sm.replied_at,
    sm.created_at
  FROM public.support_messages sm
  JOIN public.profiles p ON p.id = sm.user_id
  LEFT JOIN public.challenges ch ON ch.id = sm.challenge_id
  ORDER BY
    CASE WHEN sm.status = 'open' THEN 0 WHEN sm.status = 'answered' THEN 1 ELSE 2 END,
    sm.created_at DESC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. ADMIN RPC: Reply / resolve a support message
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reply_support_message(
  p_message_id uuid,
  p_reply text,
  p_status public.support_status DEFAULT 'answered'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_reply text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: administrator privileges required.';
  END IF;

  v_clean_reply := left(coalesce(trim(p_reply), ''), 2000);

  UPDATE public.support_messages
  SET
    admin_reply = v_clean_reply,
    status = p_status,
    replied_by = CASE WHEN v_clean_reply <> '' THEN (select auth.uid()) ELSE replied_by END,
    replied_at = CASE WHEN v_clean_reply <> '' THEN now() ELSE replied_at END
  WHERE id = p_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Support message not found.';
  END IF;

  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_get_support_messages() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_reply_support_message(uuid, text, public.support_status) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_support_messages() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reply_support_message(uuid, text, public.support_status) TO authenticated;

-- Enable Realtime on announcements & support_messages for live updates
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.announcements;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

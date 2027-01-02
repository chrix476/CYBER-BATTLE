import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, LogOut, Menu, Shield, Terminal, User, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  fetchAdminPendingCounts,
  fetchAnnouncements,
  fetchOwnSupportMessages,
} from '@/lib/api';
import { getLastSeenAnnouncementsAt, getLastSeenRepliesAt } from '@/lib/notifications';
import { toast } from 'sonner';

export function Layout({ children }: { children: ReactNode }) {
  const { user, profile, isAdmin, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [adminPendingCount, setAdminPendingCount] = useState(0);
  const navigate = useNavigate();

  const refreshUnread = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    try {
      const seenAnn = getLastSeenAnnouncementsAt(user?.id);
      const seenRep = getLastSeenRepliesAt(user?.id);
      const [anns, msgs] = await Promise.all([
        fetchAnnouncements().catch(() => []),
        user ? fetchOwnSupportMessages(user.id).catch(() => []) : Promise.resolve([]),
      ]);
      const newAnns = anns.filter((a) => new Date(a.created_at).getTime() > seenAnn).length;
      const newReplies = msgs.filter(
        (m) => m.replied_at && new Date(m.replied_at).getTime() > seenRep
      ).length;
      setUnreadCount(newAnns + newReplies);
    } catch {
      // ignore unread badge errors if migration not applied yet
    }
  }, [user]);

  const refreshAdminPending = useCallback(async () => {
    if (!isSupabaseConfigured || !isAdmin) {
      setAdminPendingCount(0);
      return;
    }
    try {
      const { pendingWriteups, openMessages } = await fetchAdminPendingCounts();
      setAdminPendingCount(pendingWriteups + openMessages);
    } catch {
      // ignore
    }
  }, [isAdmin]);

  useEffect(() => {
    refreshUnread();
    refreshAdminPending();

    const onSeen = () => refreshUnread();
    const onAdminRefresh = () => refreshAdminPending();
    window.addEventListener('notifications-seen', onSeen);
    window.addEventListener('admin-pending-changed', onAdminRefresh);

    if (!isSupabaseConfigured) {
      return () => {
        window.removeEventListener('notifications-seen', onSeen);
        window.removeEventListener('admin-pending-changed', onAdminRefresh);
      };
    }

    const channel = supabase
      .channel(`layout:notifs-${user?.id ?? 'anon'}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'announcements' },
        (payload) => {
          const title = (payload.new as { title?: string })?.title;
          toast.info(title ? `New notification: ${title}` : 'New notification from admins!');
          refreshUnread();
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'support_messages' },
        (payload) => {
          const updated = payload.new as { user_id?: string; admin_reply?: string };
          if (user && updated.user_id === user.id && updated.admin_reply) {
            toast.success('An admin replied to your message!');
            refreshUnread();
          }
          if (isAdmin) refreshAdminPending();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'support_messages' },
        () => {
          if (isAdmin) refreshAdminPending();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'challenge_writeups' },
        () => {
          if (isAdmin) refreshAdminPending();
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('notifications-seen', onSeen);
      window.removeEventListener('admin-pending-changed', onAdminRefresh);
      supabase.removeChannel(channel);
    };
  }, [refreshUnread, refreshAdminPending, user, isAdmin]);

  const handleSignOut = async () => {
    await signOut();
    toast.success('Signed out successfully.');
    navigate('/');
    setMenuOpen(false);
  };

  const closeMenu = () => setMenuOpen(false);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {!isSupabaseConfigured && (
        <div className="config-banner mono">
          [CONFIG] Backend Supabase non configuré. Copiez <code>.env.example</code> vers{' '}
          <code>.env</code>, ajoutez vos clés publiques Supabase et appliquez{' '}
          <code>supabase/migrations/001_initial_schema.sql</code>.
        </div>
      )}

      <header className="site-header">
        <div className="shell nav-row">
          <Link to="/" className="logo" onClick={closeMenu}>
            <span className="logo-icon">
              <Terminal size={20} />
            </span>
            <span>
              UCAO <span className="text-primary">CYBER</span> BATTLE
              <span className="logo-ctf">CTF</span>
            </span>
          </Link>

          <nav className={`site-nav ${menuOpen ? 'open' : ''}`}>
            <NavLink to="/" end onClick={closeMenu}>
              Overview
            </NavLink>
            <NavLink to="/challenges" onClick={closeMenu}>
              Challenges
            </NavLink>
            <NavLink to="/leaderboard" onClick={closeMenu}>
              Leaderboard
            </NavLink>
            {user && (
              <NavLink to="/players" onClick={closeMenu}>
                Players
              </NavLink>
            )}
            {isAdmin && (
              <NavLink to="/admin" onClick={closeMenu}>
                <Shield size={14} className="text-secondary-accent" />
                Admin
                {adminPendingCount > 0 && (
                  <span
                    className="nav-badge mono"
                    aria-label={`${adminPendingCount} pending admin items`}
                  >
                    {adminPendingCount > 9 ? '9+' : adminPendingCount}
                  </span>
                )}
              </NavLink>
            )}
          </nav>

          <div className="nav-actions">
            <Link
              to="/notifications"
              className="btn btn-ghost small"
              onClick={closeMenu}
              title="Notifications & Support"
              aria-label="Notifications"
              style={{ position: 'relative', padding: '8px 10px' }}
            >
              <Bell size={17} />
              {unreadCount > 0 && (
                <span
                  className="nav-badge mono"
                  style={{ position: 'absolute', top: -2, right: -2, minWidth: 16, height: 16, fontSize: 9 }}
                  aria-label={`${unreadCount} unread`}
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>

            {user ? (
              <>
                <Link to="/profile" className="btn btn-outline small" onClick={closeMenu}>
                  <User size={14} />
                  <span>{profile?.username ?? 'Profile'}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="btn btn-ghost small"
                  title="Log out"
                  aria-label="Log out"
                >
                  <LogOut size={15} />
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="login-link" onClick={closeMenu}>
                  Log in
                </Link>
                <Link to="/register" className="btn btn-primary small" onClick={closeMenu}>
                  Join the Battle <ArrowUpRight size={14} />
                </Link>
              </>
            )}

            <button
              type="button"
              className="nav-menu-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      <div style={{ flex: 1 }}>{children}</div>

      <footer className="shell footer">
        <Link to="/" className="logo">
          <span className="logo-icon">
            <Terminal size={16} />
          </span>
          <span>
            UCAO <span className="text-primary">CYBER</span> BATTLE
            <span className="logo-ctf">CTF</span>
          </span>
        </Link>
        <span>Built for the curious. Made for the fearless.</span>
        <div>
          <Link to="/notifications?tab=support">Contact admins</Link>
          <Link to="/about">About &amp; rules</Link>
          <span className="mono">© 2026 UCAO CYBER BATTLE</span>
        </div>
      </footer>
    </div>
  );
}

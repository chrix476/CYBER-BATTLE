import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Flag,
  Info,
  MessageSquare,
  Pin,
  RefreshCw,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  createSupportMessage,
  fetchAnnouncements,
  fetchChallenges,
  fetchOwnSupportMessages,
} from '@/lib/api';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { markAnnouncementsSeen, markRepliesSeen } from '@/lib/notifications';
import { useAuth } from '@/contexts/AuthContext';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import type {
  Announcement,
  AnnouncementLevel,
  Challenge,
  SupportMessage,
} from '@/types/database';

type Tab = 'announcements' | 'support';

function levelMeta(level: AnnouncementLevel) {
  switch (level) {
    case 'challenge':
      return { label: 'CHALLENGE', className: 'badge badge-purple', Icon: Flag };
    case 'warning':
      return { label: 'IMPORTANT', className: 'badge badge-medium', Icon: AlertTriangle };
    case 'success':
      return { label: 'UPDATE', className: 'badge badge-easy', Icon: CheckCircle2 };
    default:
      return { label: 'INFO', className: 'badge', Icon: Info };
  }
}

export function NotificationsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab: Tab = searchParams.get('tab') === 'support' ? 'support' : 'announcements';
  const preselectedChallenge = searchParams.get('challenge') ?? '';

  const [tab, setTab] = useState<Tab>(initialTab);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Support form
  const [challengeId, setChallengeId] = useState(preselectedChallenge);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const loadAnnouncements = useCallback(async () => {
    try {
      const list = await fetchAnnouncements();
      setAnnouncements(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    }
  }, []);

  const loadSupport = useCallback(async () => {
    if (!user) {
      setMessages([]);
      return;
    }
    try {
      const [msgs, chs] = await Promise.all([
        fetchOwnSupportMessages(user.id),
        fetchChallenges({ userId: user.id }).catch(() => []),
      ]);
      setMessages(msgs);
      setChallenges(chs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your messages.');
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([loadAnnouncements(), loadSupport()]).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadAnnouncements, loadSupport]);

  // Mark items as seen when viewing each tab
  useEffect(() => {
    if (tab === 'announcements') {
      markAnnouncementsSeen(user?.id);
    } else if (user?.id) {
      markRepliesSeen(user.id);
    }
  }, [tab, user?.id, announcements.length, messages.length]);

  // Live updates via Supabase Realtime
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const channel = supabase
      .channel('public:notifications-page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        loadAnnouncements();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, () => {
        if (user) loadSupport();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadAnnouncements, loadSupport, user]);

  // Sync tab when URL search params change
  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'support') setTab('support');
    else if (paramTab === 'announcements') setTab('announcements');
    const paramCh = searchParams.get('challenge');
    if (paramCh) setChallengeId(paramCh);
  }, [searchParams]);

  const switchTab = (next: Tab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (subject.trim().length < 2) {
      toast.error('Please enter a subject (min 2 characters).');
      return;
    }
    if (body.trim().length < 5) {
      toast.error('Please describe your issue or question (min 5 characters).');
      return;
    }

    setSending(true);
    try {
      await createSupportMessage({
        userId: user.id,
        challengeId: challengeId || null,
        subject,
        message: body,
      });
      setSubject('');
      setBody('');
      setChallengeId('');
      toast.success('Message sent to administrators!');
      await loadSupport();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const repliedCount = messages.filter((m) => m.admin_reply).length;

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="COMMUNICATION HUB"
        title="Notifications"
        description="Stay informed with live updates from the organizers, or report an issue directly to the admin team."
      >
        <button
          type="button"
          className="btn btn-outline small"
          onClick={() => {
            loadAnnouncements();
            loadSupport();
          }}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </PageHeading>

      <div className="admin-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'announcements'}
          className={`admin-tab ${tab === 'announcements' ? 'active' : ''}`}
          onClick={() => switchTab('announcements')}
        >
          <Bell size={14} />
          Annonces ({announcements.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'support'}
          className={`admin-tab ${tab === 'support' ? 'active' : ''}`}
          onClick={() => switchTab('support')}
        >
          <MessageSquare size={14} />
          Contacter les admins{user && repliedCount > 0 ? ` (${repliedCount})` : ''}
        </button>
      </div>

      {error && <div className="notice notice-error">{error}</div>}

      {loading ? (
        <div className="panel" style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <span className="spinner" />
        </div>
      ) : tab === 'announcements' ? (
        announcements.length === 0 ? (
          <div className="panel">
            <EmptyState
              icon="inbox"
              title="No announcements yet"
              description="Competition updates, modified challenges, and upcoming releases will appear here in real time."
            />
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {announcements.map((item) => {
              const meta = levelMeta(item.level);
              const LevelIcon = meta.Icon;
              return (
                <article
                  key={item.id}
                  className="panel"
                  style={{
                    borderColor: item.is_pinned
                      ? 'color-mix(in oklch, var(--primary) 45%, var(--border))'
                      : undefined,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      flexWrap: 'wrap',
                      gap: 10,
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className={meta.className}>
                        <LevelIcon size={11} /> {meta.label}
                      </span>
                      {item.is_pinned && (
                        <span className="badge">
                          <Pin size={11} /> PINNED
                        </span>
                      )}
                      <h3 style={{ fontSize: 17, margin: 0 }}>{item.title}</h3>
                    </div>
                    <span className="mono text-muted" style={{ fontSize: 11 }}>
                      {new Date(item.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p
                    style={{
                      margin: 0,
                      color: 'oklch(88% 0.01 250)',
                      lineHeight: 1.75,
                      whiteSpace: 'pre-wrap',
                      fontSize: 13.5,
                    }}
                  >
                    {item.message}
                  </p>
                </article>
              );
            })}
          </div>
        )
      ) : !user ? (
        <div className="panel" style={{ maxWidth: 520, margin: '0 auto', textAlign: 'center' }}>
          <h3>Login required</h3>
          <p className="text-muted" style={{ margin: '10px 0 20px', lineHeight: 1.7 }}>
            Log in or create an account to send a private message to the administrators and track their reply.
          </p>
          <Link to="/login" state={{ from: '/notifications?tab=support' }} className="btn btn-primary small">
            Log in to contact admins
          </Link>
        </div>
      ) : (
        <div className="detail-grid">
          <div className="panel">
            <div className="eyebrow" style={{ marginBottom: 8 }}>
              <MessageSquare size={13} /> REPORT AN ISSUE
            </div>
            <h2 style={{ marginTop: 0, marginBottom: 16 }}>Write to the admins</h2>
            <p className="text-muted" style={{ margin: '0 0 18px', fontSize: 12.5, lineHeight: 1.65 }}>
              Found a broken link, a missing file, or have a question about a challenge? Your message is private and goes directly to the admin team.
            </p>
            <form onSubmit={handleSendMessage}>
              <div className="field">
                <label htmlFor="support-challenge">Related challenge (optional)</label>
                <select
                  id="support-challenge"
                  value={challengeId}
                  onChange={(e) => setChallengeId(e.target.value)}
                >
                  <option value="">General question / platform issue</option>
                  {challenges.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.title} ({ch.points} pts)
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="support-subject">Subject *</label>
                <input
                  id="support-subject"
                  type="text"
                  required
                  maxLength={140}
                  placeholder="e.g. Issue with attached file..."
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="support-body">Message *</label>
                <textarea
                  id="support-body"
                  required
                  maxLength={2000}
                  style={{ minHeight: 120 }}
                  placeholder="Describe the problem or your question clearly..."
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={sending}>
                {sending ? <span className="spinner" /> : <Send size={15} />}
                Send message
              </button>
            </form>
          </div>

          <div className="panel">
            <h3 style={{ marginBottom: 14 }}>Your messages ({messages.length})</h3>
            {messages.length === 0 ? (
              <EmptyState
                icon="inbox"
                title="No messages sent yet"
                description="Your private messages and admin replies will appear here."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: 16,
                      background: 'var(--background)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 8,
                        flexWrap: 'wrap',
                        marginBottom: 8,
                      }}
                    >
                      <strong style={{ fontSize: 14 }}>{msg.subject}</strong>
                      <span
                        className={`badge ${
                          msg.status === 'resolved'
                            ? 'badge-easy'
                            : msg.status === 'answered'
                            ? ''
                            : 'badge-medium'
                        }`}
                      >
                        {msg.status.toUpperCase()}
                      </span>
                    </div>
                    {msg.challenge?.title && (
                      <div className="mono text-secondary-accent" style={{ fontSize: 11, marginBottom: 6 }}>
                        Challenge: {msg.challenge.title}
                      </div>
                    )}
                    <p
                      className="text-muted"
                      style={{ margin: 0, fontSize: 12.5, lineHeight: 1.65, whiteSpace: 'pre-wrap' }}
                    >
                      {msg.message}
                    </p>
                    <div className="mono text-muted" style={{ fontSize: 10, marginTop: 8 }}>
                      Sent {new Date(msg.created_at).toLocaleString()}
                    </div>

                    {msg.admin_reply && (
                      <div
                        className="notice notice-info"
                        style={{ marginTop: 12, marginBottom: 0 }}
                      >
                        <div className="mono" style={{ fontSize: 10, marginBottom: 4, fontWeight: 600 }}>
                          ADMIN REPLY
                          {msg.replied_at ? ` · ${new Date(msg.replied_at).toLocaleString()}` : ''}
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap', color: 'var(--foreground)' }}>
                          {msg.admin_reply}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

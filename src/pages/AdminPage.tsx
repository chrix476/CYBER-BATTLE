import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  Bell,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Flag,
  FolderKanban,
  KeyRound,
  Layers,
  Megaphone,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  adminCreateAnnouncement,
  adminDeleteAnnouncement,
  adminDeleteSupportMessage,
  adminReplySupportMessage,
  adminReviewWriteup,
  adminSetOwnLeaderboardVisibility,
  adminSetUserRole,
  adminTogglePinAnnouncement,
  fetchAdminFlagStatus,
  fetchAdminPlayers,
  fetchAdminStats,
  fetchAdminSubmissions,
  fetchAdminSupportMessages,
  fetchAdminWriteups,
  fetchAnnouncements,
  fetchAuthors,
  fetchCategories,
  fetchChallenges,
  fetchCompetitions,
} from '@/lib/api';
import {
  categorySchema,
  competitionSchema,
  difficultyBadgeClass,
  slugify,
} from '@/lib/validators';
import { useAuth } from '@/contexts/AuthContext';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AdminChallengeModal } from '@/components/admin/AdminChallengeModal';
import type {
  AdminDashboardStats,
  AdminPlayerRow,
  AdminSupportMessageRow,
  AdminWriteupRow,
  Announcement,
  AnnouncementLevel,
  Category,
  Challenge,
  ChallengeAuthor,
  ChallengeStatus,
  Competition,
  FlagStatusRow,
  SubmissionRecord,
  SupportStatus,
  WriteupStatus,
} from '@/types/database';

type Tab =
  | 'overview'
  | 'challenges'
  | 'writeups'
  | 'notifications'
  | 'messages'
  | 'taxonomy'
  | 'competitions'
  | 'players'
  | 'submissions';

export function AdminPage() {
  const { user, profile, refreshProfile } = useAuth();
  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(true);

  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [flagStatuses, setFlagStatuses] = useState<Map<string, FlagStatusRow>>(new Map());
  const [categories, setCategories] = useState<Category[]>([]);
  const [authors, setAuthors] = useState<ChallengeAuthor[]>([]);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [players, setPlayers] = useState<AdminPlayerRow[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [writeups, setWriteups] = useState<AdminWriteupRow[]>([]);
  const [writeupFilter, setWriteupFilter] = useState<'all' | WriteupStatus>('pending');
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Announcements state
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annLevel, setAnnLevel] = useState<AnnouncementLevel>('info');
  const [annPinned, setAnnPinned] = useState(false);
  const [sendingAnn, setSendingAnn] = useState(false);

  // Support messages state
  const [supportMessages, setSupportMessages] = useState<AdminSupportMessageRow[]>([]);
  const [msgFilter, setMsgFilter] = useState<'all' | SupportStatus>('open');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);

  // Modals & confirmations
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChallenge, setEditingChallenge] = useState<Challenge | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Taxonomy forms
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catColor, setCatColor] = useState('#3de5cf');
  const [authorName, setAuthorName] = useState('');
  const [authorHandle, setAuthorHandle] = useState('');

  // Competition form
  const [compName, setCompName] = useState('');
  const [compDesc, setCompDesc] = useState('');
  const [compFlagFmt, setCompFlagFmt] = useState('UCAO{...}');
  const [compTargetCh, setCompTargetCh] = useState(23);
  const [compTargetCat, setCompTargetCat] = useState(4);

  // Challenge filter inside admin
  const [statusFilter, setStatusFilter] = useState<'all' | ChallengeStatus>('all');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, chs, flags, cats, auths, comps, pls, subs, wus, anns, sms] = await Promise.all([
        fetchAdminStats().catch(() => null),
        fetchChallenges({ includeUnpublished: true }).catch(() => []),
        fetchAdminFlagStatus().catch(() => new Map<string, FlagStatusRow>()),
        fetchCategories().catch(() => []),
        fetchAuthors().catch(() => []),
        fetchCompetitions().catch(() => []),
        fetchAdminPlayers().catch(() => []),
        fetchAdminSubmissions(100).catch(() => []),
        fetchAdminWriteups().catch(() => []),
        fetchAnnouncements().catch(() => []),
        fetchAdminSupportMessages().catch(() => []),
      ]);
      setStats(s);
      setChallenges(chs);
      setFlagStatuses(flags);
      setCategories(cats);
      setAuthors(auths);
      setCompetitions(comps);
      setPlayers(pls);
      setSubmissions(subs);
      setWriteups(wus);
      setAnnouncements(anns);
      setSupportMessages(sms);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Live refresh of support messages & announcements in admin dashboard
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const channel = supabase
      .channel('admin:comms')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_messages' }, () => {
        fetchAdminSupportMessages().then(setSupportMessages).catch(() => {});
        toast.info('New support message from a player!');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        fetchAnnouncements().then(setAnnouncements).catch(() => {});
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const handleChallengeStatus = async (ch: Challenge, next: ChallengeStatus) => {
    const { error } = await supabase
      .from('challenges')
      .update({
        status: next,
        published_at: next === 'published' ? ch.published_at ?? new Date().toISOString() : ch.published_at,
      })
      .eq('id', ch.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Challenge status changed to ${next}.`);
    loadAll();
  };

  const handleDeleteChallenge = (ch: Challenge) => {
    setConfirmState({
      title: `Delete "${ch.title}"?`,
      description: 'This will permanently delete the challenge, its hashed flag, attached storage files, hints, and associated solves.',
      onConfirm: async () => {
        // Delete physical objects from private Storage bucket first to avoid orphan files
        const { data: fileRows } = await supabase
          .from('challenge_files')
          .select('storage_path')
          .eq('challenge_id', ch.id);
        const paths = (fileRows ?? [])
          .map((r) => r.storage_path)
          .filter((p): p is string => Boolean(p));
        if (paths.length > 0) {
          await supabase.storage.from('challenge-files').remove(paths);
        }

        const { error } = await supabase.from('challenges').delete().eq('id', ch.id);
        if (error) throw error;
        toast.success('Challenge and attached files deleted.');
        await loadAll();
      },
    });
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = categorySchema.safeParse({
      name: catName,
      slug: slugify(catName),
      description: catDesc,
      color: catColor,
      sort_order: categories.length,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid category.');
      return;
    }
    const { error } = await supabase.from('categories').insert(parsed.data);
    if (error) {
      toast.error(error.message);
      return;
    }
    setCatName('');
    setCatDesc('');
    toast.success('Category added.');
    loadAll();
  };

  const handleDeleteCategory = (cat: Category) => {
    setConfirmState({
      title: `Delete category "${cat.name}"?`,
      description: 'Challenges assigned to this category will become uncategorized.',
      onConfirm: async () => {
        const { error } = await supabase.from('categories').delete().eq('id', cat.id);
        if (error) throw error;
        toast.success('Category deleted.');
        await loadAll();
      },
    });
  };

  const handleCreateAuthor = async (e: FormEvent) => {
    e.preventDefault();
    if (authorName.trim().length < 2) {
      toast.error('Author name required.');
      return;
    }
    const { error } = await supabase
      .from('challenge_authors')
      .insert({ name: authorName.trim(), handle: authorHandle.trim() });
    if (error) {
      toast.error(error.message);
      return;
    }
    setAuthorName('');
    setAuthorHandle('');
    toast.success('Author added.');
    loadAll();
  };

  const handleCreateCompetition = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = competitionSchema.safeParse({
      name: compName,
      slug: slugify(compName),
      description: compDesc,
      flag_format: compFlagFmt,
      target_challenges: compTargetCh,
      target_categories: compTargetCat,
      is_active: false,
      is_visible: true,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid competition.');
      return;
    }
    const { error } = await supabase.from('competitions').insert(parsed.data);
    if (error) {
      toast.error(error.message);
      return;
    }
    setCompName('');
    setCompDesc('');
    toast.success('Competition created.');
    loadAll();
  };

  const toggleCompetitionField = async (comp: Competition, field: 'is_active' | 'is_visible') => {
    const { error } = await supabase
      .from('competitions')
      .update({ [field]: !comp[field] })
      .eq('id', comp.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success('Competition updated.');
    loadAll();
  };

  const handleRoleToggle = (player: AdminPlayerRow) => {
    const nextRole = player.role === 'admin' ? 'player' : 'admin';
    setConfirmState({
      title: `Change role for ${player.username}?`,
      description: `This user will be changed from "${player.role}" to "${nextRole}".`,
      onConfirm: async () => {
        await adminSetUserRole(player.id, nextRole);
        toast.success(`${player.username} is now ${nextRole}.`);
        await loadAll();
      },
    });
  };

  const handleReviewWriteup = async (wu: AdminWriteupRow, decision: 'approved' | 'rejected') => {
    setReviewingId(wu.id);
    try {
      const comment = (reviewComments[wu.id] ?? wu.reviewer_comment ?? '').trim();
      const res = await adminReviewWriteup(wu.id, decision, comment);
      toast.success(res.message);
      window.dispatchEvent(new Event('admin-pending-changed'));
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to review write-up.');
    } finally {
      setReviewingId(null);
    }
  };

  const confirmValidateWriteup = (wu: AdminWriteupRow) => {
    setConfirmState({
      title: `Valider le write-up de ${wu.username} ?`,
      description: `Cette action est irréversible : +${wu.writeup_points_possible} pts seront immédiatement ajoutés au score de ${wu.username} pour "${wu.challenge_title}".`,
      confirmLabel: `Valider (+${wu.writeup_points_possible} pts)`,
      destructive: false,
      onConfirm: async () => {
        await handleReviewWriteup(wu, 'approved');
      },
    });
  };

  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (annTitle.trim().length < 2 || annMessage.trim().length < 2) {
      toast.error('Title and message are required.');
      return;
    }
    setSendingAnn(true);
    try {
      await adminCreateAnnouncement({
        title: annTitle,
        message: annMessage,
        level: annLevel,
        is_pinned: annPinned,
        created_by: user.id,
      });
      setAnnTitle('');
      setAnnMessage('');
      setAnnLevel('info');
      setAnnPinned(false);
      toast.success('Notification published to all players!');
      const list = await fetchAnnouncements();
      setAnnouncements(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to send notification.');
    } finally {
      setSendingAnn(false);
    }
  };

  const handleTogglePin = async (ann: Announcement) => {
    try {
      await adminTogglePinAnnouncement(ann.id, !ann.is_pinned);
      toast.success(ann.is_pinned ? 'Notification unpinned.' : 'Notification pinned.');
      setAnnouncements(await fetchAnnouncements());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeleteAnnouncement = (ann: Announcement) => {
    setConfirmState({
      title: `Delete "${ann.title}"?`,
      description: 'This notification will be removed for all players.',
      onConfirm: async () => {
        await adminDeleteAnnouncement(ann.id);
        toast.success('Notification deleted.');
        setAnnouncements(await fetchAnnouncements());
      },
    });
  };

  const handleReplySupport = async (msg: AdminSupportMessageRow, nextStatus: SupportStatus) => {
    setReplyingId(msg.id);
    try {
      const replyText = (replyDrafts[msg.id] ?? msg.admin_reply ?? '').trim();
      await adminReplySupportMessage(msg.id, replyText, nextStatus);
      toast.success(nextStatus === 'resolved' ? 'Message marked as resolved.' : 'Reply sent to player!');
      window.dispatchEvent(new Event('admin-pending-changed'));
      setSupportMessages(await fetchAdminSupportMessages());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update message.');
    } finally {
      setReplyingId(null);
    }
  };

  const handlePublishFromSupport = (msg: AdminSupportMessageRow) => {
    setAnnTitle(msg.challenge_title ? `Update: ${msg.challenge_title}` : msg.subject);
    setAnnMessage(replyDrafts[msg.id]?.trim() || msg.admin_reply || '');
    setAnnLevel(msg.challenge_title ? 'challenge' : 'info');
    setTab('notifications');
    toast.info('Draft loaded into Notifications — edit and click Publish.');
  };

  const handleDeleteSupportMessage = (msg: AdminSupportMessageRow) => {
    setConfirmState({
      title: `Delete message "${msg.subject}"?`,
      description: `This removes the message sent by ${msg.username}.`,
      onConfirm: async () => {
        await adminDeleteSupportMessage(msg.id);
        toast.success('Message deleted.');
        window.dispatchEvent(new Event('admin-pending-changed'));
        setSupportMessages(await fetchAdminSupportMessages());
      },
    });
  };

  const pendingWriteupsCount = writeups.filter((w) => w.status === 'pending').length;
  const openMessagesCount = supportMessages.filter((m) => m.status === 'open').length;
  const filteredMessages =
    msgFilter === 'all' ? supportMessages : supportMessages.filter((m) => m.status === msgFilter);
  const filteredWriteups =
    writeupFilter === 'all' ? writeups : writeups.filter((w) => w.status === writeupFilter);

  const filteredChallenges =
    statusFilter === 'all' ? challenges : challenges.filter((c) => c.status === statusFilter);

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="COMMAND CENTER"
        title="Admin Dashboard"
        description="Manage challenges, flags, files, categories, competitions, players, and analytics."
      >
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-outline small" onClick={loadAll}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary small"
            onClick={() => {
              setEditingChallenge(null);
              setModalOpen(true);
            }}
          >
            <Plus size={14} /> New challenge
          </button>
        </div>
      </PageHeading>

      <div className="admin-tabs" role="tablist">
        {[
          { key: 'overview', label: 'Overview', Icon: BarChart3 },
          { key: 'challenges', label: `Challenges (${challenges.length})`, Icon: Flag },
          {
            key: 'writeups',
            label: pendingWriteupsCount > 0 ? `Write-ups (${pendingWriteupsCount} pending)` : `Write-ups (${writeups.length})`,
            Icon: FileText,
          },
          {
            key: 'notifications',
            label: `Notifications (${announcements.length})`,
            Icon: Bell,
          },
          {
            key: 'messages',
            label: openMessagesCount > 0 ? `Messages (${openMessagesCount} open)` : `Messages (${supportMessages.length})`,
            Icon: MessageSquare,
          },
          { key: 'taxonomy', label: `Categories & Authors (${categories.length})`, Icon: Layers },
          { key: 'competitions', label: `Competitions (${competitions.length})`, Icon: FolderKanban },
          { key: 'players', label: `Players (${players.length})`, Icon: Users },
          { key: 'submissions', label: `Submissions (${submissions.length})`, Icon: Activity },
        ].map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`admin-tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key as Tab)}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="panel" style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <span className="spinner" />
        </div>
      ) : (
        <>
          {/* TAB 1: OVERVIEW & STATS */}
          {tab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
              <div className="admin-stats-grid">
                {[
                  { label: 'Total players', value: stats?.total_players ?? 0, Icon: Users },
                  {
                    label: 'Challenges',
                    value: `${stats?.published_challenges ?? 0} / ${stats?.total_challenges ?? 0}`,
                    sub: 'published / total',
                    Icon: Flag,
                  },
                  { label: 'Total solves', value: stats?.total_solves ?? 0, Icon: CheckCircle2 },
                  {
                    label: 'Total submissions',
                    value: stats?.total_submissions ?? 0,
                    sub: `${stats?.correct_submissions ?? 0} correct`,
                    Icon: Activity,
                  },
                ].map(({ label, value, sub, Icon }) => (
                  <div key={label} className="panel" style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                    <span className="mission-icon" style={{ width: 40, height: 40, flexShrink: 0 }}>
                      <Icon size={18} />
                    </span>
                    <div>
                      <div className="mono" style={{ fontSize: 24, fontWeight: 600 }}>
                        {value}
                      </div>
                      <div style={{ fontSize: 12.5 }}>{label}</div>
                      {sub && <div className="text-muted mono" style={{ fontSize: 10 }}>{sub}</div>}
                    </div>
                  </div>
                ))}
              </div>

              <div className="admin-grid">
                <div className="panel">
                  <div className="eyebrow" style={{ marginBottom: 12 }}>
                    <Trophy size={13} /> MOST SOLVED CHALLENGES
                  </div>
                  {!stats?.most_solved?.length ? (
                    <p className="text-muted">No challenges created yet.</p>
                  ) : (
                    stats.most_solved.map((ch) => (
                      <div key={ch.id} className="row">
                        <div>
                          <div style={{ fontWeight: 500 }}>{ch.title}</div>
                          <span className={difficultyBadgeClass(ch.difficulty)}>{ch.difficulty}</span>
                        </div>
                        <span className="mono text-primary">{ch.solves_count} solves</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="panel">
                  <div className="eyebrow" style={{ marginBottom: 12 }}>
                    <Shield size={13} /> MOST DIFFICULT (PUBLISHED)
                  </div>
                  {!stats?.most_difficult?.length ? (
                    <p className="text-muted">No published challenges yet.</p>
                  ) : (
                    stats.most_difficult.map((ch) => (
                      <div key={ch.id} className="row">
                        <div>
                          <div style={{ fontWeight: 500 }}>{ch.title}</div>
                          <span className="text-muted mono" style={{ fontSize: 11 }}>
                            {ch.attempts_count} attempts · {ch.points} pts
                          </span>
                        </div>
                        <span className="mono">{ch.solves_count} solves</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CHALLENGES */}
          {tab === 'challenges' && (
            <div className="panel" style={{ padding: 0 }}>
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', gap: 8 }}>
                  {(['all', 'published', 'draft', 'archived'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`btn small ${statusFilter === st ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setStatusFilter(st)}
                    >
                      {st.toUpperCase()}
                    </button>
                  ))}
                </div>
                <span className="mono text-muted" style={{ fontSize: 11 }}>
                  Showing {filteredChallenges.length} of {challenges.length}
                </span>
              </div>

              {filteredChallenges.length === 0 ? (
                <div style={{ padding: 30 }}>
                  <EmptyState
                    title="No challenges here yet"
                    description="Click 'New challenge' above to populate UCAO Cyber Battle."
                    icon="inbox"
                  />
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Title</th>
                        <th>Category</th>
                        <th>Difficulty</th>
                        <th>Points</th>
                        <th>Flag</th>
                        <th>Status</th>
                        <th>Solves</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredChallenges.map((ch) => {
                        const hasFlag = flagStatuses.get(ch.id)?.has_flag;
                        return (
                          <tr key={ch.id}>
                            <td>
                              <div style={{ fontWeight: 500 }}>{ch.title}</div>
                              <div className="mono text-muted" style={{ fontSize: 10 }}>
                                {ch.author?.name ?? 'No author'}
                              </div>
                            </td>
                            <td>
                              <span className="badge">{ch.category?.name ?? '—'}</span>
                            </td>
                            <td>
                              <span className={difficultyBadgeClass(ch.difficulty)}>{ch.difficulty}</span>
                            </td>
                            <td className="mono text-primary">{ch.points}</td>
                            <td>
                              <span className={`badge ${hasFlag ? 'badge-easy' : 'badge-insane'}`}>
                                <KeyRound size={11} /> {hasFlag ? 'SET' : 'MISSING'}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  ch.status === 'published'
                                    ? 'badge-easy'
                                    : ch.status === 'archived'
                                    ? 'badge-muted'
                                    : 'badge-medium'
                                }`}
                              >
                                {ch.status.toUpperCase()}
                              </span>
                            </td>
                            <td className="mono">{ch.solves_count ?? 0}</td>
                            <td>
                              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn btn-ghost small"
                                  title="Edit challenge, flag, files & hints"
                                  onClick={() => {
                                    setEditingChallenge(ch);
                                    setModalOpen(true);
                                  }}
                                >
                                  <Pencil size={14} />
                                </button>
                                {ch.status === 'published' ? (
                                  <button
                                    type="button"
                                    className="btn btn-ghost small"
                                    title="Unpublish"
                                    onClick={() => handleChallengeStatus(ch, 'draft')}
                                  >
                                    <EyeOff size={14} />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-ghost small"
                                    title="Publish"
                                    onClick={() => handleChallengeStatus(ch, 'published')}
                                  >
                                    <Eye size={14} />
                                  </button>
                                )}
                                {ch.status !== 'archived' && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost small"
                                    title="Archive"
                                    onClick={() => handleChallengeStatus(ch, 'archived')}
                                  >
                                    <Archive size={14} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-danger small"
                                  title="Delete"
                                  onClick={() => handleDeleteChallenge(ch)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2.5: WRITE-UPS REVIEW */}
          {tab === 'writeups' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                className="panel"
                style={{
                  padding: '14px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`btn small ${writeupFilter === st ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setWriteupFilter(st)}
                    >
                      {st === 'pending'
                        ? `PENDING (${pendingWriteupsCount})`
                        : st.toUpperCase()}
                    </button>
                  ))}
                </div>
                <span className="mono text-muted" style={{ fontSize: 11 }}>
                  50% flag + 50% validated write-up
                </span>
              </div>

              {filteredWriteups.length === 0 ? (
                <div className="panel">
                  <EmptyState
                    icon="inbox"
                    title="No write-ups in this view"
                    description="When players submit write-ups after capturing a flag, they will appear here for review."
                  />
                </div>
              ) : (
                filteredWriteups.map((wu) => (
                  <div key={wu.id} className="panel">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                        gap: 12,
                        marginBottom: 14,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 16 }}>{wu.challenge_title}</strong>
                          <span
                            className={`badge ${
                              wu.status === 'approved'
                                ? 'badge-easy'
                                : wu.status === 'rejected'
                                ? 'badge-insane'
                                : 'badge-medium'
                            }`}
                          >
                            {wu.status.toUpperCase()}
                          </span>
                        </div>
                        <div className="mono text-muted" style={{ fontSize: 11, marginTop: 4 }}>
                          Player: <strong style={{ color: 'var(--foreground)' }}>{wu.username}</strong>
                          {wu.email ? ` (${wu.email})` : ''} · Submitted{' '}
                          {new Date(wu.submitted_at).toLocaleString()}
                        </div>
                      </div>
                      <div className="mono" style={{ textAlign: 'right', fontSize: 11.5 }}>
                        <div>
                          Flag paid: <span className="text-primary">{wu.flag_points_awarded} pts</span>
                        </div>
                        <div>
                          Write-up:{' '}
                          <span className="text-secondary-accent">
                            {wu.status === 'approved'
                              ? `+${wu.points_awarded} pts ✓`
                              : `${wu.writeup_points_possible} pts`}
                          </span>
                        </div>
                      </div>
                    </div>

                    {wu.writeup_url && (
                      <div
                        className="row"
                        style={{
                          padding: '10px 14px',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: 'var(--background)',
                          marginBottom: 12,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="text-muted mono" style={{ fontSize: 9.5, marginBottom: 2 }}>
                            NOTION WRITE-UP LINK
                          </div>
                          <a
                            href={wu.writeup_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mono text-primary"
                            style={{
                              fontSize: 12.5,
                              wordBreak: 'break-all',
                              textDecoration: 'underline',
                              textUnderlineOffset: 3,
                            }}
                          >
                            {wu.writeup_url}
                          </a>
                        </div>
                        <a
                          href={wu.writeup_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-outline small"
                        >
                          <ExternalLink size={14} /> Open Notion
                        </a>
                      </div>
                    )}

                    {wu.notes && (
                      <div
                        style={{
                          background: 'var(--background)',
                          border: '1px solid var(--border)',
                          borderRadius: 6,
                          padding: '10px 14px',
                          fontSize: 12.5,
                          lineHeight: 1.65,
                          whiteSpace: 'pre-wrap',
                          marginBottom: 14,
                        }}
                      >
                        {wu.notes}
                      </div>
                    )}

                    {wu.status !== 'approved' ? (
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 10,
                          alignItems: 'center',
                          paddingTop: 12,
                          borderTop: '1px solid var(--border)',
                        }}
                      >
                        <input
                          type="text"
                          className="search-input"
                          style={{ flex: 1, minWidth: 220 }}
                          placeholder="Optional feedback comment (visible to player)..."
                          value={reviewComments[wu.id] ?? wu.reviewer_comment ?? ''}
                          onChange={(e) =>
                            setReviewComments((prev) => ({ ...prev, [wu.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-danger small"
                          disabled={reviewingId === wu.id}
                          onClick={() => handleReviewWriteup(wu, 'rejected')}
                        >
                          <XCircle size={14} /> Décliner
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary small"
                          disabled={reviewingId === wu.id}
                          onClick={() => confirmValidateWriteup(wu)}
                        >
                          {reviewingId === wu.id ? (
                            <span className="spinner" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          Valider (+{wu.writeup_points_possible} pts)
                        </button>
                      </div>
                    ) : (
                      wu.reviewer_comment && (
                        <div className="notice notice-success" style={{ margin: 0 }}>
                          Feedback: {wu.reviewer_comment}
                        </div>
                      )
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: CATEGORIES & AUTHORS */}
          {tab === 'taxonomy' && (
            <div className="admin-grid">
              <div className="panel">
                <h3 style={{ marginBottom: 14 }}>Categories ({categories.length})</h3>
                <form onSubmit={handleCreateCategory} style={{ marginBottom: 18 }}>
                  <div className="field">
                    <label>Category name</label>
                    <input
                      required
                      placeholder="e.g. Web, Crypto, Forensics, Pwn..."
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Description</label>
                    <input
                      placeholder="Short description..."
                      value={catDesc}
                      onChange={(e) => setCatDesc(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <input
                      type="color"
                      value={catColor}
                      onChange={(e) => setCatColor(e.target.value)}
                      style={{ width: 44, height: 38, background: 'transparent', border: '1px solid var(--border)', borderRadius: 6 }}
                    />
                    <button type="submit" className="btn btn-primary small">
                      <Plus size={14} /> Add category
                    </button>
                  </div>
                </form>

                {categories.length === 0 ? (
                  <p className="text-muted">No categories configured yet. Add the 4 competition categories here.</p>
                ) : (
                  categories.map((cat) => (
                    <div key={cat.id} className="row">
                      <div>
                        <span
                          className="badge"
                          style={{
                            color: cat.color,
                            borderColor: `${cat.color}44`,
                            background: `${cat.color}18`,
                          }}
                        >
                          {cat.name}
                        </span>
                        <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                          {cat.description || cat.slug}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger small"
                        onClick={() => handleDeleteCategory(cat)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="panel">
                <h3 style={{ marginBottom: 14 }}>Challenge Authors ({authors.length})</h3>
                <form onSubmit={handleCreateAuthor} style={{ marginBottom: 18 }}>
                  <div className="field">
                    <label>Author name</label>
                    <input
                      required
                      placeholder="Author display name"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Handle (optional)</label>
                    <input
                      className="mono"
                      placeholder="@handle"
                      value={authorHandle}
                      onChange={(e) => setAuthorHandle(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary small">
                    <Plus size={14} /> Add author
                  </button>
                </form>

                {authors.length === 0 ? (
                  <p className="text-muted">No authors added yet.</p>
                ) : (
                  authors.map((a) => (
                    <div key={a.id} className="row">
                      <div>
                        <div style={{ fontWeight: 500 }}>{a.name}</div>
                        <div className="mono text-muted" style={{ fontSize: 11 }}>{a.handle || '—'}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger small"
                        onClick={async () => {
                          await supabase.from('challenge_authors').delete().eq('id', a.id);
                          toast.success('Author deleted.');
                          loadAll();
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 4: COMPETITIONS */}
          {tab === 'competitions' && (
            <div className="admin-grid">
              <div className="panel">
                <h3 style={{ marginBottom: 14 }}>Competitions</h3>
                {competitions.length === 0 ? (
                  <p className="text-muted">No competitions yet.</p>
                ) : (
                  competitions.map((comp) => (
                    <div key={comp.id} className="row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{comp.name}</strong>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <span className={`badge ${comp.is_active ? 'badge-easy' : 'badge-muted'}`}>
                            {comp.is_active ? 'ACTIVE' : 'INACTIVE'}
                          </span>
                          <span className={`badge ${comp.is_visible ? '' : 'badge-muted'}`}>
                            {comp.is_visible ? 'VISIBLE' : 'HIDDEN'}
                          </span>
                        </div>
                      </div>
                      <div className="text-muted mono" style={{ fontSize: 11 }}>
                        {comp.flag_format} · {comp.target_challenges} challenges · {comp.target_categories} categories
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-outline small"
                          onClick={() => toggleCompetitionField(comp, 'is_active')}
                        >
                          {comp.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline small"
                          onClick={() => toggleCompetitionField(comp, 'is_visible')}
                        >
                          {comp.is_visible ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="panel">
                <h3 style={{ marginBottom: 14 }}>Create competition</h3>
                <form onSubmit={handleCreateCompetition}>
                  <div className="field">
                    <label>Competition name</label>
                    <input
                      required
                      placeholder="UCAO Cyber Battle 2"
                      value={compName}
                      onChange={(e) => setCompName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Description</label>
                    <textarea
                      value={compDesc}
                      onChange={(e) => setCompDesc(e.target.value)}
                    />
                  </div>
                  <div className="admin-grid">
                    <div className="field">
                      <label>Flag format</label>
                      <input
                        className="mono"
                        required
                        value={compFlagFmt}
                        onChange={(e) => setCompFlagFmt(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Target challenges</label>
                      <input
                        type="number"
                        min={0}
                        value={compTargetCh}
                        onChange={(e) => setCompTargetCh(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>Target categories</label>
                    <input
                      type="number"
                      min={0}
                      value={compTargetCat}
                      onChange={(e) => setCompTargetCat(Number(e.target.value))}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary small">
                    <Plus size={14} /> Create competition
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 5: PLAYERS */}
          {tab === 'players' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                className="panel"
                style={{
                  padding: '14px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13.5 }}>Your public visibility (admin)</strong>
                  <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
                    Choose whether your account appears on the leaderboard and Players list. Players never see your admin role.
                  </div>
                </div>
                <button
                  type="button"
                  className={`btn small ${profile?.show_on_leaderboard ? 'btn-primary' : 'btn-outline'}`}
                  disabled={togglingVisibility}
                  onClick={async () => {
                    const next = !Boolean(profile?.show_on_leaderboard);
                    setTogglingVisibility(true);
                    try {
                      await adminSetOwnLeaderboardVisibility(next);
                      await refreshProfile();
                      toast.success(
                        next
                          ? 'Visible on leaderboard & Players list (as a regular player).'
                          : 'Hidden from leaderboard & Players list.'
                      );
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Unable to update visibility.');
                    } finally {
                      setTogglingVisibility(false);
                    }
                  }}
                >
                  {togglingVisibility ? (
                    <span className="spinner" />
                  ) : profile?.show_on_leaderboard ? (
                    <Eye size={14} />
                  ) : (
                    <EyeOff size={14} />
                  )}
                  {profile?.show_on_leaderboard ? 'Visible (ON)' : 'Hidden (OFF)'}
                </button>
              </div>
              <div className="panel table-wrap" style={{ padding: 0 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Operator</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Points</th>
                    <th>Solves</th>
                    <th>Submissions</th>
                    <th>Joined</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {players.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.username}</strong>
                        <div className="text-muted" style={{ fontSize: 11 }}>{p.full_name}</div>
                      </td>
                      <td className="mono text-muted" style={{ fontSize: 11 }}>{p.email ?? '—'}</td>
                      <td>
                        <span className={`badge ${p.role === 'admin' ? 'badge-purple' : ''}`}>
                          {p.role.toUpperCase()}
                        </span>
                      </td>
                      <td className="mono text-primary">{p.total_points}</td>
                      <td className="mono">{p.solves_count}</td>
                      <td className="mono">{p.submissions_count}</td>
                      <td className="mono text-muted" style={{ fontSize: 11 }}>
                        {new Date(p.created_at).toLocaleDateString()}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-outline small"
                          disabled={p.id === user?.id}
                          onClick={() => handleRoleToggle(p)}
                        >
                          {p.role === 'admin' ? 'Demote' : 'Make admin'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* TAB: NOTIFICATIONS (Admin Broadcast -> Players) */}
          {tab === 'notifications' && (
            <div className="admin-grid">
              <div className="panel">
                <div className="eyebrow" style={{ marginBottom: 8 }}>
                  <Megaphone size={13} /> BROADCAST
                </div>
                <h3 style={{ marginBottom: 14 }}>Send notification to all players</h3>
                <form onSubmit={handleCreateAnnouncement}>
                  <div className="field">
                    <label htmlFor="ann-title">Title *</label>
                    <input
                      id="ann-title"
                      required
                      maxLength={140}
                      placeholder="e.g. Challenge updated / New wave incoming"
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="ann-level">Type</label>
                    <select
                      id="ann-level"
                      value={annLevel}
                      onChange={(e) => setAnnLevel(e.target.value as AnnouncementLevel)}
                    >
                      <option value="info">Info</option>
                      <option value="challenge">Challenge update / release</option>
                      <option value="warning">Important / Warning</option>
                      <option value="success">Resolved / Good news</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="ann-message">Message *</label>
                    <textarea
                      id="ann-message"
                      required
                      maxLength={2000}
                      style={{ minHeight: 120 }}
                      placeholder="Write the announcement players will receive..."
                      value={annMessage}
                      onChange={(e) => setAnnMessage(e.target.value)}
                    />
                  </div>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 12.5,
                      marginBottom: 16,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={annPinned}
                      onChange={(e) => setAnnPinned(e.target.checked)}
                    />
                    Pin to the top of Notifications
                  </label>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    disabled={sendingAnn}
                  >
                    {sendingAnn ? <span className="spinner" /> : <Send size={15} />}
                    Publish notification
                  </button>
                </form>
              </div>

              <div className="panel">
                <h3 style={{ marginBottom: 14 }}>Published notifications ({announcements.length})</h3>
                {announcements.length === 0 ? (
                  <EmptyState
                    icon="inbox"
                    title="No notifications published yet"
                    description="Announcements you send will appear live for all players."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {announcements.map((ann) => (
                      <div
                        key={ann.id}
                        style={{
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          padding: 14,
                          background: 'var(--background)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 10,
                            flexWrap: 'wrap',
                            marginBottom: 6,
                          }}
                        >
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span
                              className={`badge ${
                                ann.level === 'challenge'
                                  ? 'badge-purple'
                                  : ann.level === 'warning'
                                  ? 'badge-medium'
                                  : ann.level === 'success'
                                  ? 'badge-easy'
                                  : ''
                              }`}
                            >
                              {ann.level.toUpperCase()}
                            </span>
                            {ann.is_pinned && (
                              <span className="badge">
                                <Pin size={10} /> PINNED
                              </span>
                            )}
                            <strong style={{ fontSize: 14 }}>{ann.title}</strong>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-ghost small"
                              title={ann.is_pinned ? 'Unpin' : 'Pin'}
                              onClick={() => handleTogglePin(ann)}
                            >
                              <Pin size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger small"
                              title="Delete"
                              onClick={() => handleDeleteAnnouncement(ann)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <p
                          className="text-muted"
                          style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}
                        >
                          {ann.message}
                        </p>
                        <div className="mono text-muted" style={{ fontSize: 10, marginTop: 8 }}>
                          {new Date(ann.created_at).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: PLAYER SUPPORT MESSAGES */}
          {tab === 'messages' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                className="panel"
                style={{
                  padding: '14px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['open', 'answered', 'resolved', 'all'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`btn small ${msgFilter === st ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setMsgFilter(st)}
                    >
                      {st === 'open' ? `OPEN (${openMessagesCount})` : st.toUpperCase()}
                    </button>
                  ))}
                </div>
                <span className="mono text-muted" style={{ fontSize: 11 }}>
                  Showing {filteredMessages.length} of {supportMessages.length}
                </span>
              </div>

              {filteredMessages.length === 0 ? (
                <div className="panel">
                  <EmptyState
                    icon="inbox"
                    title="No messages in this view"
                    description="Messages sent by players via Notifications → Contacter les admins will appear here."
                  />
                </div>
              ) : (
                filteredMessages.map((msg) => (
                  <div key={msg.id} className="panel">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                        gap: 12,
                        marginBottom: 10,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 16 }}>{msg.subject}</strong>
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
                        <div className="mono text-muted" style={{ fontSize: 11, marginTop: 4 }}>
                          From: <strong style={{ color: 'var(--foreground)' }}>{msg.username}</strong>
                          {msg.email ? ` (${msg.email})` : ''} · {new Date(msg.created_at).toLocaleString()}
                        </div>
                        {msg.challenge_title && (
                          <div className="mono text-secondary-accent" style={{ fontSize: 11, marginTop: 4 }}>
                            Challenge: {msg.challenge_title}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-secondary small"
                          title="Pre-fill a public notification based on this message"
                          onClick={() => handlePublishFromSupport(msg)}
                        >
                          <Megaphone size={13} /> Publier en notif
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger small"
                          title="Delete message"
                          onClick={() => handleDeleteSupportMessage(msg)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div
                      style={{
                        background: 'var(--background)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: '12px 14px',
                        fontSize: 13,
                        lineHeight: 1.65,
                        whiteSpace: 'pre-wrap',
                        marginBottom: 14,
                      }}
                    >
                      {msg.message}
                    </div>

                    <div className="field" style={{ marginBottom: 10 }}>
                      <label htmlFor={`reply-${msg.id}`}>Direct reply to {msg.username}</label>
                      <textarea
                        id={`reply-${msg.id}`}
                        style={{ minHeight: 72, fontSize: 12.5 }}
                        maxLength={2000}
                        placeholder="Write your reply (visible only to this player)..."
                        value={replyDrafts[msg.id] ?? msg.admin_reply ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [msg.id]: e.target.value }))
                        }
                      />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-outline small"
                        disabled={replyingId === msg.id}
                        onClick={() => handleReplySupport(msg, 'resolved')}
                      >
                        <CheckCircle2 size={14} /> Mark resolved
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary small"
                        disabled={replyingId === msg.id}
                        onClick={() => handleReplySupport(msg, 'answered')}
                      >
                        {replyingId === msg.id ? <span className="spinner" /> : <Send size={14} />}
                        Send reply
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 6: SUBMISSIONS */}
          {tab === 'submissions' && (
            <div className="panel table-wrap" style={{ padding: 0 }}>
              {submissions.length === 0 ? (
                <div style={{ padding: 30 }}>
                  <EmptyState
                    title="No submissions yet"
                    description="Player flag submission history will appear here."
                    icon="inbox"
                  />
                </div>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Operator</th>
                      <th>Challenge</th>
                      <th>Submitted flag</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {submissions.map((sub) => (
                      <tr key={sub.id}>
                        <td className="mono text-muted" style={{ fontSize: 11 }}>
                          {new Date(sub.created_at).toLocaleString()}
                        </td>
                        <td style={{ fontWeight: 500 }}>{sub.profile?.username ?? '—'}</td>
                        <td>{sub.challenge?.title ?? sub.challenge_id}</td>
                        <td className="mono" style={{ fontSize: 12 }}>{sub.submitted_flag}</td>
                        <td>
                          <span className={`badge ${sub.is_correct ? 'badge-easy' : 'badge-insane'}`}>
                            {sub.is_correct ? 'CORRECT' : 'INCORRECT'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}

      {user && (
        <AdminChallengeModal
          open={modalOpen}
          challenge={editingChallenge}
          flagStatus={editingChallenge ? flagStatuses.get(editingChallenge.id) : undefined}
          competitions={competitions}
          categories={categories}
          authors={authors}
          adminUserId={user.id}
          onClose={() => setModalOpen(false)}
          onSaved={loadAll}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive ?? true}
        loading={confirmLoading}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmLoading(true);
          try {
            await confirmState.onConfirm();
            setConfirmState(null);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Action failed.');
          } finally {
            setConfirmLoading(false);
          }
        }}
      />
    </main>
  );
}

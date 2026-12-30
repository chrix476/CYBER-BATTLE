import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Flag,
  FolderKanban,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import {
  adminReviewWriteup,
  adminSetUserRole,
  fetchAdminFlagStatus,
  fetchAdminPlayers,
  fetchAdminStats,
  fetchAdminSubmissions,
  fetchAdminWriteups,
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
  AdminWriteupRow,
  Category,
  Challenge,
  ChallengeAuthor,
  ChallengeStatus,
  Competition,
  FlagStatusRow,
  SubmissionRecord,
  WriteupStatus,
} from '@/types/database';

type Tab = 'overview' | 'challenges' | 'writeups' | 'taxonomy' | 'competitions' | 'players' | 'submissions';

export function AdminPage() {
  const { user } = useAuth();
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

  // Modals & confirmations
  const [modalOpen, setModalOpen] = useState(false);
  const [editingChallenge, setEditingChallenge] = useState<Challenge | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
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
      const [s, chs, flags, cats, auths, comps, pls, subs, wus] = await Promise.all([
        fetchAdminStats().catch(() => null),
        fetchChallenges({ includeUnpublished: true }).catch(() => []),
        fetchAdminFlagStatus().catch(() => new Map<string, FlagStatusRow>()),
        fetchCategories().catch(() => []),
        fetchAuthors().catch(() => []),
        fetchCompetitions().catch(() => []),
        fetchAdminPlayers().catch(() => []),
        fetchAdminSubmissions(100).catch(() => []),
        fetchAdminWriteups().catch(() => []),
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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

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
      description: 'This will permanently delete the challenge, its hashed flag, attached files metadata, hints, and associated solves.',
      onConfirm: async () => {
        const { error } = await supabase.from('challenges').delete().eq('id', ch.id);
        if (error) throw error;
        toast.success('Challenge deleted.');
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
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to review write-up.');
    } finally {
      setReviewingId(null);
    }
  };

  const pendingWriteupsCount = writeups.filter((w) => w.status === 'pending').length;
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
                          onClick={() => handleReviewWriteup(wu, 'approved')}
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

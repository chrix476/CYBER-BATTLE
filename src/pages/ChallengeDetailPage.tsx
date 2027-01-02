import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileText,
  Flag,
  Lightbulb,
  Lock,
  MessageSquare,
  Terminal,
  Unlock,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fetchChallengeById,
  fetchOwnWriteup,
  getChallengeFileDownloadUrl,
  submitFlag,
  submitWriteup,
  unlockHint,
} from '@/lib/api';
import {
  difficultyBadgeClass,
  flagSchema,
  formatBytes,
  normalizeNotionUrl,
  splitChallengePoints,
  validateNotionUrl,
} from '@/lib/validators';
import { useAuth } from '@/contexts/AuthContext';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { Challenge, ChallengeFile, ChallengeHint, ChallengeWriteup, FlagSubmitResult } from '@/types/database';

export function ChallengeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [flagInput, setFlagInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<FlagSubmitResult | null>(null);
  const [openHints, setOpenHints] = useState<Record<string, boolean>>({});
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [hintToUnlock, setHintToUnlock] = useState<ChallengeHint | null>(null);
  const [unlockingHint, setUnlockingHint] = useState(false);

  // Write-up submission state
  const [writeup, setWriteup] = useState<ChallengeWriteup | null>(null);
  const [writeupUrl, setWriteupUrl] = useState('');
  const [writeupNotes, setWriteupNotes] = useState('');
  const [submittingWriteup, setSubmittingWriteup] = useState(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      fetchChallengeById(id, user?.id),
      user?.id ? fetchOwnWriteup(user.id, id) : Promise.resolve(null),
    ])
      .then(([ch, wu]) => {
        if (!active) return;
        setChallenge(ch);
        setWriteup(wu);
        setWriteupUrl(wu?.writeup_url ?? '');
        setWriteupNotes(wu?.notes ?? '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load challenge.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, user?.id]);

  const handleFlagSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    const parsed = flagSchema.safeParse({ flag: flagInput });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Enter a valid flag.');
      return;
    }

    setSubmitting(true);
    setSubmitResult(null);
    try {
      const result = await submitFlag(challenge.id, parsed.data.flag);
      setSubmitResult(result);

      if (result.status === 'correct') {
        toast.success(result.message);
        setFlagInput('');
        setChallenge((prev) =>
          prev
            ? {
                ...prev,
                is_solved: true,
                solves_count: (prev.solves_count ?? 0) + 1,
              }
            : prev
        );
      } else if (result.status === 'already_solved') {
        toast.info(result.message);
      } else {
        toast.error(result.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Flag submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWriteupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !challenge) return;
    const normalizedUrl = normalizeNotionUrl(writeupUrl);
    const urlError = validateNotionUrl(normalizedUrl);
    if (urlError) {
      toast.error(urlError);
      return;
    }

    setSubmittingWriteup(true);
    try {
      const res = await submitWriteup({
        challengeId: challenge.id,
        writeupUrl: normalizedUrl,
        notes: writeupNotes,
      });
      toast.success(res.message);
      const refreshed = await fetchOwnWriteup(user.id, challenge.id);
      setWriteup(refreshed);
      if (refreshed) {
        setWriteupUrl(refreshed.writeup_url);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit write-up.');
    } finally {
      setSubmittingWriteup(false);
    }
  };

  const handleCopy = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(`${label} copied!`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      toast.error('Unable to copy to clipboard.');
    }
  };

  const handleConfirmUnlockHint = async () => {
    if (!hintToUnlock) return;
    setUnlockingHint(true);
    try {
      const res = await unlockHint(hintToUnlock.id);
      setChallenge((prev) =>
        prev
          ? {
              ...prev,
              hints: prev.hints?.map((h) =>
                h.id === hintToUnlock.id ? { ...h, content: res.content, is_unlocked: true } : h
              ),
            }
          : prev
      );
      setOpenHints((prev) => ({ ...prev, [hintToUnlock.id]: true }));
      toast.success(
        res.already_unlocked ? 'Hint opened.' : `Hint unlocked! -${res.cost} pts deducted.`
      );
      setHintToUnlock(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to unlock hint.');
    } finally {
      setUnlockingHint(false);
    }
  };

  const handleDownload = async (file: ChallengeFile) => {
    if (!user) {
      toast.error('Please log in to download challenge files.');
      return;
    }
    setDownloadingId(file.id);
    try {
      const url = await getChallengeFileDownloadUrl(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.file_name;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(`Downloading ${file.file_name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading) {
    return (
      <main className="shell page-main" style={{ display: 'grid', placeItems: 'center' }}>
        <span className="spinner" />
      </main>
    );
  }

  if (error || !challenge) {
    return (
      <main className="shell page-main">
        <div className="panel" style={{ maxWidth: 560, margin: '20px auto', textAlign: 'center' }}>
          <h2>Challenge unavailable</h2>
          <p className="text-muted" style={{ margin: '12px 0 22px' }}>
            {error ?? 'This challenge does not exist or has not been published yet.'}
          </p>
          <Link to="/challenges" className="btn btn-outline small">
            <ArrowLeft size={15} /> Back to arena
          </Link>
        </div>
      </main>
    );
  }

  const flagFormat = challenge.flag_format_override || challenge.competition?.flag_format || 'UCAO{...}';

  return (
    <main className="shell page-main">
      <div style={{ marginBottom: 20 }}>
        <Link to="/challenges" className="text-link">
          <ArrowLeft size={15} /> Back to challenges
        </Link>
      </div>

      <div className="page-heading" style={{ display: 'block' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <span
            className="badge"
            style={
              challenge.category?.color
                ? {
                    color: challenge.category.color,
                    borderColor: `${challenge.category.color}44`,
                    background: `${challenge.category.color}18`,
                  }
                : undefined
            }
          >
            {challenge.category?.name ?? 'General'}
          </span>
          <span className={difficultyBadgeClass(challenge.difficulty)}>{challenge.difficulty}</span>
          <span className="badge badge-purple">{challenge.points} pts</span>
          {challenge.is_solved && (
            <span className="badge badge-easy">
              <CheckCircle2 size={12} /> SOLVED
            </span>
          )}
          {challenge.status !== 'published' && (
            <span className="badge badge-muted">{challenge.status.toUpperCase()}</span>
          )}
        </div>
        <h1>{challenge.title}</h1>
        <div
          className="text-muted mono"
          style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 12, marginTop: 10 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <UserIcon size={13} /> Author: {challenge.author?.name ?? 'UCAO CYBER BATTLE'}
          </span>
          <span>{challenge.solves_count ?? 0} solves</span>
          <span>{challenge.competition?.name ?? 'UCAO Cyber Battle'}</span>
        </div>
      </div>

      <div className="detail-grid">
        {/* Left: Description, Connection Info, Files, Hints */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="panel markdown">
            {challenge.description_md ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                {challenge.description_md}
              </ReactMarkdown>
            ) : (
              <p className="text-muted">No description provided yet.</p>
            )}
          </div>

          {challenge.connection_info && (
            <div className="panel">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <div className="eyebrow">
                  <Terminal size={13} /> CONNECTION INFO
                </div>
                <button
                  type="button"
                  className="btn btn-outline small"
                  onClick={() => handleCopy('conn', challenge.connection_info, 'Connection info')}
                >
                  {copiedKey === 'conn' ? <Check size={13} /> : <Copy size={13} />}
                  {copiedKey === 'conn' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre
                className="mono"
                style={{
                  background: 'var(--hero-shadow)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  padding: 14,
                  margin: 0,
                  overflowX: 'auto',
                  fontSize: 13,
                  color: 'var(--primary)',
                }}
              >
                {challenge.connection_info}
              </pre>
            </div>
          )}

          {challenge.files && challenge.files.length > 0 && (
            <div className="panel">
              <div className="eyebrow" style={{ marginBottom: 14 }}>
                <FileArchive size={13} /> ATTACHED FILES ({challenge.files.length})
              </div>
              <div>
                {challenge.files.map((file) => (
                  <div key={file.id} className="row" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <div className="mono" style={{ fontSize: 13, fontWeight: 500 }}>
                        {file.file_name}
                      </div>
                      <div
                        className="text-muted mono"
                        style={{ fontSize: 10, marginTop: 3, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                      >
                        <span>{formatBytes(file.size_bytes)}</span>
                        {file.sha256 && (
                          <button
                            type="button"
                            onClick={() => handleCopy(`sha-${file.id}`, file.sha256, 'SHA-256')}
                            className="mono text-muted"
                            style={{
                              background: 'transparent',
                              border: 0,
                              padding: 0,
                              fontSize: 10,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              cursor: 'pointer',
                            }}
                            title="Copy full SHA-256 checksum"
                          >
                            <span>· SHA256: {file.sha256.slice(0, 14)}…</span>
                            {copiedKey === `sha-${file.id}` ? <Check size={11} className="text-success" /> : <Copy size={11} />}
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline small"
                      disabled={downloadingId === file.id}
                      onClick={() => handleDownload(file)}
                    >
                      {downloadingId === file.id ? (
                        <span className="spinner" />
                      ) : (
                        <Download size={14} />
                      )}
                      Download
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {challenge.hints && challenge.hints.length > 0 && (
            <div className="panel">
              <div className="eyebrow" style={{ marginBottom: 12 }}>
                <Lightbulb size={13} /> HINTS ({challenge.hints.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {challenge.hints.map((hint, idx) => {
                  const isLockedPaid = hint.point_cost > 0 && !hint.is_unlocked;
                  const isOpen = Boolean(openHints[hint.id]) && !isLockedPaid;
                  return (
                    <div
                      key={hint.id}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        background: 'var(--background)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (isLockedPaid) {
                            if (!user) {
                              toast.error('Log in to unlock paid hints.');
                              return;
                            }
                            setHintToUnlock(hint);
                            return;
                          }
                          setOpenHints((prev) => ({ ...prev, [hint.id]: !prev[hint.id] }));
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '12px 14px',
                          background: 'transparent',
                          border: 0,
                          color: 'var(--foreground)',
                          fontSize: 13,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {hint.title || `Hint ${idx + 1}`}
                          {hint.point_cost > 0 ? (
                            hint.is_unlocked ? (
                              <span className="badge badge-easy">
                                <Unlock size={10} /> UNLOCKED ({hint.point_cost} pts)
                              </span>
                            ) : (
                              <span className="badge badge-medium">
                                <Lock size={10} /> Unlock (-{hint.point_cost} pts)
                              </span>
                            )
                          ) : (
                            <span className="badge badge-muted">FREE</span>
                          )}
                        </span>
                        {isLockedPaid ? (
                          <Lock size={14} className="text-muted" />
                        ) : isOpen ? (
                          <ChevronUp size={15} />
                        ) : (
                          <ChevronDown size={15} />
                        )}
                      </button>
                      {isOpen && hint.content && (
                        <div
                          className="markdown"
                          style={{
                            padding: '12px 14px 14px',
                            borderTop: '1px solid var(--border)',
                            fontSize: 13,
                          }}
                        >
                          <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                            {hint.content}
                          </ReactMarkdown>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Flag Submission & Write-up Cards */}
        <div style={{ position: 'sticky', top: 96, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {(() => {
            const { flagPoints, writeupPoints } = splitChallengePoints(challenge.points);
            return (
              <>
                <div className="panel">
                  <div className="eyebrow" style={{ marginBottom: 10 }}>
                    <Flag size={13} /> STEP 1 · FLAG SUBMISSION
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: 8,
                      marginBottom: 6,
                    }}
                  >
                    <h3>Capture the Flag</h3>
                    <span className="badge">{flagPoints} pts</span>
                  </div>
                  <p className="text-muted" style={{ margin: '0 0 14px', fontSize: 12.5, lineHeight: 1.6 }}>
                    Flag format: <code className="mono text-primary">{flagFormat}</code>
                  </p>

                  {/* 50/50 Split indicator */}
                  <div
                    className="mono"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                      marginBottom: 16,
                      padding: 10,
                      borderRadius: 6,
                      background: 'var(--background)',
                      border: '1px solid var(--border)',
                      fontSize: 10.5,
                    }}
                  >
                    <div>
                      <span className="text-muted">FLAG: </span>
                      <strong className={challenge.is_solved ? 'text-success' : 'text-primary'}>
                        {flagPoints} pts {challenge.is_solved ? '✓' : ''}
                      </strong>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span className="text-muted">WRITE-UP: </span>
                      <strong
                        className={writeup?.status === 'approved' ? 'text-success' : 'text-secondary-accent'}
                      >
                        {writeupPoints} pts {writeup?.status === 'approved' ? '✓' : ''}
                      </strong>
                    </div>
                  </div>

                  {challenge.is_solved && (
                    <div className="notice notice-success" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                      <span>
                        Flag validated (+{flagPoints} pts). Submit your write-up below to earn the remaining {writeupPoints} pts!
                      </span>
                    </div>
                  )}

                  {user ? (
                    <form onSubmit={handleFlagSubmit}>
                      <div className="field">
                        <label htmlFor="flag-input">Submitted flag</label>
                        <input
                          id="flag-input"
                          name="flag"
                          type="text"
                          className="mono"
                          placeholder="Enter your flag here..."
                          value={flagInput}
                          onChange={(e) => setFlagInput(e.target.value)}
                          disabled={submitting || challenge.is_solved}
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={256}
                        />
                      </div>
                      <button
                        type="submit"
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                        disabled={submitting || challenge.is_solved}
                      >
                        {submitting && <span className="spinner" />}
                        {challenge.is_solved ? 'FLAG ACCEPTED' : `SUBMIT FLAG (+${flagPoints} PTS)`}
                      </button>
                    </form>
                  ) : (
                    <div>
                      <div className="notice notice-info">
                        Log in or register an account to submit flags, upload write-ups, and appear on the leaderboard.
                      </div>
                      <Link to="/login" className="btn btn-primary" style={{ width: '100%' }}>
                        Log in to submit
                      </Link>
                    </div>
                  )}

                  {submitResult && (
                    <div
                      role="status"
                      className={`notice ${
                        submitResult.status === 'correct'
                          ? 'notice-success'
                          : submitResult.status === 'already_solved'
                          ? 'notice-info'
                          : submitResult.status === 'rate_limited'
                          ? 'notice-warning'
                          : 'notice-error'
                      }`}
                      style={{ marginTop: 14 }}
                    >
                      {submitResult.message}
                    </div>
                  )}

                  <div
                    className="text-muted mono"
                    style={{
                      marginTop: 16,
                      paddingTop: 12,
                      borderTop: '1px solid var(--border)',
                      fontSize: 10,
                      lineHeight: 1.7,
                    }}
                  >
                    <div>TOTAL: {challenge.points} pts ({flagPoints} flag + {writeupPoints} write-up)</div>
                    <div>RATE LIMIT: 10 attempts / min</div>
                  </div>
                </div>

                {/* Write-up Submission Card */}
                <div className="panel">
                  <div className="eyebrow" style={{ marginBottom: 10 }}>
                    <FileText size={13} /> STEP 2 · WRITE-UP
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <h3>Submit Write-up</h3>
                    <span className="badge badge-purple">{writeupPoints} pts</span>
                  </div>

                  {!user ? (
                    <p className="text-muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6 }}>
                      Log in to upload your write-up after capturing the flag.
                    </p>
                  ) : !challenge.is_solved ? (
                    <div className="notice" style={{ display: 'flex', gap: 10, alignItems: 'center', margin: 0 }}>
                      <Lock size={16} style={{ flexShrink: 0 }} className="text-muted" />
                      <span className="text-muted">
                        Capture the flag first to unlock write-up submission and earn the remaining {writeupPoints} pts.
                      </span>
                    </div>
                  ) : (
                    <>
                      {writeup?.status === 'pending' && (
                        <div className="notice notice-warning" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <Clock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                          <div>
                            <strong>Pending admin review</strong>
                            <div style={{ fontSize: 11.5, marginTop: 2 }}>
                              Submitted {new Date(writeup.submitted_at).toLocaleString()}. An admin will validate or decline it to award +{writeupPoints} pts.
                            </div>
                          </div>
                        </div>
                      )}

                      {writeup?.status === 'approved' && (
                        <div className="notice notice-success" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                          <div>
                            <strong>Write-up validated! +{writeup.points_awarded} pts awarded</strong>
                            {writeup.reviewer_comment && (
                              <div style={{ fontSize: 11.5, marginTop: 4 }}>
                                Admin note: {writeup.reviewer_comment}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {writeup?.status === 'rejected' && (
                        <div className="notice notice-error" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <XCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                          <div>
                            <strong>Write-up declined</strong>
                            {writeup.reviewer_comment && (
                              <div style={{ fontSize: 11.5, marginTop: 4 }}>
                                Reason: {writeup.reviewer_comment}
                              </div>
                            )}
                            <div style={{ fontSize: 11.5, marginTop: 4 }}>
                              Update your document below and resubmit for review.
                            </div>
                          </div>
                        </div>
                      )}

                      {writeup?.writeup_url && (
                        <div
                          className="row"
                          style={{
                            marginBottom: 12,
                            padding: '10px 12px',
                            borderRadius: 6,
                            border: '1px solid var(--border)',
                            background: 'var(--background)',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="text-muted mono" style={{ fontSize: 9.5, marginBottom: 2 }}>
                              SUBMITTED NOTION LINK
                            </div>
                            <div
                              className="mono"
                              style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >
                              {writeup.writeup_url}
                            </div>
                          </div>
                          <a
                            href={writeup.writeup_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-outline small"
                            title="Open Notion page"
                          >
                            <ExternalLink size={13} />
                          </a>
                        </div>
                      )}

                      {writeup?.status !== 'approved' && (
                        <form onSubmit={handleWriteupSubmit}>
                          <div className="field">
                            <label htmlFor="writeup-url">Notion write-up link *</label>
                            <input
                              id="writeup-url"
                              type="text"
                              inputMode="url"
                              required
                              className="mono"
                              maxLength={1000}
                              placeholder="https://notion.so/... ou https://xxx.notion.site/..."
                              value={writeupUrl}
                              onChange={(e) => setWriteupUrl(e.target.value)}
                            />
                            <small>All Notion links are accepted (notion.so, *.notion.site, notion.com, etc.). Make sure your page is shared so admins can read it.</small>
                          </div>

                          <div className="field">
                            <label htmlFor="writeup-notes">Notes / summary (optional)</label>
                            <textarea
                              id="writeup-notes"
                              style={{ minHeight: 74, fontSize: 12.5 }}
                              maxLength={4000}
                              placeholder="Optional short note for the reviewers..."
                              value={writeupNotes}
                              onChange={(e) => setWriteupNotes(e.target.value)}
                            />
                          </div>

                          <button
                            type="submit"
                            className="btn btn-secondary"
                            style={{ width: '100%' }}
                            disabled={submittingWriteup}
                          >
                            {submittingWriteup && <span className="spinner" />}
                            {writeup?.status === 'pending'
                              ? 'UPDATE NOTION LINK'
                              : writeup?.status === 'rejected'
                              ? 'RESUBMIT NOTION LINK'
                              : 'SUBMIT WRITE-UP LINK'}
                          </button>
                        </form>
                      )}
                    </>
                  )}
                </div>

                <Link
                  to={`/notifications?tab=support&challenge=${challenge.id}`}
                  className="btn btn-outline small"
                  style={{ width: '100%' }}
                >
                  <MessageSquare size={14} /> Un problème ? Contacter les admins
                </Link>
              </>
            );
          })()}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(hintToUnlock)}
        title={`Unlock "${hintToUnlock?.title || 'Hint'}"?`}
        description={`Unlocking this hint will permanently deduct ${hintToUnlock?.point_cost ?? 0} pts from your total score.`}
        confirmLabel={`Unlock (-${hintToUnlock?.point_cost ?? 0} pts)`}
        destructive={false}
        loading={unlockingHint}
        onCancel={() => setHintToUnlock(null)}
        onConfirm={handleConfirmUnlockHint}
      />
    </main>
  );
}

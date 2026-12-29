import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileArchive,
  Flag,
  Lightbulb,
  Terminal,
  User as UserIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { fetchChallengeById, getChallengeFileDownloadUrl, submitFlag } from '@/lib/api';
import { difficultyBadgeClass, flagSchema, formatBytes } from '@/lib/validators';
import { useAuth } from '@/contexts/AuthContext';
import type { Challenge, ChallengeFile, FlagSubmitResult } from '@/types/database';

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

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchChallengeById(id, user?.id)
      .then((ch) => {
        if (!active) return;
        setChallenge(ch);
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

  const flagFormat = challenge.flag_format_override || challenge.competition?.flag_format || 'IPNET{...}';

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
            <UserIcon size={13} /> Author: {challenge.author?.name ?? 'IPNET CYBER BATTLE'}
          </span>
          <span>{challenge.solves_count ?? 0} solves</span>
          <span>{challenge.competition?.name ?? 'IPNET Cyber Battle 1'}</span>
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
              <div className="eyebrow" style={{ marginBottom: 10 }}>
                <Terminal size={13} /> CONNECTION INFO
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
                      <div className="text-muted mono" style={{ fontSize: 10, marginTop: 3 }}>
                        {formatBytes(file.size_bytes)}
                        {file.sha256 ? ` · SHA256: ${file.sha256.slice(0, 14)}…` : ''}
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
                  const isOpen = Boolean(openHints[hint.id]);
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
                        onClick={() =>
                          setOpenHints((prev) => ({ ...prev, [hint.id]: !prev[hint.id] }))
                        }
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
                        <span>
                          {hint.title || `Hint ${idx + 1}`}
                          {hint.point_cost > 0 && (
                            <span className="badge badge-muted" style={{ marginLeft: 8 }}>
                              {hint.point_cost} pts cost
                            </span>
                          )}
                        </span>
                        {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                      {isOpen && (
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

        {/* Right: Flag Submission Card */}
        <div style={{ position: 'sticky', top: 96 }}>
          <div className="panel">
            <div className="eyebrow" style={{ marginBottom: 10 }}>
              <Flag size={13} /> FLAG SUBMISSION
            </div>
            <h3 style={{ marginBottom: 6 }}>Capture the Flag</h3>
            <p className="text-muted" style={{ margin: '0 0 18px', fontSize: 12.5, lineHeight: 1.6 }}>
              Flag format: <code className="mono text-primary">{flagFormat}</code>
            </p>

            {challenge.is_solved && (
              <div className="notice notice-success" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <CheckCircle2 size={18} />
                <span>You have already solved this challenge and earned its points.</span>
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
                  {challenge.is_solved ? 'CHALLENGE SOLVED' : 'SUBMIT FLAG'}
                </button>
              </form>
            ) : (
              <div>
                <div className="notice notice-info">
                  Log in or register an account to submit flags, download files, and appear on the leaderboard.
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
                marginTop: 18,
                paddingTop: 14,
                borderTop: '1px solid var(--border)',
                fontSize: 10.5,
                lineHeight: 1.7,
              }}
            >
              <div>POINTS: {challenge.points} ({challenge.scoring_mode.toUpperCase()})</div>
              <div>RATE LIMIT: 10 attempts / min</div>
              <div>VALIDATION: Server-side secure RPC</div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

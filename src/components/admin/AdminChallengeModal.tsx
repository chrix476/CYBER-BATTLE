import { useEffect, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import {
  Eye,
  FileArchive,
  KeyRound,
  Lightbulb,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import {
  adminCreateHint,
  adminDeleteChallengeFile,
  adminDeleteHint,
  adminReplaceChallengeFile,
  adminSetChallengeFlag,
  adminUploadChallengeFile,
} from '@/lib/api';
import { challengeSchema, formatBytes, slugify, validateChallengeFile } from '@/lib/validators';
import type {
  Category,
  Challenge,
  ChallengeAuthor,
  ChallengeDifficulty,
  ChallengeFile,
  ChallengeHint,
  ChallengeStatus,
  Competition,
  FlagStatusRow,
  ScoringMode,
} from '@/types/database';

interface Props {
  open: boolean;
  challenge: Challenge | null;
  flagStatus?: FlagStatusRow;
  competitions: Competition[];
  categories: Category[];
  authors: ChallengeAuthor[];
  adminUserId: string;
  onClose: () => void;
  onSaved: () => void;
}

export function AdminChallengeModal({
  open,
  challenge,
  flagStatus,
  competitions,
  categories,
  authors,
  adminUserId,
  onClose,
  onSaved,
}: Props) {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [summary, setSummary] = useState('');
  const [descriptionMd, setDescriptionMd] = useState('');
  const [competitionId, setCompetitionId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [authorId, setAuthorId] = useState('');
  const [difficulty, setDifficulty] = useState<ChallengeDifficulty>('Easy');
  const [points, setPoints] = useState(100);
  const [scoringMode, setScoringMode] = useState<ScoringMode>('fixed');
  const [status, setStatus] = useState<ChallengeStatus>('draft');
  const [isFeatured, setIsFeatured] = useState(false);
  const [flagFormatOverride, setFlagFormatOverride] = useState('');
  const [connectionInfo, setConnectionInfo] = useState('');

  // Flag management (never reads back expected flag from server!)
  const [newFlag, setNewFlag] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(true);

  // Files & Hints (loaded for existing challenge)
  const [files, setFiles] = useState<ChallengeFile[]>([]);
  const [hints, setHints] = useState<ChallengeHint[]>([]);
  const [hintTitle, setHintTitle] = useState('');
  const [hintContent, setHintContent] = useState('');
  const [hintCost, setHintCost] = useState(0);

  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (challenge) {
      setTitle(challenge.title);
      setSlug(challenge.slug);
      setSlugTouched(true);
      setSummary(challenge.summary);
      setDescriptionMd(challenge.description_md);
      setCompetitionId(challenge.competition_id);
      setCategoryId(challenge.category_id ?? '');
      setAuthorId(challenge.author_id ?? '');
      setDifficulty(challenge.difficulty);
      setPoints(challenge.points);
      setScoringMode(challenge.scoring_mode);
      setStatus(challenge.status);
      setIsFeatured(challenge.is_featured);
      setFlagFormatOverride(challenge.flag_format_override ?? '');
      setConnectionInfo(challenge.connection_info ?? '');
      setCaseSensitive(flagStatus?.case_sensitive ?? true);
      setNewFlag('');

      Promise.all([
        supabase.from('challenge_files').select('*').eq('challenge_id', challenge.id).order('created_at'),
        supabase.from('challenge_hints').select('*').eq('challenge_id', challenge.id).order('sort_order'),
      ]).then(([fRes, hRes]) => {
        setFiles((fRes.data ?? []) as ChallengeFile[]);
        setHints((hRes.data ?? []) as ChallengeHint[]);
      });
    } else {
      const defaultComp = competitions.find((c) => c.is_active) ?? competitions[0];
      setTitle('');
      setSlug('');
      setSlugTouched(false);
      setSummary('');
      setDescriptionMd('');
      setCompetitionId(defaultComp?.id ?? '');
      setCategoryId(categories[0]?.id ?? '');
      setAuthorId(authors[0]?.id ?? '');
      setDifficulty('Easy');
      setPoints(100);
      setScoringMode('fixed');
      setStatus('draft');
      setIsFeatured(false);
      setFlagFormatOverride('');
      setConnectionInfo('');
      setNewFlag('');
      setCaseSensitive(true);
      setFiles([]);
      setHints([]);
    }
    setPreviewMode(false);
  }, [open, challenge, flagStatus, competitions, categories, authors]);

  if (!open) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = challengeSchema.safeParse({
      competition_id: competitionId,
      category_id: categoryId || null,
      author_id: authorId || null,
      title,
      slug,
      summary,
      description_md: descriptionMd,
      difficulty,
      points,
      scoring_mode: scoringMode,
      status,
      is_featured: isFeatured,
      flag_format_override: flagFormatOverride.trim() || null,
      connection_info: connectionInfo.trim(),
    });

    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Check form fields.');
      return;
    }

    setSaving(true);
    try {
      let targetId = challenge?.id;
      const dbPayload = {
        ...parsed.data,
        published_at:
          parsed.data.status === 'published'
            ? challenge?.published_at ?? new Date().toISOString()
            : challenge?.published_at ?? null,
      };

      if (challenge) {
        const { error } = await supabase.from('challenges').update(dbPayload).eq('id', challenge.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('challenges')
          .insert({ ...dbPayload, created_by: adminUserId })
          .select('id')
          .single();
        if (error) throw error;
        targetId = data.id;
      }

      if (targetId && newFlag.trim().length > 0) {
        await adminSetChallengeFlag(targetId, newFlag.trim(), caseSensitive);
      }

      toast.success(challenge ? 'Challenge updated.' : 'Challenge created.');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save challenge.');
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (selected: FileList | null) => {
    if (!selected || !challenge) return;
    const list = Array.from(selected);
    for (const f of list) {
      const errMsg = validateChallengeFile(f);
      if (errMsg) {
        toast.error(errMsg);
        return;
      }
    }

    setUploadingFiles(true);
    try {
      const uploaded: ChallengeFile[] = [];
      for (const f of list) {
        const row = await adminUploadChallengeFile(challenge.id, f, adminUserId);
        uploaded.push(row);
      }
      setFiles((prev) => [...prev, ...uploaded]);
      toast.success(`${uploaded.length} file(s) uploaded.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleReplaceFile = async (existing: ChallengeFile, file: File | undefined) => {
    if (!file) return;
    const errMsg = validateChallengeFile(file);
    if (errMsg) {
      toast.error(errMsg);
      return;
    }
    setUploadingFiles(true);
    try {
      const next = await adminReplaceChallengeFile(existing, file, adminUserId);
      setFiles((prev) => prev.map((f) => (f.id === existing.id ? next : f)));
      toast.success(`Replaced with ${next.file_name}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Replace failed.');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleDeleteFile = async (file: ChallengeFile) => {
    try {
      await adminDeleteChallengeFile(file);
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      toast.success('File deleted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleAddHint = async () => {
    if (!challenge || !hintContent.trim()) {
      toast.error('Enter hint content.');
      return;
    }
    try {
      const created = await adminCreateHint({
        challenge_id: challenge.id,
        title: hintTitle.trim() || `Hint ${hints.length + 1}`,
        content: hintContent.trim(),
        point_cost: Math.max(0, Number(hintCost) || 0),
        sort_order: hints.length,
      });
      setHints((prev) => [...prev, created]);
      setHintTitle('');
      setHintContent('');
      setHintCost(0);
      toast.success('Hint added.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add hint.');
    }
  };

  const handleDeleteHint = async (hintId: string) => {
    try {
      await adminDeleteHint(hintId);
      setHints((prev) => prev.filter((h) => h.id !== hintId));
      toast.success('Hint removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete hint.');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card modal-card-wide">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 20,
          }}
        >
          <div>
            <div className="eyebrow">{challenge ? 'EDIT CHALLENGE' : 'NEW CHALLENGE'}</div>
            <h2 style={{ marginTop: 6, fontSize: 22 }}>
              {challenge ? challenge.title : 'Create challenge'}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost small" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="admin-grid">
            <div className="field">
              <label htmlFor="ch-title">Title *</label>
              <input
                id="ch-title"
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (!slugTouched) setSlug(slugify(e.target.value));
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="ch-slug">Slug *</label>
              <input
                id="ch-slug"
                required
                className="mono"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(slugify(e.target.value));
                }}
              />
            </div>
          </div>

          <div className="admin-grid">
            <div className="field">
              <label htmlFor="ch-comp">Competition *</label>
              <select
                id="ch-comp"
                required
                value={competitionId}
                onChange={(e) => setCompetitionId(e.target.value)}
              >
                <option value="">Select competition...</option>
                {competitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ch-cat">Category</label>
              <select id="ch-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="admin-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
            <div className="field">
              <label htmlFor="ch-diff">Difficulty</label>
              <select
                id="ch-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as ChallengeDifficulty)}
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
                <option value="Insane">Insane</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ch-pts">Points *</label>
              <input
                id="ch-pts"
                type="number"
                min={1}
                max={10000}
                required
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor="ch-status">Status</label>
              <select
                id="ch-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ChallengeStatus)}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ch-author">Author</label>
              <select id="ch-author" value={authorId} onChange={(e) => setAuthorId(e.target.value)}>
                <option value="">None</option>
                {authors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="ch-summary">Short summary (shown on catalog card)</label>
            <input
              id="ch-summary"
              maxLength={280}
              placeholder="Brief teaser without spoilers..."
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="ch-desc">Description (Markdown supported)</label>
              <button
                type="button"
                className="btn btn-ghost small"
                onClick={() => setPreviewMode((v) => !v)}
              >
                <Eye size={13} /> {previewMode ? 'Edit Markdown' : 'Preview'}
              </button>
            </div>
            {previewMode ? (
              <div
                className="panel markdown"
                style={{ minHeight: 150, background: 'var(--background)' }}
              >
                {descriptionMd ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                    {descriptionMd}
                  </ReactMarkdown>
                ) : (
                  <span className="text-muted">Nothing to preview.</span>
                )}
              </div>
            ) : (
              <textarea
                id="ch-desc"
                className="mono"
                style={{ minHeight: 150, fontSize: 12.5 }}
                placeholder="Write challenge instructions in Markdown (headings, code blocks, lists, links, images)..."
                value={descriptionMd}
                onChange={(e) => setDescriptionMd(e.target.value)}
              />
            )}
          </div>

          <div className="admin-grid">
            <div className="field">
              <label htmlFor="ch-conn">Connection info (optional)</label>
              <input
                id="ch-conn"
                className="mono"
                placeholder="nc host.example 1337 or https://..."
                value={connectionInfo}
                onChange={(e) => setConnectionInfo(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ch-scoring">Scoring mode</label>
              <select
                id="ch-scoring"
                value={scoringMode}
                onChange={(e) => setScoringMode(e.target.value as ScoringMode)}
              >
                <option value="fixed">Fixed points</option>
                <option value="dynamic">Dynamic (future extensible)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 18, alignItems: 'center', marginBottom: 18 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
              />
              Feature on homepage
            </label>
            <div style={{ flex: 1 }}>
              <input
                type="text"
                className="search-input mono"
                style={{ padding: '7px 10px', fontSize: 12 }}
                placeholder="Optional flag format override (default: UCAO{...})"
                value={flagFormatOverride}
                onChange={(e) => setFlagFormatOverride(e.target.value)}
              />
            </div>
          </div>

          {/* Expected Flag Section (Stored hashed server-side) */}
          <div
            className="panel"
            style={{ background: 'var(--background)', padding: 18, marginBottom: 20 }}
          >
            <div className="eyebrow" style={{ marginBottom: 8 }}>
              <KeyRound size={13} /> EXPECTED FLAG (HASHED SERVER-SIDE)
            </div>
            <p className="text-muted" style={{ fontSize: 11.5, margin: '0 0 12px' }}>
              {flagStatus?.has_flag
                ? `Flag configured (last updated ${new Date(flagStatus.updated_at).toLocaleString()}). Existing flags are never returned to the browser. Leave blank to keep current flag.`
                : 'No flag configured yet. Enter the expected flag below (stored as salted SHA-256).'}
            </p>
            <div className="admin-grid" style={{ alignItems: 'end' }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="ch-flag">{flagStatus?.has_flag ? 'Replace flag' : 'Expected flag'}</label>
                <input
                  id="ch-flag"
                  type="text"
                  className="mono"
                  placeholder="UCAO{...}"
                  autoComplete="off"
                  value={newFlag}
                  onChange={(e) => setNewFlag(e.target.value)}
                />
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, paddingBottom: 10 }}>
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                />
                Case sensitive comparison
              </label>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-outline small" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary small" disabled={saving}>
              {saving && <span className="spinner" />}
              {challenge ? 'Save changes' : 'Create challenge'}
            </button>
          </div>
        </form>

        {/* Files & Hints Management (only after challenge exists) */}
        {challenge ? (
          <div style={{ marginTop: 26, paddingTop: 22, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="eyebrow">
                  <FileArchive size={13} /> ATTACHMENTS ({files.length})
                </div>
                <label className="btn btn-outline small" style={{ cursor: 'pointer' }}>
                  <Upload size={13} />
                  {uploadingFiles ? 'Uploading...' : 'Upload file(s)'}
                  <input
                    type="file"
                    multiple
                    disabled={uploadingFiles}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      handleFileUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <p className="text-muted" style={{ fontSize: 11, margin: '0 0 10px' }}>
                Accepts all CTF file formats — audio (.wav, .mp3, .flac), images, video, archives, PCAP, forensics dumps, binaries, source code, extensionless or custom extensions (max 50 MB each). Stored in private bucket.
              </p>
              {files.length === 0 ? (
                <p className="text-muted" style={{ fontSize: 12 }}>No files attached yet.</p>
              ) : (
                files.map((f) => (
                  <div key={f.id} className="row" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <div className="mono" style={{ fontSize: 12.5 }}>{f.file_name}</div>
                      <div className="text-muted mono" style={{ fontSize: 10 }}>{formatBytes(f.size_bytes)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <label className="btn btn-ghost small" style={{ cursor: 'pointer' }} title="Replace file">
                        <RefreshCw size={13} /> Replace
                        <input
                          type="file"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            handleReplaceFile(f, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-danger small"
                        onClick={() => handleDeleteFile(f)}
                        title="Delete file"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div>
              <div className="eyebrow" style={{ marginBottom: 10 }}>
                <Lightbulb size={13} /> HINTS ({hints.length})
              </div>
              {hints.map((h) => (
                <div key={h.id} className="row">
                  <div>
                    <strong style={{ fontSize: 13 }}>{h.title}</strong>{' '}
                    {h.point_cost > 0 && <span className="badge badge-muted">{h.point_cost} pts</span>}
                    <div className="text-muted" style={{ fontSize: 12 }}>{h.content}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger small"
                    onClick={() => handleDeleteHint(h.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <div className="admin-grid" style={{ marginTop: 12, gap: 10 }}>
                <input
                  className="search-input"
                  placeholder="Hint title (optional)"
                  value={hintTitle}
                  onChange={(e) => setHintTitle(e.target.value)}
                />
                <input
                  className="search-input"
                  type="number"
                  min={0}
                  placeholder="Cost (pts)"
                  value={hintCost}
                  onChange={(e) => setHintCost(Number(e.target.value))}
                />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <input
                  className="search-input"
                  style={{ flex: 1 }}
                  placeholder="Hint content (Markdown allowed)..."
                  value={hintContent}
                  onChange={(e) => setHintContent(e.target.value)}
                />
                <button type="button" className="btn btn-outline small" onClick={handleAddHint}>
                  <Plus size={14} /> Add hint
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="notice notice-info" style={{ marginTop: 20 }}>
            Save the challenge first to attach downloadable files and optional hints.
          </div>
        )}
      </div>
    </div>
  );
}

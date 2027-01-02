import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Search, User as UserIcon } from 'lucide-react';
import { fetchCategories, fetchChallenges, fetchPublicStats } from '@/lib/api';
import { difficultyBadgeClass, splitChallengePoints } from '@/lib/validators';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import type { Category, Challenge, PublicStats } from '@/types/database';

const PAGE_SIZE = 12;
const CHALLENGES_STATE_KEY = 'ucao_challenges_view_state';

type StatusFilter = 'all' | 'unsolved' | 'solved' | 'solved_no_writeup' | 'writeup_submitted';
type SortBy = 'points_asc' | 'points_desc' | 'title';

interface SavedChallengesState {
  search: string;
  categoryFilter: string;
  difficultyFilter: string;
  statusFilter: StatusFilter;
  sortBy: SortBy;
  page: number;
  scrollY: number;
  lastChallengeId: string | null;
}

function readSavedState(): SavedChallengesState | null {
  try {
    const raw = sessionStorage.getItem(CHALLENGES_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedChallengesState;
  } catch {
    return null;
  }
}

export function ChallengesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSaved = useRef<SavedChallengesState | null>(readSavedState());
  const urlCategory = searchParams.get('category');

  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(initialSaved.current?.search ?? '');
  const [categoryFilter, setCategoryFilter] = useState(
    urlCategory ?? initialSaved.current?.categoryFilter ?? 'all'
  );
  const [difficultyFilter, setDifficultyFilter] = useState(
    initialSaved.current?.difficultyFilter ?? 'all'
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    initialSaved.current?.statusFilter ?? 'all'
  );
  const [sortBy, setSortBy] = useState<SortBy>(initialSaved.current?.sortBy ?? 'points_asc');
  const [page, setPage] = useState(initialSaved.current?.page ?? 1);
  const didRestoreScroll = useRef(false);
  const didMountFilters = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([fetchChallenges({ userId: user?.id }), fetchCategories(), fetchPublicStats()])
      .then(([chs, cats, s]) => {
        if (!active) return;
        setChallenges(chs);
        setCategories(cats);
        setStats(s);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load challenges.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...challenges]
      .filter((ch) => {
        if (q && !ch.title.toLowerCase().includes(q) && !ch.summary.toLowerCase().includes(q)) {
          return false;
        }
        if (categoryFilter !== 'all' && ch.category?.slug !== categoryFilter) return false;
        if (difficultyFilter !== 'all' && ch.difficulty !== difficultyFilter) return false;
        if (statusFilter === 'solved' && !ch.is_solved) return false;
        if (statusFilter === 'unsolved' && ch.is_solved) return false;
        if (statusFilter === 'solved_no_writeup' && (!ch.is_solved || ch.writeup_status)) {
          return false;
        }
        if (statusFilter === 'writeup_submitted' && !ch.writeup_status) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'points_asc') return a.points - b.points || a.title.localeCompare(b.title);
        if (sortBy === 'points_desc') return b.points - a.points || a.title.localeCompare(b.title);
        return a.title.localeCompare(b.title);
      });
  }, [challenges, search, categoryFilter, difficultyFilter, statusFilter, sortBy]);

  // Reset to page 1 only when user actually changes a filter (not on initial restore)
  useEffect(() => {
    if (!didMountFilters.current) {
      didMountFilters.current = true;
      return;
    }
    setPage(1);
  }, [search, categoryFilter, difficultyFilter, statusFilter, sortBy]);

  // Persist current filters & page so returning from a challenge restores everything
  useEffect(() => {
    try {
      const existing = readSavedState();
      const next: SavedChallengesState = {
        search,
        categoryFilter,
        difficultyFilter,
        statusFilter,
        sortBy,
        page,
        scrollY: existing?.scrollY ?? 0,
        lastChallengeId: existing?.lastChallengeId ?? null,
      };
      sessionStorage.setItem(CHALLENGES_STATE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, [search, categoryFilter, difficultyFilter, statusFilter, sortBy, page]);

  // Scroll back directly to the challenge card the player came from
  useEffect(() => {
    if (loading || didRestoreScroll.current || challenges.length === 0) return;
    const saved = initialSaved.current;
    didRestoreScroll.current = true;
    if (!saved || (!saved.lastChallengeId && !saved.scrollY)) return;

    requestAnimationFrame(() => {
      const el = saved.lastChallengeId
        ? document.getElementById(`challenge-card-${saved.lastChallengeId}`)
        : null;
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      } else if (saved.scrollY > 0) {
        window.scrollTo({ top: saved.scrollY, behavior: 'instant' as ScrollBehavior });
      }
      // Clear only the scroll target so subsequent visits behave cleanly
      try {
        sessionStorage.setItem(
          CHALLENGES_STATE_KEY,
          JSON.stringify({ ...saved, scrollY: 0, lastChallengeId: null })
        );
      } catch {
        // ignore
      }
    });
  }, [loading, challenges.length]);

  const handleOpenChallenge = (challengeId: string) => {
    try {
      const state: SavedChallengesState = {
        search,
        categoryFilter,
        difficultyFilter,
        statusFilter,
        sortBy,
        page,
        scrollY: window.scrollY,
        lastChallengeId: challengeId,
      };
      sessionStorage.setItem(CHALLENGES_STATE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const solvedCount = challenges.filter((c) => c.is_solved).length;
  const writeupSubmittedCount = challenges.filter((c) => Boolean(c.writeup_status)).length;
  const solvedNoWriteupCount = challenges.filter((c) => c.is_solved && !c.writeup_status).length;

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="PICK YOUR BATTLEGROUND"
        title="Challenge arena"
        description="Investigate. Experiment. Find the flag. Your next breakthrough starts here."
      >
        {challenges.length > 0 && (
          <div className="mono" style={{ display: 'flex', gap: 10 }}>
            <span className="badge">{challenges.length} Published</span>
            {user && (
              <>
                <span className="badge badge-easy">
                  {solvedCount} / {challenges.length} Solved
                </span>
                <span className="badge badge-purple">
                  {writeupSubmittedCount} Write-ups
                </span>
                {solvedNoWriteupCount > 0 && (
                  <span className="badge badge-medium">
                    {solvedNoWriteupCount} Missing WU
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </PageHeading>

      <div className="filter-row">
        <div className="search-wrap">
          <Search size={15} />
          <input
            type="search"
            className="search-input"
            placeholder="Search challenges by title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search challenges"
          />
        </div>

        <select
          className="filter-select"
          value={categoryFilter}
          onChange={(e) => {
            const val = e.target.value;
            setCategoryFilter(val);
            if (val === 'all') {
              searchParams.delete('category');
              setSearchParams(searchParams, { replace: true });
            } else {
              setSearchParams({ category: val }, { replace: true });
            }
          }}
          aria-label="Filter by category"
        >
          <option value="all">All categories</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.slug}>
              {cat.name}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          aria-label="Filter by difficulty"
        >
          <option value="all">All difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
          <option value="Insane">Insane</option>
        </select>

        <select
          className="filter-select"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(
              e.target.value as
                | 'all'
                | 'unsolved'
                | 'solved'
                | 'solved_no_writeup'
                | 'writeup_submitted'
            )
          }
          aria-label="Filter by solve and write-up status"
        >
          <option value="all">All statuses</option>
          <option value="unsolved">Unsolved</option>
          <option value="solved">Solved (flag)</option>
          <option value="solved_no_writeup">Solved — Write-up missing</option>
          <option value="writeup_submitted">Write-up submitted</option>
        </select>

        <select
          className="filter-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'points_asc' | 'points_desc' | 'title')}
          aria-label="Sort challenges"
        >
          <option value="points_asc">Points: Low → High</option>
          <option value="points_desc">Points: High → Low</option>
          <option value="title">Title: A → Z</option>
        </select>
      </div>

      {error && <div className="notice notice-error">{error}</div>}

      {loading ? (
        <div className="panel" style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <span className="spinner" />
        </div>
      ) : challenges.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="The arena is being prepared"
            description={
              stats
                ? `The organizers have not published any challenges yet (${stats.target_challenges} target challenges across ${stats.categories_count || stats.target_categories} categories).`
                : 'The organizers have not published any challenges yet. Check back soon!'
            }
          />
        </div>
      ) : paginated.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="search"
            title="No challenges match your filters"
            description="Try clearing your search query or switching category and difficulty filters."
            action={
              <button
                type="button"
                className="btn btn-outline small"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('all');
                  setDifficultyFilter('all');
                  setStatusFilter('all');
                }}
              >
                Reset filters
              </button>
            }
          />
        </div>
      ) : (
        <>
          <div className="challenge-grid">
            {paginated.map((ch) => {
              const { flagPoints, writeupPoints } = splitChallengePoints(ch.points);
              return (
              <Link
                key={ch.id}
                id={`challenge-card-${ch.id}`}
                to={`/challenge/${ch.id}`}
                onClick={() => handleOpenChallenge(ch.id)}
                className={`challenge-card ${ch.is_solved ? 'solved' : ''}`}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span
                    className="badge"
                    style={
                      ch.category?.color
                        ? {
                            color: ch.category.color,
                            borderColor: `${ch.category.color}44`,
                            background: `${ch.category.color}18`,
                          }
                        : undefined
                    }
                  >
                    {ch.category?.name ?? 'Uncategorized'}
                  </span>
                  <span className={difficultyBadgeClass(ch.difficulty)}>{ch.difficulty}</span>
                </div>

                <h3>{ch.title}</h3>
                {ch.summary && <p>{ch.summary}</p>}

                {user && ch.is_solved && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {ch.writeup_status === 'approved' ? (
                      <span className="badge badge-easy">WU APPROVED</span>
                    ) : ch.writeup_status === 'pending' ? (
                      <span className="badge badge-purple">WU SUBMITTED · PENDING</span>
                    ) : ch.writeup_status === 'rejected' ? (
                      <span className="badge badge-insane">WU DECLINED</span>
                    ) : (
                      <span className="badge badge-medium">WRITE-UP MISSING</span>
                    )}
                  </div>
                )}

                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 12,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <span className="mono text-primary" style={{ fontWeight: 600 }}>
                    {ch.points} pts{' '}
                    <span className="text-muted" style={{ fontWeight: 400, fontSize: 10 }}>
                      ({flagPoints}+{writeupPoints})
                    </span>
                  </span>
                  <span className="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <UserIcon size={12} />
                    {ch.author?.name ?? 'UCAO CYBER BATTLE'}
                  </span>
                  {ch.is_solved ? (
                    <span className="mono text-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <CheckCircle2 size={13} /> SOLVED
                    </span>
                  ) : (
                    <span className="mono text-muted" style={{ fontSize: 11 }}>
                      {ch.solves_count ?? 0} solves
                    </span>
                  )}
                </div>
              </Link>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 28 }}>
              <button
                type="button"
                className="btn btn-outline small"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <span className="mono text-muted" style={{ alignSelf: 'center', fontSize: 12 }}>
                Page {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                className="btn btn-outline small"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}

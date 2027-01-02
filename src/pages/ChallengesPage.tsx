import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Search, User as UserIcon } from 'lucide-react';
import { fetchCategories, fetchChallenges, fetchPublicStats } from '@/lib/api';
import { difficultyBadgeClass, splitChallengePoints } from '@/lib/validators';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import type { Category, Challenge, PublicStats } from '@/types/database';

const PAGE_SIZE = 12;

export function ChallengesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(searchParams.get('category') ?? 'all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'unsolved' | 'solved' | 'solved_no_writeup' | 'writeup_submitted'
  >('all');
  const [sortBy, setSortBy] = useState<'points_asc' | 'points_desc' | 'title'>('points_asc');
  const [page, setPage] = useState(1);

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

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, difficultyFilter, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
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
                to={`/challenge/${ch.id}`}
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
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span className="mono text-muted" style={{ alignSelf: 'center', fontSize: 12 }}>
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                className="btn btn-outline small"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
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

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Crown, RefreshCw, Search, Trophy } from 'lucide-react';
import { fetchLeaderboard, fetchScoreTimeline } from '@/lib/api';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import { Avatar } from '@/components/Avatar';
import { ScoreTimelineChart } from '@/components/ScoreTimelineChart';
import { useAuth } from '@/contexts/AuthContext';
import type { LeaderboardEntry, ScoreTimelineSeries } from '@/types/database';

const PAGE_SIZE = 20;

export function LeaderboardPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [timeline, setTimeline] = useState<ScoreTimelineSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchLeaderboard();
      setEntries(data);
      const chartData = await fetchScoreTimeline(data, undefined, 10).catch(() => []);
      setTimeline(chartData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();

    if (!isSupabaseConfigured) return;

    // Real-time leaderboard refresh when new solves or approved write-ups arrive
    const channel = supabase
      .channel('public:solves-leaderboard')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'solves' }, () => {
        load();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'challenge_writeups' }, () => {
        load();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.username.toLowerCase().includes(q));
  }, [entries, search]);

  useEffect(() => {
    setPage(1);
  }, [search]);

  const myRank = useMemo(() => entries.find((e) => e.user_id === user?.id) ?? null, [entries, user?.id]);
  const topThree = entries.slice(0, 3);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="THE HALL OF FAME"
        title="Leaderboard"
        description="Capture flags. Earn points. Rankings update automatically in real time."
      >
        <button type="button" className="btn btn-outline small" onClick={load}>
          <RefreshCw size={14} /> Refresh
        </button>
      </PageHeading>

      {myRank && (
        <div
          className="notice notice-info"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 24,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Award size={16} />
            Your current rank: <strong className="mono">#{myRank.rank}</strong> ({myRank.username})
          </span>
          <span className="mono">
            <strong>{myRank.total_points} pts</strong> · {myRank.solves_count} challenges solved
          </span>
        </div>
      )}

      {error && <div className="notice notice-error">{error}</div>}

      {loading ? (
        <div className="panel" style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <span className="spinner" />
        </div>
      ) : entries.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="The leaderboard starts with you"
            description="Players will appear here automatically once the first flags are captured."
            icon="trophy"
          />
        </div>
      ) : (
        <>
          {topThree.length > 0 && !search && (() => {
            const first = topThree[0] ?? null;
            const second = topThree[1] ?? null;
            const third = topThree[2] ?? null;
            const slots: Array<{ place: 1 | 2 | 3; entry: LeaderboardEntry | null }> =
              topThree.length === 1
                ? [{ place: 1, entry: first }]
                : [
                    { place: 2, entry: second },
                    { place: 1, entry: first },
                    { place: 3, entry: third },
                  ];

            return (
              <div className="podium-stage" aria-label="Top 3 podium">
                {slots.map(({ place, entry }) => (
                  <div
                    key={place}
                    className={`podium-slot place-${place} ${entry ? '' : 'is-empty'}`}
                  >
                    {entry ? (
                      <div className="podium-player">
                        {place === 1 ? (
                          <Crown size={22} className="podium-crown" aria-hidden="true" />
                        ) : (
                          <Trophy size={16} className="podium-trophy" aria-hidden="true" />
                        )}
                        <div className="podium-avatar-wrap">
                          <Avatar username={entry.username} avatarUrl={entry.avatar_url} size="lg" />
                        </div>
                        <h3 className="podium-name" title={entry.username}>
                          {entry.username}
                        </h3>
                        <div className="podium-points mono">{entry.total_points} pts</div>
                        <div className="podium-solves mono">
                          {entry.solves_count} {entry.solves_count === 1 ? 'solve' : 'solves'}
                        </div>
                      </div>
                    ) : (
                      <div className="podium-player">
                        <span className="podium-empty-label mono">—</span>
                      </div>
                    )}

                    <div className="podium-pedestal">
                      <span className="podium-rank mono">{place}</span>
                      <span className="podium-place-label mono">
                        {place === 1 ? '1ST' : place === 2 ? '2ND' : '3RD'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}

          {timeline.length > 0 && !search && (
            <ScoreTimelineChart series={timeline} highlightUserId={user?.id} />
          )}

          <div className="filter-row">
            <div className="search-wrap" style={{ maxWidth: 360 }}>
              <Search size={15} />
              <input
                type="search"
                className="search-input"
                placeholder="Search by username..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search players by username"
              />
            </div>
          </div>

          <div className="panel table-wrap" style={{ padding: 0 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Operator</th>
                  <th>Challenges Solved</th>
                  <th>Total Points</th>
                  <th>Last Solve</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((entry) => {
                  const isMe = entry.user_id === user?.id;
                  return (
                    <tr key={entry.user_id} className={isMe ? 'highlight-row' : undefined}>
                      <td className="mono" style={{ fontWeight: 600, color: entry.rank <= 3 ? 'var(--primary)' : undefined }}>
                        #{entry.rank}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <Avatar username={entry.username} avatarUrl={entry.avatar_url} />
                          <span style={{ fontWeight: 500 }}>
                            {entry.username}
                            {isMe && (
                              <span className="badge" style={{ marginLeft: 8 }}>
                                YOU
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="mono">{entry.solves_count}</td>
                      <td className="mono text-primary" style={{ fontWeight: 600 }}>
                        {entry.total_points}
                      </td>
                      <td className="mono text-muted" style={{ fontSize: 11 }}>
                        {entry.last_solve_at
                          ? new Date(entry.last_solve_at).toLocaleString()
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 24 }}>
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

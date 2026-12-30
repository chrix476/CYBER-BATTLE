import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search, Users } from 'lucide-react';
import { fetchPublicPlayers } from '@/lib/api';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';

const PAGE_SIZE = 30;

export function PlayersPage() {
  const [usernames, setUsernames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublicPlayers()
      .then((list) => {
        if (!active) return;
        setUsernames(list);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load players.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return usernames;
    return usernames.filter((u) => u.toLowerCase().includes(q));
  }, [usernames, search]);

  useEffect(() => {
    setPage(1);
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="REGISTERED OPERATORS"
        title="Players"
        description="Browse all registered competitors. Click a username to view their public score, solves, and ranking."
      >
        <span className="badge">
          <Users size={13} /> {usernames.length} Registered
        </span>
      </PageHeading>

      <div className="filter-row">
        <div className="search-wrap" style={{ maxWidth: 380 }}>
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

      {error && <div className="notice notice-error">{error}</div>}

      {loading ? (
        <div className="panel" style={{ display: 'flex', justifyContent: 'center', padding: 60 }}>
          <span className="spinner" />
        </div>
      ) : usernames.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="inbox"
            title="No players registered yet"
            description="Registered competitors will appear here as soon as they join the battle."
          />
        </div>
      ) : paginated.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="search"
            title="No players match your search"
            description="Try a different username."
            action={
              <button
                type="button"
                className="btn btn-outline small"
                onClick={() => setSearch('')}
              >
                Reset search
              </button>
            }
          />
        </div>
      ) : (
        <>
          <div className="challenge-grid">
            {paginated.map((username) => (
              <Link
                key={username}
                to={`/players/${encodeURIComponent(username)}`}
                className="challenge-card"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '18px 20px',
                }}
              >
                <span className="mono" style={{ fontSize: 14.5, fontWeight: 600 }}>
                  {username}
                </span>
                <ChevronRight size={16} className="text-primary" />
              </Link>
            ))}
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

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Flag, Trophy } from 'lucide-react';
import { fetchPublicPlayerProfile } from '@/lib/api';
import { PageHeading } from '@/components/PageHeading';
import type { PublicPlayerProfile } from '@/types/database';

export function PlayerProfilePage() {
  const { username } = useParams<{ username: string }>();
  const [player, setPlayer] = useState<PublicPlayerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!username) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublicPlayerProfile(username)
      .then((data) => {
        if (!active) return;
        setPlayer(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load player profile.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [username]);

  if (loading) {
    return (
      <main className="shell page-main" style={{ display: 'grid', placeItems: 'center' }}>
        <span className="spinner" />
      </main>
    );
  }

  if (error || !player) {
    return (
      <main className="shell page-main">
        <div className="panel" style={{ maxWidth: 520, margin: '24px auto', textAlign: 'center' }}>
          <h2>Player not found</h2>
          <p className="text-muted" style={{ margin: '12px 0 22px' }}>
            {error ?? 'No registered player matches this username.'}
          </p>
          <Link to="/players" className="btn btn-outline small">
            <ArrowLeft size={15} /> Back to players
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="shell page-main">
      <div style={{ marginBottom: 20 }}>
        <Link to="/players" className="text-link">
          <ArrowLeft size={15} /> Back to players
        </Link>
      </div>

      <PageHeading eyebrow="PUBLIC OPERATOR PROFILE" title={player.username} />

      <div className="mission-grid" style={{ maxWidth: 820 }}>
        <div className="mission-card">
          <div className="mission-top">
            <span className="mission-icon">
              <Award size={21} />
            </span>
            <span className="mono step-number">RANK</span>
          </div>
          <h3 className="mono" style={{ fontSize: 32, marginTop: 18 }}>
            {player.rank ? `#${player.rank}` : 'Unranked'}
          </h3>
          <p>Current leaderboard position</p>
        </div>

        <div className="mission-card">
          <div className="mission-top">
            <span className="mission-icon">
              <Trophy size={21} />
            </span>
            <span className="mono step-number">SCORE</span>
          </div>
          <h3 className="mono text-primary" style={{ fontSize: 32, marginTop: 18 }}>
            {player.total_points} pts
          </h3>
          <p>Total points earned</p>
        </div>

        <div className="mission-card">
          <div className="mission-top">
            <span className="mission-icon">
              <Flag size={21} />
            </span>
            <span className="mono step-number">SOLVES</span>
          </div>
          <h3 className="mono" style={{ fontSize: 32, marginTop: 18 }}>
            {player.solves_count}
          </h3>
          <p>Challenges solved</p>
        </div>
      </div>
    </main>
  );
}

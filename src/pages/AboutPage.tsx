import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeading } from '@/components/PageHeading';
import { useAuth } from '@/contexts/AuthContext';
import { fetchPublicStats } from '@/lib/api';
import type { PublicStats } from '@/types/database';

export function AboutPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<PublicStats | null>(null);

  useEffect(() => {
    fetchPublicStats()
      .then(setStats)
      .catch(() => {});
  }, []);

  const challengeCount =
    stats && stats.published_challenges > 0
      ? stats.published_challenges
      : stats?.target_challenges ?? 0;
  const categoryCount =
    stats && stats.categories_count > 0 ? stats.categories_count : stats?.target_categories ?? 0;
  const flagFormat = stats?.flag_format ?? 'UCAO{...}';

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="KNOW THE ARENA"
        title="Curiosity without limits. Hacking with boundaries."
        description="UCAO Cyber Battle is a hands-on competition for cybersecurity students, beginners, and enthusiasts."
      />
      <div className="panel markdown">
        <h2>How it works</h2>
        <p>
          Explore published challenges, investigate their resources, and submit flags in the format{' '}
          <code>{flagFormat}</code>. Each challenge&apos;s points are split <strong>50% / 50%</strong>:
          you immediately earn half of the points when your flag is accepted, and the remaining half
          once an administrator validates your Notion write-up link. Rankings are ordered by
          total points in descending order (tie-breaker: earliest last solve).
        </p>

        <h2>Play fair. Stay safe.</h2>
        <ul>
          <li>Only investigate the resources explicitly provided with a challenge.</li>
          <li>Do not attack this platform, other players, or external systems.</li>
          <li>Keep flags and solutions private while the competition is active.</li>
          <li>Be respectful. Everyone starts somewhere.</li>
          <li>Automated brute-forcing of the flag submission endpoint is rate-limited and forbidden.</li>
        </ul>

        <h2>Competition setup</h2>
        <p>
          {stats ? (
            <>
              <strong>{stats.competition_name}</strong> currently hosts{' '}
              <strong>{challengeCount} challenges</strong> across{' '}
              <strong>{categoryCount} categories</strong>.
            </>
          ) : (
            <>Challenges and categories are configured dynamically by the organizers.</>
          )}{' '}
          Actual challenge content and files are published directly through the administrative dashboard.
        </p>

        <div style={{ marginTop: 22 }}>
          <Link to={user ? '/challenges' : '/register'} className="btn btn-primary" style={{ textDecoration: 'none' }}>
            {user ? 'Explore Challenges' : 'Join the Battle'}
          </Link>
        </div>
      </div>
    </main>
  );
}

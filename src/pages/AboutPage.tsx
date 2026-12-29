import { Link } from 'react-router-dom';
import { PageHeading } from '@/components/PageHeading';
import { useAuth } from '@/contexts/AuthContext';

export function AboutPage() {
  const { user } = useAuth();
  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="KNOW THE ARENA"
        title="Curiosity without limits. Hacking with boundaries."
        description="IPNET Cyber Battle 1 is a hands-on competition for cybersecurity students, beginners, and enthusiasts hosted on IPNET CYBER BATTLE."
      />
      <div className="panel markdown">
        <h2>How it works</h2>
        <p>
          Explore published challenges, investigate their resources, and submit flags in the format{' '}
          <code>IPNET{'{...}'}</code>. Every challenge awards fixed points once per player.
          Rankings are ordered by total points in descending order (tie-breaker: earliest last solve).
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
          IPNET Cyber Battle 1 is designed to host <strong>23 challenges</strong> across{' '}
          <strong>4 administrator-configured categories</strong>. Actual challenge content and files
          are published directly by the competition organizers through the administrative dashboard.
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

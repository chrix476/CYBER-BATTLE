import { Link } from 'react-router-dom';
import { ArrowLeft, Terminal } from 'lucide-react';

export function NotFoundPage() {
  return (
    <main className="shell page-main" style={{ display: 'grid', placeItems: 'center' }}>
      <div className="panel" style={{ maxWidth: 480, textAlign: 'center', padding: 40 }}>
        <span className="empty-icon" style={{ marginBottom: 18 }}>
          <Terminal size={24} />
        </span>
        <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: 8 }}>
          ERROR 404
        </div>
        <h1 style={{ fontSize: 38, margin: '0 0 12px', letterSpacing: -1 }}>Route not found</h1>
        <p className="text-muted" style={{ margin: '0 0 24px', lineHeight: 1.7 }}>
          This sector does not exist or has been moved. Return to base to continue exploring the arena.
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Link to="/" className="btn btn-primary small">
            <ArrowLeft size={14} /> Overview
          </Link>
          <Link to="/challenges" className="btn btn-outline small">
            Challenges
          </Link>
        </div>
      </div>
    </main>
  );
}

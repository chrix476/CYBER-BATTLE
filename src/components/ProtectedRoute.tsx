import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';

export function ProtectedRoute({
  children,
  requireAdmin = false,
}: {
  children: ReactNode;
  requireAdmin?: boolean;
}) {
  const { user, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="shell page-main" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="spinner" />
          <span className="mono text-muted">Authenticating session...</span>
        </div>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <main className="shell page-main">
        <div className="panel" style={{ maxWidth: 520, margin: '40px auto', textAlign: 'center' }}>
          <span className="empty-icon" style={{ color: 'var(--destructive)' }}>
            <ShieldAlert size={24} />
          </span>
          <h2>Administrator Access Required</h2>
          <p className="text-muted" style={{ margin: '12px 0 22px', lineHeight: 1.7 }}>
            Your account does not have administrator privileges for this competition.
          </p>
          <Link to="/" className="btn btn-outline small">
            Return to overview
          </Link>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}

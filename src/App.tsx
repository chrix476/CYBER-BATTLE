import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/contexts/AuthContext';
import { Layout } from '@/components/Layout';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { LandingPage } from '@/pages/LandingPage';
import { ChallengesPage } from '@/pages/ChallengesPage';
import { AboutPage } from '@/pages/AboutPage';
import { LoginPage } from '@/pages/LoginPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

// Lazy-load heavier routes to keep initial bundle small & fast
const ChallengeDetailPage = lazy(() =>
  import('@/pages/ChallengeDetailPage').then((m) => ({ default: m.ChallengeDetailPage }))
);
const LeaderboardPage = lazy(() =>
  import('@/pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage }))
);
const PlayersPage = lazy(() =>
  import('@/pages/PlayersPage').then((m) => ({ default: m.PlayersPage }))
);
const PlayerProfilePage = lazy(() =>
  import('@/pages/PlayerProfilePage').then((m) => ({ default: m.PlayerProfilePage }))
);
const NotificationsPage = lazy(() =>
  import('@/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const AdminPage = lazy(() =>
  import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);

function RouteFallback() {
  return (
    <main className="shell page-main" style={{ display: 'grid', placeItems: 'center' }}>
      <span className="spinner" aria-label="Loading page..." />
    </main>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Layout>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/challenges" element={<ChallengesPage />} />
              <Route path="/challenge/:id" element={<ChallengeDetailPage />} />
              <Route path="/leaderboard" element={<LeaderboardPage />} />
              <Route
                path="/players"
                element={
                  <ProtectedRoute>
                    <PlayersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/players/:username"
                element={
                  <ProtectedRoute>
                    <PlayerProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/support" element={<Navigate to="/notifications?tab=support" replace />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requireAdmin>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </Layout>
        <Toaster theme="dark" position="bottom-right" richColors />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;

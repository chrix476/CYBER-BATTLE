import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Shield, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  adminSetOwnLeaderboardVisibility,
  fetchLeaderboard,
  fetchUserSolves,
  fetchUserWriteups,
  updateOwnProfile,
  uploadAvatar,
} from '@/lib/api';
import { profileSchema } from '@/lib/validators';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import { Avatar } from '@/components/Avatar';
import type { ChallengeWriteup, SolveRecord } from '@/types/database';

export function ProfilePage() {
  const { user, profile, isAdmin, refreshProfile } = useAuth();
  const [solves, setSolves] = useState<SolveRecord[]>([]);
  const [writeups, setWriteups] = useState<ChallengeWriteup[]>([]);
  const [rank, setRank] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [togglingVisibility, setTogglingVisibility] = useState(false);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [biography, setBiography] = useState('');

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (profile) {
      setUsername(profile.username);
      setFullName(profile.full_name);
      setAvatarUrl(profile.avatar_url);
      setBiography(profile.biography);
    }
  }, [profile]);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      fetchUserSolves(user.id).catch(() => []),
      fetchUserWriteups(user.id).catch(() => []),
      fetchLeaderboard().catch(() => []),
    ]).then(([s, wus, board]) => {
      setSolves(s);
      setWriteups(wus);
      const entry = board.find((b) => b.user_id === user.id);
      setRank(entry?.rank ?? null);
    });
  }, [user]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const parsed = profileSchema.safeParse({
      username,
      full_name: fullName,
      avatar_url: avatarUrl,
      biography,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'Invalid profile details.');
      return;
    }

    setSaving(true);
    try {
      await updateOwnProfile(user.id, parsed.data);
      await refreshProfile();
      toast.success('Profile updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file || !user) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Avatar must be under 5 MB.');
      return;
    }
    setUploading(true);
    try {
      const publicUrl = await uploadAvatar(user.id, file);
      setAvatarUrl(publicUrl);
      await updateOwnProfile(user.id, {
        username: username || profile?.username || 'operator',
        full_name: fullName,
        avatar_url: publicUrl,
        biography,
      });
      await refreshProfile();
      toast.success('Avatar uploaded!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setPasswordStatus(null);

    if (newPassword.length < 8) {
      setPasswordStatus({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordStatus({ type: 'error', text: 'New password must be different from the current password.' });
      return;
    }

    setChangingPassword(true);
    try {
      // Re-authenticate with current password before updating
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verifyErr) {
        setPasswordStatus({ type: 'error', text: 'Current password is incorrect.' });
        toast.error('Current password is incorrect.');
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateErr) {
        setPasswordStatus({ type: 'error', text: updateErr.message });
        toast.error(updateErr.message);
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      const msg = 'Your password has been updated successfully.';
      setPasswordStatus({ type: 'success', text: msg });
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      setPasswordStatus({ type: 'error', text: msg });
      toast.error(msg);
    } finally {
      setChangingPassword(false);
    }
  };

  const handleToggleLeaderboardVisibility = async () => {
    if (!user || !isAdmin) return;
    const next = !Boolean(profile?.show_on_leaderboard);
    setTogglingVisibility(true);
    try {
      await adminSetOwnLeaderboardVisibility(next);
      await refreshProfile();
      const board = await fetchLeaderboard().catch(() => []);
      setRank(board.find((b) => b.user_id === user.id)?.rank ?? null);
      toast.success(
        next
          ? 'You are now visible on the leaderboard and Players list (as a regular player).'
          : 'You are now hidden from the leaderboard and Players list.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update visibility.');
    } finally {
      setTogglingVisibility(false);
    }
  };

  const flagPointsTotal = solves.reduce((acc, s) => acc + s.points_awarded, 0);
  const writeupMap = new Map(writeups.map((w) => [w.challenge_id, w]));
  const writeupPointsTotal = writeups
    .filter((w) => w.status === 'approved')
    .reduce((acc, w) => acc + w.points_awarded, 0);
  const totalPoints = flagPointsTotal + writeupPointsTotal;

  return (
    <main className="shell page-main">
      <PageHeading
        eyebrow="YOUR OPERATOR ID"
        title={profile?.username ?? user?.email ?? 'Operator'}
        description={`Joined ${
          profile?.created_at ? new Date(profile.created_at).toLocaleDateString() : '—'
        } · ${user?.email ?? ''}`}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Avatar username={profile?.username ?? 'OP'} avatarUrl={avatarUrl} size="lg" />
          <span className={`badge ${isAdmin ? 'badge-purple' : ''}`}>
            {isAdmin ? 'ADMINISTRATOR' : 'PLAYER'}
          </span>
        </div>
      </PageHeading>

      <div className="detail-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="panel">
            <h2 style={{ marginTop: 0, marginBottom: 20 }}>Public profile</h2>
            <form onSubmit={handleSave}>
              <div className="field">
                <label htmlFor="prof-username">Username</label>
                <input
                  id="prof-username"
                  required
                  maxLength={40}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="prof-fullname">Full name</label>
                <input
                  id="prof-fullname"
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="prof-avatar">Avatar image URL</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="prof-avatar"
                    maxLength={1000}
                    placeholder="https://..."
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                  />
                  <label className="btn btn-outline small" style={{ cursor: 'pointer' }}>
                    <Upload size={14} />
                    {uploading ? '...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>
              <div className="field">
                <label htmlFor="prof-bio">Biography</label>
                <textarea
                  id="prof-bio"
                  maxLength={1000}
                  placeholder="Tell the arena about your cybersecurity interests..."
                  value={biography}
                  onChange={(e) => setBiography(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving && <span className="spinner" />}
                Save profile
              </button>
            </form>
          </div>

          <div className="panel">
            <div className="eyebrow" style={{ marginBottom: 8 }}>
              <KeyRound size={13} /> SECURITY
            </div>
            <h2 style={{ marginTop: 0, marginBottom: 18 }}>Change password</h2>
            <form onSubmit={handlePasswordChange}>
              <div className="field">
                <label htmlFor="current-pass">Current password</label>
                <input
                  id="current-pass"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="new-pass">New password</label>
                <input
                  id="new-pass"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="confirm-new-pass">Confirm new password</label>
                <input
                  id="confirm-new-pass"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Repeat new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              {passwordStatus && (
                <div
                  role="status"
                  className={`notice ${
                    passwordStatus.type === 'success' ? 'notice-success' : 'notice-error'
                  }`}
                >
                  {passwordStatus.text}
                </div>
              )}
              <button type="submit" className="btn btn-outline" disabled={changingPassword}>
                {changingPassword && <span className="spinner" />}
                Update password
              </button>
            </form>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="panel">
            <div className="row">
              <span>Total points</span>
              <strong className="text-primary mono">{totalPoints}</strong>
            </div>
            <div className="row">
              <span className="text-muted">Flag points</span>
              <span className="mono">{flagPointsTotal}</span>
            </div>
            <div className="row">
              <span className="text-muted">Write-up points</span>
              <span className="mono text-secondary-accent">{writeupPointsTotal}</span>
            </div>
            <div className="row">
              <span>Challenges solved</span>
              <strong className="mono">{solves.length}</strong>
            </div>
            <div className="row">
              <span>Leaderboard rank</span>
              <strong className="mono">{rank ? `#${rank}` : 'Unranked'}</strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 18 }}>
              <Link to="/leaderboard" className="text-link">
                Find your ranking →
              </Link>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    className={`btn small ${profile?.show_on_leaderboard ? 'btn-primary' : 'btn-outline'}`}
                    disabled={togglingVisibility}
                    onClick={handleToggleLeaderboardVisibility}
                    title="Players never see that you are an administrator"
                  >
                    {togglingVisibility ? (
                      <span className="spinner" />
                    ) : profile?.show_on_leaderboard ? (
                      <Eye size={14} />
                    ) : (
                      <EyeOff size={14} />
                    )}
                    {profile?.show_on_leaderboard
                      ? 'Visible on Leaderboard (ON)'
                      : 'Hidden from Leaderboard (OFF)'}
                  </button>
                  <Link to="/admin" className="btn btn-secondary small">
                    <Shield size={14} /> Open administrator dashboard
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="panel">
            <h3 style={{ marginBottom: 14 }}>Recent captures</h3>
            {solves.length === 0 ? (
              <EmptyState
                title="Your first flag is waiting"
                description="Explore the arena to capture your first flag."
              />
            ) : (
              <div>
                {solves.slice(0, 20).map((s) => {
                  const wu = writeupMap.get(s.challenge_id);
                  const wuBonus = wu?.status === 'approved' ? wu.points_awarded : 0;
                  return (
                    <Link key={s.id} to={`/challenge/${s.challenge_id}`} className="row">
                      <div>
                        <div style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{s.challenge?.title ?? 'Challenge'}</span>
                          {wu ? (
                            <span
                              className={`badge ${
                                wu.status === 'approved'
                                  ? 'badge-easy'
                                  : wu.status === 'rejected'
                                  ? 'badge-insane'
                                  : 'badge-medium'
                              }`}
                            >
                              WU: {wu.status.toUpperCase()}
                            </span>
                          ) : (
                            <span className="badge badge-muted">NO WRITE-UP</span>
                          )}
                        </div>
                        <div className="text-muted mono" style={{ fontSize: 10, marginTop: 2 }}>
                          {new Date(s.solved_at).toLocaleString()}
                        </div>
                      </div>
                      <span className="mono text-primary" style={{ fontWeight: 600 }}>
                        +{s.points_awarded + wuBonus}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

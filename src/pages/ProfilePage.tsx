import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Shield, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { fetchLeaderboard, fetchUserSolves, updateOwnProfile, uploadAvatar } from '@/lib/api';
import { profileSchema } from '@/lib/validators';
import { PageHeading } from '@/components/PageHeading';
import { EmptyState } from '@/components/EmptyState';
import { Avatar } from '@/components/Avatar';
import type { SolveRecord } from '@/types/database';

export function ProfilePage() {
  const { user, profile, isAdmin, refreshProfile } = useAuth();
  const [solves, setSolves] = useState<SolveRecord[]>([]);
  const [rank, setRank] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [biography, setBiography] = useState('');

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
      fetchLeaderboard().catch(() => []),
    ]).then(([s, board]) => {
      setSolves(s);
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

  const totalPoints = solves.reduce((acc, s) => acc + s.points_awarded, 0);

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

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="panel">
            <div className="row">
              <span>Total points</span>
              <strong className="text-primary mono">{totalPoints}</strong>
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
                <Link to="/admin" className="btn btn-secondary small">
                  <Shield size={14} /> Open administrator dashboard
                </Link>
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
                {solves.slice(0, 20).map((s) => (
                  <Link key={s.id} to={`/challenge/${s.challenge_id}`} className="row">
                    <div>
                      <div style={{ fontWeight: 500 }}>{s.challenge?.title ?? 'Challenge'}</div>
                      <div className="text-muted mono" style={{ fontSize: 10 }}>
                        {new Date(s.solved_at).toLocaleString()}
                      </div>
                    </div>
                    <span className="mono text-primary" style={{ fontWeight: 600 }}>
                      +{s.points_awarded}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

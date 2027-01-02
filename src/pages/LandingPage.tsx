import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCheck,
  ChevronRight,
  Crosshair,
  Flag,
  Layers,
  LockKeyhole,
  ShieldCheck,
  Terminal,
  Trophy,
  Users,
} from 'lucide-react';
import { fetchCategories, fetchChallenges, fetchLeaderboard, fetchPublicStats } from '@/lib/api';
import { difficultyBadgeClass, splitChallengePoints } from '@/lib/validators';
import { EmptyState } from '@/components/EmptyState';
import { Avatar } from '@/components/Avatar';
import { useAuth } from '@/contexts/AuthContext';
import type { Category, Challenge, LeaderboardEntry, PublicStats } from '@/types/database';

export function LandingPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<PublicStats>({
    competition_name: 'UCAO Cyber Battle',
    flag_format: 'UCAO{...}',
    target_challenges: 23,
    target_categories: 4,
    published_challenges: 0,
    categories_count: 0,
    registered_players: 0,
    total_solves: 0,
  });
  const [featured, setFeatured] = useState<Challenge[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [topPlayers, setTopPlayers] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchPublicStats(),
      fetchChallenges({ userId: user?.id }).catch(() => []),
      fetchCategories().catch(() => []),
      fetchLeaderboard().catch(() => []),
    ]).then(([s, chs, cats, leaders]) => {
      if (!active) return;
      setStats(s);
      const flagged = chs.filter((c) => c.is_featured);
      setFeatured((flagged.length > 0 ? flagged : chs).slice(0, 3));
      setCategories(cats);
      setTopPlayers(leaders.slice(0, 5));
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const challengeDisplay =
    stats.published_challenges > 0 ? String(stats.published_challenges) : String(stats.target_challenges);
  const categoryDisplay = String(
    stats.categories_count > 0 ? stats.categories_count : stats.target_categories
  ).padStart(2, '0');

  return (
    <main>
      <section className="hero">
        <img
          src="/cyber-skull.webp"
          alt="Angular obsidian skull illuminated by electric cyan light"
          fetchPriority="high"
          className="hero-art"
        />
        <div className="hero-grid" />
        <div className="shell hero-content">
          <div className="eyebrow">
            <span /> THE NEXT GENERATION OF CYBER TALENT
          </div>
          <h1>
            UCAO
            <br />
            CYBER <span className="text-primary">BATTLE</span>
            <span className="title-cursor">_</span>
          </h1>
          <div className="hero-tagline">
            <span />
            Think. Hack. Capture.
          </div>
          <p>
            Push your limits. Break the ordinary. A hands-on cybersecurity
            <br className="desktop-break" /> competition for curious minds and fearless problem-solvers.
          </p>
          <div className="hero-buttons">
            <Link to="/challenges" className="btn btn-primary">
              Explore Challenges <ArrowRight size={17} />
            </Link>
            <Link to={user ? '/profile' : '/register'} className="btn btn-outline">
              {user ? 'Open Operator Profile' : 'Join the Battle'} <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="hero-note">
            <ShieldCheck size={14} />
            <span>All skill levels welcome</span>
            <i />
            <span className="mono">
              FLAG FORMAT: <b>{stats.flag_format}</b>
            </span>
          </div>
        </div>
        <div className="hero-coordinate mono">
          SYS.STATUS <span className="text-primary">// READY</span>
          <br />
          ARENA <span className="text-primary">// ONLINE</span>
        </div>
      </section>

      <div className="shell">
        <section className="stats-bar">
          <div className="stat">
            <Flag size={21} />
            <div>
              <strong>{challengeDisplay}</strong>
              <span>Challenges</span>
              <small>
                {stats.published_challenges > 0
                  ? `${stats.published_challenges} live of ${stats.target_challenges}`
                  : 'Designed to test your skills'}
              </small>
            </div>
          </div>
          <div className="stat">
            <Layers size={21} />
            <div>
              <strong>{categoryDisplay}</strong>
              <span>Categories</span>
              <small>
                {stats.categories_count > 0
                  ? `${stats.categories_count} disciplines to explore`
                  : 'Multiple ways to find your edge'}
              </small>
            </div>
          </div>
          <div className="stat">
            <Users size={21} />
            <div>
              <strong>{stats.registered_players > 0 ? stats.registered_players : '—'}</strong>
              <span>Registered players</span>
              <small>Be part of the first wave</small>
            </div>
          </div>
          <div className="stat">
            <CheckCheck size={21} />
            <div>
              <strong>{stats.total_solves > 0 ? stats.total_solves : '—'}</strong>
              <span>Challenges solved</span>
              <small>Your next breakthrough awaits</small>
            </div>
          </div>
        </section>

        <section className="intro-row">
          <div>
            <div className="eyebrow">YOUR MISSION STARTS HERE</div>
            <h2>One arena. Endless possibilities.</h2>
          </div>
          <p>
            Go beyond theory. Uncover vulnerabilities, unravel mysteries,
            <br />
            and turn your knowledge into real-world skills.
          </p>
        </section>

        <section className="mission-grid">
          {[
            {
              Icon: Terminal,
              n: '01',
              title: 'Find your challenge',
              text: 'Explore the arena and choose a challenge that sparks your curiosity.',
            },
            {
              Icon: Crosshair,
              n: '02',
              title: 'Capture the flag',
              text: `Investigate, experiment, and submit the hidden ${stats.flag_format} flag.`,
            },
            {
              Icon: Trophy,
              n: '03',
              title: 'Climb the ranks',
              text: 'Earn points for every solve. Make your mark on the leaderboard.',
            },
          ].map(({ Icon, n, title, text }) => (
            <div key={n} className="mission-card">
              <div className="mission-top">
                <span className="mission-icon">
                  <Icon size={22} />
                </span>
                <span className="mono step-number">/{n}</span>
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </section>

        {/* Challenge Categories */}
        {categories.length > 0 && (
          <section className="section-block">
            <div className="section-title">
              <div>
                <div className="eyebrow">DISCIPLINES</div>
                <h2>Challenge categories</h2>
              </div>
              <Link to="/challenges" className="text-link">
                Browse arena <ArrowRight size={15} />
              </Link>
            </div>
            <div className="categories-grid">
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/challenges?category=${encodeURIComponent(cat.slug)}`}
                  className="category-card"
                >
                  <span
                    className="badge"
                    style={{
                      color: cat.color,
                      borderColor: `${cat.color}44`,
                      background: `${cat.color}18`,
                      width: 'fit-content',
                    }}
                  >
                    {cat.name}
                  </span>
                  <p>{cat.description || 'Explore challenges in this discipline.'}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Featured Challenges or Preparing State */}
        <section className="section-block">
          <div className="section-title">
            <div>
              <div className="eyebrow">PICK YOUR BATTLEGROUND</div>
              <h2>The challenge arena</h2>
            </div>
            <Link to="/challenges" className="text-link">
              View all challenges <ArrowRight size={16} />
            </Link>
          </div>

          {featured.length === 0 ? (
            <div className="arena-empty">
              <div className="arena-visual">
                <LockKeyhole size={28} />
                <span className="mono">CHALLENGES INITIALIZING</span>
              </div>
              <div>
                <h3>The next battle is taking shape.</h3>
                <p>
                  {stats.target_challenges} challenges. {stats.target_categories} categories. Our
                  challenge authors are preparing the arena.
                  <br />
                  Create your account and be ready when the first flags drop.
                </p>
                <Link to={user ? '/challenges' : '/register'} className="text-link">
                  {user ? 'Open arena' : 'Secure your place'} <ChevronRight size={16} />
                </Link>
              </div>
              <span className="status-chip">PREPARING</span>
            </div>
          ) : (
            <div className="challenge-grid" style={{ marginTop: 24 }}>
              {featured.map((ch) => {
                const { flagPoints, writeupPoints } = splitChallengePoints(ch.points);
                return (
                  <Link
                    key={ch.id}
                    to={`/challenge/${ch.id}`}
                    className={`challenge-card ${ch.is_solved ? 'solved' : ''}`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span className="badge">{ch.category?.name ?? 'General'}</span>
                      <span className={difficultyBadgeClass(ch.difficulty)}>{ch.difficulty}</span>
                    </div>
                    <h3>{ch.title}</h3>
                    {ch.summary && <p>{ch.summary}</p>}
                    {user && ch.is_solved && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {ch.writeup_status === 'approved' ? (
                          <span className="badge badge-easy">WU APPROVED</span>
                        ) : ch.writeup_status === 'pending' ? (
                          <span className="badge badge-purple">WU SUBMITTED · PENDING</span>
                        ) : ch.writeup_status === 'rejected' ? (
                          <span className="badge badge-insane">WU DECLINED</span>
                        ) : (
                          <span className="badge badge-medium">WRITE-UP MISSING</span>
                        )}
                      </div>
                    )}
                    <div
                      style={{
                        marginTop: 'auto',
                        paddingTop: 10,
                        borderTop: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12,
                      }}
                    >
                      <span className="mono text-primary">
                        {ch.points} pts{' '}
                        <span className="text-muted" style={{ fontSize: 10 }}>
                          ({flagPoints}+{writeupPoints})
                        </span>
                      </span>
                      <span className="mono text-muted">
                        {ch.is_solved ? 'SOLVED ✓' : `${ch.solves_count ?? 0} solves`}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section className="lower-grid">
          <div className="leader-panel">
            <div className="section-title">
              <div>
                <div className="eyebrow">THE HALL OF FAME</div>
                <h2>Top operators</h2>
              </div>
              <Trophy size={22} className="text-primary" />
            </div>
            <div className="table-label mono">
              <span>RANK / OPERATOR</span>
              <span>POINTS</span>
            </div>
            {topPlayers.length === 0 ? (
              <EmptyState
                title="The leaderboard starts with you"
                description="Solve the first challenge and claim your spot."
                icon="trophy"
              />
            ) : (
              <div>
                {topPlayers.map((entry) => (
                  <div key={entry.user_id} className="row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span
                        className="mono"
                        style={{
                          width: 24,
                          color: entry.rank === 1 ? 'var(--primary)' : 'var(--muted-foreground)',
                        }}
                      >
                        #{entry.rank}
                      </span>
                      <Avatar username={entry.username} avatarUrl={entry.avatar_url} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{entry.username}</div>
                        <div className="text-muted mono" style={{ fontSize: 10 }}>
                          {entry.solves_count} solved
                        </div>
                      </div>
                    </div>
                    <strong className="mono text-primary">{entry.total_points} pts</strong>
                  </div>
                ))}
              </div>
            )}
            <Link to="/leaderboard" className="panel-link">
              View full leaderboard <ArrowUpRight size={16} />
            </Link>
          </div>

          <div className="callout">
            <span className="callout-icon">
              <ShieldCheck size={31} />
            </span>
            <div className="eyebrow">MORE THAN A COMPETITION</div>
            <h2>
              Your curiosity.
              <br />
              Your greatest weapon.
            </h2>
            <p>
              You don’t need to know everything to start.
              <br />
              You just need the drive to figure it out.
            </p>
            <Link to={user ? '/challenges' : '/register'} className="btn btn-primary">
              {user ? 'Explore the arena' : 'Accept the challenge'} <ArrowRight size={17} />
            </Link>
            <span className="callout-code mono">&gt; growth.mindset = true;</span>
          </div>
        </section>

        <div className="bottom-strip mono">
          <span>
            <i /> A SAFE SPACE TO LEARN. A REAL ARENA TO GROW.
          </span>
          <span>LEARN / HACK / REPEAT</span>
        </div>
      </div>
    </main>
  );
}

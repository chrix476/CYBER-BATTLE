import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { PageHeading } from '@/components/PageHeading';

export function RegisterPage() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (!/^[a-zA-Z0-9_.-]{2,40}$/.test(username.trim())) {
      setMessage({
        type: 'error',
        text: 'Username must be 2–40 chars (letters, numbers, _, ., -).',
      });
      return;
    }

    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/profile`,
        data: {
          username: username.trim(),
          full_name: fullName.trim(),
        },
      },
    });
    setLoading(false);

    if (error) {
      setMessage({ type: 'error', text: error.message });
      toast.error(error.message);
      return;
    }

    if (data.session) {
      toast.success('Account created! Welcome to UCAO Cyber Battle.');
      navigate('/profile');
    } else {
      const msg = 'Registration successful! Please check your email to confirm your account before logging in.';
      setMessage({ type: 'success', text: msg });
      toast.success(msg);
    }
  };

  return (
    <main className="shell page-main">
      <div className="auth-panel">
        <PageHeading
          eyebrow="JOIN THE BATTLE"
          title="Create your ID."
          description="Register for UCAO Cyber Battle and claim your spot on the leaderboard."
        />
        <div className="panel">
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="reg-fullname">Full name</label>
              <input
                id="reg-fullname"
                type="text"
                maxLength={100}
                placeholder="Ada Lovelace"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="reg-username">Username (handle)</label>
              <input
                id="reg-username"
                type="text"
                required
                minLength={2}
                maxLength={40}
                placeholder="z3r0_cool"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="reg-email">Email</label>
              <input
                id="reg-email"
                type="email"
                required
                autoComplete="email"
                placeholder="operator@ucao.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="reg-password">Password</label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {message && (
              <div className={`notice ${message.type === 'success' ? 'notice-success' : 'notice-error'}`}>
                {message.text}
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading && <span className="spinner" />}
              Create account
            </button>
          </form>
          <div className="auth-links">
            <span className="text-muted">Already registered?</span>
            <Link to="/login">Log in</Link>
          </div>
        </div>
      </div>
    </main>
  );
}

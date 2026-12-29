import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { PageHeading } from '@/components/PageHeading';

export function ResetPasswordPage() {
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    if (hashParams.get('type') === 'recovery') {
      setReady(true);
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setReady(true);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setStatus({ type: 'error', text: 'Passwords do not match.' });
      return;
    }
    setLoading(true);
    setStatus(null);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      setStatus({ type: 'error', text: error.message });
      toast.error(error.message);
      return;
    }
    const msg = 'Your password has been updated. You can now log in.';
    setStatus({ type: 'success', text: msg });
    toast.success(msg);
  };

  return (
    <main className="shell page-main">
      <div className="auth-panel">
        <PageHeading
          eyebrow="SECURE YOUR ACCOUNT"
          title="A fresh start."
          description="Choose a strong new password for your account."
        />
        <div className="panel">
          {ready ? (
            <form onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="new-pass">New password</label>
                <input
                  id="new-pass"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="confirm-pass">Confirm password</label>
                <input
                  id="confirm-pass"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading && <span className="spinner" />}
                Update password
              </button>
            </form>
          ) : (
            <p className="text-muted" style={{ lineHeight: 1.7, margin: 0 }}>
              Open the password recovery link from your email to reset your password.{' '}
              <Link to="/forgot-password" className="text-primary">
                Request a new link
              </Link>
              .
            </p>
          )}
          {status && (
            <div className={`notice ${status.type === 'success' ? 'notice-success' : 'notice-error'}`}>
              {status.text}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

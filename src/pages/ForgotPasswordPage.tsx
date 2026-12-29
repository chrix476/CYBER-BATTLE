import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { PageHeading } from '@/components/PageHeading';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setStatus(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);
    if (error) {
      setStatus({ type: 'error', text: error.message });
      toast.error(error.message);
      return;
    }
    const text = 'If an account matches that email, a password reset link has been sent.';
    setStatus({ type: 'success', text });
    toast.success(text);
  };

  return (
    <main className="shell page-main">
      <div className="auth-panel">
        <PageHeading
          eyebrow="ACCOUNT RECOVERY"
          title="Reset password."
          description="Enter your email address to receive a recovery link."
        />
        <div className="panel">
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="forgot-email">Email</label>
              <input
                id="forgot-email"
                type="email"
                required
                autoComplete="email"
                placeholder="operator@ipnet.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            {status && (
              <div className={`notice ${status.type === 'success' ? 'notice-success' : 'notice-error'}`}>
                {status.text}
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading && <span className="spinner" />}
              Send recovery link
            </button>
          </form>
          <div className="auth-links">
            <Link to="/login">Back to login</Link>
          </div>
        </div>
      </div>
    </main>
  );
}

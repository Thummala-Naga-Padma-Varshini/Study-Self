import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, ShieldCheck, X } from 'lucide-react';
import type { AuthState } from '../types.ts';
import { api } from '../lib/api.ts';

interface AdminAuthModalProps {
  open: boolean;
  auth: AuthState;
  onClose: () => void;
  onSuccess: (next: AuthState) => void;
}

export function AdminAuthModal({
  open,
  auth,
  onClose,
  onSuccess,
}: AdminAuthModalProps) {
  const isSetup = auth.needsSetup;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    const id = window.setTimeout(() => emailRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open, isSetup]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim();
    if (isSetup) {
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError('Enter a valid admin email address.');
        return;
      }
      if (password.length < 6) {
        setError('Choose a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else {
      if (!password) {
        setError('Enter your admin password or passcode.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const next = isSetup
        ? await api.authSetup({ email: cleanEmail, password })
        : await api.authLogin({ email: cleanEmail, password });
      onSuccess(next);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isSetup
            ? 'Could not create admin account.'
            : 'Invalid admin credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
    >
      <div
        className="fixed inset-0 bg-[#0B0F14]/45 dark:bg-black/60 backdrop-blur-xs motion-overlay-dim"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl surface-card border border-[var(--border-strong)] shadow-2xl overflow-hidden motion-pop">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-4 border-b border-[var(--border-divider)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center shrink-0">
              {isSetup ? (
                <ShieldCheck className="w-4 h-4 text-[var(--accent-text)]" />
              ) : (
                <Lock className="w-4 h-4 text-[var(--accent-text)]" />
              )}
            </div>
            <div>
              <h2
                id="admin-auth-title"
                className="font-display text-base font-semibold text-[var(--text-primary)]"
              >
                {isSetup ? 'Set Up Admin Access' : 'Admin Sign In'}
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                {isSetup
                  ? 'Claim library management access once to upload and organize PDFs.'
                  : 'Sign in to upload, rename, move, re-index, or delete PDFs.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {isSetup && (
            <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-3.5 py-2.5 text-[11.5px] text-[var(--accent-text)] leading-relaxed">
              This one-time setup locks immediately once claimed. Students continue to have read and study access without signing in.
            </div>
          )}

          <div>
            <label
              htmlFor="admin-email"
              className="block text-xs font-medium text-[var(--text-body)] mb-1.5"
            >
              {isSetup ? 'Admin Email' : 'Admin Email'}
              {!isSetup && auth.envConfigured && (
                <span className="text-[var(--text-muted)] font-normal">
                  {' '}(leave blank if using passcode only)
                </span>
              )}
            </label>
            <input
              ref={emailRef}
              id="admin-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required={isSetup}
              placeholder="admin@example.com"
              className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="block text-xs font-medium text-[var(--text-body)] mb-1.5"
            >
              {isSetup ? 'Create Password (min 6 characters)' : 'Password / Passcode'}
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder={isSetup ? 'At least 6 characters' : 'Enter admin password'}
                className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] pl-3.5 pr-10 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="admin-password-confirm"
                className="block text-xs font-medium text-[var(--text-body)] mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="admin-password-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder="Re-enter your password"
                className="w-full rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] transition-colors"
            >
              Continue as Student
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSetup ? 'Claim Admin Access' : 'Sign In'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

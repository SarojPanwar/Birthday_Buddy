import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import type { UserProfile } from '../shared/types';
import { apiFetch, readJsonResponse } from '../lib/apiClient';
import { detectBrowserTimezone } from '../lib/timezones';

export type AuthModalMode = 'login' | 'signup';
type InternalAuthMode = AuthModalMode | 'forgot';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<InternalAuthMode>(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const firstInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setInfoMessage(null);
    setShowPassword(false);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      firstInputRef.current?.focus();
    }, 40);
    return () => clearTimeout(t);
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const switchMode = (nextMode: InternalAuthMode) => {
    if (submitting || nextMode === mode) return;
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
    setShowPassword(false);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    const trimmedUsername = username.trim();

    if (mode === 'forgot') {
      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        setError('Please enter a valid email address.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: trimmedEmail }),
        });
        const data = await readJsonResponse<{ ok?: boolean; message?: string; error?: string }>(
          res,
          '/api/auth/forgot-password',
        );
        setInfoMessage(
          data.message ||
            "If an account exists for that email, we've sent a password reset link that expires in 30 minutes.",
        );
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to send reset email right now.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signup' && trimmedUsername.length < 2) {
      setError('Please enter a username (at least 2 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode === 'signup' && password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (mode === 'login' && password.length === 0) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? {
              username: trimmedUsername,
              email: trimmedEmail,
              password,
              rememberMe,
              defaultTimezone: detectBrowserTimezone(),
            }
          : {
              email: trimmedEmail,
              password,
              rememberMe,
            };

      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await readJsonResponse<{ user?: UserProfile; error?: string }>(res, endpoint);
      if (!data.user) {
        throw new Error(data.error || 'Authentication failed. Please try again.');
      }

      onSuccess(data.user);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1629]/45 p-3 backdrop-blur-[2px] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#F1DFE7] bg-white shadow-[0_20px_50px_rgba(31,22,41,0.2)] animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bday-ribbon h-1 w-full" />

        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 sm:gap-4">
            <div>
              <h2
                id="auth-modal-title"
                className="text-xl font-extrabold tracking-tight text-[#1F1629]"
              >
                {mode === 'login'
                  ? 'Welcome back'
                  : mode === 'signup'
                    ? 'Create your account'
                    : 'Reset your password'}
              </h2>
              <p className="mt-1 text-sm text-[#4A3F57]">
                {mode === 'login'
                  ? 'Log in to view your birthdays, reminders, and cards.'
                  : mode === 'signup'
                    ? 'Sign up to start keeping every celebration organized.'
                    : "Enter your email and we'll send you a link to reset your password."}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close sign in dialog"
              className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg p-1.5 text-[#6C5F79] transition hover:bg-[#FFF1F2] hover:text-[#1F1629] disabled:opacity-50"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {mode !== 'forgot' && (
            <div
              className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-[#F1DFE7] bg-[#FFFBF7] p-1"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                disabled={submitting}
                className={`rounded-lg py-2 text-sm font-bold transition ${
                  mode === 'login'
                    ? 'bg-white text-[#BE123C] shadow-xs'
                    : 'text-[#6C5F79] hover:text-[#1F1629]'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                disabled={submitting}
                className={`rounded-lg py-2 text-sm font-bold transition ${
                  mode === 'signup'
                    ? 'bg-white text-[#BE123C] shadow-xs'
                    : 'text-[#6C5F79] hover:text-[#1F1629]'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          <form
            key={mode}
            method="post"
            onSubmit={handleSubmit}
            className="mt-5 space-y-4"
            noValidate
          >
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-username"
                  className="block text-sm font-semibold text-[#1F1629]"
                >
                  Username
                </label>
                <input
                  ref={firstInputRef}
                  id="auth-username"
                  name="username"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoComplete="name"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Your name"
                  disabled={submitting}
                  className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9F92AB] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 disabled:opacity-60"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-sm font-semibold text-[#1F1629]">
                Email
              </label>
              <input
                ref={mode !== 'signup' ? firstInputRef : undefined}
                id="auth-email"
                name="email"
                type="email"
                required
                maxLength={160}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                disabled={submitting}
                className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9F92AB] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 disabled:opacity-60"
              />
            </div>

            {mode !== 'forgot' && (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-sm font-semibold text-[#1F1629]"
                    >
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        disabled={submitting}
                        className="text-xs font-semibold text-[#BE123C] hover:underline disabled:opacity-50"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="auth-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'signup' ? 8 : 1}
                      maxLength={128}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === 'signup' ? 'At least 8 characters' : 'Enter your password'
                      }
                      disabled={submitting}
                      className="w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#1F1629] placeholder:text-[#9F92AB] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      disabled={submitting}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-[#6C5F79] transition hover:text-[#1F1629]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {mode === 'signup' && (
                    <p className="mt-1 text-xs text-[#6C5F79]">Use at least 8 characters.</p>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#4A3F57] select-none">
                  <input
                    type="checkbox"
                    name="rememberMe"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    disabled={submitting}
                    className="h-4 w-4 rounded border-[#F1DFE7] text-[#E11D48] accent-[#E11D48] focus:ring-[#EC4899]/30"
                  />
                  <span>Remember me on this device</span>
                </label>
              </>
            )}

            {infoMessage && (
              <div
                className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
                role="status"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{infoMessage}</span>
              </div>
            )}

            {error && (
              <div
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#BE123C]"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.28)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {mode === 'signup'
                    ? 'Creating account…'
                    : mode === 'forgot'
                      ? 'Sending link…'
                      : 'Logging in…'}
                </>
              ) : mode === 'signup' ? (
                'Create account'
              ) : mode === 'forgot' ? (
                'Send reset link'
              ) : (
                'Log in'
              )}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-[#6C5F79]">
            {mode === 'login' ? (
              <>
                New to Birthday Buddy?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  disabled={submitting}
                  className="font-bold text-[#BE123C] hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : mode === 'signup' ? (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  disabled={submitting}
                  className="font-bold text-[#BE123C] hover:underline"
                >
                  Log in
                </button>
              </>
            ) : (
              <>
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  disabled={submitting}
                  className="font-bold text-[#BE123C] hover:underline"
                >
                  Back to log in
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { apiFetch, readJsonResponse } from '../lib/apiClient';

interface ResetPasswordPageProps {
  token: string;
  onDone: () => void;
}

export function ResetPasswordPage({ token, onDone }: ResetPasswordPageProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const hasValidTokenFormat = /^[a-f0-9]{64}$/i.test(token.trim());

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (!hasValidTokenFormat) {
      setError('This password reset link is invalid or has expired. Please request a new one.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: token.trim().toLowerCase(),
          password,
        }),
      });
      const data = await readJsonResponse<{ ok?: boolean; message?: string; error?: string }>(
        res,
        '/api/auth/reset-password',
      );
      setSuccessMessage(
        data.message || 'Your password has been updated. You can now log in with your new password.',
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reset your password right now. Please request a new link.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen text-[#1F1629] flex flex-col">
      <div className="bday-ribbon h-1.5 w-full" />
      <header className="border-b border-[#F1DFE7] bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:gap-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 shrink-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E11D48] via-[#EC4899] to-[#F97316] text-[#FFFBEB] shadow-sm">
              <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2.5L14.5 9.5L21.5 12L14.5 14.5L12 21.5L9.5 14.5L2.5 12L9.5 9.5L12 2.5Z" />
              </svg>
            </span>
            <span className="text-base font-extrabold tracking-tight text-[#1F1629] whitespace-nowrap">
              Birthday Buddy
            </span>
          </div>
          <button
            type="button"
            onClick={onDone}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#F1DFE7] bg-white px-3 py-2 text-xs font-semibold text-[#4A3F57] transition hover:bg-[#FFF1F2] hover:text-[#1F1629] whitespace-nowrap sm:min-h-0 sm:px-3.5 sm:text-sm"
          >
            <ArrowLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            Back to sign in
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full overflow-hidden rounded-2xl border border-[#F1DFE7] bg-white shadow-[0_14px_38px_rgba(225,29,72,0.1)]">
          <div className="bday-ribbon h-1 w-full" />
          <div className="p-5 sm:p-6">
            <h1 className="text-xl font-extrabold tracking-tight text-[#1F1629]">
              Set a new password
            </h1>
            <p className="mt-1 text-sm text-[#4A3F57]">
              Choose a new password with at least 8 characters for your account.
            </p>

            {successMessage ? (
              <div className="mt-5 space-y-4">
                <div
                  className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800"
                  role="status"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{successMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={onDone}
                  className="inline-flex w-full min-h-[44px] items-center justify-center rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.28)] transition hover:brightness-105"
                >
                  Continue to sign in
                </button>
              </div>
            ) : !hasValidTokenFormat ? (
              <div className="mt-5 space-y-4">
                <div
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-[#BE123C]"
                  role="alert"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    This password reset link is missing or invalid. Please request a new reset email
                    from the sign-in dialog.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onDone}
                  className="inline-flex w-full min-h-[44px] items-center justify-center rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.28)] transition hover:brightness-105"
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <form method="post" onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-sm font-semibold text-[#1F1629]"
                  >
                    New password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="reset-new-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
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
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-sm font-semibold text-[#1F1629]"
                  >
                    Confirm new password
                  </label>
                  <input
                    id="reset-confirm-password"
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={128}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    disabled={submitting}
                    className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9F92AB] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 disabled:opacity-60"
                  />
                </div>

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
                      Updating password…
                    </>
                  ) : (
                    'Update password'
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

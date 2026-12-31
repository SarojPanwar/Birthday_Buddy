import { useState } from 'react';
import { CalendarHeart, Gift, ShieldCheck, Sparkles } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';

import heroImageUrl from '../assets/images/birthday_buddy_editorial_1798366838962.jpg';

const HERO_IMAGE_URL = heroImageUrl;

export function AuthScreen() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in was canceled. Please try again when ready.');
      } else {
        setError('Unable to complete sign-in. Please allow popups and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen text-[#1F1629] flex flex-col">
      <div className="bday-ribbon h-1.5 w-full" />
      <header className="border-b border-[#F1DFE7] bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#E11D48] via-[#EC4899] to-[#F97316] text-[#FFFBEB] shadow-sm">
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
            onClick={handleSignIn}
            disabled={loading}
            className="rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(225,29,72,0.28)] transition hover:brightness-105 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-12 lg:py-16">
        <div className="grid w-full items-stretch gap-10 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-xs font-bold tracking-wide text-[#E11D48]">
              Your personal celebration companion
            </p>
            <h1 className="mt-3 text-[clamp(2.2rem,4vw,3.35rem)] font-extrabold leading-[1.08] tracking-tight text-[#1F1629]">
              Remember the date. Celebrate the person.{' '}
              <span className="bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] bg-clip-text text-transparent">
                No matter the distance.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#4A3F57]">
              Never miss a birthday again. Set personal reminders, create heartfelt wishes and beautiful cards, and discover cakes and gifts near your loved ones — all in one place.
            </p>

            <div className="mt-8">
              <button
                type="button"
                onClick={handleSignIn}
                disabled={loading}
                className="inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-7 py-2.5 text-sm font-bold text-white shadow-[0_8px_22px_rgba(225,29,72,0.3)] transition hover:brightness-105 disabled:opacity-60 whitespace-nowrap"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1H12v2.9h5.35c-.23 1.4-1.6 4.1-5.35 4.1-3.22 0-5.85-2.66-5.85-5.95S8.78 6.2 12 6.2c1.83 0 3.06.78 3.76 1.45l2.57-2.48C16.68 3.63 14.55 2.7 12 2.7 6.86 2.7 2.7 6.86 2.7 12s4.16 9.3 9.3 9.3c5.37 0 8.93-3.77 8.93-9.08 0-.61-.07-1.08-.15-1.12z"
                  />
                </svg>
                {loading ? 'Connecting account…' : 'Continue with Google'}
              </button>
            </div>

            {error && (
              <p className="mt-4 max-w-md rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#BE123C]" role="alert">
                {error}
              </p>
            )}

            <div className="mt-10 grid gap-5 border-t border-[#F1DFE7] pt-8 sm:grid-cols-2">
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFE4E6] text-[#E11D48]">
                  <CalendarHeart className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#1F1629]">Never miss a special day</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6C5F79]">
                    Get personalized reminders exactly when you need them.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#CCFBF1] text-[#0F766E]">
                  <Gift className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#1F1629]">Surprise them from anywhere</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6C5F79]">
                    Discover cakes, flowers and gift shops near your loved ones.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706]">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#1F1629]">Make every wish personal</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6C5F79]">
                    Create meaningful wishes and personalized birthday cards.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#1F1629]">Your people, your private space</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6C5F79]">
                    Keep important dates, preferences and memories in one place.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full overflow-hidden rounded-3xl border-2 border-[#FCE7F3] bg-white shadow-[0_14px_38px_rgba(225,29,72,0.12)]">
              {!imgFailed ? (
                <img
                  src={HERO_IMAGE_URL}
                  alt="Handmade ceramic cake stand with berry ribbon and glowing taper candles"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-72 w-full object-cover sm:h-96 lg:h-full lg:min-h-[460px]"
                />
              ) : (
                <div className="flex h-72 w-full flex-col items-center justify-center bg-gradient-to-br from-[#FFE4E6] via-[#FEF3C7] to-[#E0F2FE] p-8 text-center lg:h-full lg:min-h-[460px]">
                  <CalendarHeart className="h-12 w-12 text-[#E11D48]" />
                  <p className="mt-4 text-2xl font-extrabold text-[#1F1629]">Birthday Buddy</p>
                  <p className="mt-1 text-sm text-[#4A3F57]">Joyful, dependable birthday reminders</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

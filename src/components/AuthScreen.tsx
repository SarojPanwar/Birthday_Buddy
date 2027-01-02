import { useState } from 'react';
import { CalendarHeart, Gift, ShieldCheck, Sparkles } from 'lucide-react';
import type { UserProfile } from '../shared/types';
import { AuthModal, type AuthModalMode } from './AuthModal';

import heroImageUrl from '../assets/images/birthday_buddy_editorial_1798366838962.jpg';

const HERO_IMAGE_URL = heroImageUrl;

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<AuthModalMode>('login');
  const [imgFailed, setImgFailed] = useState(false);

  const openAuthModal = (mode: AuthModalMode) => {
    setModalMode(mode);
    setModalOpen(true);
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
            onClick={() => openAuthModal('login')}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-4 py-2 text-sm font-semibold text-white shadow-[0_4px_14px_rgba(225,29,72,0.28)] transition hover:brightness-105 whitespace-nowrap sm:min-h-0"
          >
            Sign in
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-7 sm:px-6 sm:py-12 lg:py-16">
        <div className="grid w-full items-stretch gap-8 sm:gap-10 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="text-xs font-bold tracking-wide text-[#E11D48]">
              Your personal celebration companion
            </p>
            <h1 className="mt-2.5 text-[clamp(1.85rem,7vw,3.35rem)] font-extrabold leading-[1.1] tracking-tight text-[#1F1629] sm:mt-3 sm:leading-[1.08]">
              Remember the date. Celebrate the person.{' '}
              <span className="bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] bg-clip-text text-transparent">
                No matter the distance.
              </span>
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#4A3F57] sm:mt-5 sm:text-base">
              Never miss a birthday again. Set personal reminders, create heartfelt wishes and beautiful cards, and discover cakes and gifts near your loved ones — all in one place.
            </p>

            <div className="mt-7 grid gap-4 border-t border-[#F1DFE7] pt-6 sm:mt-10 sm:grid-cols-2 sm:gap-5 sm:pt-8">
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
                  className="h-56 w-full object-cover sm:h-96 lg:h-full lg:min-h-[460px]"
                />
              ) : (
                <div className="flex h-56 w-full flex-col items-center justify-center bg-gradient-to-br from-[#FFE4E6] via-[#FEF3C7] to-[#E0F2FE] p-8 text-center sm:h-72 lg:h-full lg:min-h-[460px]">
                  <CalendarHeart className="h-12 w-12 text-[#E11D48]" />
                  <p className="mt-4 text-2xl font-extrabold text-[#1F1629]">Birthday Buddy</p>
                  <p className="mt-1 text-sm text-[#4A3F57]">Joyful, dependable birthday reminders</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <AuthModal
        open={modalOpen}
        initialMode={modalMode}
        onClose={() => setModalOpen(false)}
        onSuccess={onAuthenticated}
      />
    </div>
  );
}

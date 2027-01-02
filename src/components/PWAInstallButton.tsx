import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { canInstall, showIosGuide, setShowIosGuide, installApp } = usePWAInstall();

  if (!canInstall) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => void installApp()}
        className={
          compact
            ? 'inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap text-xs font-bold text-[#0F766E] hover:text-[#115E59]'
            : 'inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-bold text-[#0369A1] transition hover:bg-[#E0F2FE]'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Install app</span>
      </button>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-ios-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#F1DFE7] bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3 id="pwa-ios-title" className="text-base font-extrabold text-[#1F1629]">
                Install Birthday Buddy
              </h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close install instructions"
                className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg p-1 text-[#6C5F79] hover:bg-[#FFF1F5] hover:text-[#1F1629]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[#4A3F57]">
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FFE4E6] font-bold text-[#BE123C]">
                  1
                </span>
                <span>
                  Tap the <Share className="inline h-3.5 w-3.5 align-text-bottom text-[#0284C7]" />{' '}
                  <strong>Share</strong> button in Safari.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FFE4E6] font-bold text-[#BE123C]">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FFE4E6] font-bold text-[#BE123C]">
                  3
                </span>
                <span>
                  Open <strong>Birthday Buddy</strong> from your home screen to enable reminders.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="mt-4 min-h-[42px] w-full rounded-xl bg-gradient-to-r from-[#E11D48] to-[#F97316] px-4 py-2 text-xs font-bold text-white"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

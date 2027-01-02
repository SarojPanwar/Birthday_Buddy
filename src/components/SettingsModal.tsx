import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { UserProfile } from '../shared/types';
import { getTimezoneOptions } from '../lib/timezones';

interface SettingsModalProps {
  open: boolean;
  profile: UserProfile | null;
  onClose: () => void;
  onSave: (payload: { username: string; displayName: string; defaultTimezone: string }) => Promise<void>;
}

export function SettingsModal({ open, profile, onClose, onSave }: SettingsModalProps) {
  const [displayName, setDisplayName] = useState('');
  const [defaultTimezone, setDefaultTimezone] = useState('UTC');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tzOptions = useMemo(() => getTimezoneOptions(defaultTimezone), [defaultTimezone]);

  useEffect(() => {
    if (!open || !profile) return;
    setDisplayName(profile.username || profile.displayName || '');
    setDefaultTimezone(profile.defaultTimezone || 'UTC');
    setError(null);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!open || !profile) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim() || displayName.trim().length < 2) {
      setError('Username must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        username: displayName.trim(),
        displayName: displayName.trim(),
        defaultTimezone,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#13202B]/45 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#DCE3EB] bg-white p-5 sm:p-6 shadow-xl animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4 border-b border-[#E6ECF2] pb-4">
          <div className="min-w-0">
            <h2 id="settings-modal-title" className="text-xl font-bold tracking-tight text-[#13202B]">
              Account preferences
            </h2>
            <p className="mt-1 break-all text-sm text-[#526474]">{profile.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg p-1.5 text-[#526474] hover:bg-[#EBF1F6] hover:text-[#13202B]"
            aria-label="Close modal"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="pref-name" className="block text-sm font-semibold text-[#13202B]">
              Username
            </label>
            <input
              id="pref-name"
              type="text"
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#DCE3EB] bg-white px-3.5 py-2.5 text-sm text-[#13202B] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
            />
          </div>

          <div>
            <label htmlFor="pref-tz" className="block text-sm font-semibold text-[#13202B]">
              Default timezone
            </label>
            <select
              id="pref-tz"
              value={defaultTimezone}
              onChange={(e) => setDefaultTimezone(e.target.value)}
              className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#DCE3EB] bg-white px-3 py-2.5 text-sm text-[#13202B] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
            >
              {tzOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-[#526474]">
              Used for countdown calculations and default reminder schedules.
            </p>
          </div>

          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#B42318]" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2.5 border-t border-[#E6ECF2] pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-[44px] w-full rounded-xl border border-[#DCE3EB] bg-white px-4 py-2 text-sm font-medium text-[#394B5A] transition hover:bg-[#F5F7FA] sm:min-h-0 sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-5 py-2 text-sm font-bold text-white shadow-[0_4px_14px_rgba(225,29,72,0.28)] transition hover:brightness-105 disabled:opacity-60 sm:min-h-0 sm:w-auto"
            >
              {saving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

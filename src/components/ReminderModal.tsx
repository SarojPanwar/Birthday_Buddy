import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { BirthdayDTO, ReminderDTO } from '../shared/types';
import { detectBrowserTimezone, getTimezoneOptions } from '../lib/timezones';

interface ReminderModalProps {
  open: boolean;
  birthdays: BirthdayDTO[];
  initialBirthdayId?: number | null;
  editingReminder: ReminderDTO | null;
  defaultTimezone?: string;
  onClose: () => void;
  onSave: (payload: {
    birthdayId: number;
    daysBefore: number;
    notifyTime: string;
    timezone: string;
    customMessage: string;
    isPaused: boolean;
  }) => Promise<void>;
}

const PRESET_OPTIONS = [
  { value: '0', label: 'On birthday' },
  { value: '1', label: '1 day before' },
  { value: '7', label: '1 week before' },
  { value: 'custom', label: 'Custom days' },
];

export function ReminderModal({
  open,
  birthdays,
  initialBirthdayId,
  editingReminder,
  defaultTimezone,
  onClose,
  onSave,
}: ReminderModalProps) {
  const [birthdayId, setBirthdayId] = useState<number>(0);
  const [preset, setPreset] = useState<string>('0');
  const [customDays, setCustomDays] = useState<string>('3');
  const [notifyTime, setNotifyTime] = useState('09:00');
  const [timezone, setTimezone] = useState(defaultTimezone || detectBrowserTimezone());
  const [customMessage, setCustomMessage] = useState('');
  const [isPaused, setIsPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tzOptions = useMemo(() => getTimezoneOptions(timezone), [timezone]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingReminder) {
      setBirthdayId(editingReminder.birthdayId);
      if (editingReminder.daysBefore === 0 || editingReminder.daysBefore === 1 || editingReminder.daysBefore === 7) {
        setPreset(String(editingReminder.daysBefore));
      } else {
        setPreset('custom');
        setCustomDays(String(editingReminder.daysBefore));
      }
      setNotifyTime(editingReminder.notifyTime);
      setTimezone(editingReminder.timezone);
      setCustomMessage(editingReminder.customMessage || '');
      setIsPaused(editingReminder.isPaused);
    } else {
      const firstId = initialBirthdayId ?? birthdays[0]?.id ?? 0;
      setBirthdayId(firstId);
      setPreset('0');
      setCustomDays('3');
      setNotifyTime('09:00');
      setTimezone(defaultTimezone || detectBrowserTimezone());
      setCustomMessage('');
      setIsPaused(false);
    }
  }, [open, editingReminder, initialBirthdayId, birthdays, defaultTimezone]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!birthdayId) {
      setError('Please select a birthday first.');
      return;
    }

    const daysBefore = preset === 'custom' ? Number(customDays) : Number(preset);
    if (!Number.isInteger(daysBefore) || daysBefore < 0 || daysBefore > 365) {
      setError('Custom days before must be a whole number between 0 and 365.');
      return;
    }

    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(notifyTime)) {
      setError('Please select a valid notification time.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        birthdayId,
        daysBefore,
        notifyTime,
        timezone,
        customMessage: customMessage.trim(),
        isPaused,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#13202B]/45 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reminder-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#DCE3EB] bg-white p-4 sm:p-6 shadow-xl animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4 border-b border-[#E6ECF2] pb-4">
          <div className="min-w-0">
            <h2 id="reminder-modal-title" className="text-xl font-bold tracking-tight text-[#13202B]">
              {editingReminder ? 'Edit reminder' : 'Add reminder'}
            </h2>
            <p className="mt-1 text-sm text-[#526474]">
              Repeats automatically every year in the selected timezone.
            </p>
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
            <label htmlFor="rem-person" className="block text-sm font-semibold text-[#13202B]">
              Person
            </label>
            <select
              id="rem-person"
              value={birthdayId}
              disabled={!!editingReminder}
              onChange={(e) => setBirthdayId(Number(e.target.value))}
              className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#DCE3EB] bg-white px-3 py-2.5 text-sm text-[#13202B] disabled:bg-[#F5F7FA] disabled:text-[#526474] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
            >
              {birthdays.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.personName} ({b.formattedDate})
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-sm font-semibold text-[#13202B]">When to notify</span>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-xl bg-[#EBF1F6] p-1 sm:grid-cols-4 sm:gap-1">
              {PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPreset(opt.value)}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition whitespace-nowrap sm:min-h-0 ${
                    preset === opt.value
                      ? 'bg-white text-[#13202B] shadow-sm'
                      : 'text-[#526474] hover:text-[#13202B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {preset === 'custom' && (
            <div>
              <label htmlFor="rem-custom-days" className="block text-sm font-semibold text-[#13202B]">
                Days before birthday
              </label>
              <input
                id="rem-custom-days"
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
                className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#DCE3EB] bg-white px-3.5 py-2.5 text-sm tabular-nums text-[#13202B] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="rem-time" className="block text-sm font-semibold text-[#13202B]">
                Notification time
              </label>
              <input
                id="rem-time"
                type="time"
                value={notifyTime}
                onChange={(e) => setNotifyTime(e.target.value)}
                className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#DCE3EB] bg-white px-3.5 py-2.5 text-sm tabular-nums text-[#13202B] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
              />
            </div>
            <div>
              <label htmlFor="rem-timezone" className="block text-sm font-semibold text-[#13202B]">
                Timezone
              </label>
              <select
                id="rem-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#DCE3EB] bg-white px-3 py-2.5 text-sm text-[#13202B] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
              >
                {tzOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="rem-message" className="block text-sm font-semibold text-[#13202B]">
              Personalized message <span className="font-normal text-[#526474]">(optional)</span>
            </label>
            <textarea
              id="rem-message"
              rows={2}
              maxLength={300}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder="e.g., Wish your friend!"
              className="mt-1.5 w-full resize-none rounded-xl border border-[#DCE3EB] bg-white px-3.5 py-2.5 text-sm text-[#13202B] placeholder:text-[#8E9FAD] focus:border-[#163B50] focus:outline-none focus:ring-2 focus:ring-[#163B50]/15"
            />
            <p className="mt-1 text-right text-xs tabular-nums text-[#526474]">
              {customMessage.length}/300
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#394B5A]">
            <input
              type="checkbox"
              checked={isPaused}
              onChange={(e) => setIsPaused(e.target.checked)}
              className="h-4 w-4 rounded border-[#DCE3EB] text-[#163B50] focus:ring-[#163B50]"
            />
            Pause this reminder for now
          </label>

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
              className="min-h-[44px] w-full rounded-xl border border-[#DCE3EB] bg-white px-4 py-2 text-sm font-medium text-[#394B5A] transition hover:bg-[#F5F7FA] disabled:opacity-50 sm:min-h-0 sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || birthdays.length === 0}
              className="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-[#0D9488] to-[#0284C7] px-5 py-2 text-sm font-bold text-white shadow-[0_4px_14px_rgba(13,148,136,0.28)] transition hover:brightness-105 disabled:opacity-60 sm:min-h-0 sm:w-auto"
            >
              {saving ? 'Saving…' : editingReminder ? 'Save reminder' : 'Create reminder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

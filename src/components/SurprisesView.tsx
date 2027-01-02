import { useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  SURPRISE_TYPE_LABELS,
  type BirthdayCardDTO,
  type BirthdayDTO,
  type IntegrationStatus,
  type ScheduledSurpriseDTO,
  type SurpriseType,
} from '../shared/types';

interface SurprisesViewProps {
  birthdays: BirthdayDTO[];
  cards: BirthdayCardDTO[];
  surprises: ScheduledSurpriseDTO[];
  integrations: IntegrationStatus;
  defaultTimezone: string;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const STATUS_BADGES: Record<ScheduledSurpriseDTO['status'], string> = {
  scheduled: 'bg-[#f0f9ff] text-[#0369a1] border-[#bae6fd]',
  processing: 'bg-[#fefce8] text-[#a16207] border-[#fde047]',
  sent: 'bg-[#f0fdfa] text-[#0f766e] border-[#99f6e4]',
  failed: 'bg-red-50 text-[#b42318] border-red-200',
  skipped: 'bg-[#faf5ff] text-[#7e22ce] border-[#e9d5ff]',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function SurprisesView({
  birthdays,
  cards,
  surprises,
  integrations: _integrations,
  defaultTimezone,
  apiFetch,
  onRefresh,
  onNotify,
}: SurprisesViewProps) {
  const [birthdayId, setBirthdayId] = useState<string>(birthdays[0] ? String(birthdays[0].id) : '');
  const [cardId, setCardId] = useState<string>('');
  const [surpriseType, setSurpriseType] = useState<SurpriseType>('cake_reminder');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [recipientWhatsapp, setRecipientWhatsapp] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedBirthday = birthdays.find((b) => String(b.id) === birthdayId);

  const applyPreset = (preset: 'midnight_whatsapp' | 'cake_day_before' | 'gift_3_days') => {
    const b = selectedBirthday ?? birthdays[0];
    if (!b) return;
    setBirthdayId(String(b.id));
    const baseDate = new Date(`${b.nextBirthdayDate}T00:00:00`);
    if (preset === 'midnight_whatsapp') {
      setSurpriseType('whatsapp_reminder');
      setTitle(`Send midnight WhatsApp wish to ${b.personName}`);
      setMessage(`Wishing you the brightest birthday ever, ${b.personName}!`);
      setRecipientWhatsapp(b.whatsappNumber ?? '');
      setScheduledFor(toLocalInput(baseDate));
    } else if (preset === 'cake_day_before') {
      setSurpriseType('cake_reminder');
      setTitle(`Order birthday cake for ${b.personName}`);
      setMessage(`Check nearby bakeries for ${b.city || b.personName}'s delivery address tomorrow.`);
      baseDate.setDate(baseDate.getDate() - 1);
      baseDate.setHours(10, 0, 0, 0);
      setScheduledFor(toLocalInput(baseDate));
    } else {
      setSurpriseType('gift_reminder');
      setTitle(`Buy gift for ${b.personName}`);
      setMessage(`Time to pick out a thoughtful gift before ${b.personName}'s birthday!`);
      baseDate.setDate(baseDate.getDate() - 3);
      baseDate.setHours(11, 0, 0, 0);
      setScheduledFor(toLocalInput(baseDate));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!birthdayId) {
      setError('Select a birthday person first.');
      return;
    }
    if (!title.trim()) {
      setError('Enter a surprise title.');
      return;
    }
    if (!scheduledFor) {
      setError('Choose a date and time.');
      return;
    }
    const dt = new Date(scheduledFor);
    if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
      setError('Please pick a future date and time.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/surprises', {
        method: 'POST',
        body: JSON.stringify({
          birthdayId: Number(birthdayId),
          cardId: cardId ? Number(cardId) : null,
          surpriseType,
          title: title.trim(),
          message: message.trim(),
          recipientWhatsapp: recipientWhatsapp.trim() || null,
          whatsappConsent: false,
          scheduledFor: dt.toISOString(),
          timezone: defaultTimezone,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Unable to schedule surprise.');
        return;
      }
      setTitle('');
      setMessage('');
      setCardId('');
      setScheduledFor('');
      await onRefresh();
      onNotify('Birthday surprise scheduled.');
    } catch {
      setError('Unable to schedule surprise right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: number) => {
    try {
      const res = await apiFetch(`/api/surprises/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      if (res.ok) {
        await onRefresh();
        onNotify('Surprise cancelled.');
      }
    } catch {
      setError('Unable to cancel surprise.');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await apiFetch(`/api/surprises/${id}`, { method: 'DELETE' });
      if (res.ok) {
        await onRefresh();
        onNotify('Surprise deleted.');
      }
    } catch {
      setError('Unable to delete surprise.');
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <section className="rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#f97316]">
          Automated Planner
        </p>
        <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#1f1629] sm:text-2xl">
          Scheduled Surprises
        </h2>
        <p className="mt-1 text-sm text-[#6c5f79]">
          Plan midnight WhatsApp wishes, cake-order reminders, and gift prep alerts ahead of time
          with duplicate protection and retry handling.
        </p>

        {birthdays.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
            <button
              type="button"
              onClick={() => applyPreset('cake_day_before')}
              className="min-h-[38px] rounded-xl border border-[#f1dfe7] bg-[#fff7ed] px-3 py-1.5 text-left text-xs font-bold text-[#c2410c] hover:bg-[#ffedd5] sm:min-h-0 sm:text-center"
            >
              Preset: Order cake 1 day before
            </button>
            <button
              type="button"
              onClick={() => applyPreset('gift_3_days')}
              className="min-h-[38px] rounded-xl border border-[#f1dfe7] bg-[#fff1f2] px-3 py-1.5 text-left text-xs font-bold text-[#be123c] hover:bg-[#ffe4e6] sm:min-h-0 sm:text-center"
            >
              Preset: Buy gift 3 days before
            </button>
            <button
              type="button"
              onClick={() => applyPreset('midnight_whatsapp')}
              className="min-h-[38px] rounded-xl border border-[#99f6e4] bg-[#f0fdfa] px-3 py-1.5 text-left text-xs font-bold text-[#0f766e] hover:bg-[#ccfbf1] sm:min-h-0 sm:text-center"
            >
              Preset: Midnight WhatsApp wish
            </button>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-3.5 rounded-3xl border border-[#f1dfe7] bg-white p-4 shadow-sm sm:p-5 lg:col-span-5"
        >
          <h3 className="text-base font-bold text-[#1f1629]">Schedule a new surprise</h3>

          <div>
            <label className="block text-xs font-bold text-[#4a3f57]">Birthday person</label>
            <select
              value={birthdayId}
              onChange={(e) => {
                setBirthdayId(e.target.value);
                const found = birthdays.find((b) => String(b.id) === e.target.value);
                if (found?.whatsappNumber) setRecipientWhatsapp(found.whatsappNumber);
              }}
              className="mt-1 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-[#fffbf7] px-3 py-2 text-sm text-[#1f1629]"
            >
              {birthdays.length === 0 ? (
                <option value="">Add a birthday first</option>
              ) : (
                birthdays.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.personName} ({b.formattedNextDate})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#4a3f57]">Surprise type</label>
            <select
              value={surpriseType}
              onChange={(e) => setSurpriseType(e.target.value as SurpriseType)}
              className="mt-1 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-[#fffbf7] px-3 py-2 text-sm text-[#1f1629]"
            >
              {Object.entries(SURPRISE_TYPE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {surpriseType === 'whatsapp_reminder' && (
            <div className="space-y-2 rounded-xl bg-[#f0fdfa] p-3">
              <input
                type="tel"
                value={recipientWhatsapp}
                onChange={(e) => setRecipientWhatsapp(e.target.value)}
                placeholder="WhatsApp number (+91...)"
                className="w-full rounded-lg border border-[#99f6e4] bg-white px-3 py-1.5 text-xs text-[#1f1629]"
              />
              <div>
                <label className="block text-[11px] font-bold text-[#134e4a]">
                  Attach saved card (optional)
                </label>
                <select
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#99f6e4] bg-white px-3 py-1.5 text-xs text-[#1f1629]"
                >
                  <option value="">No card attached</option>
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} — {c.recipientName}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-[#0f766e]">
                You will receive a Web Push reminder at the scheduled time to open WhatsApp and
                share your wish or card.
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#4a3f57]">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Order chocolate truffle cake"
              className="mt-1 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#4a3f57]">Message / notes</label>
            <textarea
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Include cake flavor, gift idea, or birthday wish…"
              className="mt-1 w-full resize-none rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#4a3f57]">
              Date & time ({defaultTimezone})
            </label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="mt-1 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629]"
            />
          </div>

          {error && (
            <p className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#b42318]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || birthdays.length === 0}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#e11d48] via-[#ec4899] to-[#f97316] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Schedule surprise
          </button>
        </form>

        {/* List */}
        <section className="space-y-3 lg:col-span-7">
          {surprises.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#f1dfe7] bg-white p-10 text-center">
              <CalendarClock className="mx-auto h-8 w-8 text-[#f97316]" />
              <p className="mt-3 text-sm font-bold text-[#1f1629]">No surprises scheduled yet</p>
              <p className="mt-1 text-xs text-[#6c5f79]">
                Use a preset or fill in the planner to line up midnight wishes and cake reminders.
              </p>
            </div>
          ) : (
            surprises.map((s) => (
              <article
                key={s.id}
                className="rounded-2xl border border-[#f1dfe7] bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[#1f1629]">{s.title}</h3>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGES[s.status]}`}
                      >
                        {s.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#6c5f79]">
                      {SURPRISE_TYPE_LABELS[s.surpriseType] ?? s.surpriseType.replace(/_/g, ' ')}
                      {s.personName ? ` · For ${s.personName}` : ''}
                      {s.cardTitle ? ` · Card: ${s.cardTitle}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.status === 'scheduled' && (
                      <button
                        type="button"
                        onClick={() => void handleCancel(s.id)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#f1dfe7] px-2.5 py-1 text-xs font-semibold text-[#4a3f57] hover:bg-slate-50 sm:min-h-0"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(s.id)}
                      className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg p-1.5 text-[#b42318] hover:bg-red-50 sm:min-h-0 sm:min-w-0"
                      aria-label={`Delete ${s.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {s.message && <p className="mt-2 break-words text-xs text-[#4a3f57]">{s.message}</p>}

                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#6c5f79]">
                  <span>
                    Scheduled:{' '}
                    <strong className="text-[#1f1629]">
                      {new Date(s.scheduledFor).toLocaleString()}
                    </strong>
                  </span>
                  {s.recipientWhatsapp && <span>WhatsApp: {s.recipientWhatsapp}</span>}
                  {s.attempts > 0 && (
                    <span>
                      Attempts: {s.attempts}/{s.maxAttempts}
                    </span>
                  )}
                  {s.sentAt && (
                    <span className="inline-flex items-center gap-1 text-[#0f766e]">
                      <CheckCircle2 className="h-3 w-3" />
                      Sent {new Date(s.sentAt).toLocaleString()}
                    </span>
                  )}
                </div>

                {s.errorMessage && (
                  <p className="mt-2 break-words rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-[#b42318]">
                    {s.errorMessage}
                  </p>
                )}
              </article>
            ))
          )}
        </section>
      </div>
    </div>
  );
}

function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

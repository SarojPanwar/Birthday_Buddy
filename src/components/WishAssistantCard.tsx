import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, MessageCircle, PenLine } from 'lucide-react';
import {
  RELATIONSHIP_OPTIONS,
  type BirthdayDTO,
  type GeneratedWish,
  type WishLanguage,
  type WishTone,
} from '../shared/types';
import { buildWhatsAppClickToChatUrl, triggerWhatsAppLink } from '../lib/whatsappShare';
import { WhatsAppShareFallback } from './WhatsAppShareFallback';
import { apiFetch } from '../lib/apiClient';

interface WishAssistantCardProps {
  birthdays: BirthdayDTO[];
  aiAvailable: boolean;
  preselectedBirthday: BirthdayDTO | null;
  expanded?: boolean;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

const TONE_OPTIONS: Array<{ value: WishTone; label: string }> = [
  { value: 'emotional', label: 'Emotional' },
  { value: 'funny', label: 'Funny' },
  { value: 'formal', label: 'Formal' },
  { value: 'short', label: 'Short' },
];

export function WishAssistantCard({
  birthdays,
  aiAvailable,
  preselectedBirthday,
  expanded = false,
  onNotify,
}: WishAssistantCardProps) {
  const [selectedId, setSelectedId] = useState<string>('');
  const [customName, setCustomName] = useState('');
  const [customRelationship, setCustomRelationship] = useState('Friend');
  const [customNotes, setCustomNotes] = useState('');
  const [tone, setTone] = useState<WishTone>('emotional');
  const [language, setLanguage] = useState<WishLanguage>('English');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wishes, setWishes] = useState<GeneratedWish[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [waOpenIndex, setWaOpenIndex] = useState<number | null>(null);

  useEffect(() => {
    if (preselectedBirthday) {
      setSelectedId(String(preselectedBirthday.id));
      setCustomName(preselectedBirthday.personName);
      setCustomRelationship(preselectedBirthday.relationship);
      setCustomNotes(preselectedBirthday.notes || '');
      return;
    }
    if (!selectedId && birthdays.length > 0) {
      setSelectedId(String(birthdays[0].id));
      setCustomName(birthdays[0].personName);
      setCustomRelationship(birthdays[0].relationship);
      setCustomNotes(birthdays[0].notes || '');
    }
  }, [preselectedBirthday, birthdays, selectedId]);

  const selectedBirthday = birthdays.find((b) => String(b.id) === selectedId) ?? null;

  const handleSelectRecipient = (val: string) => {
    setSelectedId(val);
    setError(null);
    if (val === '__custom__') {
      setCustomName('');
      setCustomRelationship('Friend');
      setCustomNotes('');
      return;
    }
    const found = birthdays.find((b) => String(b.id) === val);
    if (found) {
      setCustomName(found.personName);
      setCustomRelationship(found.relationship);
      setCustomNotes(found.notes || '');
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const targetName = (selectedId === '__custom__' ? customName : selectedBirthday?.personName ?? customName).trim();
    const targetRel = selectedId === '__custom__' ? customRelationship : selectedBirthday?.relationship ?? customRelationship;
    const targetNotes = selectedId === '__custom__' ? customNotes : selectedBirthday?.notes ?? customNotes;
    const targetAge = selectedId === '__custom__' ? null : selectedBirthday?.turningAge ?? null;

    if (!targetName) {
      setError('Enter a name or pick someone from your birthday list.');
      return;
    }

    setGenerating(true);
    try {
      const res = await apiFetch('/api/ai/wishes', {
        method: 'POST',
        body: JSON.stringify({
          personName: targetName,
          relationship: targetRel,
          tone,
          language,
          notes: targetNotes.trim(),
          turningAge: targetAge,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate wishes right now.');
      }
      setWishes(data.wishes || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate wishes right now.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(idx);
      onNotify('Wish copied to clipboard.');
      setTimeout(() => setCopiedIndex((cur) => (cur === idx ? null : cur)), 2000);
    } catch {
      onNotify('Unable to copy automatically. Please select the text.', 'error');
    }
  };

  const shownWishes = expanded ? wishes : wishes.slice(0, 1);

  return (
    <section className="rounded-2xl border border-[#FBCFE8] bg-white/95 p-4 shadow-[0_6px_22px_rgba(225,29,72,0.08)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-[#1F1629]">Wish assistant</h2>
          <p className="mt-0.5 text-sm text-[#4A3F57]">Find the right words for a special day.</p>
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FEF3C7] to-[#FCE7F3] text-[#DB2777]">
          <PenLine className="h-4.5 w-4.5" />
        </div>
      </div>

      <form onSubmit={handleGenerate} className="mt-4 space-y-3.5">
        <div>
          <label htmlFor={expanded ? 'wa-person-exp' : 'wa-person'} className="block text-xs font-bold text-[#1F1629]">
            Who is it for?
          </label>
          <select
            id={expanded ? 'wa-person-exp' : 'wa-person'}
            value={selectedId || '__custom__'}
            onChange={(e) => handleSelectRecipient(e.target.value)}
            className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#FBCFE8] bg-white px-3.5 py-2.5 text-sm font-medium text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20"
          >
            {birthdays.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.personName}
              </option>
            ))}
            <option value="__custom__">Someone else (enter name)</option>
          </select>
        </div>

        {(selectedId === '__custom__' || birthdays.length === 0) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wa-custom-name" className="block text-xs font-bold text-[#1F1629]">
                Name
              </label>
              <input
                id="wa-custom-name"
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g., Anjali"
                className="mt-1 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#FBCFE8] bg-white px-3 py-2 text-sm text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20"
              />
            </div>
            <div>
              <label htmlFor="wa-custom-rel" className="block text-xs font-bold text-[#1F1629]">
                Relationship
              </label>
              <select
                id="wa-custom-rel"
                value={customRelationship}
                onChange={(e) => setCustomRelationship(e.target.value)}
                className="mt-1 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#FBCFE8] bg-white px-3 py-2 text-sm text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20"
              >
                {RELATIONSHIP_OPTIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={expanded ? 'wa-tone-exp' : 'wa-tone'} className="block text-xs font-bold text-[#1F1629]">
              Tone
            </label>
            <select
              id={expanded ? 'wa-tone-exp' : 'wa-tone'}
              value={tone}
              onChange={(e) => setTone(e.target.value as WishTone)}
              className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#FBCFE8] bg-white px-3 py-2.5 text-sm font-medium text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20"
            >
              {TONE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={expanded ? 'wa-lang-exp' : 'wa-lang'} className="block text-xs font-bold text-[#1F1629]">
              Language
            </label>
            <select
              id={expanded ? 'wa-lang-exp' : 'wa-lang'}
              value={language}
              onChange={(e) => setLanguage(e.target.value as WishLanguage)}
              className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#FBCFE8] bg-white px-3 py-2.5 text-sm font-medium text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20"
            >
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
            </select>
          </div>
        </div>

        {expanded && (
          <div>
            <label htmlFor="wa-notes" className="block text-xs font-bold text-[#1F1629]">
              Personal detail <span className="font-normal text-[#6C5F79]">(optional)</span>
            </label>
            <textarea
              id="wa-notes"
              rows={2}
              maxLength={400}
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              placeholder="Loves coffee, hiking, or celebrating quietly with family…"
              className="mt-1.5 w-full resize-none rounded-xl border border-[#FBCFE8] bg-white px-3.5 py-2 text-sm text-[#1F1629] placeholder:text-[#9F92AB] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20"
            />
          </div>
        )}

        <p className="text-xs leading-relaxed text-[#6C5F79]">
          {aiAvailable
            ? 'The name and relationship are sent to Gemini only when you generate a wish.'
            : 'Optional Gemini AI is not configured on this server. Reminders continue working normally.'}
        </p>

        <button
          type="submit"
          disabled={generating || !aiAvailable}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#DB2777] via-[#E11D48] to-[#F97316] px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.28)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {generating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Generating…
            </>
          ) : (
            'Generate wish'
          )}
        </button>

        {error && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#BE123C]" role="alert">
            {error}
          </p>
        )}
      </form>

      {shownWishes.length > 0 && (
        <div className="mt-4 space-y-3">
          {shownWishes.map((wish, idx) => (
            <div
              key={`${wish.title}-${idx}`}
              className="rounded-xl border border-[#FBCFE8] bg-gradient-to-br from-[#FFF1F2] via-[#FFFBEB] to-[#F0F9FF] p-4"
            >
              <p className="text-xs font-bold text-[#BE185D]">
                {wish.title} · {language}
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1F1629]">
                {wish.message}
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const url = buildWhatsAppClickToChatUrl({
                      phone:
                        selectedId === '__custom__' ? null : selectedBirthday?.whatsappNumber ?? null,
                      message: wish.message,
                    });
                    setWaOpenIndex(idx);
                    triggerWhatsAppLink(url);
                  }}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0d9488] px-3 py-2 text-sm font-bold text-white transition hover:bg-[#0f766e] sm:min-h-0 sm:w-auto sm:flex-1"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Share on WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(wish.message, idx)}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#FBCFE8] bg-white px-3 py-2 text-sm font-bold text-[#BE185D] transition hover:bg-[#FDF2F8] sm:min-h-0 sm:w-auto sm:flex-1"
                >
                  {copiedIndex === idx ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy wish
                    </>
                  )}
                </button>
              </div>
              {waOpenIndex === idx && (
                <div className="mt-2.5">
                  <WhatsAppShareFallback
                    clickToChatUrl={buildWhatsAppClickToChatUrl({
                      phone:
                        selectedId === '__custom__' ? null : selectedBirthday?.whatsappNumber ?? null,
                      message: wish.message,
                    })}
                    phone={
                      selectedId === '__custom__' ? null : selectedBirthday?.whatsappNumber ?? null
                    }
                    message={wish.message}
                    onCopySuccess={() => onNotify('Wish copied to clipboard.')}
                    onDismiss={() => setWaOpenIndex(null)}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

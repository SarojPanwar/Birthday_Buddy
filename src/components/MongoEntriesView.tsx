import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  RELATIONSHIP_OPTIONS,
  type MongoEntryDTO,
} from '../shared/types';
import { apiFetch, readJsonResponse } from '../lib/apiClient';
import { ConfirmDialog } from './ConfirmDialog';

interface MongoEntriesViewProps {
  entries: MongoEntryDTO[];
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onEntriesChange: (entries: MongoEntryDTO[]) => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

type SortMode = 'createdAt' | 'dateOfBirth';

function formatDobDisplay(isoDate: string): string {
  const fullMatch = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (fullMatch) {
    const dt = new Date(
      Date.UTC(Number(fullMatch[1]), Number(fullMatch[2]) - 1, Number(fullMatch[3])),
    );
    if (Number.isNaN(dt.getTime())) return isoDate;
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  }
  const monthDayMatch = isoDate.match(/^(\d{2})-(\d{2})$/);
  if (monthDayMatch) {
    const dt = new Date(Date.UTC(2000, Number(monthDayMatch[1]) - 1, Number(monthDayMatch[2])));
    if (Number.isNaN(dt.getTime())) return isoDate;
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(dt);
  }
  return isoDate;
}

function formatCreatedAt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

const PRESET_RELATIONSHIPS = RELATIONSHIP_OPTIONS.filter((rel) => rel !== 'Other');

export function MongoEntriesView({
  entries,
  loading,
  error: loadError,
  onRefresh,
  onEntriesChange,
  onNotify,
}: MongoEntriesViewProps) {
  const [name, setName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [relationship, setRelationship] = useState<string>('Friend');
  const [customRelationship, setCustomRelationship] = useState('');
  const [personalNote, setPersonalNote] = useState('');

  const [editingEntry, setEditingEntry] = useState<MongoEntryDTO | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [sortMode, setSortMode] = useState<SortMode>('createdAt');
  const [deletingEntry, setDeletingEntry] = useState<MongoEntryDTO | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const sortedEntries = useMemo(() => {
    const copy = [...entries];
    if (sortMode === 'dateOfBirth') {
      copy.sort((a, b) => a.dateOfBirth.localeCompare(b.dateOfBirth));
    } else {
      copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return copy;
  }, [entries, sortMode]);

  const resetForm = () => {
    setName('');
    setDateOfBirth('');
    setRelationship('Friend');
    setCustomRelationship('');
    setPersonalNote('');
    setEditingEntry(null);
  };

  const handleStartEdit = (entry: MongoEntryDTO) => {
    setEditingEntry(entry);
    setName(entry.name);
    setDateOfBirth(entry.dateOfBirth);
    const savedRel = (entry.relationship || 'Friend').trim();
    if (PRESET_RELATIONSHIPS.includes(savedRel as (typeof PRESET_RELATIONSHIPS)[number])) {
      setRelationship(savedRel);
      setCustomRelationship('');
    } else if (savedRel === 'Other') {
      setRelationship('Other');
      setCustomRelationship('');
    } else {
      setRelationship('Other');
      setCustomRelationship(savedRel);
    }
    setPersonalNote(entry.personalNote || '');
    setFormError(null);
    setFormSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Please enter a name.');
      return;
    }
    if (!dateOfBirth.trim()) {
      setFormError('Please select a date of birth.');
      return;
    }
    const finalRelationship =
      relationship === 'Other' ? customRelationship.trim() : relationship.trim();
    if (!finalRelationship) {
      setFormError(
        relationship === 'Other'
          ? 'Please specify the relationship.'
          : 'Please select a relationship.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const isEdit = Boolean(editingEntry);
      const endpoint = isEdit ? `/api/entries/${editingEntry!.id}` : '/api/entries';
      const res = await apiFetch(endpoint, {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          name: trimmedName,
          dateOfBirth: dateOfBirth.trim(),
          relationship: finalRelationship,
          personalNote: personalNote.trim(),
        }),
      });
      const data = await readJsonResponse<{ entry?: MongoEntryDTO; error?: string }>(res, endpoint);
      if (!data.entry) {
        throw new Error(data.error || 'Server did not return the saved entry.');
      }

      if (isEdit) {
        onEntriesChange(entries.map((item) => (item.id === data.entry!.id ? data.entry! : item)));
        setFormSuccess(`Updated "${data.entry.name}".`);
        onNotify('Entry updated.');
      } else {
        onEntriesChange([data.entry, ...entries]);
        setFormSuccess(`Saved "${data.entry.name}".`);
        onNotify(`Saved ${data.entry.name}.`);
      }

      resetForm();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to save entry.';
      setFormError(msg);
      onNotify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingEntry) return;
    setDeleteBusy(true);
    try {
      const endpoint = `/api/entries/${deletingEntry.id}`;
      const res = await apiFetch(endpoint, { method: 'DELETE' });
      await readJsonResponse(res, endpoint);

      onEntriesChange(entries.filter((item) => item.id !== deletingEntry.id));
      if (editingEntry?.id === deletingEntry.id) {
        resetForm();
      }
      setDeletingEntry(null);
      setFormSuccess(`Deleted "${deletingEntry.name}".`);
      onNotify('Entry deleted.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to delete entry.';
      setFormError(msg);
      onNotify(msg, 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 animate-fade-in">
      {/* Entry Form Card */}
      <section className="rounded-2xl border border-[#F1DFE7] bg-white/95 p-5 shadow-[0_6px_22px_rgba(225,29,72,0.06)] sm:p-6 xl:col-span-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-[#1F1629]">
              {editingEntry ? 'Edit entry' : 'Add entry'}
            </h2>
            <p className="mt-1 text-sm text-[#4A3F57]">
              Save birthday details and personal notes for your upcoming celebrations.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFE4E6] to-[#FFEDD5] text-[#BE123C]">
            <Calendar className="h-4.5 w-4.5" />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="entry-name" className="block text-sm font-semibold text-[#1F1629]">
              Name
            </label>
            <input
              id="entry-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Priya Verma"
              className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9C8EA9] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#E11D48]/15"
            />
          </div>

          <div>
            <label htmlFor="entry-dob" className="block text-sm font-semibold text-[#1F1629]">
              Date of Birth
            </label>
            <input
              id="entry-dob"
              type="date"
              required
              min="1900-01-01"
              max={todayIso}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#E11D48]/15"
            />
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="entry-relationship" className="block text-sm font-semibold text-[#1F1629]">
                Relationship
              </label>
              <select
                id="entry-relationship"
                required
                value={relationship}
                onChange={(e) => {
                  const next = e.target.value;
                  setRelationship(next);
                  if (next !== 'Other') {
                    setCustomRelationship('');
                  }
                }}
                className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#E11D48]/15"
              >
                {RELATIONSHIP_OPTIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
            </div>

            {relationship === 'Other' && (
              <div className="animate-fade-in">
                <label
                  htmlFor="entry-relationship-custom"
                  className="block text-sm font-semibold text-[#1F1629]"
                >
                  Specify relationship
                </label>
                <input
                  id="entry-relationship-custom"
                  type="text"
                  required
                  maxLength={80}
                  value={customRelationship}
                  onChange={(e) => setCustomRelationship(e.target.value)}
                  placeholder="Specify relationship (e.g., Mentor, Neighbor, Cousin)"
                  className="mt-1.5 w-full rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9C8EA9] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#E11D48]/15"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="entry-note" className="block text-sm font-semibold text-[#1F1629]">
              Personal Note <span className="font-normal text-[#6C5F79]">(optional)</span>
            </label>
            <textarea
              id="entry-note"
              rows={3}
              maxLength={2000}
              value={personalNote}
              onChange={(e) => setPersonalNote(e.target.value)}
              placeholder="Gift ideas, favorite cake flavor, shared memories…"
              className="mt-1.5 w-full resize-none rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9C8EA9] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#E11D48]/15"
            />
          </div>

          {formSuccess && (
            <div
              className="flex items-start gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2.5 text-xs font-semibold text-[#0F766E]"
              role="status"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formSuccess}</span>
            </div>
          )}

          {formError && (
            <div
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#BE123C]"
              role="alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.26)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting
                ? editingEntry
                  ? 'Updating…'
                  : 'Saving…'
                : editingEntry
                  ? 'Update entry'
                  : 'Save entry'}
            </button>
            {editingEntry && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  resetForm();
                  setFormError(null);
                  setFormSuccess(null);
                }}
                className="shrink-0 rounded-xl border border-[#F1DFE7] bg-white px-4 py-2.5 text-sm font-semibold text-[#4A3F57] transition hover:bg-[#FFF7ED] disabled:opacity-50"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Saved Entries List */}
      <section className="rounded-2xl border border-[#BAE6FD] bg-white/95 p-5 shadow-[0_6px_22px_rgba(2,132,199,0.08)] sm:p-6 xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-[#1F1629]">
              Saved entries ({entries.length})
            </h2>
            <p className="mt-0.5 text-sm text-[#4A3F57]">
              Your saved birthday entries.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Sort saved entries"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-1.5 text-xs font-semibold text-[#0369A1] focus:border-[#0284C7] focus:outline-none"
            >
              <option value="createdAt">Newest first</option>
              <option value="dateOfBirth">Date of birth</option>
            </select>
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              className="rounded-xl border border-[#BAE6FD] bg-white px-3 py-1.5 text-xs font-bold text-[#0369A1] transition hover:bg-[#F0F9FF] disabled:opacity-50"
            >
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </div>

        {loadError && (
          <div
            className="mt-4 flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-xs leading-relaxed text-[#78350F]"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <span>{loadError}</span>
          </div>
        )}

        {loading && entries.length === 0 ? (
          <div className="mt-5 space-y-3">
            <div className="h-16 animate-pulse rounded-xl bg-[#F0F9FF]" />
            <div className="h-16 animate-pulse rounded-xl bg-[#F0F9FF]" />
            <div className="h-16 animate-pulse rounded-xl bg-[#F0F9FF]" />
          </div>
        ) : sortedEntries.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-[#BAE6FD] bg-[#F0F9FF]/50 p-8 text-center">
            <Calendar className="mx-auto h-7 w-7 text-[#0284C7]" />
            <p className="mt-2.5 text-sm font-bold text-[#1F1629]">No saved entries yet</p>
            <p className="mt-1 text-xs text-[#4A3F57]">
              Submit the form on the left to save your first entry.
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-[#E0F2FE]">
            {sortedEntries.map((entry) => (
              <li key={entry.id} className="py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-extrabold text-[#1F1629]">{entry.name}</p>
                      <span className="rounded-md bg-[#FFE4E6] px-2 py-0.5 text-[11px] font-bold text-[#BE123C]">
                        {entry.relationship}
                      </span>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#0369A1]">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      <span>{formatDobDisplay(entry.dateOfBirth)}</span>
                    </p>
                    {entry.personalNote && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[#4A3F57] whitespace-pre-wrap break-words">
                        {entry.personalNote}
                      </p>
                    )}
                    <p className="mt-1.5 text-[11px] tabular-nums text-[#6C5F79]">
                      Saved {formatCreatedAt(entry.createdAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(entry)}
                      aria-label={`Edit ${entry.name}`}
                      className="rounded-lg p-2 text-[#4A3F57] transition hover:bg-[#F0F9FF] hover:text-[#0369A1]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingEntry(entry)}
                      aria-label={`Delete ${entry.name}`}
                      className="rounded-lg p-2 text-[#6C5F79] transition hover:bg-red-50 hover:text-[#BE123C]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        title="Delete saved entry?"
        description={`Remove “${deletingEntry?.name ?? ''}” permanently?`}
        confirmLabel="Delete entry"
        isBusy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingEntry(null)}
      />
    </div>
  );
}

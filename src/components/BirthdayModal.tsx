import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Lock, MapPin, X } from 'lucide-react';
import { RELATIONSHIP_OPTIONS, type BirthdayDTO } from '../shared/types';
import { MONTH_OPTIONS } from '../lib/timezones';
import { AddressPickerMap } from './AddressPickerMap';

export interface BirthdaySavePayload {
  personName: string;
  birthMonth: number;
  birthDay: number;
  birthYear: number | null;
  relationship: string;
  notes: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  whatsappNumber: string | null;
  deliveryAddress: string | null;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface BirthdayModalProps {
  open: boolean;
  editingBirthday: BirthdayDTO | null;
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onClose: () => void;
  onSave: (payload: BirthdaySavePayload) => Promise<void>;
}

const MAX_DAYS_BY_MONTH = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const PRESET_RELATIONSHIPS = RELATIONSHIP_OPTIONS.filter((rel) => rel !== 'Other');

export function BirthdayModal({
  open,
  editingBirthday,
  apiFetch,
  onClose,
  onSave,
}: BirthdayModalProps) {
  const [personName, setPersonName] = useState('');
  const [birthMonth, setBirthMonth] = useState(1);
  const [birthDay, setBirthDay] = useState(1);
  const [birthYear, setBirthYear] = useState('');
  const [relationship, setRelationship] = useState('Friend');
  const [customRelationship, setCustomRelationship] = useState('');
  const [notes, setNotes] = useState('');

  // Optional private recipient contact & delivery address fields
  const [showAddress, setShowAddress] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingBirthday) {
      setPersonName(editingBirthday.personName);
      setBirthMonth(editingBirthday.birthMonth);
      setBirthDay(editingBirthday.birthDay);
      setBirthYear(editingBirthday.birthYear ? String(editingBirthday.birthYear) : '');
      const savedRel = (editingBirthday.relationship || 'Friend').trim();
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
      setNotes(editingBirthday.notes || '');
      setFullName(editingBirthday.fullName ?? '');
      setPhone(editingBirthday.phone ?? '');
      setEmail(editingBirthday.email ?? '');
      setWhatsappNumber(editingBirthday.whatsappNumber ?? '');
      setDeliveryAddress(editingBirthday.deliveryAddress ?? '');
      setCity(editingBirthday.city ?? '');
      setStateName(editingBirthday.state ?? '');
      setPinCode(editingBirthday.pinCode ?? '');
      setLatitude(editingBirthday.latitude ?? null);
      setLongitude(editingBirthday.longitude ?? null);
      const hasAnyAddress = Boolean(
        editingBirthday.fullName ||
          editingBirthday.phone ||
          editingBirthday.email ||
          editingBirthday.whatsappNumber ||
          editingBirthday.deliveryAddress ||
          editingBirthday.city ||
          editingBirthday.pinCode,
      );
      setShowAddress(hasAnyAddress);
    } else {
      const today = new Date();
      setPersonName('');
      setBirthMonth(today.getMonth() + 1);
      setBirthDay(today.getDate());
      setBirthYear('');
      setRelationship('Friend');
      setCustomRelationship('');
      setNotes('');
      setFullName('');
      setPhone('');
      setEmail('');
      setWhatsappNumber('');
      setDeliveryAddress('');
      setCity('');
      setStateName('');
      setPinCode('');
      setLatitude(null);
      setLongitude(null);
      setShowAddress(false);
    }
  }, [open, editingBirthday]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const maxDay = MAX_DAYS_BY_MONTH[birthMonth] ?? 31;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = personName.trim();
    if (!trimmedName) {
      setError('Please enter the person’s name.');
      return;
    }

    if (birthDay < 1 || birthDay > maxDay) {
      setError(`Please select a day between 1 and ${maxDay}.`);
      return;
    }

    let parsedYear: number | null = null;
    if (birthYear.trim()) {
      const yr = Number(birthYear.trim());
      const currentYr = new Date().getFullYear();
      if (!Number.isInteger(yr) || yr < 1900 || yr > currentYr) {
        setError(`Birth year must be between 1900 and ${currentYr}.`);
        return;
      }
      parsedYear = yr;
    }

    const finalRelationship =
      relationship === 'Other' ? customRelationship.trim() : relationship.trim();
    if (relationship === 'Other' && !finalRelationship) {
      setError('Please specify the relationship.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        personName: trimmedName,
        birthMonth,
        birthDay,
        birthYear: parsedYear,
        relationship: finalRelationship,
        notes: notes.trim(),
        fullName: fullName.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        whatsappNumber: whatsappNumber.trim() || null,
        deliveryAddress: deliveryAddress.trim() || null,
        city: city.trim() || null,
        state: stateName.trim() || null,
        pinCode: pinCode.trim() || null,
        latitude,
        longitude,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save birthday.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1f1629]/45 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="birthday-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#f1dfe7] bg-white p-4 sm:p-6 shadow-2xl animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4 border-b border-[#f1dfe7] pb-4">
          <div className="min-w-0">
            <h2 id="birthday-modal-title" className="text-xl font-bold tracking-tight text-[#1f1629]">
              {editingBirthday ? 'Edit birthday' : 'Add birthday'}
            </h2>
            <p className="mt-1 text-sm text-[#6c5f79]">
              Birth year and delivery details are optional. Everything stays private to your account.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg p-1.5 text-[#6c5f79] hover:bg-[#fff1f2] hover:text-[#1f1629]"
            aria-label="Close modal"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="bb-person-name" className="block text-sm font-semibold text-[#1f1629]">
              Name
            </label>
            <input
              id="bb-person-name"
              type="text"
              value={personName}
              onChange={(e) => setPersonName(e.target.value)}
              placeholder="e.g., Anjali"
              className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-sm text-[#1f1629] placeholder:text-[#9c8ea9] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
              autoFocus
            />
          </div>

          <div
            role="group"
            aria-labelledby="bb-dob-heading"
            className="rounded-2xl border border-[#f1dfe7] bg-[#fffbf7] p-3.5 sm:p-4"
          >
            <div className="mb-3">
              <h3 id="bb-dob-heading" className="text-sm font-semibold text-[#1f1629]">
                Date of Birth
              </h3>
              <p className="mt-0.5 text-xs text-[#6c5f79]">
                Month and day are required; year is optional.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="bb-birth-month" className="block text-sm font-semibold text-[#1f1629]">
                  Month
                </label>
                <select
                  id="bb-birth-month"
                  required
                  value={birthMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setBirthMonth(m);
                    const limit = MAX_DAYS_BY_MONTH[m] ?? 31;
                    if (birthDay > limit) setBirthDay(limit);
                  }}
                  className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-white px-3 py-2.5 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="bb-birth-day" className="block text-sm font-semibold text-[#1f1629]">
                  Day
                </label>
                <select
                  id="bb-birth-day"
                  required
                  value={birthDay}
                  onChange={(e) => setBirthDay(Number(e.target.value))}
                  className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-white px-3 py-2.5 text-sm tabular-nums text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                >
                  {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="bb-birth-year" className="block text-sm font-semibold text-[#1f1629]">
                  Year <span className="font-normal text-[#6c5f79]">(optional)</span>
                </label>
                <input
                  id="bb-birth-year"
                  type="number"
                  inputMode="numeric"
                  min={1900}
                  max={new Date().getFullYear()}
                  value={birthYear}
                  onChange={(e) => setBirthYear(e.target.value)}
                  placeholder="1994"
                  className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-sm tabular-nums text-[#1f1629] placeholder:text-[#9c8ea9] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                />
              </div>
            </div>

            {birthMonth === 2 && birthDay === 29 && (
              <p className="mt-3 rounded-xl border border-[#bae6fd] bg-[#f0f9ff] px-3.5 py-2 text-xs text-[#0369a1]">
                Leap-year birthday: observed on February 28 in non-leap years.
              </p>
            )}
          </div>

          <div className="space-y-3">
            <div className="sm:max-w-[calc(50%-0.5rem)]">
              <label htmlFor="bb-relationship" className="block text-sm font-semibold text-[#1f1629]">
                Relationship
              </label>
              <select
                id="bb-relationship"
                value={relationship}
                onChange={(e) => {
                  const next = e.target.value;
                  setRelationship(next);
                  if (next !== 'Other') {
                    setCustomRelationship('');
                  }
                }}
                className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-white px-3 py-2.5 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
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
                  htmlFor="bb-relationship-custom"
                  className="block text-sm font-semibold text-[#1f1629]"
                >
                  Specify relationship
                </label>
                <input
                  id="bb-relationship-custom"
                  type="text"
                  required
                  maxLength={50}
                  value={customRelationship}
                  onChange={(e) => setCustomRelationship(e.target.value)}
                  placeholder="Specify relationship (e.g., Mentor, Neighbor, Cousin)"
                  className="mt-1.5 min-h-[42px] sm:min-h-0 w-full rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-sm text-[#1f1629] placeholder:text-[#9c8ea9] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="bb-notes" className="block text-sm font-semibold text-[#1f1629]">
              Personal notes <span className="font-normal text-[#6c5f79]">(optional)</span>
            </label>
            <textarea
              id="bb-notes"
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Gift ideas, favorite cake flavor, shared memories…"
              className="mt-1.5 w-full resize-none rounded-xl border border-[#f1dfe7] bg-white px-3.5 py-2.5 text-sm text-[#1f1629] placeholder:text-[#9c8ea9] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
            />
          </div>

          {/* Collapsible Private Recipient Contact & Delivery Address Section */}
          <div className="overflow-hidden rounded-2xl border border-[#f1dfe7] bg-[#fffbf7]">
            <button
              type="button"
              onClick={() => setShowAddress((prev) => !prev)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#fff1f2]/60"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-bold text-[#1f1629]">
                <MapPin className="h-4 w-4 shrink-0 text-[#e11d48]" />
                <span>Recipient contact &amp; delivery address</span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#6c5f79] ring-1 ring-[#f1dfe7]">
                  <Lock className="h-2.5 w-2.5" />
                  Private
                </span>
              </span>
              {showAddress ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-[#6c5f79]" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[#6c5f79]" />
              )}
            </button>

            {showAddress && (
              <div className="space-y-4 border-t border-[#f1dfe7] bg-white p-4">
                <p className="text-xs text-[#6c5f79]">
                  Used to discover nearby cake and gift shops near {personName || 'this recipient'}
                  &apos;s city, and to prefill WhatsApp wishes and gift delivery details. Only your
                  account can view this information.
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="bb-full-name" className="block text-xs font-semibold text-[#4a3f57]">
                      Recipient full name
                    </label>
                    <input
                      id="bb-full-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Anjali Sharma"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="bb-phone" className="block text-xs font-semibold text-[#4a3f57]">
                      Phone number
                    </label>
                    <input
                      id="bb-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="bb-email" className="block text-xs font-semibold text-[#4a3f57]">
                      Email address
                    </label>
                    <input
                      id="bb-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="anjali@example.com"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="bb-whatsapp" className="block text-xs font-semibold text-[#4a3f57]">
                      WhatsApp number
                    </label>
                    <input
                      id="bb-whatsapp"
                      type="tel"
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="bb-address" className="block text-xs font-semibold text-[#4a3f57]">
                    Complete delivery address
                  </label>
                  <textarea
                    id="bb-address"
                    rows={2}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="House / flat, street, landmark…"
                    className="mt-1 w-full resize-none rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="bb-city" className="block text-xs font-semibold text-[#4a3f57]">
                      City
                    </label>
                    <input
                      id="bb-city"
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="New Delhi"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="bb-state" className="block text-xs font-semibold text-[#4a3f57]">
                      State
                    </label>
                    <input
                      id="bb-state"
                      type="text"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      placeholder="Delhi"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                  <div>
                    <label htmlFor="bb-pin" className="block text-xs font-semibold text-[#4a3f57]">
                      PIN code
                    </label>
                    <input
                      id="bb-pin"
                      type="text"
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                      placeholder="110001"
                      className="mt-1 w-full rounded-xl border border-[#f1dfe7] px-3 py-2 text-sm text-[#1f1629] focus:border-[#e11d48] focus:outline-none focus:ring-2 focus:ring-[#e11d48]/15"
                    />
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 text-xs font-semibold text-[#4a3f57]">
                    Search on map or drop a delivery pin
                  </p>
                  <AddressPickerMap
                    initialLat={latitude}
                    initialLng={longitude}
                    initialQuery={[deliveryAddress, city, stateName, pinCode].filter(Boolean).join(', ')}
                    apiFetch={apiFetch}
                    onSelect={(picked) => {
                      if (picked.deliveryAddress) setDeliveryAddress(picked.deliveryAddress);
                      if (picked.city) setCity(picked.city);
                      if (picked.state) setStateName(picked.state);
                      if (picked.pinCode) setPinCode(picked.pinCode);
                      setLatitude(picked.latitude);
                      setLongitude(picked.longitude);
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-[#b42318]" role="alert">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2.5 border-t border-[#f1dfe7] pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-[44px] w-full rounded-xl border border-[#f1dfe7] bg-white px-4 py-2 text-sm font-medium text-[#4a3f57] transition hover:bg-[#fff7ed] disabled:opacity-50 sm:min-h-0 sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-[#e11d48] via-[#ec4899] to-[#f97316] px-5 py-2 text-sm font-bold text-white shadow-[0_4px_14px_rgba(225,29,72,0.28)] transition hover:brightness-105 disabled:opacity-60 sm:min-h-0 sm:w-auto"
            >
              {saving ? 'Saving…' : editingBirthday ? 'Save changes' : 'Add birthday'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Gift, MapPin, Palette, Settings } from 'lucide-react';
import { apiFetch, readJsonResponse } from './lib/apiClient';
import {
  detectBrowserTimezone,
  formatDateTimeInZone,
  formatDaysBefore,
} from './lib/timezones';
import { GOOGLE_MAPS_API_KEY, isMapsKeyConfigured } from './lib/mapsQuota';
import { getExistingPushSubscription, syncPushSubscriptionIfGranted } from './lib/pushClient';
import {
  type BirthdayCardDTO,
  type BirthdayDTO,
  type DashboardStats,
  type IntegrationStatus,
  type NotificationLogDTO,
  type PushSubscriptionDTO,
  type ReminderDTO,
  type ScheduledSurpriseDTO,
  type UserProfile,
} from './shared/types';
import { AuthScreen } from './components/AuthScreen';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { BirthdayModal, type BirthdaySavePayload } from './components/BirthdayModal';
import { ReminderModal } from './components/ReminderModal';
import { NotificationsCard } from './components/NotificationsCard';
import { WishAssistantCard } from './components/WishAssistantCard';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SettingsModal } from './components/SettingsModal';
import { NearbyShopsView } from './components/NearbyShopsView';
import { BirthdayCardsView } from './components/BirthdayCardsView';
import { SurprisesView } from './components/SurprisesView';
import { HistoryView } from './components/HistoryView';
import { PublicCardPage } from './components/PublicCardPage';
import { PWAInstallButton } from './components/PWAInstallButton';

type ViewKey =
  | 'overview'
  | 'birthdays'
  | 'shops'
  | 'cards'
  | 'surprises'
  | 'notifications'
  | 'history'
  | 'wishes';

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

const NAV_ITEMS: Array<{ key: ViewKey; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'birthdays', label: 'Birthdays' },
  { key: 'shops', label: 'Nearby Shops' },
  { key: 'cards', label: 'Birthday Cards' },
  { key: 'surprises', label: 'Surprises' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'history', label: 'History' },
  { key: 'wishes', label: 'Wish assistant' },
];

const AVATAR_STYLES = [
  'bg-gradient-to-br from-[#FFE4E6] to-[#FECDD3] text-[#BE123C]',
  'bg-gradient-to-br from-[#FEF3C7] to-[#FDE68A] text-[#B45309]',
  'bg-gradient-to-br from-[#CCFBF1] to-[#99F6E4] text-[#0F766E]',
  'bg-gradient-to-br from-[#E0F2FE] to-[#BAE6FD] text-[#0369A1]',
  'bg-gradient-to-br from-[#FCE7F3] to-[#FBCFE8] text-[#BE185D]',
  'bg-gradient-to-br from-[#FFEDD5] to-[#FED7AA] text-[#C2410C]',
];

const EMPTY_STATS: DashboardStats = {
  totalBirthdays: 0,
  todaysBirthdays: 0,
  upcomingWeekBirthdays: 0,
  upcomingMonthBirthdays: 0,
  activeReminders: 0,
  pausedReminders: 0,
  activeDevices: 0,
  sentNotifications: 0,
  failedNotifications: 0,
  savedCards: 0,
  scheduledSurprises: 0,
};

const DEFAULT_INTEGRATIONS: IntegrationStatus = {
  aiAvailable: false,
  mapsConfigured: isMapsKeyConfigured(),
  reverseGeocodeConfigured: false,
};

function formatLongDate(tz?: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: tz || undefined,
    }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

function formatDayBadge(daysUntil: number): string {
  if (daysUntil === 0) return 'Today';
  if (daysUntil === 1) return '1 day';
  return `${daysUntil} days`;
}

function formatDayMonth(birthMonth: number, birthDay: number): string {
  const dt = new Date(2024, birthMonth - 1, birthDay);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(dt);
}

function getPublicCardTokenFromPath(): string | null {
  const match = window.location.pathname.match(/^\/card\/([a-f0-9]{24,64})\/?$/i);
  return match ? match[1] : null;
}

function getResetPasswordTokenFromLocation(): string | null {
  if (!/^\/reset-password\/?$/i.test(window.location.pathname)) {
    return null;
  }
  const params = new URLSearchParams(window.location.search);
  return params.get('token') ?? '';
}

function MapsWrapper({ children }: { children: React.ReactNode }) {
  if (!isMapsKeyConfigured()) {
    return <>{children}</>;
  }
  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['places', 'marker']}>
      {children}
    </APIProvider>
  );
}

export default function App() {
  const publicCardToken = useMemo(() => getPublicCardTokenFromPath(), []);
  const [resetPasswordToken, setResetPasswordToken] = useState<string | null>(() =>
    getResetPasswordTokenFromLocation(),
  );

  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [view, setView] = useState<ViewKey>('overview');
  const [shopsBirthdayId, setShopsBirthdayId] = useState<number | null>(null);
  const [cardsBirthdayId, setCardsBirthdayId] = useState<number | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [birthdays, setBirthdays] = useState<BirthdayDTO[]>([]);
  const [reminders, setReminders] = useState<ReminderDTO[]>([]);
  const [cards, setCards] = useState<BirthdayCardDTO[]>([]);
  const [surprises, setSurprises] = useState<ScheduledSurpriseDTO[]>([]);
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionDTO[]>([]);
  const [logs, setLogs] = useState<NotificationLogDTO[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatus>(DEFAULT_INTEGRATIONS);

  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'today' | 'week' | 'month'>('all');

  const [birthdayModalOpen, setBirthdayModalOpen] = useState(false);
  const [editingBirthday, setEditingBirthday] = useState<BirthdayDTO | null>(null);

  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [reminderInitialBirthdayId, setReminderInitialBirthdayId] = useState<number | null>(null);
  const [editingReminder, setEditingReminder] = useState<ReminderDTO | null>(null);

  const [wishBirthday, setWishBirthday] = useState<BirthdayDTO | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [deletingBirthday, setDeletingBirthday] = useState<BirthdayDTO | null>(null);
  const [deletingReminder, setDeletingReminder] = useState<ReminderDTO | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get('view') as ViewKey | null;
    if (v && NAV_ITEMS.some((n) => n.key === v)) {
      setView(v);
    }
    const bId = params.get('birthdayId');
    if (bId && /^\d+$/.test(bId)) {
      setShopsBirthdayId(Number(bId));
    }
  }, []);

  useEffect(() => {
    if (publicCardToken) return;
    let active = true;
    const checkSession = async () => {
      try {
        const res = await apiFetch('/api/auth/me');
        if (!res.ok) {
          if (active) setAuthUser(null);
          return;
        }
        const data = await readJsonResponse<{ user?: UserProfile }>(res, '/api/auth/me');
        if (active) {
          setAuthUser(data.user ?? null);
          if (data.user) setProfile(data.user);
        }
      } catch {
        if (active) setAuthUser(null);
      } finally {
        if (active) setAuthLoading(false);
      }
    };
    void checkSession();
    return () => {
      active = false;
    };
  }, [publicCardToken]);

  const loadAllData = useCallback(async () => {
    if (!authUser) return;
    setDataLoading(true);
    setDataError(null);
    try {
      const tz = encodeURIComponent(detectBrowserTimezone());
      const [meRes, dashRes, bRes, rRes, subRes, logRes, cardRes, surpRes, intRes] =
        await Promise.all([
          apiFetch('/api/me'),
          apiFetch(`/api/dashboard?tz=${tz}`),
          apiFetch(`/api/birthdays?tz=${tz}`),
          apiFetch('/api/reminders'),
          apiFetch('/api/push/subscriptions'),
          apiFetch('/api/notifications'),
          apiFetch('/api/cards'),
          apiFetch('/api/surprises'),
          fetch('/api/integrations/status'),
        ]);

      if (meRes.status === 401) {
        setAuthUser(null);
        return;
      }

      if (
        !meRes.ok ||
        !dashRes.ok ||
        !bRes.ok ||
        !rRes.ok ||
        !subRes.ok ||
        !logRes.ok ||
        !cardRes.ok ||
        !surpRes.ok
      ) {
        throw new Error('Unable to load your Birthday Buddy data right now.');
      }

      const [meData, dashData, bData, rData, subData, logData, cardData, surpData, intData] =
        await Promise.all([
          meRes.json(),
          dashRes.json(),
          bRes.json(),
          rRes.json(),
          subRes.json(),
          logRes.json(),
          cardRes.json(),
          surpRes.json(),
          intRes.ok ? intRes.json() : Promise.resolve(DEFAULT_INTEGRATIONS),
        ]);

      const fetchedProfile: UserProfile = meData.user;
      setProfile(fetchedProfile);
      setStats({ ...EMPTY_STATS, ...(dashData.stats || {}) });
      setBirthdays(bData.birthdays || []);
      setReminders(rData.reminders || []);
      setSubscriptions(subData.subscriptions || []);
      setLogs(logData.notifications || []);
      setCards(cardData.cards || []);
      setSurprises(surpData.surprises || []);
      setIntegrations({
        ...DEFAULT_INTEGRATIONS,
        ...intData,
        aiAvailable: Boolean(dashData.aiAvailable ?? intData?.aiAvailable),
      });

      const browserTz = detectBrowserTimezone();
      if (fetchedProfile.defaultTimezone === 'UTC' && browserTz !== 'UTC') {
        void apiFetch('/api/me', {
          method: 'PATCH',
          body: JSON.stringify({ defaultTimezone: browserTz }),
        }).catch(() => undefined);
      }
    } catch (err: unknown) {
      setDataError(err instanceof Error ? err.message : 'Unable to load your data.');
    } finally {
      setDataLoading(false);
    }
  }, [authUser]);

  useEffect(() => {
    if (publicCardToken) return;
    if (authUser) {
      void loadAllData();

      let active = true;
      void syncPushSubscriptionIfGranted(apiFetch).then(async (synced) => {
        if (!active || !synced) return;
        try {
          const subRes = await apiFetch('/api/push/subscriptions');
          if (!subRes.ok) return;
          const subData = await readJsonResponse<{ subscriptions?: PushSubscriptionDTO[] }>(
            subRes,
            '/api/push/subscriptions',
          );
          if (active && Array.isArray(subData.subscriptions)) {
            setSubscriptions(subData.subscriptions);
          }
        } catch {
          // Fail gracefully if offline or refresh fails
        }
      });
      return () => {
        active = false;
      };
    } else {
      setProfile(null);
      setBirthdays([]);
      setReminders([]);
      setCards([]);
      setSurprises([]);
      setSubscriptions([]);
      setLogs([]);
      setStats(EMPTY_STATS);
    }
  }, [authUser, loadAllData, publicCardToken]);

  const remindersByBirthday = useMemo(() => {
    const map = new Map<number, ReminderDTO[]>();
    for (const r of reminders) {
      const list = map.get(r.birthdayId) ?? [];
      list.push(r);
      map.set(r.birthdayId, list);
    }
    return map;
  }, [reminders]);

  const filteredBirthdays = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return birthdays.filter((b) => {
      if (filterMode === 'today' && !b.isToday) return false;
      if (filterMode === 'week' && (b.daysUntil < 0 || b.daysUntil > 7)) return false;
      if (filterMode === 'month' && (b.daysUntil < 0 || b.daysUntil > 30)) return false;
      if (q) {
        const hay =
          `${b.personName} ${b.relationship} ${b.notes} ${b.city ?? ''} ${b.formattedDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [birthdays, searchQuery, filterMode]);

  const handleSaveBirthday = async (payload: BirthdaySavePayload) => {
    const isEdit = !!editingBirthday;
    const res = await apiFetch(
      isEdit ? `/api/birthdays/${editingBirthday!.id}` : '/api/birthdays',
      {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save birthday.');
    await loadAllData();
    showToast(isEdit ? 'Birthday updated.' : `Added ${payload.personName}.`);
  };

  const handleConfirmDeleteBirthday = async () => {
    if (!deletingBirthday) return;
    setDeleteBusy(true);
    try {
      const res = await apiFetch(`/api/birthdays/${deletingBirthday.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Could not delete birthday.');
      }
      setDeletingBirthday(null);
      await loadAllData();
      showToast('Birthday deleted.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to delete birthday.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSaveReminder = async (payload: {
    birthdayId: number;
    daysBefore: number;
    notifyTime: string;
    timezone: string;
    customMessage: string;
    isPaused: boolean;
  }) => {
    const isEdit = !!editingReminder;
    const res = await apiFetch(
      isEdit ? `/api/reminders/${editingReminder!.id}` : '/api/reminders',
      {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save reminder.');
    await loadAllData();
    showToast(isEdit ? 'Reminder updated.' : 'Reminder enabled.');
  };

  const handleTogglePauseReminder = async (reminder: ReminderDTO) => {
    try {
      const res = await apiFetch(`/api/reminders/${reminder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPaused: !reminder.isPaused }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update reminder.');
      await loadAllData();
      showToast(reminder.isPaused ? 'Reminder enabled.' : 'Reminder paused.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to update reminder.', 'error');
    }
  };

  const handleConfirmDeleteReminder = async () => {
    if (!deletingReminder) return;
    setDeleteBusy(true);
    try {
      const res = await apiFetch(`/api/reminders/${deletingReminder.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Could not delete reminder.');
      }
      setDeletingReminder(null);
      await loadAllData();
      showToast('Reminder deleted.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to delete reminder.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSavePreferences = async (payload: {
    username: string;
    displayName: string;
    defaultTimezone: string;
  }) => {
    const res = await apiFetch('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Unable to save preferences.');
    setProfile(data.user);
    setAuthUser(data.user);
    await loadAllData();
    showToast('Preferences saved.');
  };

  const handleSignOut = async () => {
    try {
      const existingSub = await getExistingPushSubscription();
      if (existingSub) {
        const endpoint = existingSub.endpoint;
        if (authUser && endpoint) {
          await apiFetch('/api/push/unsubscribe', {
            method: 'POST',
            body: JSON.stringify({ endpoint }),
          }).catch(() => undefined);
        }
        await existingSub.unsubscribe().catch(() => undefined);
      }
    } catch {
      // Fail gracefully when offline or push API is unavailable
    }
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors while clearing local session state
    }
    setAuthUser(null);
    setProfile(null);
    setView('overview');
  };

  const openAddBirthday = () => {
    setEditingBirthday(null);
    setBirthdayModalOpen(true);
  };

  const openEditBirthday = (b: BirthdayDTO) => {
    setEditingBirthday(b);
    setBirthdayModalOpen(true);
  };

  const openAddReminder = (birthdayId: number) => {
    setEditingReminder(null);
    setReminderInitialBirthdayId(birthdayId);
    setReminderModalOpen(true);
  };

  const openEditReminder = (r: ReminderDTO) => {
    setEditingReminder(r);
    setReminderInitialBirthdayId(r.birthdayId);
    setReminderModalOpen(true);
  };

  const openWishForBirthday = (b: BirthdayDTO) => {
    setWishBirthday(b);
    if (view !== 'overview') {
      setView('wishes');
    } else {
      const el = document.getElementById('wish-assistant-panel');
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const openSendGift = (b: BirthdayDTO) => {
    setShopsBirthdayId(b.id);
    setView('shops');
  };

  const openCreateCard = (b: BirthdayDTO) => {
    setCardsBirthdayId(b.id);
    setView('cards');
  };

  // Public unauthenticated birthday card view for shared links
  if (publicCardToken) {
    return <PublicCardPage shareToken={publicCardToken} />;
  }

  // Public unauthenticated password reset view opened from email links
  if (resetPasswordToken !== null) {
    return (
      <ResetPasswordPage
        token={resetPasswordToken}
        onDone={() => {
          window.history.replaceState({}, '', '/');
          setResetPasswordToken(null);
        }}
      />
    );
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm font-semibold text-[#6C5F79]">Loading Birthday Buddy…</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthScreen
        onAuthenticated={(user) => {
          setProfile(user);
          setAuthUser(user);
        }}
      />
    );
  }

  const displayName =
    profile?.username ||
    profile?.displayName ||
    authUser.username ||
    authUser.displayName ||
    authUser.email?.split('@')[0] ||
    'Friend';
  const greetingName = displayName.split(' ')[0];
  const initialLetter = displayName.trim().charAt(0).toUpperCase() || 'U';
  const defaultTz = profile?.defaultTimezone || detectBrowserTimezone();
  const todayLabel = formatLongDate(defaultTz);

  const birthdaysPanel = (
    <section className="rounded-2xl border border-[#F1DFE7] bg-white/95 p-4 shadow-[0_6px_22px_rgba(225,29,72,0.06)] sm:p-6">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight text-[#1F1629]">Birthdays</h2>
        <p className="mt-0.5 text-sm text-[#6C5F79]">Sorted by the next celebration.</p>
      </div>

      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by name or city"
          aria-label="Search birthdays"
          className="min-h-[44px] flex-1 rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm text-[#1F1629] placeholder:text-[#9F92AB] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 sm:min-h-0"
        />
        <select
          value={filterMode}
          onChange={(e) => setFilterMode(e.target.value as 'all' | 'today' | 'week' | 'month')}
          aria-label="Filter birthdays"
          className="min-h-[44px] rounded-xl border border-[#F1DFE7] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#1F1629] focus:border-[#E11D48] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 sm:min-h-0 sm:w-44"
        >
          <option value="all">All birthdays</option>
          <option value="today">Today</option>
          <option value="week">Next 7 days</option>
          <option value="month">Next 30 days</option>
        </select>
      </div>

      <div className="mt-5">
        {dataLoading && birthdays.length === 0 ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-[#FFF1F2]" />
            ))}
          </div>
        ) : filteredBirthdays.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#F9A8D4] bg-gradient-to-br from-[#FFF1F2]/70 via-[#FFFBEB]/70 to-[#F0F9FF]/70 px-5 py-10 text-center">
            <p className="text-sm font-bold text-[#1F1629]">
              {birthdays.length === 0 ? 'No birthdays saved yet' : 'No matching birthdays'}
            </p>
            <p className="mt-1 text-xs text-[#6C5F79]">
              {birthdays.length === 0
                ? 'Click “+ Add birthday” to save your first celebration.'
                : 'Try adjusting your search or filter.'}
            </p>
            {birthdays.length === 0 ? (
              <button
                type="button"
                onClick={openAddBirthday}
                className="mt-4 rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-5 py-2.5 text-sm font-bold text-white shadow-[0_4px_14px_rgba(225,29,72,0.28)] transition hover:brightness-105"
              >
                + Add birthday
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterMode('all');
                }}
                className="mt-4 rounded-xl border border-[#F1DFE7] bg-white px-4 py-2 text-xs font-bold text-[#1F1629] hover:bg-[#FFF1F2]"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#F6E7EE]">
            {filteredBirthdays.map((b, idx) => {
              const attached = remindersByBirthday.get(b.id) ?? [];
              const initial = b.personName.trim().charAt(0).toUpperCase() || '?';
              const avatarClass = AVATAR_STYLES[(b.id + idx) % AVATAR_STYLES.length];
              const hasDeliveryLocation = Boolean(b.city || b.deliveryAddress || b.latitude !== null);

              return (
                <article key={b.id} className="py-4 first:pt-1 last:pb-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold shadow-xs ${avatarClass}`}
                      >
                        {initial}
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-extrabold text-[#1F1629]">
                          {b.personName}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#6C5F79]">
                          {b.relationship}
                          <span aria-hidden="true"> · </span>
                          <span className="tabular-nums">
                            {formatDayMonth(b.birthMonth, b.birthDay)}
                          </span>
                          {b.turningAge !== null && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="tabular-nums font-medium text-[#4A3F57]">
                                Turns {b.turningAge}
                              </span>
                            </>
                          )}
                          {b.isLeapDayBirthday && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>Feb 28 non-leap</span>
                            </>
                          )}
                        </p>
                        {hasDeliveryLocation && (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#0284C7]">
                            <MapPin className="h-3 w-3" />
                            {b.city || b.deliveryAddress}
                            {b.state ? `, ${b.state}` : ''}
                          </p>
                        )}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums whitespace-nowrap ${
                        b.isToday
                          ? 'bg-gradient-to-r from-[#E11D48] to-[#F97316] text-white shadow-sm'
                          : b.daysUntil <= 7
                            ? 'bg-[#FEF3C7] text-[#B45309]'
                            : 'bg-[#E0F2FE] text-[#0369A1]'
                      }`}
                    >
                      {formatDayBadge(b.daysUntil)}
                    </span>
                  </div>

                  {b.notes && (
                    <p className="mt-2.5 text-xs leading-relaxed text-[#4A3F57]">{b.notes}</p>
                  )}

                  <div className="mt-3.5 grid grid-cols-2 gap-2 sm:mt-3 sm:flex sm:flex-wrap sm:items-center">
                    <button
                      type="button"
                      onClick={() => openSendGift(b)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#E11D48] to-[#F97316] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:brightness-105 whitespace-nowrap sm:min-h-0 sm:gap-1"
                    >
                      <Gift className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                      Send a Gift
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateCard(b)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#FBCFE8] bg-[#FDF2F8] px-3 py-1.5 text-xs font-bold text-[#BE185D] transition hover:bg-[#FCE7F3] whitespace-nowrap sm:min-h-0 sm:gap-1"
                    >
                      <Palette className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                      Card
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddReminder(b.id)}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3 py-1.5 text-xs font-bold text-[#0F766E] transition hover:bg-[#CCFBF1] whitespace-nowrap sm:min-h-0"
                    >
                      + Reminder
                    </button>
                    <button
                      type="button"
                      onClick={() => openWishForBirthday(b)}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-1.5 text-xs font-bold text-[#0369A1] transition hover:bg-[#E0F2FE] whitespace-nowrap sm:min-h-0"
                    >
                      Wish
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditBirthday(b)}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#F1DFE7] bg-white px-3 py-1.5 text-xs font-semibold text-[#4A3F57] transition hover:bg-[#FFF7ED] whitespace-nowrap sm:min-h-0"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingBirthday(b)}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#FECDD3] bg-white px-3 py-1.5 text-xs font-semibold text-[#BE123C] transition hover:bg-[#FFF1F2] whitespace-nowrap sm:min-h-0"
                    >
                      Delete
                    </button>
                  </div>

                  {attached.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {attached.map((r) => (
                        <div
                          key={r.id}
                          className="flex flex-col gap-2.5 rounded-xl border border-[#F3E2D2] bg-gradient-to-r from-[#FFFBEB] via-[#FFF7ED]/70 to-[#F0F9FF]/60 px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1F1629]">
                              {formatDaysBefore(r.daysBefore)}
                              <span aria-hidden="true"> · </span>
                              <span className="font-[family-name:var(--font-mono)] tabular-nums text-[#C2410C]">
                                {r.notifyTime}
                              </span>
                              {r.isPaused && (
                                <span className="ml-2 font-bold text-[#B45309]">Paused</span>
                              )}
                            </p>
                            <p className="mt-0.5 text-xs tabular-nums text-[#6C5F79]">
                              Next: {formatDateTimeInZone(r.nextRunAt, r.timezone)} (
                              {r.timezone.replace(/_/g, ' ')})
                            </p>
                            {r.customMessage && (
                              <p className="mt-0.5 text-xs font-medium text-[#4A3F57]">
                                {r.customMessage}
                              </p>
                            )}
                          </div>

                          <div className="grid shrink-0 grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
                            <button
                              type="button"
                              onClick={() => handleTogglePauseReminder(r)}
                              className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-[#F1DFE7] bg-white px-2.5 py-1 text-xs font-semibold text-[#1F1629] transition hover:bg-[#FEF3C7] whitespace-nowrap sm:min-h-0"
                            >
                              {r.isPaused ? 'Resume' : 'Pause'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditReminder(r)}
                              className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-[#F1DFE7] bg-white px-2.5 py-1 text-xs font-semibold text-[#1F1629] transition hover:bg-[#E0F2FE] whitespace-nowrap sm:min-h-0"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingReminder(r)}
                              className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-[#FECDD3] bg-white px-2.5 py-1 text-xs font-semibold text-[#BE123C] transition hover:bg-[#FFF1F2] whitespace-nowrap sm:min-h-0"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <MapsWrapper>
      <div className="flex min-h-screen flex-col text-[#1F1629]">
        {/* Demo Key Quota Banner (Section 8 Case A) */}
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Thin celebratory rainbow confetti accent strip */}
        <div className="bday-ribbon h-1.5 w-full shrink-0" />

        <div className="flex flex-1 flex-col lg:flex-row">
          {/* Desktop Sidebar */}
          <aside className="hidden w-60 shrink-0 flex-col border-r border-[#F1DFE7] bg-gradient-to-b from-[#FFF1F5] via-[#FFF6EC] to-[#EEF8FF] lg:flex lg:sticky lg:top-0 lg:h-[calc(100vh-6px)]">
            <div className="px-5 pt-7 pb-6">
              <button
                type="button"
                onClick={() => setView('overview')}
                className="flex items-center gap-2.5 text-left"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E11D48] via-[#EC4899] to-[#F97316] text-[#FFFBEB] shadow-[0_4px_12px_rgba(225,29,72,0.28)]">
                  <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 2.5L14.5 9.5L21.5 12L14.5 14.5L12 21.5L9.5 14.5L2.5 12L9.5 9.5L12 2.5Z" />
                  </svg>
                </span>
                <span className="text-[15px] font-extrabold tracking-tight text-[#1F1629] whitespace-nowrap">
                  Birthday Buddy
                </span>
              </button>
            </div>

            <nav className="flex-1 space-y-1 px-3 overflow-y-auto" aria-label="Primary navigation">
              {NAV_ITEMS.map((item) => {
                const active = view === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setView(item.key)}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm transition whitespace-nowrap ${
                      active
                        ? 'bg-gradient-to-r from-[#FFE4E6] via-[#FCE7F3] to-[#FFEDD5] font-extrabold text-[#BE123C] shadow-xs'
                        : 'font-semibold text-[#4A3F57] hover:bg-white/70 hover:text-[#1F1629]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.key === 'cards' && stats.savedCards > 0 && (
                      <span className="text-[11px] font-bold text-[#BE185D]">
                        {stats.savedCards}
                      </span>
                    )}
                    {item.key === 'surprises' && stats.scheduledSurprises > 0 && (
                      <span className="text-[11px] font-bold text-[#C2410C]">
                        {stats.scheduledSurprises}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-[#F1DFE7] px-5 py-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F97316] to-[#E11D48] text-xs font-extrabold text-white shadow-xs">
                  {initialLetter}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-[#1F1629]">{displayName}</p>
                  <p className="truncate text-[11px] text-[#6C5F79]">Personal account</p>
                </div>
              </div>
              <div className="mt-3.5 space-y-2.5">
                <PWAInstallButton />
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="text-xs font-bold text-[#BE123C] hover:text-[#9F1239]"
                  >
                    Sign out
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#4A3F57] hover:text-[#1F1629]"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Settings
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* Mobile Header */}
          <header className="border-b border-[#F1DFE7] bg-gradient-to-r from-[#FFF1F5] via-[#FFF6EC] to-[#EEF8FF] lg:hidden">
            <div className="px-4 pt-3.5 pb-3">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setView('overview')}
                  className="flex min-w-0 items-center gap-2.5 text-left"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E11D48] via-[#EC4899] to-[#F97316] text-[#FFFBEB] shadow-sm">
                    <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12 2.5L14.5 9.5L21.5 12L14.5 14.5L12 21.5L9.5 14.5L2.5 12L9.5 9.5L12 2.5Z" />
                    </svg>
                  </span>
                  <span className="truncate text-[15px] font-extrabold tracking-tight text-[#1F1629]">
                    Birthday Buddy
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-2.5">
                  <PWAInstallButton compact />
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Settings"
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#F1DFE7] bg-white/80 text-[#4A3F57] transition hover:bg-white hover:text-[#1F1629]"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <nav
                className="-mx-4 mt-3 flex snap-x snap-mandatory items-center gap-1.5 overflow-x-auto px-4 pb-1 no-scrollbar"
                aria-label="Mobile navigation"
              >
                {NAV_ITEMS.map((item) => {
                  const active = view === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setView(item.key)}
                      className={`inline-flex min-h-[38px] shrink-0 snap-start items-center rounded-xl px-3.5 py-2 text-[13px] whitespace-nowrap transition ${
                        active
                          ? 'bg-gradient-to-r from-[#FFE4E6] via-[#FCE7F3] to-[#FFEDD5] font-extrabold text-[#BE123C] shadow-xs ring-1 ring-[#FBCFE8]/80'
                          : 'bg-white/55 font-semibold text-[#4A3F57] hover:bg-white/85 hover:text-[#1F1629]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>

              <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-[#F1DFE7]/90 pt-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F97316] to-[#E11D48] text-[11px] font-extrabold text-white shadow-xs">
                    {initialLetter}
                  </div>
                  <span className="truncate text-xs font-bold text-[#1F1629]">{displayName}</span>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex min-h-[32px] shrink-0 items-center rounded-lg px-2 text-xs font-bold text-[#BE123C] transition hover:bg-[#FFE4E6]/60"
                >
                  Sign out
                </button>
              </div>
            </div>
          </header>

          {/* Main Content */}
          <main className="mx-auto w-full max-w-[1220px] flex-1 px-3.5 py-5 sm:px-8 sm:py-7 lg:px-10 lg:py-9">
            {dataError && (
              <div
                className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#BE123C]"
                role="alert"
              >
                <span className="min-w-0 flex-1">{dataError}</span>
                <button
                  type="button"
                  onClick={() => void loadAllData()}
                  className="min-h-[36px] shrink-0 font-bold underline whitespace-nowrap sm:min-h-0"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Greeting Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-wide text-[#E11D48]">{todayLabel}</p>
                <h1 className="mt-1 text-[28px] leading-[1.12] font-extrabold tracking-tight text-[#1F1629] sm:text-[36px]">
                  Hello,{' '}
                  <span className="bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] bg-clip-text text-transparent">
                    {greetingName}.
                  </span>
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A3F57]">
                  Remember the people who make your life special—send wishes, cards, and gifts on
                  time.
                </p>
              </div>
              <button
                type="button"
                onClick={openAddBirthday}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-gradient-to-r from-[#E11D48] via-[#EC4899] to-[#F97316] px-5 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.3)] transition hover:brightness-105 whitespace-nowrap shrink-0 sm:min-h-0 sm:w-fit"
              >
                + Add birthday
              </button>
            </div>

            {/* 3 Colorful Celebratory KPI Cards on Overview / Birthdays */}
            {(view === 'overview' || view === 'birthdays') && (
              <section
                aria-label="Birthday statistics"
                className="mt-5 grid grid-cols-2 gap-3 sm:mt-6 sm:grid-cols-3 sm:gap-4"
              >
                <div className="flex flex-col justify-between rounded-2xl border border-[#BAE6FD] bg-gradient-to-br from-[#E0F2FE] via-[#F0F9FF] to-white p-4 shadow-[0_4px_14px_rgba(2,132,199,0.09)] sm:p-5">
                  <p className="text-xs font-bold leading-snug text-[#0C4A6E]">Saved birthdays</p>
                  <p className="mt-2 font-[family-name:var(--font-mono)] text-2xl font-bold tabular-nums text-[#0369A1] sm:text-3xl">
                    {dataLoading && birthdays.length === 0 ? '—' : stats.totalBirthdays}
                  </p>
                  <p className="mt-1 text-xs font-medium text-[#0284C7]">
                    In your list
                  </p>
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-[#FDE68A] bg-gradient-to-br from-[#FEF3C7] via-[#FFFBEB] to-white p-4 shadow-[0_4px_14px_rgba(217,119,6,0.1)] sm:p-5">
                  <p className="text-xs font-bold leading-snug text-[#78350F]">Coming up</p>
                  <p className="mt-2 font-[family-name:var(--font-mono)] text-2xl font-bold tabular-nums text-[#B45309] sm:text-3xl">
                    {dataLoading && birthdays.length === 0 ? '—' : stats.upcomingWeekBirthdays}
                  </p>
                  <p className="mt-1 text-xs font-medium text-[#D97706]">
                    Next 7 days
                  </p>
                </div>

                <div className="col-span-2 flex items-center justify-between gap-4 rounded-2xl border border-[#FBCFE8] bg-gradient-to-br from-[#FCE7F3] via-[#FFF1F2] to-[#FFEDD5] p-4 shadow-[0_4px_14px_rgba(225,29,72,0.12)] sm:col-span-1 sm:block sm:p-5">
                  <div>
                    <p className="text-xs font-bold leading-snug text-[#831843]">Celebrating today</p>
                    <p className="mt-1 text-xs font-medium text-[#DB2777] sm:hidden">
                      Make someone smile
                    </p>
                  </div>
                  <p className="font-[family-name:var(--font-mono)] text-3xl font-bold tabular-nums text-[#BE123C] sm:mt-2">
                    {dataLoading && birthdays.length === 0 ? '—' : stats.todaysBirthdays}
                  </p>
                  <p className="mt-1 hidden text-xs font-medium text-[#DB2777] sm:block">
                    Make someone smile
                  </p>
                </div>
              </section>
            )}

            {view === 'overview' && (
              <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12 animate-fade-in">
                <div className="xl:col-span-7">{birthdaysPanel}</div>
                <div className="space-y-6 xl:col-span-5">
                  <NotificationsCard
                    subscriptions={subscriptions}
                    logs={logs}
                    loading={dataLoading}
                    onRefresh={loadAllData}
                    onNotify={showToast}
                  />
                  <div id="wish-assistant-panel">
                    <WishAssistantCard
                      birthdays={birthdays}
                      aiAvailable={integrations.aiAvailable}
                      preselectedBirthday={wishBirthday}
                      onNotify={showToast}
                    />
                  </div>
                </div>
              </div>
            )}

            {view === 'birthdays' && (
              <div className="mt-6 animate-fade-in">{birthdaysPanel}</div>
            )}

            {view === 'shops' && (
              <div className="mt-6">
                <NearbyShopsView
                  birthdays={birthdays}
                  initialBirthdayId={shopsBirthdayId}
                  apiFetch={apiFetch}
                  onEditBirthday={openEditBirthday}
                />
              </div>
            )}

            {view === 'cards' && (
              <div className="mt-6">
                <BirthdayCardsView
                  birthdays={birthdays}
                  cards={cards}
                  integrations={integrations}
                  defaultSenderName={displayName}
                  defaultTimezone={defaultTz}
                  initialBirthdayId={cardsBirthdayId}
                  apiFetch={apiFetch}
                  onRefresh={loadAllData}
                  onNotify={(msg) => showToast(msg)}
                />
              </div>
            )}

            {view === 'surprises' && (
              <div className="mt-6">
                <SurprisesView
                  birthdays={birthdays}
                  cards={cards}
                  surprises={surprises}
                  integrations={integrations}
                  defaultTimezone={defaultTz}
                  apiFetch={apiFetch}
                  onRefresh={loadAllData}
                  onNotify={(msg) => showToast(msg)}
                />
              </div>
            )}

            {view === 'history' && (
              <div className="mt-6">
                <HistoryView logs={logs} />
              </div>
            )}

            {view === 'notifications' && (
              <div className="mt-6 max-w-3xl animate-fade-in">
                <NotificationsCard
                  subscriptions={subscriptions}
                  logs={logs}
                  loading={dataLoading}
                  expanded
                  onRefresh={loadAllData}
                  onNotify={showToast}
                />
              </div>
            )}

            {view === 'wishes' && (
              <div className="mt-6 max-w-2xl animate-fade-in">
                <WishAssistantCard
                  birthdays={birthdays}
                  aiAvailable={integrations.aiAvailable}
                  preselectedBirthday={wishBirthday}
                  expanded
                  onNotify={showToast}
                />
              </div>
            )}
          </main>
        </div>

        {/* Modals */}
        <BirthdayModal
          open={birthdayModalOpen}
          editingBirthday={editingBirthday}
          apiFetch={apiFetch}
          onClose={() => setBirthdayModalOpen(false)}
          onSave={handleSaveBirthday}
        />

        <ReminderModal
          open={reminderModalOpen}
          birthdays={birthdays}
          initialBirthdayId={reminderInitialBirthdayId}
          editingReminder={editingReminder}
          defaultTimezone={defaultTz}
          onClose={() => setReminderModalOpen(false)}
          onSave={handleSaveReminder}
        />

        <SettingsModal
          open={settingsOpen}
          profile={profile}
          onClose={() => setSettingsOpen(false)}
          onSave={handleSavePreferences}
        />

        <ConfirmDialog
          open={!!deletingBirthday}
          title="Delete birthday?"
          description={`Remove ${deletingBirthday?.personName ?? 'this birthday'} and all attached reminders and surprises?`}
          confirmLabel="Delete birthday"
          isBusy={deleteBusy}
          onConfirm={handleConfirmDeleteBirthday}
          onCancel={() => setDeletingBirthday(null)}
        />

        <ConfirmDialog
          open={!!deletingReminder}
          title="Delete reminder?"
          description="This recurring notification rule will stop permanently."
          confirmLabel="Delete reminder"
          isBusy={deleteBusy}
          onConfirm={handleConfirmDeleteReminder}
          onCancel={() => setDeletingReminder(null)}
        />

        {toast && (
          <div
            role="status"
            className={`fixed inset-x-4 bottom-4 z-50 rounded-xl px-4 py-3 text-center text-sm font-bold text-white shadow-lg break-words animate-fade-in sm:inset-x-auto sm:right-5 sm:bottom-5 sm:max-w-md sm:py-2.5 sm:text-left ${
              toast.type === 'error'
                ? 'bg-[#BE123C]'
                : 'bg-gradient-to-r from-[#9D174D] to-[#E11D48]'
            }`}
          >
            {toast.message}
          </div>
        )}
      </div>
    </MapsWrapper>
  );
}

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Laptop,
  Trash2,
} from 'lucide-react';
import type { NotificationLogDTO, PushSubscriptionDTO } from '../shared/types';
import { authFetch, readJsonResponse } from '../lib/firebase';
import {
  formatNotificationPermissionError,
  getExistingPushSubscription,
  getNotificationPermissionState,
  inferDeviceLabel,
  isPushSupported,
  isRunningInIframe,
  subscribeBrowserToPush,
} from '../lib/pushClient';
import { formatDateTimeInZone } from '../lib/timezones';
import { ConfirmDialog } from './ConfirmDialog';

interface NotificationsCardProps {
  subscriptions: PushSubscriptionDTO[];
  logs: NotificationLogDTO[];
  loading: boolean;
  expanded?: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function NotificationsCard({
  subscriptions,
  logs,
  loading,
  expanded = false,
  onRefresh,
  onNotify,
}: NotificationsCardProps) {
  const [permissionState, setPermissionState] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState(),
  );
  const [hasBrowserSub, setHasBrowserSub] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState(inferDeviceLabel());
  const [registering, setRegistering] = useState(false);
  const [testing, setTesting] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(expanded);
  const [removingSub, setRemovingSub] = useState<PushSubscriptionDTO | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const inIframe = isRunningInIframe();
  const pushSupported = isPushSupported();

  // Mount-only permission listener (never requests permission automatically)
  useEffect(() => {
    const syncPermission = () => {
      setPermissionState(getNotificationPermissionState());
    };

    syncPermission();
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);

    let permStatus: PermissionStatus | null = null;
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          permStatus = status;
          status.addEventListener('change', syncPermission);
        })
        .catch(() => undefined);
    }

    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
      if (permStatus) {
        permStatus.removeEventListener('change', syncPermission);
      }
    };
  }, []);

  // Keep local browser subscription status aligned when server subscriptions refresh
  useEffect(() => {
    let active = true;
    void getExistingPushSubscription().then((sub) => {
      if (active) setHasBrowserSub(!!sub);
    });
    return () => {
      active = false;
    };
  }, [subscriptions]);

  useEffect(() => {
    if (expanded) setDevicesOpen(true);
  }, [expanded]);

  const activeDevicesCount = subscriptions.filter((s) => s.isActive).length;
  const isRegisteredOnServer = hasBrowserSub && activeDevicesCount > 0;

  const completePushRegistration = async (permissionPromise: Promise<NotificationPermission>) => {
    try {
      const permission = await permissionPromise;
      setPermissionState(permission);
      if (permission !== 'granted') {
        throw new Error(formatNotificationPermissionError(permission));
      }

      const keyRes = await authFetch('/api/push/vapid-public-key');
      const keyData = await readJsonResponse<{ publicKey?: string; error?: string }>(
        keyRes,
        '/api/push/vapid-public-key',
      );
      if (!keyData.publicKey || typeof keyData.publicKey !== 'string') {
        throw new Error(keyData.error || 'Unable to reach push configuration service.');
      }

      const subscription = await subscribeBrowserToPush(keyData.publicKey, {
        skipPermissionPrompt: true,
      });
      const subJson = subscription.toJSON();
      if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
        throw new Error('Browser did not return valid push subscription keys.');
      }

      const saveRes = await authFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
          deviceLabel: deviceLabel.trim() || inferDeviceLabel(),
        }),
      });
      await readJsonResponse(saveRes, '/api/push/subscribe');

      setPermissionState(getNotificationPermissionState());
      setHasBrowserSub(true);
      await onRefresh();
      onNotify('Push notifications enabled.');
    } catch (err: unknown) {
      setPermissionState(getNotificationPermissionState());
      const msg = err instanceof Error ? err.message : 'Unable to enable push notifications.';
      setLocalError(msg);
      onNotify(msg, 'error');
    } finally {
      setRegistering(false);
    }
  };

  // MUST stay synchronous so Notification.requestPermission() fires directly
  // inside the user click gesture before any setState, await, or fetch.
  const handleEnablePush = () => {
    if (inIframe || !pushSupported) return;

    const currentPermission = Notification.permission;
    if (currentPermission === 'denied') {
      setPermissionState('denied');
      setLocalError(formatNotificationPermissionError('denied'));
      return;
    }

    const permissionPromise =
      currentPermission === 'default'
        ? Notification.requestPermission()
        : Promise.resolve<NotificationPermission>('granted');

    setLocalError(null);
    setRegistering(true);
    void completePushRegistration(permissionPromise);
  };

  const handleSendTest = async () => {
    setLocalError(null);
    setTesting(true);
    try {
      const res = await authFetch('/api/push/test', { method: 'POST' });
      const data = await readJsonResponse<{ message?: string; error?: string }>(
        res,
        '/api/push/test',
      );
      await onRefresh();
      onNotify(data.message || 'Test notification sent.');
    } catch (err: unknown) {
      await onRefresh().catch(() => undefined);
      const msg = err instanceof Error ? err.message : 'Unable to send test notification.';
      setLocalError(msg);
      onNotify(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const confirmRemoveDevice = async () => {
    if (!removingSub) return;
    setRemovingBusy(true);
    try {
      const res = await authFetch(`/api/push/subscriptions/${removingSub.id}`, {
        method: 'DELETE',
      });
      await readJsonResponse(res, `/api/push/subscriptions/${removingSub.id}`);
      setRemovingSub(null);
      await onRefresh();
      onNotify('Device removed.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove device.', 'error');
    } finally {
      setRemovingBusy(false);
    }
  };

  const renderStatus = (status: NotificationLogDTO['status']) => {
    if (status === 'sent' || status === 'test') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {status === 'test' ? 'Test sent' : 'Delivered'}
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#BE123C]">
          <AlertCircle className="h-3.5 w-3.5" />
          Failed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
        <Clock className="h-3.5 w-3.5" />
        Skipped
      </span>
    );
  };

  const visibleLogs = expanded ? logs : logs.slice(0, 4);

  return (
    <section className="rounded-2xl border border-[#BAE6FD] bg-white/95 p-5 shadow-[0_6px_22px_rgba(2,132,199,0.08)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-[#1F1629]">Notifications</h2>
          <p className="mt-1 text-sm leading-relaxed text-[#4A3F57]">
            {!pushSupported
              ? 'This browser does not support Web Push notifications.'
              : inIframe
                ? 'Browser notification prompts are restricted inside embedded previews. Open Birthday Buddy in a full tab to enable reminders.'
                : permissionState === 'granted'
                  ? isRegisteredOnServer
                    ? `Enabled on this device (${activeDevicesCount} registered). Standard system sound.`
                    : 'Notifications are allowed in your browser. Click Enable on this device to connect it to your account.'
                  : permissionState === 'denied'
                    ? 'Notifications are blocked for this site. Reset the permission below to allow reminders.'
                    : 'Click Enable on this device and choose Allow in your browser popup to receive reminders.'}
          </p>
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#CCFBF1] to-[#E0F2FE] text-[#0F766E]">
          <Bell className="h-4.5 w-4.5" />
        </div>
      </div>

      {inIframe && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#78350F]">
          <span>
            Browsers restrict notification popups inside preview iframes. Open Birthday Buddy in a
            full tab to enable push reminders.
          </span>
          <a
            href={typeof window !== 'undefined' ? window.location.href : '/'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#D97706] px-2.5 py-1 font-bold text-white hover:bg-[#B45309]"
          >
            Open in full tab
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {!inIframe && permissionState === 'denied' && (
        <div className="mt-3 space-y-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 text-xs leading-relaxed text-[#78350F]">
          <p className="font-bold text-[#92400E]">
            Chrome currently has notifications set to Blocked for this site:
          </p>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              Click the <strong>sliders/lock icon</strong> on the left of the Chrome address bar.
            </li>
            <li>
              Change <strong>Notifications</strong> to <strong>Allow</strong> (if it says “Blocked
              by browser settings”, open{' '}
              <span className="font-mono text-[11px]">chrome://settings/content/notifications</span>{' '}
              and add the site below under <em>Allowed to send notifications</em>).
            </li>
            <li>
              Reload this tab and click <strong>Enable on this device</strong>.
            </li>
          </ol>
          {typeof window !== 'undefined' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <code className="max-w-full truncate rounded-lg border border-[#FDE68A] bg-white px-2 py-1 font-mono text-[11px] text-[#78350F]">
                {window.location.origin}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    ?.writeText(window.location.origin)
                    .then(() => onNotify('Site URL copied.'))
                    .catch(() => onNotify('Could not copy URL.', 'error'));
                }}
                className="rounded-lg bg-[#D97706] px-2.5 py-1 font-bold text-white hover:bg-[#B45309]"
              >
                Copy site URL
              </button>
            </div>
          )}
        </div>
      )}

      {expanded && (
        <div className="mt-4">
          <label htmlFor="bb-device-label" className="block text-xs font-bold text-[#1F1629]">
            Device label
          </label>
          <input
            id="bb-device-label"
            type="text"
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            placeholder="e.g., Work Laptop"
            maxLength={80}
            className="mt-1 w-full rounded-xl border border-[#BAE6FD] bg-white px-3.5 py-2 text-sm text-[#1F1629] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
          />
        </div>
      )}

      <div className={`mt-4 flex flex-col gap-2.5 ${expanded ? 'sm:flex-row' : ''}`}>
        {permissionState === 'granted' && isRegisteredOnServer ? (
          <>
            <div className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-2.5 text-sm font-bold text-[#0F766E]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Notifications enabled</span>
            </div>
            <button
              type="button"
              onClick={handleSendTest}
              disabled={testing || activeDevicesCount === 0}
              className="w-full rounded-xl bg-gradient-to-r from-[#0D9488] to-[#0284C7] px-4 py-2.5 text-sm font-bold text-white shadow-[0_4px_14px_rgba(13,148,136,0.28)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {testing ? 'Sending…' : 'Send test notification'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleEnablePush}
              disabled={registering || !pushSupported || inIframe}
              className="w-full rounded-xl bg-gradient-to-r from-[#0D9488] to-[#0284C7] px-4 py-2.5 text-sm font-bold text-white shadow-[0_4px_14px_rgba(13,148,136,0.28)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {registering ? 'Enabling…' : 'Enable on this device'}
            </button>
            {(permissionState === 'granted' || activeDevicesCount > 0) && (
              <button
                type="button"
                onClick={handleSendTest}
                disabled={testing || activeDevicesCount === 0}
                className="w-full rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-4 py-2.5 text-sm font-semibold text-[#0369A1] transition hover:bg-[#E0F2FE] disabled:cursor-not-allowed disabled:border-[#E5E7EB] disabled:bg-white disabled:text-[#9CA3AF]"
              >
                {testing ? 'Sending…' : 'Send test notification'}
              </button>
            )}
          </>
        )}
      </div>

      {localError && (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#BE123C]" role="alert">
          {localError}
        </p>
      )}

      <div className="mt-5 border-t border-[#E0F2FE] pt-4">
        <h3 className="text-sm font-bold text-[#1F1629]">Recent reminders</h3>
        {loading ? (
          <div className="mt-2.5 space-y-2">
            <div className="h-9 animate-pulse rounded-lg bg-[#F0F9FF]" />
            <div className="h-9 animate-pulse rounded-lg bg-[#F0F9FF]" />
          </div>
        ) : visibleLogs.length === 0 ? (
          <p className="mt-1.5 text-xs leading-relaxed text-[#6C5F79]">
            No notifications yet. The scheduler will record due reminders here.
          </p>
        ) : (
          <ul className="mt-2.5 divide-y divide-[#E0F2FE]">
            {visibleLogs.map((log) => (
              <li key={log.id} className="py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[#1F1629]">{log.title}</p>
                    <p className="mt-0.5 text-xs text-[#4A3F57]">{log.body}</p>
                    {log.errorMessage && (
                      <p className="mt-0.5 text-xs text-[#BE123C]">{log.errorMessage}</p>
                    )}
                    <p className="mt-1 text-[11px] tabular-nums text-[#6C5F79]">
                      {formatDateTimeInZone(log.sentAt)} · Attempt {log.attempts}
                    </p>
                  </div>
                  <div className="shrink-0 whitespace-nowrap">{renderStatus(log.status)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 border-t border-[#E0F2FE] pt-3">
        <button
          type="button"
          onClick={() => setDevicesOpen((prev) => !prev)}
          className="flex w-full items-center gap-1.5 text-xs font-bold text-[#0369A1] hover:text-[#075985]"
        >
          {devicesOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          Registered devices ({subscriptions.length})
        </button>

        {devicesOpen && (
          <div className="mt-2.5">
            {subscriptions.length === 0 ? (
              <p className="text-xs text-[#6C5F79]">
                No browsers registered yet. Enable push above on any device you use.
              </p>
            ) : (
              <ul className="divide-y divide-[#E0F2FE]">
                {subscriptions.map((sub) => (
                  <li key={sub.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Laptop className="h-3.5 w-3.5 shrink-0 text-[#0284C7]" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#1F1629]">
                          {sub.deviceLabel}{' '}
                          <span className={sub.isActive ? 'font-medium text-[#0F766E]' : 'font-medium text-[#B45309]'}>
                            · {sub.isActive ? 'Active' : 'Expired'}
                          </span>
                        </p>
                        <p className="text-[11px] tabular-nums text-[#6C5F79]">
                          Added {formatDateTimeInZone(sub.createdAt)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemovingSub(sub)}
                      aria-label={`Remove ${sub.deviceLabel}`}
                      className="rounded-lg p-1.5 text-[#6C5F79] hover:bg-red-50 hover:text-[#BE123C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!removingSub}
        title="Remove registered device?"
        description={`Stop delivering push notifications to “${removingSub?.deviceLabel ?? ''}”. You can register it again anytime.`}
        confirmLabel="Remove device"
        isBusy={removingBusy}
        onConfirm={confirmRemoveDevice}
        onCancel={() => setRemovingSub(null)}
      />
    </section>
  );
}

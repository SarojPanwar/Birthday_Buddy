export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function formatNotificationPermissionError(permission: NotificationPermission): string {
  if (permission === 'denied') {
    return isRunningInIframe()
      ? 'Notifications are blocked inside this embedded preview. Open Birthday Buddy in a full tab to enable them.'
      : `Notification permission was blocked for ${window.location.origin}. Allow Notifications in your browser site settings, reload, and try again.`;
  }
  return 'Notification permission prompt was dismissed. Click "Enable notifications" to allow notifications.';
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!isPushSupported()) {
    throw new Error(
      typeof window !== 'undefined' && !window.isSecureContext
        ? 'Push notifications require a secure HTTPS connection.'
        : 'Web Push notifications are not supported in this browser.',
    );
  }

  if (isRunningInIframe()) {
    throw new Error(
      'Notifications are blocked inside this embedded preview. Open Birthday Buddy in a full tab to enable them.',
    );
  }

  // Do NOT re-call requestPermission if the user already granted or denied it.
  if (Notification.permission === 'granted') {
    return 'granted';
  }

  if (Notification.permission === 'denied') {
    throw new Error(formatNotificationPermissionError('denied'));
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(formatNotificationPermissionError(permission));
  }
  return permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const clean = base64String.trim().replace(/^['"]+|['"]+$/g, '').replace(/\s+/g, '');
  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function waitForServiceWorkerActive(
  registration: ServiceWorkerRegistration,
  timeoutMs = 12000,
): Promise<ServiceWorkerRegistration> {
  if (registration.active && registration.active.state === 'activated') {
    return registration;
  }

  const candidate = registration.installing || registration.waiting || registration.active;
  if (!candidate) {
    return registration;
  }

  if (candidate.state === 'activated') {
    return registration;
  }

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      candidate.removeEventListener('statechange', onStateChange);
      reject(
        new Error(
          'Service worker took too long to activate. Please reload the page and try again.',
        ),
      );
    }, timeoutMs);

    const onStateChange = () => {
      if (candidate.state === 'activated') {
        window.clearTimeout(timer);
        candidate.removeEventListener('statechange', onStateChange);
        resolve();
      } else if (candidate.state === 'redundant') {
        window.clearTimeout(timer);
        candidate.removeEventListener('statechange', onStateChange);
        reject(
          new Error(
            'Service worker failed to activate. Please reload the page and click "Enable on this device" again.',
          ),
        );
      }
    };

    candidate.addEventListener('statechange', onStateChange);
  });

  return registration;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('This browser does not support Service Workers.');
  }
  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (/mime type|text\/html|redirect/i.test(message)) {
      throw new Error(
        'Could not load the notification service worker because your session cookie expired or was redirected. Please reload the page and try again.',
      );
    }
    throw new Error(`Service worker registration failed: ${message}`);
  }
  return waitForServiceWorkerActive(registration);
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

function keysEqual(existingKey: ArrayBuffer | null, expectedBytes: Uint8Array): boolean {
  if (!existingKey) return false;
  const existingBytes = new Uint8Array(existingKey);
  if (existingBytes.length !== expectedBytes.length) return false;
  for (let i = 0; i < existingBytes.length; i += 1) {
    if (existingBytes[i] !== expectedBytes[i]) return false;
  }
  return true;
}

export async function subscribeBrowserToPush(
  vapidPublicKey: string,
  options?: { skipPermissionPrompt?: boolean },
): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error('Web Push notifications are not supported in this browser.');
  }

  if (!options?.skipPermissionPrompt) {
    await requestNotificationPermission();
  } else if (Notification.permission !== 'granted') {
    throw new Error(
      `Notification permission is ${Notification.permission}. Please allow notifications in your browser settings and try again.`,
    );
  }

  const keyBytes = urlBase64ToUint8Array(vapidPublicKey);
  if (keyBytes.length !== 65 || keyBytes[0] !== 4) {
    throw new Error('Server returned an invalid VAPID public key.');
  }

  const registration = await registerServiceWorker();
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    if (keysEqual(existing.options.applicationServerKey, keyBytes)) {
      return existing;
    }
    // VAPID key rotated/configured: replace the stale subscription
    await existing.unsubscribe().catch(() => false);
  }

  const appServerKey = keyBytes.slice().buffer as ArrayBuffer;
  try {
    return await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey,
    });
  } catch (err: unknown) {
    const name = err instanceof DOMException ? err.name : '';
    const detail = err instanceof Error ? err.message : String(err);

    // Retry once if Chrome holds a stale internal subscription state
    if (name === 'InvalidStateError') {
      const stale = await registration.pushManager.getSubscription().catch(() => null);
      if (stale) {
        await stale.unsubscribe().catch(() => false);
      }
      return registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
    }

    if (name === 'AbortError' || /push service error/i.test(detail)) {
      throw new Error(
        'Your browser could not connect to its push service (common in Incognito/Brave shields or when blocked by a firewall). Try a normal Chrome window and make sure "Use Google services for push messaging" is enabled in Chrome settings.',
      );
    }

    if (name === 'NotAllowedError') {
      throw new Error(
        isRunningInIframe()
          ? 'Notifications are blocked inside this embedded preview. Open Birthday Buddy in a new browser tab and try again.'
          : `Push permission was denied for ${window.location.origin}. Allow Notifications in Chrome site settings, reload this page, and try again.`,
      );
    }

    throw new Error(`Unable to create browser push subscription: ${detail}`);
  }
}

export function inferDeviceLabel(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad/.test(ua)
          ? 'iOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Device';
  return `${browser} on ${os}`;
}

/**
 * Ensures the browser has a valid push subscription matching the server's
 * VAPID public key and saves/updates it for the signed-in user.
 * Only runs when Notification.permission === 'granted' (never triggers a prompt).
 */
export async function syncPushSubscriptionIfGranted(
  apiFetchFn: (path: string, init?: RequestInit) => Promise<Response>,
): Promise<boolean> {
  if (typeof window === 'undefined' || isRunningInIframe() || !isPushSupported()) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    const keyRes = await apiFetchFn('/api/push/vapid-public-key');
    if (!keyRes.ok) return false;
    const keyData = (await keyRes.json().catch(() => null)) as { publicKey?: string } | null;
    if (!keyData?.publicKey || typeof keyData.publicKey !== 'string') {
      return false;
    }

    const subscription = await subscribeBrowserToPush(keyData.publicKey, {
      skipPermissionPrompt: true,
    });
    const subJson = subscription.toJSON();
    if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
      return false;
    }

    const saveRes = await apiFetchFn('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: subJson.endpoint,
        keys: {
          p256dh: subJson.keys.p256dh,
          auth: subJson.keys.auth,
        },
        deviceLabel: inferDeviceLabel(),
      }),
    });
    return saveRes.ok;
  } catch {
    return false;
  }
}

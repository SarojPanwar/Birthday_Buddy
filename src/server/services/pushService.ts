import * as webpush from 'web-push';
import { getAppConfigsCollection, getPushSubscriptionsCollection } from '../db/mongo.ts';
import { isAllowedPushEndpoint } from '../validators.ts';

interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedVapid: VapidKeys | null = null;
let cachedSource: 'env' | 'db' | null = null;

const VAPID_PUBLIC_CONFIG_KEY = 'vapid_public_key';
const VAPID_PRIVATE_CONFIG_KEY = 'vapid_private_key';

function normalizeVapidSubject(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return 'mailto:notifications@birthdaybuddy.app';
  if (trimmed.startsWith('mailto:') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return `mailto:${trimmed}`;
  }
  return 'mailto:notifications@birthdaybuddy.app';
}

function applyVapidDetails(keys: VapidKeys): void {
  try {
    webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  } catch {
    throw new Error(
      'Invalid VAPID configuration. Verify VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_EMAIL.',
    );
  }
}

function getEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return 'invalid-endpoint';
  }
}

/**
 * Loads VAPID keys from server-side environment variables first.
 * If unset, generates a valid persistent pair once and saves it to MongoDB
 * so Web Push works out of the box across server restarts without manual config.
 */
export async function getVapidKeys(): Promise<VapidKeys> {
  const envPub = process.env['VAPID_PUBLIC_KEY']?.trim();
  const envPriv = process.env['VAPID_PRIVATE_KEY']?.trim();
  const subject = normalizeVapidSubject(
    process.env['VAPID_EMAIL'] || process.env['VAPID_SUBJECT'],
  );

  if (envPub && envPriv) {
    if (
      cachedVapid &&
      cachedSource === 'env' &&
      cachedVapid.publicKey === envPub &&
      cachedVapid.privateKey === envPriv &&
      cachedVapid.subject === subject
    ) {
      return cachedVapid;
    }
    const next: VapidKeys = { publicKey: envPub, privateKey: envPriv, subject };
    applyVapidDetails(next);
    cachedVapid = next;
    cachedSource = 'env';
    return cachedVapid;
  }

  if (cachedVapid && cachedSource === 'db') {
    return cachedVapid;
  }

  const appConfigs = await getAppConfigsCollection();
  const rows = await appConfigs
    .find({ key: { $in: [VAPID_PUBLIC_CONFIG_KEY, VAPID_PRIVATE_CONFIG_KEY] } })
    .toArray();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const storedPub = map.get(VAPID_PUBLIC_CONFIG_KEY);
  const storedPriv = map.get(VAPID_PRIVATE_CONFIG_KEY);

  if (storedPub && storedPriv) {
    const next: VapidKeys = { publicKey: storedPub, privateKey: storedPriv, subject };
    applyVapidDetails(next);
    cachedVapid = next;
    cachedSource = 'db';
    return cachedVapid;
  }

  const generated = webpush.generateVAPIDKeys();
  const now = new Date();
  await Promise.all([
    appConfigs.updateOne(
      { key: VAPID_PUBLIC_CONFIG_KEY },
      { $setOnInsert: { key: VAPID_PUBLIC_CONFIG_KEY, value: generated.publicKey, updatedAt: now } },
      { upsert: true },
    ),
    appConfigs.updateOne(
      { key: VAPID_PRIVATE_CONFIG_KEY },
      { $setOnInsert: { key: VAPID_PRIVATE_CONFIG_KEY, value: generated.privateKey, updatedAt: now } },
      { upsert: true },
    ),
  ]);

  const freshRows = await appConfigs
    .find({ key: { $in: [VAPID_PUBLIC_CONFIG_KEY, VAPID_PRIVATE_CONFIG_KEY] } })
    .toArray();
  const freshMap = new Map(freshRows.map((r) => [r.key, r.value]));
  const finalPub = freshMap.get(VAPID_PUBLIC_CONFIG_KEY) ?? generated.publicKey;
  const finalPriv = freshMap.get(VAPID_PRIVATE_CONFIG_KEY) ?? generated.privateKey;

  const next: VapidKeys = { publicKey: finalPub, privateKey: finalPriv, subject };
  applyVapidDetails(next);
  cachedVapid = next;
  cachedSource = 'db';
  return cachedVapid;
}

export function getVapidConfigStatus(): {
  configuredFromEnv: boolean;
  hasSubject: boolean;
} {
  const envPub = process.env['VAPID_PUBLIC_KEY']?.trim();
  const envPriv = process.env['VAPID_PRIVATE_KEY']?.trim();
  const envSubj = (process.env['VAPID_EMAIL'] || process.env['VAPID_SUBJECT'])?.trim();
  return {
    configuredFromEnv: Boolean(envPub && envPriv),
    hasSubject: Boolean(envSubj),
  };
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url?: string;
  birthdayId?: number | null;
}

export interface PushDispatchResult {
  totalAttempted: number;
  deliveredCount: number;
  failedCount: number;
  deactivatedCount: number;
  errors: string[];
}

/**
 * Dispatches a real Web Push notification to all active registered devices for a user.
 * Intentionally omits any custom notification sound configuration.
 */
export async function sendPushToUser(userId: number, payload: PushPayload): Promise<PushDispatchResult> {
  const keys = await getVapidKeys();
  applyVapidDetails(keys);

  const pushSubs = await getPushSubscriptionsCollection();
  const subscriptions = await pushSubs.find({ userId, isActive: true }).toArray();

  if (subscriptions.length === 0) {
    return {
      totalAttempted: 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
      errors: ['No active push notification devices registered for this account.'],
    };
  }

  const safeUrl =
    payload.url && payload.url.startsWith('/') && !payload.url.startsWith('//')
      ? payload.url
      : '/';

  const serializedPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: safeUrl,
    birthdayId: payload.birthdayId ?? null,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    silent: false,
  });

  let deliveredCount = 0;
  let failedCount = 0;
  let deactivatedCount = 0;
  const errors: string[] = [];

  for (const sub of subscriptions) {
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      failedCount += 1;
      deactivatedCount += 1;
      await pushSubs.updateOne({ id: sub.id }, { $set: { isActive: false } });
      errors.push(`${sub.deviceLabel}: Subscription endpoint is not on the approved push service allowlist.`);
      continue;
    }

    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        serializedPayload,
        {
          TTL: 60 * 60 * 24,
          urgency: 'normal',
        },
      );

      deliveredCount += 1;
      await pushSubs.updateOne({ id: sub.id }, { $set: { lastUsedAt: new Date() } });
    } catch (err: unknown) {
      failedCount += 1;
      const errObj = typeof err === 'object' && err !== null ? (err as { statusCode?: number; body?: unknown; message?: string }) : {};
      const statusCode = errObj.statusCode !== undefined ? Number(errObj.statusCode) : undefined;
      const detailText =
        typeof errObj.body === 'string' && errObj.body.trim()
          ? errObj.body.trim().slice(0, 300)
          : errObj.message || 'Unknown push error';
      const endpointHost = getEndpointHost(sub.endpoint);

      console.error(
        `[push] Delivery failed for userId=${userId} subId=${sub.id} device="${sub.deviceLabel}" host=${endpointHost} status=${statusCode ?? 'none'} detail="${detailText}"`,
      );

      if (statusCode === 404 || statusCode === 410) {
        deactivatedCount += 1;
        await pushSubs.deleteOne({ id: sub.id });
        console.log(
          `[push] Removed expired subscription id=${sub.id} (userId=${userId}, HTTP ${statusCode})`,
        );
        errors.push(`${sub.deviceLabel}: Subscription expired and was removed.`);
      } else if (statusCode === 401 || statusCode === 403) {
        deactivatedCount += 1;
        await pushSubs.updateOne({ id: sub.id }, { $set: { isActive: false } });
        errors.push(
          `${sub.deviceLabel}: Push key mismatch. Re-enable notifications on this device.`,
        );
      } else {
        const suffix = statusCode ? ` (HTTP ${statusCode})` : '';
        errors.push(`${sub.deviceLabel}: Push delivery failed${suffix}.`);
      }
    }
  }

  return {
    totalAttempted: subscriptions.length,
    deliveredCount,
    failedCount,
    deactivatedCount,
    errors,
  };
}

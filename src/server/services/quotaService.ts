// Per-user daily usage caps for paid/heavy endpoints, persisted in MongoDB
// with atomic $inc and a TTL index for automatic cleanup after rollover.
import { getDailyQuotasCollection } from '../db/mongo.ts';

export type QuotaBucket = 'gemini' | 'geocode' | 'card_photo';

export const DAILY_QUOTA_LIMITS: Record<QuotaBucket, number> = {
  gemini: 30,
  geocode: 60,
  card_photo: 40,
};

export const MAX_SAVED_PHOTO_CARDS_PER_USER = 25;

export function getUtcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getQuotaExpiryDate(dayKey: string): Date {
  // Expire 48 hours after the start of the UTC day so active rollover windows stay clean
  const startMs = new Date(`${dayKey}T00:00:00.000Z`).getTime();
  const expiryMs = Number.isFinite(startMs)
    ? startMs + 48 * 60 * 60 * 1000
    : Date.now() + 48 * 60 * 60 * 1000;
  return new Date(expiryMs);
}

export interface QuotaCheckResult {
  allowed: boolean;
  used: number;
  limit: number;
}

export async function consumeDailyQuota(
  userId: number,
  bucket: QuotaBucket,
  now: Date = new Date(),
): Promise<QuotaCheckResult> {
  const limit = DAILY_QUOTA_LIMITS[bucket];
  const dayKey = getUtcDayKey(now);
  const key = `${userId}:${bucket}:${dayKey}`;
  const expiresAt = getQuotaExpiryDate(dayKey);

  const quotas = await getDailyQuotasCollection();
  let updated = null;

  try {
    updated = await quotas.findOneAndUpdate(
      { key },
      {
        $inc: { count: 1 },
        $setOnInsert: { key, userId, bucket, dayKey, expiresAt },
      },
      { upsert: true, returnDocument: 'after' },
    );
  } catch (err: unknown) {
    // Handle concurrent first-insert race on unique key by retrying once without upsert
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? Number((err as { code?: number }).code)
        : 0;
    if (code === 11000) {
      updated = await quotas.findOneAndUpdate(
        { key },
        { $inc: { count: 1 } },
        { returnDocument: 'after' },
      );
    } else {
      throw err;
    }
  }

  const used = updated?.count ?? 1;
  return {
    allowed: used <= limit,
    used,
    limit,
  };
}

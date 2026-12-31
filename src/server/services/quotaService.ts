// Per-user daily usage caps for paid/heavy endpoints.
// Uses an in-memory UTC-day bucket map with automatic rollover cleanup.

export type QuotaBucket = 'gemini' | 'geocode' | 'card_photo';

export const DAILY_QUOTA_LIMITS: Record<QuotaBucket, number> = {
  gemini: 30,
  geocode: 60,
  card_photo: 40,
};

export const MAX_SAVED_PHOTO_CARDS_PER_USER = 25;

interface CounterEntry {
  dayKey: string;
  count: number;
}

const counters = new Map<string, CounterEntry>();

function getUtcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function pruneStaleEntries(todayKey: string): void {
  if (counters.size < 1000) return;
  for (const [key, entry] of counters.entries()) {
    if (entry.dayKey !== todayKey) {
      counters.delete(key);
    }
  }
}

export function consumeDailyQuota(
  userId: number,
  bucket: QuotaBucket,
  now: Date = new Date(),
): { allowed: boolean; used: number; limit: number } {
  const limit = DAILY_QUOTA_LIMITS[bucket];
  const dayKey = getUtcDayKey(now);
  pruneStaleEntries(dayKey);

  const key = `${userId}:${bucket}`;
  const existing = counters.get(key);

  if (!existing || existing.dayKey !== dayKey) {
    counters.set(key, { dayKey, count: 1 });
    return { allowed: true, used: 1, limit };
  }

  if (existing.count >= limit) {
    return { allowed: false, used: existing.count, limit };
  }

  existing.count += 1;
  return { allowed: true, used: existing.count, limit };
}

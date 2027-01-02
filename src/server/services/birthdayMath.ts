import { DateTime, IANAZone } from 'luxon';
import type { BirthdayComputed } from '../../shared/types.ts';

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  return IANAZone.isValidZone(tz);
}

export function normalizeTimezone(tz: string | undefined | null): string {
  if (tz && isValidTimezone(tz)) return tz;
  return 'UTC';
}

export function isValidCalendarDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  // Validate against leap year 2024 so Feb 29 is permitted
  const dt = DateTime.fromObject({ year: 2024, month, day });
  return dt.isValid && dt.month === month && dt.day === day;
}

/**
 * Resolves the observed month & day for a given calendar year.
 * Leap-day birthdays (Feb 29) are observed on Feb 28 in non-leap years.
 */
export function resolveObservedDate(
  birthMonth: number,
  birthDay: number,
  year: number,
): { month: number; day: number } {
  if (birthMonth === 2 && birthDay === 29 && !isLeapYear(year)) {
    return { month: 2, day: 28 };
  }
  return { month: birthMonth, day: birthDay };
}

export function parseNotifyTime(notifyTime: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(notifyTime.trim());
  if (!match) {
    throw new Error('Notification time must use 24-hour HH:mm format.');
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function computeBirthdayDetails(
  birthMonth: number,
  birthDay: number,
  birthYear: number | null | undefined,
  timezone: string,
  referenceNow: Date = new Date(),
): BirthdayComputed {
  const safeTz = normalizeTimezone(timezone);
  const nowLocal = DateTime.fromJSDate(referenceNow, { zone: safeTz }).startOf('day');
  const currentYear = nowLocal.year;

  let observedThisYear = resolveObservedDate(birthMonth, birthDay, currentYear);
  let candidate = DateTime.fromObject(
    { year: currentYear, month: observedThisYear.month, day: observedThisYear.day },
    { zone: safeTz },
  ).startOf('day');

  let targetYear = currentYear;
  if (candidate < nowLocal) {
    targetYear = currentYear + 1;
    observedThisYear = resolveObservedDate(birthMonth, birthDay, targetYear);
    candidate = DateTime.fromObject(
      { year: targetYear, month: observedThisYear.month, day: observedThisYear.day },
      { zone: safeTz },
    ).startOf('day');
  }

  const daysUntil = Math.round(candidate.diff(nowLocal, 'days').days);
  const isToday = daysUntil === 0;
  const isUpcomingSoon = daysUntil >= 0 && daysUntil <= 30;
  const isLeapDayBirthday = birthMonth === 2 && birthDay === 29;
  const turningAge =
    typeof birthYear === 'number' && Number.isInteger(birthYear) && birthYear <= targetYear
      ? targetYear - birthYear
      : null;

  const displayBase = DateTime.fromObject({ year: 2024, month: birthMonth, day: birthDay });
  const formattedDate =
    typeof birthYear === 'number'
      ? `${displayBase.toFormat('MMM d')}, ${birthYear}`
      : displayBase.toFormat('MMM d');

  const formattedNextDate = candidate.toFormat('ccc, MMM d, yyyy');

  return {
    nextBirthdayDate: candidate.toFormat('yyyy-MM-dd'),
    daysUntil,
    isToday,
    isUpcomingSoon,
    isLeapDayBirthday,
    observedMonth: observedThisYear.month,
    observedDay: observedThisYear.day,
    turningAge,
    targetYear,
    formattedDate,
    formattedNextDate,
  };
}

/**
 * Computes the next UTC Date when a reminder should fire, accounting for:
 * - User's IANA timezone & DST shifts
 * - Custom daysBefore offset (0..365)
 * - Custom notifyTime (HH:mm)
 * - Leap-year birthdays (Feb 29 -> Feb 28 in non-leap years)
 * - Automatic yearly recurrence (rolls to next occurrence strictly after referenceNow)
 */
export function computeNextReminderUtc(params: {
  birthMonth: number;
  birthDay: number;
  daysBefore: number;
  notifyTime: string;
  timezone: string;
  referenceNow?: Date;
  minTargetYear?: number;
}): { nextRunAtUtc: Date; targetBirthdayYear: number } {
  const safeTz = normalizeTimezone(params.timezone);
  const { hour, minute } = parseNotifyTime(params.notifyTime);
  const refUtc = DateTime.fromJSDate(params.referenceNow ?? new Date(), { zone: 'utc' });
  const refLocal = refUtc.setZone(safeTz);

  const startYear = Math.max(refLocal.year, params.minTargetYear ?? refLocal.year);

  for (let offset = 0; offset <= 3; offset++) {
    const targetYear = startYear + offset;
    const observed = resolveObservedDate(params.birthMonth, params.birthDay, targetYear);
    const birthdayLocal = DateTime.fromObject(
      { year: targetYear, month: observed.month, day: observed.day, hour, minute, second: 0, millisecond: 0 },
      { zone: safeTz },
    );

    const triggerLocal = birthdayLocal.minus({ days: params.daysBefore });
    const triggerUtc = triggerLocal.toUTC();

    if (triggerUtc > refUtc) {
      return {
        nextRunAtUtc: triggerUtc.toJSDate(),
        targetBirthdayYear: targetYear,
      };
    }
  }

  // Fallback safeguard (unreachable for daysBefore <= 365)
  const fallbackYear = startYear + 4;
  const observed = resolveObservedDate(params.birthMonth, params.birthDay, fallbackYear);
  const fallback = DateTime.fromObject(
    { year: fallbackYear, month: observed.month, day: observed.day, hour, minute, second: 0, millisecond: 0 },
    { zone: safeTz },
  )
    .minus({ days: params.daysBefore })
    .toUTC();

  return {
    nextRunAtUtc: fallback.toJSDate(),
    targetBirthdayYear: fallbackYear,
  };
}

/**
 * Generates a deterministic idempotency key for a scheduled reminder occurrence.
 * Enforced as UNIQUE in MongoDB to prevent duplicate notifications.
 */
export function buildReminderDedupeKey(
  reminderId: number,
  targetBirthdayYear: number,
  daysBefore: number,
): string {
  return `rem:${reminderId}:${targetBirthdayYear}:${daysBefore}`;
}

/**
 * Generates a deterministic idempotency key per user, birthday entry, local date, and reminder type.
 * Enforced as UNIQUE in MongoDB so repeated cron runs on the same day never send duplicates.
 */
export function buildDailyBirthdayDedupeKey(params: {
  userId: number;
  birthdayId: number;
  dateString: string;
  reminderType: string;
}): string {
  return `bday:${params.userId}:${params.birthdayId}:${params.dateString}:${params.reminderType}`;
}

export function buildDefaultReminderText(params: {
  personName: string;
  daysBefore: number;
  customMessage?: string;
  turningAge?: number | null;
}): { title: string; body: string } {
  const name = params.personName.trim();
  let title = '';
  let defaultBody = '';

  if (params.daysBefore === 0) {
    title = `Today is ${name}'s birthday!`;
    defaultBody =
      params.turningAge !== null && params.turningAge !== undefined
        ? `${name} turns ${params.turningAge} today. Send them a warm birthday wish!`
        : `Celebrate ${name} today and send a thoughtful birthday wish!`;
  } else if (params.daysBefore === 1) {
    title = `${name}'s birthday is tomorrow`;
    defaultBody =
      params.turningAge !== null && params.turningAge !== undefined
        ? `${name} turns ${params.turningAge} tomorrow. Time to get your wish ready!`
        : `A quick heads-up so you can make ${name}'s day special tomorrow.`;
  } else if (params.daysBefore === 7) {
    title = `${name}'s birthday is in 1 week`;
    defaultBody = `7 days until ${name}'s birthday — plenty of time to plan a gift or note.`;
  } else {
    title = `${name}'s birthday is in ${params.daysBefore} days`;
    defaultBody = `Upcoming birthday reminder for ${name}.`;
  }

  const body = params.customMessage?.trim() ? params.customMessage.trim() : defaultBody;
  return { title, body };
}

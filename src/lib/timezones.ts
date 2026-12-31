export const MONTH_OPTIONS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
];

export const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Dubai',
  'Asia/Dhaka',
  'Asia/Karachi',
  'Asia/Bangkok',
  'Asia/Shanghai',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Africa/Johannesburg',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Pacific/Auckland',
];

export function detectBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getTimezoneOptions(extra?: string): string[] {
  const detected = detectBrowserTimezone();
  const set = new Set<string>([detected, ...COMMON_TIMEZONES]);
  if (extra) set.add(extra);
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function formatDaysBefore(daysBefore: number): string {
  if (daysBefore === 0) return 'On birthday';
  if (daysBefore === 1) return '1 day before';
  if (daysBefore === 7) return '1 week before';
  return `${daysBefore} days before`;
}

export function formatCountdown(daysUntil: number): string {
  if (daysUntil === 0) return 'Today';
  if (daysUntil === 1) return 'Tomorrow';
  return `In ${daysUntil} days`;
}

export function formatDateTimeInZone(isoString: string | null, timeZone?: string): string {
  if (!isoString) return 'Not scheduled';
  try {
    const dt = new Date(isoString);
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timeZone || undefined,
    }).format(dt);
  } catch {
    return new Date(isoString).toLocaleString();
  }
}

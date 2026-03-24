/**
 * Timezone utilities for Vancouver (America/Vancouver / Pacific Time).
 *
 * All date-boundary calculations (today's start/end, month start, etc.)
 * must use these helpers so the app works correctly regardless of the
 * server's system timezone.
 */

const VANCOUVER_TZ = 'America/Vancouver';

/** Get current hour (0-23) in Vancouver timezone. */
export function getVancouverHour(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    hour: 'numeric',
    hour12: false,
  }).formatToParts(date);
  return parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
}

/** Get current month index (0-11) in Vancouver timezone. */
export function getVancouverMonth(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    month: 'numeric',
  }).formatToParts(date);
  return parseInt(parts.find((p) => p.type === 'month')?.value ?? '1', 10) - 1;
}

/** Get current date string (YYYY-MM-DD) in Vancouver timezone. */
export function getVancouverDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Get UTC start and end of a full calendar day in Vancouver timezone.
 *
 * @param dateStr YYYY-MM-DD string that represents a Vancouver calendar date.
 * @returns { startUTC, endUTC, dayOfWeek }
 */
export function getVancouverDayBounds(dateStr: string): {
  startUTC: Date;
  endUTC: Date;
  dayOfWeek: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);

  // Use noon UTC on that date as a safe reference to determine the current
  // Vancouver UTC offset (either UTC-7 for PDT or UTC-8 for PST).
  const noonUTC = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const noonParts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    hour: 'numeric',
    hour12: false,
  }).formatToParts(noonUTC);
  const vanHourAtNoon = parseInt(
    noonParts.find((p) => p.type === 'hour')?.value ?? '4',
    10,
  );

  // offsetHours = 8 (PST) or 7 (PDT)
  const offsetHours = 12 - vanHourAtNoon;

  // Vancouver midnight in UTC = Date.UTC(year, month, day) + offsetHours
  const startUTC = new Date(Date.UTC(y, m - 1, d, offsetHours, 0, 0, 0));
  // End = start + 24h - 1ms
  const endUTC = new Date(startUTC.getTime() + 24 * 60 * 60 * 1000 - 1);

  // Weekday name (lowercase english)
  const wdParts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    weekday: 'long',
  }).formatToParts(startUTC);
  const dayOfWeek = (
    wdParts.find((p) => p.type === 'weekday')?.value ?? 'sunday'
  ).toLowerCase();

  return { startUTC, endUTC, dayOfWeek };
}

/**
 * Get UTC bounds for TODAY in Vancouver timezone.
 */
export function getVancouverTodayBounds(): {
  startUTC: Date;
  endUTC: Date;
  dateStr: string;
} {
  const dateStr = getVancouverDateString();
  const { startUTC, endUTC } = getVancouverDayBounds(dateStr);
  return { startUTC, endUTC, dateStr };
}

/**
 * Get UTC start of the current month in Vancouver timezone.
 */
export function getVancouverMonthStart(date: Date = new Date()): Date {
  const dateStr = getVancouverDateString(date);
  const monthFirstStr = dateStr.substring(0, 7) + '-01';
  return getVancouverDayBounds(monthFirstStr).startUTC;
}

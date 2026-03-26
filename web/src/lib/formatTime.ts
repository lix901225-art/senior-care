/**
 * Format activity times for Vancouver timezone (America/Vancouver).
 *
 * All times are converted to Pacific Time and displayed in Chinese-friendly format:
 *   上午10:30 / 下午2:00
 * English format: 10:30 AM / 2:00 PM
 */

const VANCOUVER_TZ = 'America/Vancouver';

// Detect if a timestamp is a scraper artifact (e.g. 00:32:xx or 00:38:xx UTC)
function isScraperTimestamp(isoString: string): boolean {
  const d = new Date(isoString);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return h === 0 && (m === 32 || m === 38) && d.getUTCSeconds() > 0;
}

/**
 * Get hours and minutes in Vancouver timezone
 */
function getVancouverTime(isoString: string): { hours: number; minutes: number } {
  const d = new Date(isoString);
  // Use Intl to get Vancouver local time parts
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VANCOUVER_TZ,
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(d);

  const hours = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
  const minutes = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
  return { hours, minutes };
}

/**
 * Format time in Chinese style: 上午10:30 / 下午2:00
 */
function formatTimeZh(hours: number, minutes: number): string {
  const period = hours < 12 ? '上午' : '下午';
  const displayHour = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
  const m = minutes.toString().padStart(2, '0');
  return `${period}${displayHour}:${m}`;
}

/**
 * Format time in English style: 10:30 AM / 2:00 PM
 */
function formatTimeEn(hours: number, minutes: number): string {
  const period = hours < 12 ? 'AM' : 'PM';
  const displayHour = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
  const m = minutes.toString().padStart(2, '0');
  return `${displayHour}:${m} ${period}`;
}

/**
 * Format a single activity time in Vancouver timezone.
 * Returns Chinese format by default, English if locale='en'.
 */
export function formatActivityTime(isoString: string, locale: string = 'zh'): string {
  if (!isoString) return '';
  if (isScraperTimestamp(isoString)) return '';

  const { hours, minutes } = getVancouverTime(isoString);

  if (locale === 'en') {
    return formatTimeEn(hours, minutes);
  }
  return formatTimeZh(hours, minutes);
}

/**
 * Format a time range: 上午10:30 - 下午2:00
 */
export function formatActivityTimeRange(
  startTime: string,
  endTime?: string | null,
  locale: string = 'zh',
): string {
  const start = formatActivityTime(startTime, locale);
  if (!start) return '';
  if (!endTime) return start;
  const end = formatActivityTime(endTime, locale);
  return end ? `${start} - ${end}` : start;
}

/**
 * Get current hour (0-23) in Vancouver timezone.
 * Use this instead of new Date().getHours() for greeting logic etc.
 */
export function getVancouverHour(): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    hour: 'numeric',
    hour12: false,
  }).formatToParts(new Date());
  return parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
}

/**
 * Get current date string (YYYY-MM-DD) in Vancouver timezone.
 * Use this instead of format(new Date(), 'yyyy-MM-dd') for API date params.
 */
export function getVancouverDateStr(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Get year/month/day numbers in Vancouver timezone for a given Date.
 * Use this instead of getFullYear()/getMonth()/getDate() for calendar comparisons.
 */
export function getVancouverDateParts(date: Date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  return {
    year: parseInt(parts.find((p) => p.type === 'year')?.value ?? '0', 10),
    month: parseInt(parts.find((p) => p.type === 'month')?.value ?? '0', 10),
    day: parseInt(parts.find((p) => p.type === 'day')?.value ?? '0', 10),
  };
}

const WEEKDAY_MAP_ZH: Record<string, string> = {
  Sun: '周日', Mon: '周一', Tue: '周二', Wed: '周三',
  Thu: '周四', Fri: '周五', Sat: '周六',
};

/**
 * Format full date with weekday in Vancouver timezone.
 * zh: "3月25日 周二"   en: "Tue, Mar 25"
 */
export function formatActivityFullDate(isoString: string, locale: string = 'zh'): string {
  if (!isoString) return '';
  const d = new Date(isoString);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: VANCOUVER_TZ,
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).formatToParts(d);

  const month = parseInt(parts.find(p => p.type === 'month')?.value || '1', 10);
  const day = parseInt(parts.find(p => p.type === 'day')?.value || '1', 10);
  const weekday = parts.find(p => p.type === 'weekday')?.value || '';

  if (locale === 'en') {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${weekday}, ${months[month - 1]} ${day}`;
  }
  const weekdayZh = WEEKDAY_MAP_ZH[weekday] || weekday;
  return `${month}月${day}日 ${weekdayZh}`;
}

// Convert English day names to localized display
const DAY_MAP_ZH: Record<string, string> = {
  monday: '周一', tuesday: '周二', wednesday: '周三',
  thursday: '周四', friday: '周五', saturday: '周六', sunday: '周日',
};

export function formatRecurringDays(days: string[], isZh: boolean): string {
  if (!isZh) return days.join(', ');
  return days.map(d => DAY_MAP_ZH[d.toLowerCase()] || d).join('、');
}

/**
 * Format activity date in Vancouver timezone.
 */
export function formatActivityDate(isoString: string, locale: string = 'zh'): string {
  const d = new Date(isoString);

  // Use Intl for Vancouver timezone date
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VANCOUVER_TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(d);

  const month = parseInt(parts.find(p => p.type === 'month')?.value || '1', 10);
  const day = parseInt(parts.find(p => p.type === 'day')?.value || '1', 10);

  if (locale === 'en') {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[month - 1]} ${day}`;
  }
  return `${month}月${day}日`;
}

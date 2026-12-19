let cachedDefaultDayBeforeMonth: boolean | null = null;

/**
 * Parses an ISO timestamp string to epoch milliseconds.
 * Returns `-Infinity` when invalid so invalid timestamps sort last in newest-first order.
 */
export function parseTimestampMs(isoString: string): number {
  const ms = Date.parse(isoString);
  return Number.isNaN(ms) ? -Infinity : ms;
}

/**
 * Detects whether the user's (or specified) locale formats dates as DD/MM rather than MM/DD.
 * Caches the result for the default runtime locale (`locale === undefined`).
 */
export function isDayBeforeMonthLocale(locale?: string): boolean {
  if (locale === undefined && cachedDefaultDayBeforeMonth !== null) {
    return cachedDefaultDayBeforeMonth;
  }

  let dayBeforeMonth = false;
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(2026, 0, 15));
    const dayIndex = parts.findIndex((p) => p.type === 'day');
    const monthIndex = parts.findIndex((p) => p.type === 'month');
    dayBeforeMonth = dayIndex !== -1 && monthIndex !== -1 && dayIndex < monthIndex;
  } catch {
    dayBeforeMonth = false;
  }

  if (locale === undefined) {
    cachedDefaultDayBeforeMonth = dayBeforeMonth;
  }

  return dayBeforeMonth;
}

/**
 * Formats an `updatedAt` ISO timestamp as a compact relative duration:
 * `<1m`, `1m`–`59m`, `1h`–`23h`, `1d`–`6d`, `1w`–`4w`, `1mo`–`11mo`, `1y`+.
 */
export function formatRelativeUpdated(isoString: string, nowMs = Date.now()): string {
  const parsedMs = Date.parse(isoString);
  if (Number.isNaN(parsedMs)) return '—';

  const diffMs = Math.max(0, nowMs - parsedMs);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.min(11, Math.max(1, Math.floor(days / 30)))}mo`;

  return `${Math.floor(days / 365)}y`;
}

/**
 * Formats a `createdAt` ISO timestamp as zero-padded 24-hour `HH:MM` when today,
 * or zero-padded `MM/DD` / `DD/MM` (matching user locale) when before today.
 */
export function formatCreatedTimestamp(
  isoString: string,
  now = new Date(),
  locale?: string,
): string {
  const parsedMs = Date.parse(isoString);
  if (Number.isNaN(parsedMs)) return '—';

  const date = new Date(parsedMs);
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isSameDay) {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return isDayBeforeMonthLocale(locale) ? `${dd}/${mm}` : `${mm}/${dd}`;
}

/**
 * Formats a full localized date and time string for native hover tooltips.
 */
export function formatFullTimestamp(isoString: string, locale?: string): string {
  const parsedMs = Date.parse(isoString);
  if (Number.isNaN(parsedMs)) return '';

  const date = new Date(parsedMs);
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toLocaleString(locale);
  }
}

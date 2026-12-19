import { describe, expect, it } from 'vitest';
import {
  formatCreatedTimestamp,
  formatFullTimestamp,
  formatRelativeUpdated,
  isDayBeforeMonthLocale,
  parseTimestampMs,
} from '@/lib/quizTimestamp';

describe('quizTimestamp', () => {
  describe('parseTimestampMs', () => {
    it('parses valid ISO strings and returns -Infinity for invalid strings', () => {
      expect(parseTimestampMs('2026-12-04T14:30:00.000Z')).toBe(Date.parse('2026-12-04T14:30:00.000Z'));
      expect(parseTimestampMs('not-a-date')).toBe(-Infinity);
      expect(parseTimestampMs('')).toBe(-Infinity);
    });
  });

  describe('formatRelativeUpdated', () => {
    const nowMs = Date.parse('2026-12-04T15:00:00.000Z');
    const MIN = 60_000;
    const HR = 60 * MIN;
    const DAY = 24 * HR;

    it('formats sub-minute, future, and invalid timestamps', () => {
      expect(formatRelativeUpdated('2026-12-04T15:00:00.000Z', nowMs)).toBe('<1m');
      expect(formatRelativeUpdated(new Date(nowMs - 59_000).toISOString(), nowMs)).toBe('<1m');
      expect(formatRelativeUpdated(new Date(nowMs + 5 * MIN).toISOString(), nowMs)).toBe('<1m');
      expect(formatRelativeUpdated('invalid', nowMs)).toBe('—');
    });

    it('formats minutes, hours, days, weeks, months, and years across boundaries', () => {
      expect(formatRelativeUpdated(new Date(nowMs - MIN).toISOString(), nowMs)).toBe('1m');
      expect(formatRelativeUpdated(new Date(nowMs - 59 * MIN).toISOString(), nowMs)).toBe('59m');
      expect(formatRelativeUpdated(new Date(nowMs - HR).toISOString(), nowMs)).toBe('1h');
      expect(formatRelativeUpdated(new Date(nowMs - 23 * HR).toISOString(), nowMs)).toBe('23h');
      expect(formatRelativeUpdated(new Date(nowMs - DAY).toISOString(), nowMs)).toBe('1d');
      expect(formatRelativeUpdated(new Date(nowMs - 6 * DAY).toISOString(), nowMs)).toBe('6d');
      expect(formatRelativeUpdated(new Date(nowMs - 7 * DAY).toISOString(), nowMs)).toBe('1w');
      expect(formatRelativeUpdated(new Date(nowMs - 29 * DAY).toISOString(), nowMs)).toBe('4w');
      expect(formatRelativeUpdated(new Date(nowMs - 30 * DAY).toISOString(), nowMs)).toBe('1mo');
      expect(formatRelativeUpdated(new Date(nowMs - 330 * DAY).toISOString(), nowMs)).toBe('11mo');
      // 364 days must cap at 11mo rather than emitting 12mo
      expect(formatRelativeUpdated(new Date(nowMs - 364 * DAY).toISOString(), nowMs)).toBe('11mo');
      expect(formatRelativeUpdated(new Date(nowMs - 365 * DAY).toISOString(), nowMs)).toBe('1y');
      expect(formatRelativeUpdated(new Date(nowMs - 730 * DAY).toISOString(), nowMs)).toBe('2y');
    });
  });

  describe('formatCreatedTimestamp', () => {
    it('formats same-day timestamps as zero-padded 24-hour HH:MM', () => {
      const now = new Date(2026, 11, 4, 16, 45, 0);
      const earlyToday = new Date(2026, 11, 4, 0, 5, 0).toISOString();
      const afternoonToday = new Date(2026, 11, 4, 14, 30, 0).toISOString();

      expect(formatCreatedTimestamp(earlyToday, now, 'en-US')).toBe('00:05');
      expect(formatCreatedTimestamp(afternoonToday, now, 'en-US')).toBe('14:30');
    });

    it('formats before-today dates as MM/DD or DD/MM based on locale, including prior years', () => {
      const now = new Date(2026, 11, 4, 16, 45, 0);
      const yesterday = new Date(2026, 11, 3, 18, 15, 0).toISOString();
      const priorYear = new Date(2025, 2, 9, 9, 0, 0).toISOString();

      expect(isDayBeforeMonthLocale('en-US')).toBe(false);
      expect(isDayBeforeMonthLocale('en-GB')).toBe(true);
      expect(isDayBeforeMonthLocale('de-DE')).toBe(true);

      expect(formatCreatedTimestamp(yesterday, now, 'en-US')).toBe('12/03');
      expect(formatCreatedTimestamp(yesterday, now, 'en-GB')).toBe('03/12');
      expect(formatCreatedTimestamp(yesterday, now, 'de-DE')).toBe('03/12');

      expect(formatCreatedTimestamp(priorYear, now, 'en-US')).toBe('03/09');
      expect(formatCreatedTimestamp(priorYear, now, 'en-GB')).toBe('09/03');
    });

    it('returns em-dash for invalid timestamps', () => {
      expect(formatCreatedTimestamp('invalid')).toBe('—');
    });
  });

  describe('formatFullTimestamp', () => {
    it('returns non-empty localized string for valid dates and empty string for invalid dates', () => {
      const formatted = formatFullTimestamp('2026-12-04T14:30:00.000Z', 'en-US');
      expect(formatted.length).toBeGreaterThan(0);
      expect(formatted).toContain('2026');
      expect(formatFullTimestamp('bad-date', 'en-US')).toBe('');
    });
  });
});

import { describe, expect, it } from 'vitest';
import { computeNextReviewIso } from '@/lib/learnerAttemptStore';

describe('learnerAttemptStore spaced repetition scheduling', () => {
  it('resets missed items to 1 day and advances intervals on streaks', () => {
    const base = '2026-12-19T00:00:00.000Z';
    expect(computeNextReviewIso(0, base)).toBe('2026-12-20T00:00:00.000Z');
    expect(computeNextReviewIso(1, base)).toBe('2026-12-20T00:00:00.000Z');
    expect(computeNextReviewIso(2, base)).toBe('2026-12-22T00:00:00.000Z');
    expect(computeNextReviewIso(3, base)).toBe('2026-12-26T00:00:00.000Z');
    expect(computeNextReviewIso(4, base)).toBe('2027-01-02T00:00:00.000Z');
    expect(computeNextReviewIso(5, base)).toBe('2027-01-18T00:00:00.000Z');
  });
});

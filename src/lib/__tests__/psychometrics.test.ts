import { describe, expect, it } from 'vitest';
import {
  formatAvgSeconds,
  getDiscriminationBand,
  getEmpiricalDifficultyTier,
  getLearnerHotspotTag,
  matchesDiscriminationFilter,
} from '../psychometrics';
import { computePointBiserial } from '../../../workers/learner-api/src/benchmarks';

describe('psychometrics helpers', () => {
  it('classifies empirical difficulty tiers at 50% and 80% thresholds', () => {
    expect(getEmpiricalDifficultyTier(80)).toBe('easy');
    expect(getEmpiricalDifficultyTier(95.5)).toBe('easy');
    expect(getEmpiricalDifficultyTier(79.9)).toBe('moderate');
    expect(getEmpiricalDifficultyTier(50)).toBe('moderate');
    expect(getEmpiricalDifficultyTier(49.9)).toBe('hard');
    expect(getEmpiricalDifficultyTier(0)).toBe('hard');
  });

  it('classifies discrimination bands and filter tags', () => {
    expect(getDiscriminationBand(0.35)).toBe('good');
    expect(getDiscriminationBand(0.25)).toBe('good');
    expect(getDiscriminationBand(0.2)).toBe('fair');
    expect(getDiscriminationBand(0.15)).toBe('fair');
    expect(getDiscriminationBand(0.05)).toBe('review');
    expect(getDiscriminationBand(-0.12)).toBe('negative');

    expect(matchesDiscriminationFilter(-0.1, 'review')).toBe(true);
    expect(matchesDiscriminationFilter(0.1, 'review')).toBe(true);
    expect(matchesDiscriminationFilter(0.15, 'review')).toBe(false);
    expect(matchesDiscriminationFilter(0.2, 'fair')).toBe(true);
    expect(matchesDiscriminationFilter(0.3, 'good')).toBe(true);
  });

  it('formats average response times cleanly', () => {
    expect(formatAvgSeconds(undefined)).toBe('—');
    expect(formatAvgSeconds(0)).toBe('—');
    expect(formatAvgSeconds(42_300)).toBe('42s');
    expect(formatAvgSeconds(60_000)).toBe('1m');
    expect(formatAvgSeconds(75_000)).toBe('1m 15s');
  });

  it('tags learner hotspot items by global difficulty', () => {
    expect(getLearnerHotspotTag(34)).toEqual({ label: 'Hard item', tone: 'hard' });
    expect(getLearnerHotspotTag(65)).toEqual({ label: 'Moderate item', tone: 'moderate' });
    expect(getLearnerHotspotTag(85)).toEqual({ label: 'High-yield miss', tone: 'high_yield' });
  });
});

describe('computePointBiserial', () => {
  it('returns null below minDiscSample or when variance/counts are degenerate', () => {
    expect(
      computePointBiserial({
        discN: 19,
        discCorrectN: 10,
        discScoreSum: 1000,
        discScoreSqSum: 60000,
        discCorrectScoreSum: 700,
        minDiscSample: 20,
      }),
    ).toBeNull();

    // All correct -> null
    expect(
      computePointBiserial({
        discN: 20,
        discCorrectN: 20,
        discScoreSum: 1600,
        discScoreSqSum: 130000,
        discCorrectScoreSum: 1600,
        minDiscSample: 20,
      }),
    ).toBeNull();

    // Zero score variance -> null
    expect(
      computePointBiserial({
        discN: 20,
        discCorrectN: 10,
        discScoreSum: 1000,
        discScoreSqSum: 50000,
        discCorrectScoreSum: 500,
        minDiscSample: 20,
      }),
    ).toBeNull();
  });

  it('computes positive and negative point-biserial correlations accurately', () => {
    // 10 correct learners all scored 80, 10 wrong learners all scored 40 -> r_pb = +1.0
    const pos = computePointBiserial({
      discN: 20,
      discCorrectN: 10,
      discScoreSum: 10 * 80 + 10 * 40,
      discScoreSqSum: 10 * 6400 + 10 * 1600,
      discCorrectScoreSum: 10 * 80,
      minDiscSample: 20,
    });
    expect(pos).toBe(1);

    // Inverted: 10 correct learners scored 40, 10 wrong learners scored 80 -> r_pb = -1.0
    const neg = computePointBiserial({
      discN: 20,
      discCorrectN: 10,
      discScoreSum: 10 * 40 + 10 * 80,
      discScoreSqSum: 10 * 1600 + 10 * 6400,
      discCorrectScoreSum: 10 * 40,
      minDiscSample: 20,
    });
    expect(neg).toBe(-1);
  });
});

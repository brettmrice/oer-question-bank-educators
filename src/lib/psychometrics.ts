export type EmpiricalDifficultyTier = 'easy' | 'moderate' | 'hard';
export type DiscriminationBand = 'good' | 'fair' | 'review' | 'negative';
export type DiscriminationFilterTag = 'review' | 'fair' | 'good';

export function getEmpiricalDifficultyTier(correctPct: number): EmpiricalDifficultyTier {
  if (correctPct >= 80) return 'easy';
  if (correctPct >= 50) return 'moderate';
  return 'hard';
}

export function getEmpiricalDifficultyLabel(tier: EmpiricalDifficultyTier): string {
  switch (tier) {
    case 'easy':
      return 'Easy';
    case 'moderate':
      return 'Moderate';
    case 'hard':
      return 'Hard';
  }
}

export function getDiscriminationBand(rpb: number): DiscriminationBand {
  if (rpb >= 0.25) return 'good';
  if (rpb >= 0.15) return 'fair';
  if (rpb < 0) return 'negative';
  return 'review';
}

export function getDiscriminationLabel(band: DiscriminationBand): string {
  switch (band) {
    case 'good':
      return 'Good';
    case 'fair':
      return 'Fair';
    case 'review':
      return 'Review';
    case 'negative':
      return 'Negative';
  }
}

export function matchesDiscriminationFilter(rpb: number, tag: DiscriminationFilterTag): boolean {
  if (tag === 'review') return rpb < 0.15;
  if (tag === 'fair') return rpb >= 0.15 && rpb < 0.25;
  return rpb >= 0.25;
}

export function formatAvgSeconds(ms: number | undefined | null): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '—';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function getLearnerHotspotTag(correctPct: number): {
  label: string;
  tone: 'hard' | 'moderate' | 'high_yield';
} {
  if (correctPct < 50) {
    return { label: 'Hard item', tone: 'hard' };
  }
  if (correctPct >= 80) {
    return { label: 'High-yield miss', tone: 'high_yield' };
  }
  return { label: 'Moderate item', tone: 'moderate' };
}

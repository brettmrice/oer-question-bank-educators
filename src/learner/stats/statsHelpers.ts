import type { StatsKindFilter, StatsVisibilityFilter } from '@/lib/learnerStatsEngine';

export type TimeUnit = 'days' | 'weeks' | 'months' | 'years';

export const UNIT_DAY_MULTIPLIER: Record<TimeUnit, number> = {
  days: 1,
  weeks: 7,
  months: 30,
  years: 365,
};

export const UNIT_PRESETS: Record<TimeUnit, ReadonlyArray<number>> = {
  days: [7, 14, 30, 90],
  weeks: [1, 2, 4, 8],
  months: [1, 3, 6, 12],
  years: [1, 2, 3, 5],
};

export function resolveRangeDays(unit: TimeUnit, preset: string, customRaw: string): number {
  const count =
    preset === 'custom'
      ? (() => {
          const parsed = Math.floor(Number(customRaw));
          return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
        })()
      : Number(preset);
  return Math.min(36500, count * UNIT_DAY_MULTIPLIER[unit]);
}

export type PrintSectionId = 'kpis' | 'disciplines' | 'trend' | 'bloomDifficulty' | 'hotspots';

export const PRINT_SECTIONS: ReadonlyArray<{ id: PrintSectionId; label: string }> = [
  { id: 'kpis', label: 'Summary KPIs' },
  { id: 'disciplines', label: 'Discipline Mastery & Benchmarks' },
  { id: 'trend', label: 'Longitudinal Score Trend' },
  { id: 'bloomDifficulty', label: 'Bloom & Difficulty Breakdown' },
  { id: 'hotspots', label: 'Missed-Topic & Question Hotspots' },
];

export const DEFAULT_PRINT_SECTIONS: Record<PrintSectionId, boolean> = {
  kpis: true,
  disciplines: true,
  trend: true,
  bloomDifficulty: true,
  hotspots: true,
};

export function formatActiveFiltersSummary(opts: {
  visibility: StatsVisibilityFilter;
  effectiveKind: StatsKindFilter;
  dateRangeDays: number | null;
  amountPreset: string;
  customAmountInput: string;
  timeUnit: TimeUnit;
}): string {
  const { visibility, effectiveKind, dateRangeDays, amountPreset, customAmountInput, timeUnit } =
    opts;
  const visLabel =
    visibility === 'private' ? 'Private' : visibility === 'shared' ? 'Shared' : 'All';
  const typeLabel =
    effectiveKind === 'prebuilt'
      ? 'Pre-Built'
      : effectiveKind === 'custom'
        ? 'Custom'
        : effectiveKind === 'assigned'
          ? 'Assigned'
          : 'All Types';
  let timeLabel = 'All Time';
  if (dateRangeDays !== null) {
    const count =
      amountPreset === 'custom'
        ? (() => {
            const parsed = Math.floor(Number(customAmountInput));
            return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
          })()
        : Number(amountPreset);
    const unitLabel =
      count === 1
        ? timeUnit.slice(0, -1).charAt(0).toUpperCase() + timeUnit.slice(1, -1)
        : timeUnit.charAt(0).toUpperCase() + timeUnit.slice(1);
    timeLabel = `Last ${count} ${unitLabel}`;
  }
  return `${visLabel} · ${typeLabel} · ${timeLabel}`;
}

export function formatPrintLearnerLine(opts: {
  learnerUserInfo: { name: string | null; username: string } | null;
  guestPrintName: string;
  guestPrintMeta: string;
}): string {
  const { learnerUserInfo, guestPrintName, guestPrintMeta } = opts;
  const trimmedMeta = guestPrintMeta.trim();
  if (learnerUserInfo) {
    const base = learnerUserInfo.name
      ? `${learnerUserInfo.name} (@${learnerUserInfo.username})`
      : `@${learnerUserInfo.username}`;
    return trimmedMeta ? `${base} · ${trimmedMeta}` : base;
  }
  const trimmedName = guestPrintName.trim();
  if (trimmedName) {
    return trimmedMeta ? `${trimmedName} · ${trimmedMeta}` : trimmedName;
  }
  return trimmedMeta ? `Local Guest · ${trimmedMeta}` : 'Local Guest';
}

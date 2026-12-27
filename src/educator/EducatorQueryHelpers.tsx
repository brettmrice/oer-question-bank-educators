import { memo, useSyncExternalStore } from 'react';
import type { SemanticBankCounts } from '@/components/FilterSidebar';
import { QuestionCard, type QuestionCardProps } from '@/components/QuestionCard';
import type { ActiveQuestionStore } from '@/lib/activeQuestionStore';
import type { RemixedQuestionRecord } from '@/lib/db';
import type { HybridRankedItem } from '@/lib/hybridRanker';
import type { QuestionBenchmarkCatalogResponse } from '@/lib/learnerApi';
import {
  getEmpiricalDifficultyTier,
  matchesDiscriminationFilter,
} from '@/lib/psychometrics';
import { doesAscpPathMatchShard } from '@/lib/topicHierarchyMatch';
import type { FilterState, ManifestData, QuestionRecord } from '@/types/question';

export const EMPTY_REMIXES: RemixedQuestionRecord[] = [];
export const MAX_CACHED_BENCHMARKS = 2000;

export const BankQuestionPositionLabel = memo(function BankQuestionPositionLabel({
  store,
  displayedItems,
  activeQuestionRanges,
  displayedQuestionTotal,
}: {
  store: ActiveQuestionStore;
  displayedItems: Array<{ question: QuestionRecord }>;
  activeQuestionRanges: Record<string, { start: number; end: number }>;
  displayedQuestionTotal: number;
}) {
  const focusedQuestionId = useSyncExternalStore(store.subscribe, store.get);
  const focusedItemId =
    (focusedQuestionId &&
    displayedItems.some((item) => item.question.id === focusedQuestionId)
      ? focusedQuestionId
      : displayedItems[0]?.question.id) ?? null;
  const focusedQuestionRange = focusedItemId ? activeQuestionRanges[focusedItemId] : undefined;
  const questionPositionLabel =
    displayedQuestionTotal === 0
      ? '—'
      : focusedQuestionRange
        ? focusedQuestionRange.end > focusedQuestionRange.start
          ? `${focusedQuestionRange.start.toLocaleString()}–${focusedQuestionRange.end.toLocaleString()}`
          : focusedQuestionRange.start.toLocaleString()
        : '1';
  const questionTotalLabel =
    displayedQuestionTotal === 0 ? '—' : displayedQuestionTotal.toLocaleString();

  return (
    <span className="shrink-0 text-center text-xs text-[var(--text-secondary)]">
      Question <strong className="text-[var(--text-primary)]">{questionPositionLabel}</strong> of{' '}
      <strong className="text-[var(--text-primary)]">{questionTotalLabel}</strong>
    </span>
  );
});

export const SubscribedBankQuestionCard = memo(function SubscribedBankQuestionCard({
  focusStore,
  ...cardProps
}: Omit<QuestionCardProps, 'isFocused'> & {
  focusStore: ActiveQuestionStore;
}) {
  const questionId = cardProps.question.id;
  const isFocused = useSyncExternalStore(focusStore.subscribe, () => {
    const focusedId = focusStore.get();
    return focusedId ? focusedId === questionId : undefined;
  });

  return <QuestionCard {...cardProps} isFocused={isFocused} />;
});

export function computeBenchmarkCounts(
  benchmarkCatalog: QuestionBenchmarkCatalogResponse | null,
) {
  if (!benchmarkCatalog) return null;
  const entries = Object.values(benchmarkCatalog.questions);
  if (entries.length === 0) return null;
  let easy = 0;
  let moderate = 0;
  let hard = 0;
  let review = 0;
  let fair = 0;
  let good = 0;
  for (const entry of entries) {
    const tier = getEmpiricalDifficultyTier(entry.correctPct);
    if (tier === 'easy') easy += 1;
    else if (tier === 'moderate') moderate += 1;
    else hard += 1;
    if (typeof entry.discrimination === 'number') {
      if (entry.discrimination < 0.15) review += 1;
      else if (entry.discrimination < 0.25) fair += 1;
      else good += 1;
    }
  }
  return { total: entries.length, easy, moderate, hard, review, fair, good };
}

export function buildBenchmarkConstraintForFilters(
  modeFilters: FilterState,
  benchmarkCatalog: QuestionBenchmarkCatalogResponse | null,
) {
  const empDiff = modeFilters.empiricalDifficulty ?? [];
  const discFlags = modeFilters.discriminationFlags ?? [];
  const needsFilter = empDiff.length > 0 || discFlags.length > 0;
  const needsSort =
    modeFilters.sortBy === 'empirical_hardest' ||
    modeFilters.sortBy === 'empirical_easiest' ||
    modeFilters.sortBy === 'discrimination_asc';
  if (!needsFilter && !needsSort) return undefined;
  if (!benchmarkCatalog) {
    return needsFilter ? { includeIds: [] } : undefined;
  }
  const pairs = Object.entries(benchmarkCatalog.questions);
  const includeIds = needsFilter
    ? pairs
        .filter(([, entry]) => {
          if (
            empDiff.length > 0 &&
            !empDiff.includes(getEmpiricalDifficultyTier(entry.correctPct))
          ) {
            return false;
          }
          if (discFlags.length > 0) {
            if (typeof entry.discrimination !== 'number') return false;
            if (!discFlags.some((tag) => matchesDiscriminationFilter(entry.discrimination!, tag))) {
              return false;
            }
          }
          return true;
        })
        .map(([id]) => id)
    : undefined;

  let sortOrderIds: string[] | undefined;
  if (needsSort) {
    sortOrderIds = [...pairs]
      .filter(([, entry]) =>
        modeFilters.sortBy === 'discrimination_asc'
          ? typeof entry.discrimination === 'number'
          : true,
      )
      .sort(([, a], [, b]) => {
        if (modeFilters.sortBy === 'empirical_hardest') return a.correctPct - b.correctPct;
        if (modeFilters.sortBy === 'empirical_easiest') return b.correctPct - a.correctPct;
        return (a.discrimination ?? 99) - (b.discrimination ?? 99);
      })
      .map(([id]) => id);
  }

  return { includeIds, sortOrderIds };
}

export function computeSemanticBankCounts(
  hasSearchSemantic: boolean,
  unfilteredSemanticResults: HybridRankedItem[],
  unfilteredSemanticRanges: Record<string, { start: number; end: number }>,
): SemanticBankCounts | null {
  if (!hasSearchSemantic) return null;
  const byDiscipline = new Map<string, number>();
  const byTopicCode = new Map<string, number>();
  const byAscpPath = new Map<string, number>();
  for (const item of unfilteredSemanticResults) {
    const q = item.question;
    const range = unfilteredSemanticRanges[q.id];
    const count = range ? range.end - range.start + 1 : 1;
    if (q.disciplineCode) {
      byDiscipline.set(q.disciplineCode, (byDiscipline.get(q.disciplineCode) ?? 0) + count);
    }
    if (q.topicCode) {
      byTopicCode.set(q.topicCode, (byTopicCode.get(q.topicCode) ?? 0) + count);
    }
    if (q.ascpPath) {
      const segs = q.ascpPath
        .split(' > ')
        .map((s) => s.trim())
        .filter(Boolean);
      for (let i = 1; i <= segs.length; i++) {
        const prefix = segs.slice(0, i).join(' > ');
        byAscpPath.set(prefix, (byAscpPath.get(prefix) ?? 0) + count);
      }
    }
  }
  return { byDiscipline, byTopicCode, byAscpPath };
}

export function computeScopedSemanticShards(
  manifest: ManifestData | null,
  activeSemanticShards: string[],
  searchModeFilters: FilterState,
): { scopedSemanticShards: string[]; unloadedSelectedShards: string[] } {
  const hasBankSelection =
    searchModeFilters.disciplines.length > 0 ||
    searchModeFilters.topicCodes.length > 0 ||
    searchModeFilters.ascpPaths.length > 0;
  if (!manifest || !hasBankSelection) {
    return {
      scopedSemanticShards: activeSemanticShards,
      unloadedSelectedShards: [],
    };
  }
  const allowedDiscs = new Set(searchModeFilters.disciplines);
  const allowedTopics = new Set(searchModeFilters.topicCodes);
  const selectedBankShardIds = manifest.shards
    .filter(
      (s) =>
        allowedDiscs.has(s.disciplineCode) ||
        allowedTopics.has(s.topicCode) ||
        searchModeFilters.ascpPaths.some((p) => doesAscpPathMatchShard(manifest, s, p)),
    )
    .map((s) => s.shardId);
  const selectedSet = new Set(selectedBankShardIds);
  const activeSet = new Set(activeSemanticShards);
  return {
    scopedSemanticShards: activeSemanticShards.filter((id) => selectedSet.has(id)),
    unloadedSelectedShards: selectedBankShardIds.filter((id) => !activeSet.has(id)),
  };
}

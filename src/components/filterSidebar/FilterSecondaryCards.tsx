import React from 'react';
import { Lock, Search, Sparkles } from 'lucide-react';
import {
  CollapsibleFilterCard,
  renderFilterResetAction,
} from '@/components/filterSidebar/FilterSidebarShared';
import {
  toggleArrayItem,
  type BenchmarkFilterCounts,
  type MarkCounts,
  type SemanticSearchHistoryEntry,
  type SidebarMode,
  type SidebarSectionId,
} from '@/components/filterSidebar/types';
import { Select } from '@/components/ui/Select';
import { Badge, Checkbox as TreeCheckbox } from '@/components/ui/primitives';
import { EMPTY_BLOOM_SELECTION } from '@/lib/queryBuilder';
import { BLOOM_META, cn } from '@/lib/utils';
import { DEFAULT_FILTERS, type FilterState, type MarkFilterTag } from '@/types/question';

export interface FilterSecondaryCardsProps {
  mode: SidebarMode;
  filters: FilterState;
  collapsedSections: Record<SidebarSectionId, boolean>;
  facetFiltersDisabled: boolean;
  onToggleSection: (id: SidebarSectionId) => void;
  onUpdateFilters: (patch: Partial<FilterState>) => void;
  availableBloomLevels?: string[] | null;
  bloomCounts?: Record<string, number> | null;
  difficultyCount: number;
  loadedCount: number;
  availableQuestionTypes: string[];
  markCounts?: MarkCounts;
  benchmarkCounts?: BenchmarkFilterCounts | null;
  semanticSearchHistory: SemanticSearchHistoryEntry[];
  activeSemanticHistoryId: string | null;
  semanticPrompt: string;
  onRestoreSemanticHistory?: (entryId: string) => void;
  onOpenSemanticLogModal?: () => void;
}

export function FilterSecondaryCards({
  mode,
  filters,
  collapsedSections,
  facetFiltersDisabled,
  onToggleSection,
  onUpdateFilters,
  availableBloomLevels,
  bloomCounts,
  difficultyCount,
  loadedCount,
  availableQuestionTypes,
  markCounts,
  benchmarkCounts,
  semanticSearchHistory,
  activeSemanticHistoryId,
  semanticPrompt,
  onRestoreSemanticHistory,
  onOpenSemanticLogModal,
}: FilterSecondaryCardsProps): React.ReactElement {
  const hasBloomReset =
    availableBloomLevels != null
      ? filters.bloomLevels.length > 0 &&
        (filters.bloomLevels.length !== availableBloomLevels.length ||
          availableBloomLevels.some((code) => !filters.bloomLevels.includes(code)))
      : filters.bloomLevels.length > 0;

  const hasDifficultyReset =
    filters.difficultyMin !== DEFAULT_FILTERS.difficultyMin ||
    filters.difficultyMax !== DEFAULT_FILTERS.difficultyMax;

  const hasMarksReset = filters.marks.length > 0;
  const activeEmpDiff = filters.empiricalDifficulty ?? [];
  const activeDiscFlags = filters.discriminationFlags ?? [];
  const hasBenchmarkReset = activeEmpDiff.length > 0 || activeDiscFlags.length > 0;

  return (
    <>
      <CollapsibleFilterCard
        title="Bloom's Taxonomy Level"
        collapsed={collapsedSections.bloom}
        onToggle={() => onToggleSection('bloom')}
        disabled={facetFiltersDisabled}
        headerAction={renderFilterResetAction(
          hasBloomReset,
          () =>
            onUpdateFilters({
              bloomLevels:
                availableBloomLevels != null
                  ? [...availableBloomLevels]
                  : DEFAULT_FILTERS.bloomLevels,
              page: 1,
            }),
          facetFiltersDisabled,
        )}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {(() => {
            const useShortBloomLabels =
              bloomCounts != null &&
              Object.values(bloomCounts).some((count) => count > 0);
            return (['RE', 'UN', 'AP', 'AN'] as const).map((code) => {
              const meta = BLOOM_META[code];
              const isAvailable =
                availableBloomLevels == null || availableBloomLevels.includes(code);
              const active = filters.bloomLevels.includes(code) && isAvailable;
              const count = bloomCounts?.[code] ?? 0;
              return (
                <label
                  key={code}
                  title={meta.label}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition',
                    isAvailable
                      ? 'hover:bg-[var(--cream-surface-soft)] cursor-pointer'
                      : 'opacity-50 cursor-not-allowed',
                  )}
                >
                  <TreeCheckbox
                    checked={active}
                    disabled={!isAvailable}
                    onChange={() => {
                      if (!isAvailable) return;
                      const currentClean = filters.bloomLevels.filter(
                        (c) => c !== EMPTY_BLOOM_SELECTION,
                      );
                      const toggled = toggleArrayItem(currentClean, code);
                      const nextBloom =
                        toggled.length === 0 &&
                        availableBloomLevels != null &&
                        availableBloomLevels.length > 0
                          ? [EMPTY_BLOOM_SELECTION]
                          : toggled;
                      onUpdateFilters({
                        bloomLevels: nextBloom,
                        page: 1,
                      });
                    }}
                  />
                  <span
                    className={cn(
                      'min-w-0 flex-1',
                      useShortBloomLabels ? 'truncate' : 'text-center',
                    )}
                  >
                    {useShortBloomLabels ? code : meta.label}
                  </span>
                  {count > 0 && (
                    <Badge
                      variant="outline"
                      className={cn(
                        'rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                        active &&
                          'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                      )}
                    >
                      {count.toLocaleString()}
                    </Badge>
                  )}
                </label>
              );
            });
          })()}
        </div>
      </CollapsibleFilterCard>

      <CollapsibleFilterCard
        title="Difficulty"
        collapsed={collapsedSections.difficulty}
        onToggle={() => onToggleSection('difficulty')}
        disabled={facetFiltersDisabled}
        headerAction={renderFilterResetAction(
          hasDifficultyReset,
          () =>
            onUpdateFilters({
              difficultyMin: DEFAULT_FILTERS.difficultyMin,
              difficultyMax: DEFAULT_FILTERS.difficultyMax,
              page: 1,
            }),
          facetFiltersDisabled,
        )}
      >
        <div className="flex items-center gap-2">
          {(() => {
            const hasLoadedQuestions = loadedCount > 0;
            const difficultyOptions = Array.from({ length: 10 }, (_, i) => i + 1);
            return (
              <>
                <Select
                  variant="splitCap"
                  accented={hasLoadedQuestions}
                  aria-label="Minimum difficulty"
                  value={String(filters.difficultyMin)}
                  onChange={(val) => {
                    const nextMin = Number(val);
                    onUpdateFilters({
                      difficultyMin: nextMin,
                      difficultyMax: Math.max(nextMin, filters.difficultyMax),
                      page: 1,
                    });
                  }}
                  options={difficultyOptions.map((n) => ({
                    value: String(n),
                    label: `Min ${n}`,
                  }))}
                  className="flex-1 min-w-0"
                />
                <span className="text-xs text-[var(--text-secondary)]">to</span>
                <Select
                  variant="splitCap"
                  accented={hasLoadedQuestions}
                  aria-label="Maximum difficulty"
                  value={String(filters.difficultyMax)}
                  onChange={(val) => {
                    const nextMax = Number(val);
                    onUpdateFilters({
                      difficultyMax: nextMax,
                      difficultyMin: Math.min(filters.difficultyMin, nextMax),
                      page: 1,
                    });
                  }}
                  options={difficultyOptions.map((n) => ({
                    value: String(n),
                    label: `Max ${n}`,
                  }))}
                  className="flex-1 min-w-0"
                />
                {difficultyCount > 0 && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                      hasLoadedQuestions &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    {difficultyCount.toLocaleString()}
                  </Badge>
                )}
              </>
            );
          })()}
        </div>
      </CollapsibleFilterCard>

      {availableQuestionTypes.length > 1 && (
        <CollapsibleFilterCard
          title="Question Type"
          collapsed={collapsedSections.questionType}
          onToggle={() => onToggleSection('questionType')}
          disabled={facetFiltersDisabled}
        >
          <div className="flex flex-wrap gap-1.5">
            {availableQuestionTypes.map((qt) => {
              const active = filters.questionTypes.includes(qt);
              return (
                <button
                  key={qt}
                  type="button"
                  onClick={() =>
                    onUpdateFilters({
                      questionTypes: toggleArrayItem(filters.questionTypes, qt),
                      page: 1,
                    })
                  }
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer',
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                      : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                  )}
                >
                  {qt}
                </button>
              );
            })}
          </div>
        </CollapsibleFilterCard>
      )}

      <CollapsibleFilterCard
        title="Marks"
        collapsed={collapsedSections.marks}
        onToggle={() => onToggleSection('marks')}
        disabled={facetFiltersDisabled}
        headerAction={renderFilterResetAction(
          hasMarksReset,
          () =>
            onUpdateFilters({
              marks: DEFAULT_FILTERS.marks,
              page: 1,
            }),
          facetFiltersDisabled,
        )}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'good', label: 'Good', count: markCounts?.good },
              { id: 'bad', label: 'Bad', count: markCounts?.bad },
              { id: 'notes', label: 'Notes', count: markCounts?.notes },
              { id: 'unmarked', label: 'Unmarked' },
            ] as Array<{ id: MarkFilterTag; label: string; count?: number }>
          ).map((chip) => {
            const active = filters.marks.includes(chip.id);
            return (
              <label
                key={chip.id}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)] cursor-pointer"
              >
                <TreeCheckbox
                  checked={active}
                  onChange={() => {
                    const nextMarks = filters.marks.includes(chip.id)
                      ? filters.marks.filter((m) => m !== chip.id)
                      : [...filters.marks, chip.id];
                    onUpdateFilters({ marks: nextMarks, page: 1 });
                  }}
                />
                <span className="min-w-0 flex-1 truncate">
                  {chip.label}
                </span>
                {chip.count !== undefined && chip.count > 0 && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0 transition-colors',
                      active &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    {chip.count.toLocaleString()}
                  </Badge>
                )}
              </label>
            );
          })}
        </div>
      </CollapsibleFilterCard>

      {benchmarkCounts && benchmarkCounts.total > 0 && (
        <CollapsibleFilterCard
          title="Global Performance"
          collapsed={collapsedSections.benchmark}
          onToggle={() => onToggleSection('benchmark')}
          disabled={facetFiltersDisabled}
          headerAction={renderFilterResetAction(
            hasBenchmarkReset,
            () =>
              onUpdateFilters({
                empiricalDifficulty: [],
                discriminationFlags: [],
                page: 1,
              }),
            facetFiltersDisabled,
          )}
        >
          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Empirical Difficulty
              </div>
              <div className="grid grid-cols-1 gap-1">
                {(
                  [
                    { id: 'hard', label: 'Hard (<50%)', count: benchmarkCounts.hard },
                    { id: 'moderate', label: 'Moderate (50–79%)', count: benchmarkCounts.moderate },
                    { id: 'easy', label: 'Easy (≥80%)', count: benchmarkCounts.easy },
                  ] as const
                ).map((item) => {
                  const active = activeEmpDiff.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)] cursor-pointer"
                    >
                      <TreeCheckbox
                        checked={active}
                        onChange={() => {
                          const next = active
                            ? activeEmpDiff.filter((v) => v !== item.id)
                            : [...activeEmpDiff, item.id];
                          onUpdateFilters({ empiricalDifficulty: next, page: 1 });
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <Badge variant="outline" className="rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0">
                        {item.count}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            </div>

            {benchmarkCounts.review + benchmarkCounts.fair + benchmarkCounts.good > 0 && (
              <div className="space-y-1 border-t border-[var(--border-color)] pt-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Discrimination (r_pb)
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {(
                    [
                      { id: 'review', label: 'Review-Flagged (<0.15)', count: benchmarkCounts.review },
                      { id: 'fair', label: 'Fair (0.15–0.24)', count: benchmarkCounts.fair },
                      { id: 'good', label: 'Good (≥0.25)', count: benchmarkCounts.good },
                    ] as const
                  ).map((item) => {
                    const active = activeDiscFlags.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)] cursor-pointer"
                      >
                        <TreeCheckbox
                          checked={active}
                          onChange={() => {
                            const next = active
                              ? activeDiscFlags.filter((v) => v !== item.id)
                              : [...activeDiscFlags, item.id];
                            onUpdateFilters({ discriminationFlags: next, page: 1 });
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        <Badge variant="outline" className="rounded-full text-[10px] px-1.5 py-0 tabular-nums shrink-0">
                          {item.count}
                        </Badge>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </CollapsibleFilterCard>
      )}

      {mode === 'search' && semanticSearchHistory.length > 0 && (
        <CollapsibleFilterCard
          title="Search Log"
          collapsed={collapsedSections.searchLog}
          onToggle={() => onToggleSection('searchLog')}
        >
          <div className="space-y-1">
            {semanticSearchHistory.slice(0, 10).map((entry) => {
              const isKeywordEntry = entry.kind === 'keyword';
              const isActiveEntry =
                activeSemanticHistoryId === entry.id &&
                (isKeywordEntry
                  ? filters.keyword.trim().length > 0
                  : semanticPrompt.trim().length > 0);
              return (
                <button
                  key={entry.id}
                  type="button"
                  title={entry.note ? `${entry.prompt} — ${entry.note}` : entry.prompt}
                  onClick={() => onRestoreSemanticHistory?.(entry.id)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-left transition-colors cursor-pointer',
                    isActiveEntry
                      ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] text-[var(--cream-text)]'
                      : 'border-transparent text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                  )}
                >
                  <span className="min-w-0 flex-1 flex items-center gap-1">
                    {entry.locked && (
                      <Lock className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    {isKeywordEntry ? (
                      <Search className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" />
                    ) : (
                      <Sparkles className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      {entry.prompt}
                    </span>
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      'shrink-0 text-[10px] px-1.5 py-0 tabular-nums',
                      isActiveEntry &&
                        'border-[#e5d3ba] bg-[#EFE1CE] text-[#363945] dark:border-[var(--cream-border)] dark:bg-[#363945] dark:text-[#EFE1CE]',
                    )}
                  >
                    {entry.resultCount.toLocaleString()}
                  </Badge>
                </button>
              );
            })}
            {semanticSearchHistory.length > 10 && onOpenSemanticLogModal && (
              <button
                type="button"
                onClick={onOpenSemanticLogModal}
                className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>View More</span>
                <Badge
                  variant="outline"
                  className="shrink-0 text-[10px] px-1.5 py-0 tabular-nums"
                >
                  {semanticSearchHistory.length.toLocaleString()}
                </Badge>
              </button>
            )}
          </div>
        </CollapsibleFilterCard>
      )}
    </>
  );
}

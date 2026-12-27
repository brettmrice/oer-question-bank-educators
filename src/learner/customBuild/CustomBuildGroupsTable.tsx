import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { ManagedCustomBuildGroup } from '@/learner/assessmentsSessionState';
import {
  CertPillRows,
  toggleCertInList,
  toggleRowInList,
  type CertPillRow,
} from '@/learner/customBuild/certBreakdown';
import { cn } from '@/lib/utils';

export interface EffectiveGroupEntry {
  group: ManagedCustomBuildGroup;
  rows: CertPillRow[];
  visibleCodes: string[];
  effExcluded: Set<string>;
}

export function CustomBuildGroupsTable({
  groups,
  effectiveGroupEntries,
  shuffleAll,
  totalGroupWeight,
  uniquePoolTotal,
  overlapCount,
  isAlreadyEvenWeights,
  preEditGroupTitlesRef,
  skipGroupBlurIdRef,
  onSetShuffleAll,
  onToggleGroupRefine,
  onUpdateGroup,
  onRemoveGroup,
  onGroupWeightChange,
  onResetEvenWeights,
}: {
  groups: ManagedCustomBuildGroup[];
  effectiveGroupEntries: EffectiveGroupEntry[];
  shuffleAll: boolean;
  totalGroupWeight: number;
  uniquePoolTotal: number;
  overlapCount: number;
  isAlreadyEvenWeights: boolean;
  preEditGroupTitlesRef: React.MutableRefObject<Record<string, string>>;
  skipGroupBlurIdRef: React.MutableRefObject<string | null>;
  onSetShuffleAll: (next: boolean) => void;
  onToggleGroupRefine: (group: ManagedCustomBuildGroup) => void;
  onUpdateGroup: (id: string, patch: Partial<ManagedCustomBuildGroup>) => void;
  onRemoveGroup: (id: string) => void;
  onGroupWeightChange: (id: string, nextWeight: number) => void;
  onResetEvenWeights: () => void;
}): React.ReactElement {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <Layers className="h-4 w-4 text-[var(--text-secondary)]" />
          <span>Question Groups ({groups.length})</span>
        </div>

        {groups.length >= 2 && (
          <div className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onSetShuffleAll(true)}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                shuffleAll
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              <Shuffle className="h-3 w-3" />
              Shuffle All
            </button>
            <button
              type="button"
              onClick={() => onSetShuffleAll(false)}
              className={cn(
                'rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer',
                !shuffleAll
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              Keep Group Order
            </button>
          </div>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-color)] bg-[var(--bg-primary)]/50 px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
          No question groups added yet. Search a topic above and click{' '}
          <strong className="text-[var(--text-primary)]">Add as Group</strong> to start building
          your assessment.
        </div>
      ) : (
        <div className="space-y-2">
          <table className="w-full table-fixed border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th scope="col" className="w-16 pb-1.5 pr-2 text-left font-semibold">
                  Refine
                </th>
                <th scope="col" className="pb-1.5 px-2 text-left font-semibold">
                  Group
                </th>
                <th scope="col" className="w-20 pb-1.5 px-2 text-right font-semibold">
                  Weight
                </th>
                <th scope="col" className="w-24 pb-1.5 px-2 text-right font-semibold">
                  Bank Size
                </th>
                <th scope="col" className="w-9 pb-1.5 pl-1">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]/60">
              {groups.map((group, idx) => {
                const entry = effectiveGroupEntries[idx];
                const eff = entry.group;
                const poolCount = eff.matchedIds.length;
                const maxWeight = Math.max(1, 100 - (groups.length - 1));
                const isSingleGroup = groups.length <= 1;
                const displayName = group.title.trim() || group.query;

                return (
                  <React.Fragment key={group.id}>
                    <tr
                      onClick={() => onToggleGroupRefine(group)}
                      className="group cursor-pointer transition-colors hover:bg-[var(--bg-primary)]/45"
                    >
                      <td className="py-1.5 pr-2 text-left">
                        <button
                          type="button"
                          aria-expanded={group.isRefining}
                          aria-label={`Refine ${displayName}`}
                          title="Refine group"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleGroupRefine(group);
                          }}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            group.isRefining
                              ? 'border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]'
                              : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] group-hover:border-[var(--cream-border)]/70 group-hover:bg-[var(--cream-surface-soft)] group-hover:text-[var(--text-primary)]',
                          )}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          {group.isRefining ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      </td>
                      <td
                        title={group.isRefining ? undefined : displayName}
                        className={cn(
                          'py-1.5 px-2 font-medium text-[var(--text-primary)]',
                          !group.isRefining && 'truncate',
                        )}
                      >
                        {group.isRefining ? (
                          <input
                            type="text"
                            value={group.title}
                            placeholder={group.query}
                            aria-label={`Group name for ${group.query}`}
                            onClick={(e) => e.stopPropagation()}
                            onFocus={() => {
                              preEditGroupTitlesRef.current[group.id] =
                                group.title.trim() || group.query;
                            }}
                            onChange={(e) =>
                              onUpdateGroup(group.id, { title: e.target.value })
                            }
                            onBlur={(e) => {
                              if (skipGroupBlurIdRef.current === group.id) {
                                skipGroupBlurIdRef.current = null;
                                return;
                              }
                              onUpdateGroup(group.id, {
                                title: e.target.value.trim() || group.query,
                              });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                e.stopPropagation();
                                skipGroupBlurIdRef.current = group.id;
                                onUpdateGroup(group.id, {
                                  title:
                                    preEditGroupTitlesRef.current[group.id] ||
                                    group.query,
                                });
                                e.currentTarget.blur();
                              }
                            }}
                            className="h-7 w-full rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 text-sm font-medium text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--cream-border)] focus:ring-2 focus:ring-[var(--cream-icon-surface)]"
                          />
                        ) : (
                          displayName
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                        {group.weightPct} %
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                        {poolCount.toLocaleString()}
                      </td>
                      <td className="py-1.5 pl-1 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveGroup(group.id);
                          }}
                          aria-label={`Remove group ${displayName}`}
                          title={`Remove ${displayName}`}
                          className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>

                    {group.isRefining && (
                      <tr className="bg-[var(--bg-primary)]/40">
                        <td colSpan={5} className="px-2 py-2.5">
                          <div className="space-y-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]/60 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)]/70 pb-3">
                              <div className="flex min-h-7 min-w-0 flex-1 items-center">
                                <div className="flex min-w-0 items-baseline gap-1.5">
                                  <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Query
                                  </span>
                                  <span
                                    title={group.query}
                                    className="truncate text-xs font-medium text-[var(--text-primary)]"
                                  >
                                    {group.query}
                                  </span>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                {!isSingleGroup && (
                                  <button
                                    type="button"
                                    disabled={isAlreadyEvenWeights}
                                    aria-label="Reset to even"
                                    title="Reset weights to even"
                                    onClick={onResetEvenWeights}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] disabled:cursor-default disabled:opacity-45 cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Weight
                                  </span>
                                  <div className="inline-flex items-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)]">
                                    <button
                                      type="button"
                                      disabled={isSingleGroup || group.weightPct <= 1}
                                      aria-label={`Decrease weight for ${displayName}`}
                                      onClick={() =>
                                        onGroupWeightChange(group.id, group.weightPct - 1)
                                      }
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-l-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <div className="inline-flex items-center border-x border-[var(--border-color)] px-1.5">
                                      <input
                                        type="number"
                                        min={1}
                                        max={maxWeight}
                                        step={1}
                                        disabled={isSingleGroup}
                                        aria-label={`Weight percentage for ${displayName}`}
                                        value={group.weightPct}
                                        onChange={(e) => {
                                          const parsed = parseInt(e.target.value, 10);
                                          if (Number.isNaN(parsed)) return;
                                          onGroupWeightChange(group.id, parsed);
                                        }}
                                        className="h-7 w-11 bg-transparent text-center font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)] outline-none disabled:cursor-not-allowed disabled:opacity-60 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                      />
                                      <span className="pr-1 font-mono text-[11px] text-[var(--text-secondary)]">
                                        %
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={isSingleGroup || group.weightPct >= maxWeight}
                                      aria-label={`Increase weight for ${displayName}`}
                                      onClick={() =>
                                        onGroupWeightChange(group.id, group.weightPct + 1)
                                      }
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-r-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {entry.rows.length === 0 ? (
                              <p className="text-xs text-[var(--text-secondary)]">
                                No matching topics available for this group.
                              </p>
                            ) : (
                              <CertPillRows
                                rows={entry.rows}
                                excludedSet={entry.effExcluded}
                                onToggleCert={(code) =>
                                  onUpdateGroup(group.id, {
                                    excludedCerts: toggleCertInList(
                                      code,
                                      entry.visibleCodes,
                                      entry.effExcluded,
                                      group.excludedCerts,
                                    ),
                                  })
                                }
                                onToggleRow={(section) =>
                                  onUpdateGroup(group.id, {
                                    excludedCerts: toggleRowInList(
                                      section,
                                      entry.rows,
                                      entry.visibleCodes,
                                      entry.effExcluded,
                                      group.excludedCerts,
                                    ),
                                  })
                                }
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)]">
                <td className="py-2 pr-2 text-left text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                  Total
                </td>
                <td className="py-2 px-2 text-left font-medium text-[var(--text-secondary)]">
                  {groups.length} {groups.length === 1 ? 'group' : 'groups'}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">
                  {totalGroupWeight} %
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">
                  {uniquePoolTotal.toLocaleString()}
                </td>
                <td className="py-2 pl-1" />
              </tr>
            </tfoot>
          </table>

          {groups.length >= 2 && overlapCount > 0 && (
            <p className="text-[11px] text-[var(--text-secondary)]">
              {overlapCount} overlapping question
              {overlapCount === 1 ? '' : 's'} across groups will be automatically deduplicated.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { ChevronsRight, Search, X } from 'lucide-react';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Card, Input, Skeleton } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import type { ManifestData, PreBuiltQuizSummary } from '@/types/question';
import { splitPrebuiltTitle, type QuizSidebarMode } from './types';

interface PrebuiltsListPanelProps {
  manifest: ManifestData | null;
  prebuiltCatalog: PreBuiltQuizSummary[];
  catalogLoading: boolean;
  effectiveManagedPrebuilt: PreBuiltQuizSummary | null;
  activeMode: QuizSidebarMode;
  isTransitioning: boolean;
  prebuiltsScrollRef: React.RefObject<HTMLDivElement | null>;
  onOpenPrebuiltManage: (item: PreBuiltQuizSummary) => void;
}

export function PrebuiltsListPanel({
  manifest,
  prebuiltCatalog,
  catalogLoading,
  effectiveManagedPrebuilt,
  activeMode,
  isTransitioning,
  prebuiltsScrollRef,
  onOpenPrebuiltManage,
}: PrebuiltsListPanelProps): React.ReactElement {
  const [prebuiltSearch, setPrebuiltSearch] = useState('');

  const filteredPrebuilts = useMemo(() => {
    const needle = prebuiltSearch.trim().toLowerCase();
    if (!needle) return prebuiltCatalog;
    return prebuiltCatalog.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        (item.section?.toLowerCase().includes(needle) ?? false) ||
        (item.subsetKey?.toLowerCase().includes(needle) ?? false) ||
        item.tags.some((t) => t.toLowerCase().includes(needle)),
    );
  }, [prebuiltCatalog, prebuiltSearch]);

  const groupedPrebuilts = useMemo(() => {
    const groups: Array<{ section: string; items: PreBuiltQuizSummary[] }> = [];
    const bySection = new Map<string, PreBuiltQuizSummary[]>();
    for (const item of filteredPrebuilts) {
      const section = item.section?.trim() || '';
      let list = bySection.get(section);
      if (!list) {
        list = [];
        bySection.set(section, list);
        groups.push({ section, items: list });
      }
      list.push(item);
    }
    return groups;
  }, [filteredPrebuilts]);

  return (
    <div
      inert={activeMode !== 'prebuilts'}
      className={cn(
        'flex h-full min-h-0 px-1.5',
        isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
        activeMode !== 'prebuilts' && 'pointer-events-none',
      )}
    >
      <Card
        role="tabpanel"
        aria-label="Pre-Builts"
        className="flex h-full min-h-0 w-full flex-col overflow-hidden"
      >
        <div
          data-tour-id="quiz-prebuilts-list"
          className="relative z-20 shrink-0 p-2.5 pb-1.5"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <Input
              value={prebuiltSearch}
              onChange={(e) => setPrebuiltSearch(e.target.value)}
              placeholder="Filter pre-built quizzes..."
              aria-label="Filter pre-built quizzes"
              className="h-8 pl-7 pr-7 text-xs"
            />
            {prebuiltSearch && (
              <button
                type="button"
                onClick={() => setPrebuiltSearch('')}
                aria-label="Clear pre-built filter"
                className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <OverflowBlurScrollArea
          scrollRef={prebuiltsScrollRef}
          fadeSurface="surface"
          className="min-h-0 flex-1"
          contentClassName="p-2.5 pt-1.5 space-y-2.5"
        >
          {!manifest || catalogLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : filteredPrebuilts.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--text-secondary)]">
              {prebuiltCatalog.length === 0
                ? 'No pre-built quizzes available.'
                : 'No pre-built quizzes match your filter.'}
            </div>
          ) : (
            groupedPrebuilts.map((group) => (
              <div key={group.section || '__unsectioned'} className="space-y-1.5">
                {group.section && (
                  <div className="px-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    {group.section}
                  </div>
                )}
                {group.items.map((item) => {
                  const isCurrentlyManaged = effectiveManagedPrebuilt?.id === item.id;
                  const parsedTitle = splitPrebuiltTitle(item.title);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.title}
                      onClick={() => onOpenPrebuiltManage(item)}
                      className={cn(
                        'group flex w-full items-center gap-2 rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                        isCurrentlyManaged
                          ? 'border-[var(--cream-border)] bg-[var(--cream-surface)] ring-1 ring-[var(--cream-border)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-primary)]/40 hover:bg-[var(--cream-surface-soft)]',
                      )}
                    >
                      {parsedTitle ? (
                        <div
                          title={item.title}
                          className="min-w-0 flex-1 flex items-center gap-2"
                        >
                          <span
                            className={cn(
                              'w-11 shrink-0 whitespace-nowrap text-center text-xs font-semibold',
                              isCurrentlyManaged
                                ? 'text-[var(--cream-text)]'
                                : 'text-[var(--text-primary)]',
                            )}
                          >
                            {parsedTitle.acronym}
                          </span>
                          <span
                            className={cn(
                              'shrink-0 text-xs font-normal',
                              isCurrentlyManaged
                                ? 'text-[var(--cream-text)]/50'
                                : 'text-[var(--text-secondary)]/60',
                            )}
                          >
                            |
                          </span>
                          <span
                            className={cn(
                              'min-w-0 flex-1 line-clamp-2 text-xs font-semibold',
                              isCurrentlyManaged
                                ? 'text-[var(--cream-text)]'
                                : 'text-[var(--text-primary)]',
                            )}
                          >
                            {parsedTitle.name}
                          </span>
                        </div>
                      ) : (
                        <div
                          title={item.title}
                          className={cn(
                            'min-w-0 flex-1 line-clamp-2 text-xs font-semibold',
                            isCurrentlyManaged
                              ? 'text-[var(--cream-text)]'
                              : 'text-[var(--text-primary)]',
                          )}
                        >
                          {item.title}
                        </div>
                      )}
                      <ChevronsRight
                        className={cn(
                          'h-4 w-4 shrink-0 transition-opacity duration-150',
                          isCurrentlyManaged
                            ? 'text-[var(--cream-text)] opacity-100'
                            : 'text-[var(--text-secondary)] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-hover:text-[var(--text-primary)] group-focus-visible:text-[var(--text-primary)]',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </OverflowBlurScrollArea>
      </Card>
    </div>
  );
}

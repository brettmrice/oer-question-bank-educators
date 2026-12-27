import React from 'react';
import { Loader2, Pencil, Plus, Search, Sparkles } from 'lucide-react';
import { Badge, Button, Input } from '@/components/ui/primitives';
import { SlidingPillIndicator, useSlidingIndicator } from '@/components/ui/SlidingIndicator';
import type { SearchPreview } from '@/learner/assessmentsSessionState';
import {
  CertPillRows,
  type CertPillRow,
  type CertSection,
} from '@/learner/customBuild/certBreakdown';
import { cn } from '@/lib/utils';
import type { ManifestData, QuestionRecord } from '@/types/question';

export function CustomBuildHeader({
  manifest,
  buildTitle,
  isEditingTitle,
  titleDraft,
  onTitleDraftChange,
  onStartTitleEdit,
  onCommitTitleEdit,
  onCancelTitleEdit,
  isConfigureStep,
  searchMode,
  onSelectSearchMode,
  query,
  onQueryChange,
  isSearching,
  searchElapsedSeconds,
  showSearchedStatus,
  previewElapsedSeconds,
  searchError,
  onSearchSubmit,
}: {
  manifest: ManifestData | null;
  buildTitle: string;
  isEditingTitle: boolean;
  titleDraft: string;
  onTitleDraftChange: (next: string) => void;
  onStartTitleEdit: () => void;
  onCommitTitleEdit: () => void;
  onCancelTitleEdit: () => void;
  isConfigureStep: boolean;
  searchMode: 'lexical' | 'semantic';
  onSelectSearchMode: (mode: 'lexical' | 'semantic') => void;
  query: string;
  onQueryChange: (next: string) => void;
  isSearching: boolean;
  searchElapsedSeconds: number;
  showSearchedStatus: boolean;
  previewElapsedSeconds: number | null | undefined;
  searchError: string | null;
  onSearchSubmit: (e?: React.FormEvent) => void;
}): React.ReactElement {
  const searchModeSlider = useSlidingIndicator(!isConfigureStep ? searchMode : null);
  const SearchModeIcon = searchMode === 'semantic' ? Sparkles : Search;

  return (
    <div className="shrink-0">
      <div className="space-y-2.5 text-center">
        <div
          onClick={isEditingTitle ? undefined : onStartTitleEdit}
          className={cn(
            'flex min-h-[2rem] w-full items-center justify-center gap-1.5 rounded-xl px-2 transition-colors',
            !isEditingTitle && 'group cursor-pointer hover:bg-[var(--bg-primary)]/45',
          )}
        >
          {isEditingTitle ? (
            <Input
              autoFocus
              value={titleDraft}
              aria-label="Assessment name"
              onChange={(e) => onTitleDraftChange(e.target.value)}
              onBlur={onCommitTitleEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelTitleEdit();
                }
              }}
              className="h-9 max-w-md text-center text-lg font-bold tracking-tight sm:text-xl"
            />
          ) : (
            <>
              <h2
                title={buildTitle}
                className="truncate text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl"
              >
                {buildTitle}
              </h2>
              <button
                type="button"
                aria-label="Rename assessment"
                title="Rename assessment"
                onClick={(e) => {
                  e.stopPropagation();
                  onStartTitleEdit();
                }}
                className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] group-hover:bg-[var(--cream-surface-soft)] group-hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Pencil className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
        <hr className="border-[var(--border-color)]" />
      </div>

      <div
        aria-hidden={isConfigureStep}
        inert={isConfigureStep}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
          isConfigureStep
            ? 'pointer-events-none grid-rows-[0fr] opacity-0'
            : 'grid-rows-[1fr] opacity-100',
        )}
      >
        <div className="overflow-hidden">
          <div
            className={cn(
              'space-y-2.5 pt-2.5 pb-0.5 transition-transform duration-300 ease-out motion-reduce:transition-none',
              isConfigureStep ? '-translate-y-2' : 'translate-y-0',
            )}
          >
            <div className="flex justify-center">
              <div
                ref={searchModeSlider.containerRef}
                role="tablist"
                aria-label="Search Mode"
                className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-1"
              >
                <SlidingPillIndicator
                  style={searchModeSlider.indicatorStyle}
                  animated={searchModeSlider.isAnimated}
                  className="rounded-lg bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]"
                />
                <button
                  ref={searchModeSlider.setItemRef('lexical')}
                  type="button"
                  role="tab"
                  aria-selected={searchMode === 'lexical'}
                  onClick={() => onSelectSearchMode('lexical')}
                  className={cn(
                    'relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
                    searchMode === 'lexical'
                      ? cn(
                          'text-[var(--cream-text)]',
                          !searchModeSlider.hasIndicator &&
                            'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                        )
                      : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Search className="h-3.5 w-3.5" />
                  Clinical Keyword(s)
                </button>
                <button
                  ref={searchModeSlider.setItemRef('semantic')}
                  type="button"
                  role="tab"
                  aria-selected={searchMode === 'semantic'}
                  onClick={() => onSelectSearchMode('semantic')}
                  className={cn(
                    'relative z-10 inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer sm:text-sm',
                    searchMode === 'semantic'
                      ? cn(
                          'text-[var(--cream-text)]',
                          !searchModeSlider.hasIndicator &&
                            'bg-[var(--cream-icon-surface)] shadow-xs ring-1 ring-[var(--cream-border)]',
                        )
                      : 'text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)]',
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Semantic
                </button>
              </div>
            </div>

            <form onSubmit={onSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
              <div className="semantic-search-input-wrap relative flex-1">
                <SearchModeIcon
                  className={cn(
                    'pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]',
                    searchMode === 'semantic' && 'semantic-input-icon',
                  )}
                />
                {searchMode === 'semantic' && (
                  <span
                    aria-hidden="true"
                    className="semantic-input-neon-trace pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                  />
                )}
                <Input
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                  placeholder="e.g., cold agglutinin hemolytic anemia, beta-lactamase, quality control..."
                  aria-label="Semantic topic search"
                  className="pl-9 text-sm"
                />
              </div>
              {isSearching ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 px-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Searching... {searchElapsedSeconds.toFixed(1)}s</span>
                </div>
              ) : showSearchedStatus &&
                previewElapsedSeconds !== null &&
                previewElapsedSeconds !== undefined ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="inline-flex h-9 shrink-0 items-center px-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums"
                >
                  Searched in {previewElapsedSeconds.toFixed(1)}s
                </div>
              ) : (
                <Button type="submit" disabled={!manifest} className="gap-1.5 shrink-0">
                  <SearchModeIcon className="h-4 w-4" />
                  Search
                </Button>
              )}
            </form>

            {searchError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {searchError}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CustomBuildPreviewAccordion({
  preview,
  isConfigureStep,
  isSearching,
  displayedPreviewTotal,
  activePreviewQuestions,
  previewCertRows,
  effectiveExcludedSet,
  displayPreviewCountMap,
  onClearPreview,
  onAddGroup,
  onToggleCert,
  onToggleRow,
}: {
  preview: SearchPreview;
  isConfigureStep: boolean;
  isSearching: boolean;
  displayedPreviewTotal: number;
  activePreviewQuestions: QuestionRecord[];
  previewCertRows: CertPillRow[];
  effectiveExcludedSet: ReadonlySet<string>;
  displayPreviewCountMap: ReadonlyMap<string, number>;
  onClearPreview: () => void;
  onAddGroup: () => void;
  onToggleCert: (code: string) => void;
  onToggleRow: (section: CertSection) => void;
}): React.ReactElement {
  return (
    <div
      data-testid="custom-build-preview-accordion"
      aria-hidden={isConfigureStep}
      inert={isConfigureStep}
      className={cn(
        'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
        isConfigureStep
          ? 'pointer-events-none grid-rows-[0fr] opacity-0'
          : 'grid-rows-[1fr] opacity-100',
      )}
    >
      <div className="overflow-hidden">
        <div
          className={cn(
            'pb-3 transition-transform duration-300 ease-out motion-reduce:transition-none',
            isConfigureStep ? '-translate-y-2' : 'translate-y-0',
          )}
        >
          <div className="rounded-xl border border-[var(--cream-border)] bg-[var(--cream-surface-soft)] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {displayedPreviewTotal} matching question
                    {displayedPreviewTotal === 1 ? '' : 's'}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {preview.matchSource === 'semantic'
                      ? 'AI Semantic + Clinical'
                      : 'Clinical Keyword(s)'}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Query: &ldquo;{preview.query}&rdquo; — stems &amp; answers stay hidden until you
                  begin.
                </p>
              </div>
              {!isSearching && (
                <div className="flex items-center gap-1.5">
                  <Button type="button" variant="ghost" size="sm" onClick={onClearPreview}>
                    Clear
                  </Button>
                  {activePreviewQuestions.length > 0 && (
                    <Button type="button" size="sm" onClick={onAddGroup} className="gap-1.5">
                      <Plus className="h-3.5 w-3.5" />
                      Add as Group
                    </Button>
                  )}
                </div>
              )}
            </div>

            <CertPillRows
              rows={previewCertRows}
              excludedSet={effectiveExcludedSet}
              isSearching={isSearching}
              displayCounts={displayPreviewCountMap}
              onToggleCert={onToggleCert}
              onToggleRow={onToggleRow}
            />

            {!isSearching && activePreviewQuestions.length === 0 && (
              <p className="text-xs text-[var(--text-secondary)]">
                No matching questions found. Try broader clinical terms.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

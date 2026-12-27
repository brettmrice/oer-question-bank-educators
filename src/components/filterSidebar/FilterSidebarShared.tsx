import React, { useLayoutEffect, useRef } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronsLeft,
  Database,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { AutocompleteSearchInput } from '@/components/AutocompleteSearchInput';
import {
  CERTIFICATION_TITLES,
  GUIDELINE_GROUPS,
  type SidebarMode,
  type TopicsFilterSummaryCardProps,
} from '@/components/filterSidebar/types';
import { Badge, Button, Card } from '@/components/ui/primitives';
import type { VocabularyIndex } from '@/lib/fuzzySearch';
import { cn } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

export interface CollapsibleFilterCardProps {
  title: React.ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  disabled?: boolean;
  headerAction?: React.ReactNode;
  footer?: React.ReactNode;
  tourId?: string;
  children: React.ReactNode;
}

/**
 * Sidebar card whose body collapses down to its h2 header row.
 */
export function CollapsibleFilterCard({
  title,
  collapsed,
  onToggle,
  disabled = false,
  headerAction,
  footer,
  tourId,
  children,
}: CollapsibleFilterCardProps): React.ReactElement {
  const isCollapsed = collapsed || disabled;

  const handleHeaderClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) return;
    onToggle();
  };

  return (
    <Card
      data-tour-id={tourId}
      className={cn('relative transition-opacity duration-300 ease-in-out', disabled && 'opacity-60')}
    >
      <div
        onClick={handleHeaderClick}
        className={cn(
          'group flex min-h-14 items-center justify-between gap-2 px-4 py-4 transition-colors',
          isCollapsed ? 'rounded-[11px]' : 'rounded-t-[11px]',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-[var(--cream-surface-soft)]',
        )}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={disabled ? undefined : onToggle}
          aria-expanded={!isCollapsed}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1.5 text-left',
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)] transition-transform duration-300 ease-in-out',
              isCollapsed && '-rotate-90',
              !disabled && 'group-hover:text-[var(--text-primary)]',
            )}
          />
          <h2
            className={cn(
              'truncate text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]',
              !disabled && 'group-hover:text-[var(--text-primary)]',
            )}
          >
            {title}
          </h2>
        </button>
        {headerAction}
      </div>
      <div
        inert={isCollapsed}
        className={cn(
          'grid transition-all duration-300 ease-in-out',
          isCollapsed
            ? 'grid-rows-[0fr] opacity-0 pointer-events-none invisible'
            : 'grid-rows-[1fr] opacity-100 visible',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="px-4 pb-4">{children}</div>
        </div>
      </div>
      {footer && <div className="px-4 pb-4">{footer}</div>}
    </Card>
  );
}

/**
 * Sticky summary card rendered above the scrollable filter cards.
 */
export function TopicsFilterSummaryCard({
  totalQuestions,
  loadedCount,
  selectedCount,
  onCollapse,
  className,
}: TopicsFilterSummaryCardProps): React.ReactElement {
  const selectedPct =
    loadedCount > 0 ? Math.round((selectedCount / loadedCount) * 100) : 0;

  return (
    <Card
      data-tour-id="database-summary-card"
      onClick={onCollapse}
      role={onCollapse ? 'button' : undefined}
      tabIndex={onCollapse ? 0 : undefined}
      onKeyDown={
        onCollapse
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onCollapse();
              }
            }
          : undefined
      }
      aria-label={onCollapse ? 'Collapse filters sidebar' : undefined}
      title={onCollapse ? 'Collapse filters' : undefined}
      className={cn(
        'relative shrink-0 p-4 flex items-center justify-center',
        onCollapse
          ? 'group gap-2.5 cursor-pointer transition-colors hover:bg-[var(--cream-surface-soft)]'
          : 'gap-4',
        className,
      )}
    >
      {onCollapse && (
        <span
          aria-hidden="true"
          className="absolute left-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
        >
          <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
        </span>
      )}
      <div
        className="shrink-0 flex items-center gap-2 text-[var(--text-secondary)]"
        title="Total questions in bank"
      >
        <Database className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        <span className="text-xs font-medium tabular-nums">
          {totalQuestions.toLocaleString()}
        </span>
      </div>
      <div className="w-px self-stretch shrink-0 bg-[var(--border-color)]" aria-hidden="true" />
      <div className="shrink-0">
        <div
          className="grid grid-cols-[auto_auto_auto_auto] items-baseline gap-x-1.5 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums"
          title="Loaded questions and selected questions"
        >
          <span>Loaded</span>
          <span className="text-right">
            {loadedCount.toLocaleString()}
          </span>

          <span className="col-start-1">Selected</span>
          <span className="text-right font-semibold text-[var(--text-primary)]">
            {selectedCount.toLocaleString()}
          </span>
          <span aria-hidden="true">|</span>
          <span className="whitespace-nowrap font-semibold text-[var(--text-primary)]">
            {selectedPct}%
          </span>
        </div>
      </div>
    </Card>
  );
}

export function renderCertTitleDot(): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#d7be9b] dark:bg-[#EFE1CE]"
    />
  );
}

export function renderFilterResetAction(
  visible: boolean,
  onReset: () => void,
  disabled: boolean,
): React.ReactNode {
  return visible && !disabled ? (
    <Button
      variant="ghost"
      size="sm"
      onClick={onReset}
      className="h-6 px-2 text-xs shrink-0"
    >
      <RotateCcw className="h-3 w-3" />
      Reset
    </Button>
  ) : undefined;
}

export interface FilterCertificationCardProps {
  mode: SidebarMode;
  manifest: ManifestData;
  selectedGuidelines: string[];
  activeCertification: string | null;
  collapsed: boolean;
  onToggle: () => void;
  onSelectCertification: (code: string) => void;
  onClearCertification: () => void;
}

export function FilterCertificationCard({
  mode,
  manifest,
  selectedGuidelines,
  activeCertification,
  collapsed,
  onToggle,
  onSelectCertification,
  onClearCertification,
}: FilterCertificationCardProps): React.ReactElement {
  const certButtonsContainerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    let cancelled = false;
    const measure = () => {
      const container = certButtonsContainerRef.current;
      if (!container) return;
      const buttons = container.querySelectorAll<HTMLButtonElement>('button[data-cert-button="true"]');
      if (buttons.length === 0) return;

      container.style.setProperty('--cert-btn-width', '0px');
      const maxWidth = Math.ceil(
        Math.max(0, ...Array.from(buttons, (btn) => btn.getBoundingClientRect().width)),
      );
      if (maxWidth > 0) {
        container.style.setProperty('--cert-btn-width', `${maxWidth}px`);
      } else {
        container.style.removeProperty('--cert-btn-width');
      }
    };

    measure();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [manifest.guidelines, collapsed]);

  return (
    <CollapsibleFilterCard
      tourId="filter-certification"
      title={
        <span className="inline-flex items-center gap-1.5">
          {mode === 'search' ? (
            <Search
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
          ) : (
            <BookOpen
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
          )}
          {activeCertification ? (
            <>
              <span>Certification</span>{' '}
              {renderCertTitleDot()}{' '}
              <span className="text-[var(--text-primary)]">{activeCertification}</span>
            </>
          ) : (
            'Certification'
          )}
        </span>
      }
      collapsed={collapsed}
      onToggle={onToggle}
      disabled={false}
      headerAction={renderFilterResetAction(
        selectedGuidelines.length > 0,
        onClearCertification,
        false,
      )}
    >
      <div ref={certButtonsContainerRef} className="space-y-2.5">
        {GUIDELINE_GROUPS.map((group) => {
          const availableSet = manifest.guidelines ? new Set(manifest.guidelines) : null;
          const visibleCodes = availableSet
            ? group.codes.filter((c) => availableSet.has(c))
            : group.codes;
          if (visibleCodes.length === 0) return null;
          return (
            <div key={group.label}>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                {group.label}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {visibleCodes.map((code) => {
                  const active = selectedGuidelines.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      data-cert-button="true"
                      aria-pressed={active}
                      title={CERTIFICATION_TITLES[code] ?? code}
                      onClick={() => onSelectCertification(code)}
                      className={cn(
                        'inline-flex items-center justify-center whitespace-nowrap rounded-md border px-2.5 py-1.5 text-[13px] leading-4 font-medium cursor-pointer transition-colors min-w-[var(--cert-btn-width,4rem)]',
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500'
                          : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--cream-surface-soft)]',
                      )}
                    >
                      {code}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </CollapsibleFilterCard>
  );
}

export interface FilterSearchCardsProps {
  activeCertification: string | null;
  keywordFilter: string;
  keywordDraft: string;
  onKeywordDraftChange: (nextValue: string) => void;
  onApplyKeyword: (keyword: string) => void;
  onClearKeyword: () => void;
  keywordCollapsed: boolean;
  onToggleKeywordCollapsed: () => void;
  semanticCollapsed: boolean;
  onToggleSemanticCollapsed: () => void;
  activeSemanticShards: string[];
  unloadedSemanticShards: string[];
  semanticPrompt: string;
  semanticDraft: string;
  onSemanticDraftChange: (nextValue: string) => void;
  semanticLoading: boolean;
  searchVocabulary: VocabularyIndex | null;
  onOpenSemanticModal: () => void;
  onIncludeUnloadedSemanticShards?: () => void;
  onSubmitSemanticPrompt: (prompt: string) => void;
  onClearSemanticPrompt: () => void;
}

export function FilterSearchCards({
  activeCertification,
  keywordFilter,
  keywordDraft,
  onKeywordDraftChange,
  onApplyKeyword,
  onClearKeyword,
  keywordCollapsed,
  onToggleKeywordCollapsed,
  semanticCollapsed,
  onToggleSemanticCollapsed,
  activeSemanticShards,
  unloadedSemanticShards,
  semanticPrompt,
  semanticDraft,
  onSemanticDraftChange,
  semanticLoading,
  searchVocabulary,
  onOpenSemanticModal,
  onIncludeUnloadedSemanticShards,
  onSubmitSemanticPrompt,
  onClearSemanticPrompt,
}: FilterSearchCardsProps): React.ReactElement {
  return (
    <>
      <CollapsibleFilterCard
        title={
          <span className="inline-flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
            {activeCertification ? (
              <>
                <span className="text-[var(--text-primary)]">{activeCertification}</span>{' '}
                {renderCertTitleDot()}{' '}
                <span>Keyword Search</span>
              </>
            ) : (
              'Keyword Search'
            )}
          </span>
        }
        collapsed={keywordCollapsed}
        onToggle={onToggleKeywordCollapsed}
      >
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (keywordDraft.trim()) {
              onApplyKeyword(keywordDraft);
            }
          }}
        >
          <AutocompleteSearchInput
            id="keyword-search"
            ariaLabel="Keyword Search"
            value={keywordDraft}
            onChange={(nextValue) => {
              onKeywordDraftChange(nextValue);
              if (nextValue.trim().length === 0 && keywordFilter.trim().length > 0) {
                onApplyKeyword('');
              }
            }}
            vocabulary={searchVocabulary}
            placeholder="Search stem, objective, option, ID..."
            leftIcon={
              <Search className="pointer-events-none absolute left-2.5 top-2.5 z-10 h-4 w-4 text-slate-400" />
            }
            className="pl-8 bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)]"
          />
          <div className="flex items-center gap-1.5">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!keywordDraft.trim()}
              className="flex-1 h-7 text-xs"
            >
              Search/Enter
            </Button>
            {(keywordFilter || keywordDraft) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClearKeyword}
                className="h-7 px-2 text-xs"
              >
                Clear
              </Button>
            )}
          </div>
        </form>
      </CollapsibleFilterCard>

      <CollapsibleFilterCard
        title={
          <span className="inline-flex items-center gap-1.5">
            <Sparkles
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                activeSemanticShards.length > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-indigo-600 dark:text-indigo-400',
              )}
            />
            {activeCertification ? (
              <>
                <span className="text-[var(--text-primary)]">{activeCertification}</span>{' '}
                {renderCertTitleDot()}{' '}
                <span>Semantic Search</span>
              </>
            ) : (
              'Semantic Search'
            )}
          </span>
        }
        collapsed={semanticCollapsed}
        onToggle={onToggleSemanticCollapsed}
        headerAction={
          activeSemanticShards.length > 0 ? (
            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 text-[10px] shrink-0">
              {activeSemanticShards.length} Pack{activeSemanticShards.length === 1 ? '' : 's'}
            </Badge>
          ) : (
            <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
          )
        }
      >
        <div
          className={cn(
            'rounded-lg border p-3',
            activeSemanticShards.length > 0
              ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/70 dark:bg-emerald-950/30'
              : 'border-indigo-200/80 bg-indigo-50/70 dark:border-indigo-800/70 dark:bg-indigo-950/30',
          )}
        >
          {activeSemanticShards.length === 0 ? (
            <>
              <p className="text-[11px] leading-relaxed text-indigo-900/80 dark:text-indigo-200/80">
                Requires explicit consent to download the AI embedding model (~33 MB) and
                chosen topic pack(s).
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenSemanticModal}
                className="mt-2 w-full border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/50"
              >
                Select Topic Packs &amp; Unlock
              </Button>
            </>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (semanticDraft.trim()) {
                  onSubmitSemanticPrompt(semanticDraft.trim());
                }
              }}
            >
              {unloadedSemanticShards.length > 0 && (
                <div className="rounded border border-amber-200 bg-amber-50/80 px-2 py-1.5 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>
                    {unloadedSemanticShards.length} selected topic{unloadedSemanticShards.length === 1 ? '' : 's'} not downloaded yet.
                  </span>
                  {onIncludeUnloadedSemanticShards && (
                    <button
                      type="button"
                      onClick={onIncludeUnloadedSemanticShards}
                      className="shrink-0 font-semibold underline hover:no-underline cursor-pointer"
                    >
                      Download
                    </button>
                  )}
                </div>
              )}
              <AutocompleteSearchInput
                ariaLabel="Semantic prompt query"
                value={semanticDraft}
                onChange={onSemanticDraftChange}
                vocabulary={searchVocabulary}
                placeholder="Ask a clinical concept or rule..."
                className="h-8 text-xs bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-primary)] transition hover:bg-[var(--cream-surface-soft)]"
              />
              <div className="flex items-center gap-1.5">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!semanticDraft.trim() || semanticLoading}
                  className="flex-1 h-7 text-xs"
                >
                  {semanticLoading ? 'Searching...' : 'Search/Enter'}
                </Button>
                {semanticPrompt && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onSemanticDraftChange('');
                      onClearSemanticPrompt();
                    }}
                    className="h-7 px-2 text-xs"
                  >
                    Clear
                  </Button>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onOpenSemanticModal}
                className="w-full h-7 text-[11px] text-emerald-800 hover:bg-emerald-100/60"
              >
                Manage / Add Topic Packs
              </Button>
            </form>
          )}
        </div>
      </CollapsibleFilterCard>
    </>
  );
}

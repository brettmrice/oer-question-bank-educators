import React, { useEffect, useRef, useState } from 'react';
import { ExploreBookIcon } from '@/components/ExploreBookIcon';
import { SearchMagnifyContent } from '@/components/SearchMagnifyContent';
import { FilterSidebarPanel } from '@/components/filterSidebar/FilterSidebarPanel';
import { TopicsFilterSummaryCard } from '@/components/filterSidebar/FilterSidebarShared';
import {
  buildExploreCollapsedSections,
  buildSearchCollapsedSections,
  DEFAULT_PANEL_UI_STATE,
  EXPLORE_AUTO_COLLAPSE_SECTIONS,
  SEARCH_AUTO_COLLAPSE_SECTIONS,
  type BenchmarkFilterCounts,
  type FilterSidebarProps,
  type MarkCounts,
  type SemanticBankCounts,
  type SemanticSearchHistoryEntry,
  type SidebarMode,
  type SidebarPanelData,
  type SidebarPanelUiState,
  type TopicsFilterSummaryCardProps,
} from '@/components/filterSidebar/types';
import { cn } from '@/lib/utils';

export {
  TopicsFilterSummaryCard,
  type BenchmarkFilterCounts,
  type FilterSidebarProps,
  type MarkCounts,
  type SemanticBankCounts,
  type SemanticSearchHistoryEntry,
  type SidebarMode,
  type SidebarPanelData,
  type TopicsFilterSummaryCardProps,
};

/**
 * Sidebar with a non-collapsible Explore/Search mode switcher and a horizontal
 * carousel transitioning between independent Explore and Search filter panels.
 */
export function FilterSidebar(props: FilterSidebarProps): React.ReactElement {
  const {
    filters,
    sidebarMode,
    onChangeSidebarMode,
    exploreFilters,
    searchFilters,
    onUpdateFilters,
    onUpdateExploreFilters,
    onUpdateSearchFilters,
  } = props;

  const resolvedExploreFilters = exploreFilters ?? filters;
  const resolvedSearchFilters = searchFilters ?? filters;
  const resolvedUpdateExploreFilters = onUpdateExploreFilters ?? onUpdateFilters;
  const resolvedUpdateSearchFilters = onUpdateSearchFilters ?? onUpdateFilters;
  const hasExploreBankSelection =
    resolvedExploreFilters.disciplines.length > 0 ||
    resolvedExploreFilters.topicCodes.length > 0 ||
    resolvedExploreFilters.ascpPaths.length > 0;
  const hasActiveKeyword = resolvedSearchFilters.keyword.trim().length > 0;
  const hasActiveSemantic = props.semanticPrompt.trim().length > 0;
  const hasActiveSearch = hasActiveKeyword || hasActiveSemantic;
  const prevExploreSelectionRef = useRef(hasExploreBankSelection);
  const prevSearchActiveRef = useRef(hasActiveSearch);
  const prevKeywordActiveRef = useRef(hasActiveKeyword);
  const prevSemanticActiveRef = useRef(hasActiveSemantic);

  const [internalMode, setInternalMode] = useState<SidebarMode>('explore');
  const [exploreHovered, setExploreHovered] = useState(false);
  const [searchHovered, setSearchHovered] = useState(false);
  const activeMode = sidebarMode ?? internalMode;
  const [transitionState, setTransitionState] = useState<{
    from: SidebarMode;
    to: SidebarMode;
    slid: boolean;
  } | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const [uiStateByMode, setUiStateByMode] = useState<{
    explore: SidebarPanelUiState;
    search: SidebarPanelUiState;
  }>(() => ({
    explore: {
      ...DEFAULT_PANEL_UI_STATE,
      collapsedSections: buildExploreCollapsedSections(!hasExploreBankSelection),
    },
    search: {
      ...DEFAULT_PANEL_UI_STATE,
      collapsedSections: buildSearchCollapsedSections(
        !hasActiveSearch,
        hasActiveKeyword,
        hasActiveSemantic,
      ),
    },
  }));

  useEffect(() => {
    if (prevExploreSelectionRef.current === hasExploreBankSelection) return;
    prevExploreSelectionRef.current = hasExploreBankSelection;
    const nextCollapsed = !hasExploreBankSelection;
    setUiStateByMode((prev) => {
      const nextSections = { ...prev.explore.collapsedSections };
      for (const id of EXPLORE_AUTO_COLLAPSE_SECTIONS) {
        nextSections[id] = nextCollapsed;
      }
      return {
        ...prev,
        explore: {
          ...prev.explore,
          collapsedSections: nextSections,
        },
      };
    });
  }, [hasExploreBankSelection]);

  useEffect(() => {
    if (prevSearchActiveRef.current === hasActiveSearch) return;
    prevSearchActiveRef.current = hasActiveSearch;
    const nextCollapsed = !hasActiveSearch;
    setUiStateByMode((prev) => {
      const nextSections = { ...prev.search.collapsedSections };
      for (const id of SEARCH_AUTO_COLLAPSE_SECTIONS) {
        nextSections[id] = nextCollapsed;
      }
      if (!hasActiveSearch) {
        nextSections.searchLog = false;
      }
      return {
        ...prev,
        search: {
          ...prev.search,
          collapsedSections: nextSections,
        },
      };
    });
  }, [hasActiveSearch]);

  useEffect(() => {
    const prevKw = prevKeywordActiveRef.current;
    const prevSem = prevSemanticActiveRef.current;
    if (prevKw === hasActiveKeyword && prevSem === hasActiveSemantic) return;
    prevKeywordActiveRef.current = hasActiveKeyword;
    prevSemanticActiveRef.current = hasActiveSemantic;

    setUiStateByMode((prev) => {
      const nextSections = { ...prev.search.collapsedSections };
      if (hasActiveSemantic && !hasActiveKeyword) {
        nextSections.semantic = false;
        nextSections.keyword = true;
      } else if (hasActiveKeyword && !hasActiveSemantic) {
        nextSections.keyword = false;
        nextSections.semantic = true;
      } else if (hasActiveKeyword && hasActiveSemantic) {
        if (!prevSem && hasActiveSemantic) {
          nextSections.semantic = false;
          nextSections.keyword = true;
        } else if (!prevKw && hasActiveKeyword) {
          nextSections.keyword = false;
          nextSections.semantic = true;
        }
      } else if (prevSem && !prevKw) {
        nextSections.semantic = false;
        nextSections.keyword = true;
      } else {
        nextSections.keyword = false;
        nextSections.semantic = true;
      }
      return {
        ...prev,
        search: {
          ...prev.search,
          collapsedSections: nextSections,
        },
      };
    });
  }, [hasActiveKeyword, hasActiveSemantic]);

  const clearTransitionTimers = () => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  };

  useEffect(() => clearTransitionTimers, []);

  const handleModeChange = (nextMode: SidebarMode) => {
    if (nextMode === activeMode) return;
    clearTransitionTimers();

    setTransitionState({ from: activeMode, to: nextMode, slid: false });
    // Double-rAF ensures the browser paints the initial transform before enabling the CSS transition.
    raf1Ref.current = window.requestAnimationFrame(() => {
      raf1Ref.current = null;
      raf2Ref.current = window.requestAnimationFrame(() => {
        raf2Ref.current = null;
        setTransitionState((prev) => (prev ? { ...prev, slid: true } : null));
      });
    });
    transitionTimerRef.current = window.setTimeout(() => {
      setTransitionState(null);
      transitionTimerRef.current = null;
    }, 340);

    if (onChangeSidebarMode) {
      onChangeSidebarMode(nextMode);
    } else {
      setInternalMode(nextMode);
    }
  };

  const isTransitioning = transitionState !== null;
  const showExplorePanel = activeMode === 'explore' || isTransitioning;
  const showSearchPanel = activeMode === 'search' || isTransitioning;
  const trackMode = transitionState
    ? transitionState.slid
      ? transitionState.to
      : transitionState.from
    : activeMode;

  const fallbackPanelData: SidebarPanelData = {
    ascpPathFacets: props.ascpPathFacets,
    availableBloomLevels: props.availableBloomLevels,
    bloomCounts: props.bloomCounts,
    difficultyCount: props.difficultyCount,
    markCounts: props.markCounts,
    loadedCount: props.loadedCount,
    facetsLoading: props.facetsLoading,
  };
  const explorePanelData = props.explorePanelData ?? fallbackPanelData;
  const searchPanelData = props.searchPanelData ?? fallbackPanelData;

  return (
    <aside className="flex flex-col gap-4">
      <div className="grid w-full grid-cols-2 gap-3" role="tablist" aria-label="Sidebar mode">
        <div data-tour-id="filter-tab-explore" className="relative">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'explore'}
            onMouseEnter={() => setExploreHovered(true)}
            onMouseLeave={() => setExploreHovered(false)}
            onClick={() => handleModeChange('explore')}
            className={cn(
              'inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
              activeMode === 'explore' &&
                'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
            )}
          >
            <ExploreBookIcon
              hovered={exploreHovered}
              isSelected={activeMode === 'explore'}
              className="h-4 w-4 shrink-0"
            />
            Explore
          </button>
        </div>
        <div data-tour-id="filter-tab-search" className="relative">
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === 'search'}
            onMouseEnter={() => setSearchHovered(true)}
            onMouseLeave={() => setSearchHovered(false)}
            onClick={() => handleModeChange('search')}
            className={cn(
              'inline-flex min-h-[58px] w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] shadow-2xs transition-colors cursor-pointer hover:bg-[var(--cream-surface-soft)] hover:border-[var(--cream-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
              activeMode === 'search' &&
                'bg-[var(--cream-surface)] text-[var(--cream-text)] border-[var(--cream-border)] hover:bg-[var(--cream-surface-hover)] font-semibold',
            )}
          >
            <SearchMagnifyContent
              hovered={searchHovered}
              isSelected={activeMode === 'search'}
            />
          </button>
        </div>
      </div>

      <div className={cn(isTransitioning && '-mx-1 px-1 overflow-x-hidden')}>
        <div
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'transform' && transitionState?.slid) {
              clearTransitionTimers();
              setTransitionState(null);
            }
          }}
          className={cn(
            'flex items-start',
            transitionState?.slid
              ? 'transition-transform duration-300 ease-in-out'
              : 'transition-none',
            isTransitioning ? 'w-[200%]' : 'w-full',
            isTransitioning && trackMode === 'search' ? '-translate-x-1/2' : 'translate-x-0',
          )}
        >
          {showExplorePanel && (
            <div
              inert={activeMode !== 'explore'}
              className={cn(
                isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                activeMode !== 'explore' && 'pointer-events-none',
              )}
            >
              <FilterSidebarPanel
                {...props}
                {...explorePanelData}
                mode="explore"
                uiState={uiStateByMode.explore}
                onUpdateUiState={(updater) =>
                  setUiStateByMode((prev) => ({
                    ...prev,
                    explore: updater(prev.explore),
                  }))
                }
                filters={resolvedExploreFilters}
                onUpdateFilters={resolvedUpdateExploreFilters}
              />
            </div>
          )}
          {showSearchPanel && (
            <div
              inert={activeMode !== 'search'}
              className={cn(
                isTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                activeMode !== 'search' && 'pointer-events-none',
              )}
            >
              <FilterSidebarPanel
                {...props}
                {...searchPanelData}
                mode="search"
                uiState={uiStateByMode.search}
                onUpdateUiState={(updater) =>
                  setUiStateByMode((prev) => ({
                    ...prev,
                    search: updater(prev.search),
                  }))
                }
                filters={resolvedSearchFilters}
                onUpdateFilters={resolvedUpdateSearchFilters}
              />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

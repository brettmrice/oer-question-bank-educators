import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { SidebarMode } from '@/components/FilterSidebar';
import { QueryStatusLabel } from '@/components/QueryStatusLabel';
import { QuestionCardListLayoutProvider } from '@/components/QuestionCard';
import { SearchingPlaceholderList } from '@/components/SearchingPlaceholderList';
import { TopicSelectionPromptCarousel } from '@/components/TopicSelectionPromptCarousel';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Select } from '@/components/ui/Select';
import { Button, Card } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { DEFAULT_FILTERS, type SortOption } from '@/types/question';
import type { EducatorExploreWorkspaceProps } from './EducatorExploreWorkspace';
import {
  BankQuestionPositionLabel,
  EMPTY_REMIXES,
  SubscribedBankQuestionCard,
} from './EducatorQueryHelpers';

export function EducatorBankPane({
  workspace,
}: {
  workspace: EducatorExploreWorkspaceProps;
}): React.ReactElement {
  const {
    manifest,
    activeView,
    setMobileFiltersOpen,
    isPrebuiltsMode,
    isManagingQuiz,
    isManageTransitioning,
    showBankPane,
    questionListRef,
    scrollTopByModeRef,
    bankFocusStores,
    activeBankFocusStore,
    sidebarMode,
    sidebarModeRef,
    filters,
    setExploreFilters,
    setSearchFilters,
    updateFilters,
    resetFilters,
    exploreQueryData,
    searchQueryData,
    activeModeData,
    benchmarkCatalog,
    questionBenchmarks,
    isSemanticActive,
    semanticLoading,
    semanticError,
    semanticResults,
    semanticQuestionRanges,
    semanticRawTotal,
    semanticVisibleCount,
    setSemanticVisibleCount,
    semanticLoadTimeMs,
    unfilteredSemanticVariantIdsByRep,
    exploreRunId,
    exploreCompleteMs,
    exploreStartedAtRef,
    isExploreModeLoading,
    searchRunId,
    searchCompleteMs,
    searchStartedAtRef,
    displayedItems,
    globalReveal,
    handleToggleGlobalReveal,
    quizzes,
    activeQuiz,
    savedMarksById,
    getSavedMark,
    remixesByParent,
    handleAddToQuiz,
    handleRemoveFromQuiz,
    handleQuickCreateAndAdd,
    handleUpdateMark,
    setErrataQuestion,
    handleOpenRemix,
    handleDeleteRemix,
    showNotice,
  } = workspace;

  const {
    questions,
    questionRanges,
    selectedVariantIdsByRep,
    totalCount,
    rawTotalCount,
    loading,
    loadingMore,
    queryError,
    keywordLoadTimeMs,
    hasSearchKeyword,
    showTopicSelectionPrompt,
  } = activeModeData;

  const displayedTotal = isSemanticActive ? semanticResults.length : totalCount;

  const prevShowBankPaneRef = useRef<boolean>(showBankPane);
  useLayoutEffect(() => {
    const wasShowing = prevShowBankPaneRef.current;
    prevShowBankPaneRef.current = showBankPane;
    if (!wasShowing && showBankPane && questionListRef.current) {
      questionListRef.current.scrollTop = scrollTopByModeRef.current[sidebarMode];
    }
  }, [showBankPane, sidebarMode, questionListRef, scrollTopByModeRef]);

  const prevSidebarModeRef = useRef<SidebarMode>(sidebarMode);
  useLayoutEffect(() => {
    if (prevSidebarModeRef.current === sidebarMode) return;
    prevSidebarModeRef.current = sidebarMode;
    const container = questionListRef.current;
    if (!container) return;
    container.scrollTop = scrollTopByModeRef.current[sidebarMode];
  }, [sidebarMode, questionListRef, scrollTopByModeRef]);

  const getVirtualItemKey = useCallback(
    (index: number) => displayedItems[index]?.question.id ?? index,
    [displayedItems],
  );

  const rowVirtualizer = useVirtualizer({
    count: displayedItems.length,
    getScrollElement: () => questionListRef.current,
    estimateSize: () => 340,
    overscan: 4,
    gap: 16,
    getItemKey: getVirtualItemKey,
  });

  useEffect(() => {
    const modeStore = bankFocusStores[sidebarMode];
    if (!showBankPane || showTopicSelectionPrompt || displayedItems.length === 0) {
      if (!isManagingQuiz) {
        modeStore.set(null);
      }
      return;
    }
    if (displayedItems.length === 1) {
      modeStore.set(displayedItems[0].question.id);
      return;
    }

    const container = questionListRef.current;
    if (!container) {
      modeStore.set(displayedItems[0].question.id);
      return;
    }

    const computeFocusedQuestion = () => {
      const { scrollTop, clientHeight, scrollHeight } = container;
      if (scrollHeight > clientHeight) {
        if (scrollTop <= 2) {
          modeStore.set(displayedItems[0].question.id);
          return;
        }
        if (scrollTop + clientHeight >= scrollHeight - 2) {
          modeStore.set(displayedItems[displayedItems.length - 1].question.id);
          return;
        }
      }

      const vItems = rowVirtualizer.getVirtualItems();
      if (vItems.length === 0) {
        modeStore.set(displayedItems[0].question.id);
        return;
      }

      const viewTop = scrollTop;
      const viewBottom = scrollTop + clientHeight;
      const viewCenter = (viewTop + viewBottom) / 2;

      let bestId = displayedItems[0].question.id;
      let bestVisible = -1;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const vItem of vItems) {
        const entry = displayedItems[vItem.index];
        if (!entry) continue;
        const visibleHeight = Math.max(
          0,
          Math.min(vItem.end, viewBottom) - Math.max(vItem.start, viewTop),
        );
        const centerDistance = Math.abs((vItem.start + vItem.end) / 2 - viewCenter);

        if (
          visibleHeight > bestVisible + 1 ||
          (Math.abs(visibleHeight - bestVisible) <= 1 && centerDistance < bestDistance)
        ) {
          bestId = entry.question.id;
          bestVisible = visibleHeight;
          bestDistance = centerDistance;
        }
      }

      modeStore.set(bestId);
    };

    let rafId: number | null = null;
    const handleScroll = () => {
      scrollTopByModeRef.current[sidebarModeRef.current] = container.scrollTop;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeFocusedQuestion();
      });
    };
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeFocusedQuestion();
      });
    };

    computeFocusedQuestion();
    container.addEventListener('scroll', handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleUpdate);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', scheduleUpdate);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', handleScroll);
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', scheduleUpdate);
      }
    };
  }, [
    bankFocusStores,
    sidebarMode,
    sidebarModeRef,
    displayedItems,
    showTopicSelectionPrompt,
    showBankPane,
    isManagingQuiz,
    rowVirtualizer,
    questionListRef,
    scrollTopByModeRef,
  ]);

  const isBusy = isSemanticActive ? semanticLoading : loading;
  const isSearchSearching = isSemanticActive ? semanticLoading : hasSearchKeyword && loading;
  const hasMore = isSemanticActive
    ? semanticVisibleCount < semanticResults.length
    : questions.length < totalCount;

  const virtualItems = rowVirtualizer.getVirtualItems();
  const lastVirtualIndex =
    virtualItems.length > 0 ? virtualItems[virtualItems.length - 1].index : -1;

  useEffect(() => {
    if (isManagingQuiz || showTopicSelectionPrompt || isPrebuiltsMode || activeView !== 'explore') {
      return;
    }
    if (!hasMore || isBusy || loadingMore) return;
    if (lastVirtualIndex < 0 || lastVirtualIndex < displayedItems.length - 5) return;

    if (isSemanticActive) {
      setSemanticVisibleCount((prev) =>
        Math.min(semanticResults.length, prev + DEFAULT_FILTERS.pageSize),
      );
      return;
    }

    const setActiveFilters = sidebarMode === 'explore' ? setExploreFilters : setSearchFilters;
    setActiveFilters((prev) => ({ ...prev, page: prev.page + 1 }));
  }, [
    showTopicSelectionPrompt,
    isPrebuiltsMode,
    isManagingQuiz,
    activeView,
    hasMore,
    isBusy,
    loadingMore,
    lastVirtualIndex,
    displayedItems.length,
    isSemanticActive,
    semanticResults.length,
    sidebarMode,
    setExploreFilters,
    setSearchFilters,
    setSemanticVisibleCount,
  ]);

  return (
    <div
      inert={isManagingQuiz}
      className={cn(
        'flex h-full min-h-0 flex-col gap-4 px-1',
        isManageTransitioning ? 'w-1/2 shrink-0' : 'w-full',
        isManagingQuiz && 'pointer-events-none',
      )}
    >
      {(queryError || semanticError) && (
        <Card className="shrink-0 border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-900">
          <strong className="font-semibold">Query Error: </strong>
          {semanticError || queryError}
        </Card>
      )}

      {showTopicSelectionPrompt || isPrebuiltsMode ? (
        <TopicSelectionPromptCarousel
          sidebarMode={sidebarMode}
          bothModesEmpty={
            exploreQueryData.showTopicSelectionPrompt && searchQueryData.showTopicSelectionPrompt
          }
          isPrebuiltsMode={isPrebuiltsMode}
          onOpenMobileFilters={() => setMobileFiltersOpen(true)}
        />
      ) : isSearchSearching || (isBusy && displayedItems.length === 0) ? (
        <OverflowBlurScrollArea
          className="min-h-0 flex-1"
          scrollClassName="px-1 pt-1"
          contentClassName="space-y-4 min-h-[200%]"
        >
          <SearchingPlaceholderList />
        </OverflowBlurScrollArea>
      ) : displayedItems.length === 0 ? (
        <Card className="shrink-0 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No questions matched the active filter criteria.
          </p>
          <Button variant="outline" size="sm" onClick={resetFilters}>
            Reset All Filters
          </Button>
        </Card>
      ) : (
        <OverflowBlurScrollArea
          scrollRef={questionListRef}
          aria-busy={isBusy}
          className={`min-h-0 flex-1 transition-opacity duration-200 ${
            isBusy ? 'opacity-55 pointer-events-none' : 'opacity-100'
          }`}
          scrollClassName="px-1 pt-1"
          fadeClassName="h-16"
        >
          <QuestionCardListLayoutProvider>
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {virtualItems.map((virtualRow) => {
                const { question, semanticMatch } = displayedItems[virtualRow.index];
                return (
                  <div
                    key={question.id}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <SubscribedBankQuestionCard
                      focusStore={activeBankFocusStore}
                      question={question}
                      manifest={manifest}
                      globalReveal={globalReveal}
                      onToggleGlobalReveal={handleToggleGlobalReveal}
                      semanticMatch={semanticMatch}
                      benchmark={
                        questionBenchmarks[question.id] ??
                        (benchmarkCatalog?.questions[question.id]
                          ? {
                              insufficientSample: false,
                              ...benchmarkCatalog.questions[question.id],
                            }
                          : undefined)
                      }
                      quizzes={quizzes}
                      activeQuizId={activeQuiz?.id ?? null}
                      mark={savedMarksById.get(question.id) ?? null}
                      getMark={getSavedMark}
                      onAddToQuiz={handleAddToQuiz}
                      onRemoveFromQuiz={handleRemoveFromQuiz}
                      onQuickCreateAndAdd={handleQuickCreateAndAdd}
                      onUpdateMark={handleUpdateMark}
                      onSuggestCorrection={setErrataQuestion}
                      localRemixes={remixesByParent[question.id] ?? EMPTY_REMIXES}
                      onOpenRemix={handleOpenRemix}
                      onDeleteRemix={handleDeleteRemix}
                      onDeferredAction={showNotice}
                      selectedVariantIds={
                        isSemanticActive
                          ? unfilteredSemanticVariantIdsByRep[question.id]
                          : selectedVariantIdsByRep[question.id]
                      }
                    />
                  </div>
                );
              })}
            </div>
          </QuestionCardListLayoutProvider>
        </OverflowBlurScrollArea>
      )}

      {!showTopicSelectionPrompt &&
        !isPrebuiltsMode &&
        (displayedTotal > 0 ||
          isSearchSearching ||
          (sidebarMode === 'explore' &&
            (isExploreModeLoading || exploreCompleteMs !== null)) ||
          (isSemanticActive && semanticLoadTimeMs !== null) ||
          (hasSearchKeyword && keywordLoadTimeMs !== null)) && (() => {
          const activeQuestionRanges = isSemanticActive
            ? semanticQuestionRanges
            : questionRanges;
          const displayedQuestionTotal = isSemanticActive
            ? Math.max(semanticRawTotal, semanticResults.length)
            : Math.max(rawTotalCount, totalCount);

          const activeSearchLoadTimeMs = isSemanticActive
            ? semanticLoadTimeMs
            : hasSearchKeyword
              ? keywordLoadTimeMs
              : null;
          const completedSearchMs =
            isSemanticActive || hasSearchKeyword
              ? (searchCompleteMs ?? activeSearchLoadTimeMs)
              : null;

          return (
            <Card className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-fit flex-1 items-center justify-start">
                {!isSemanticActive && (
                  <Select
                    variant="splitCap"
                    accented={activeModeData.loadedQuestionCount > 0}
                    aria-label="Sort questions"
                    value={filters.sortBy}
                    onChange={(val) =>
                      updateFilters({ sortBy: val as SortOption, page: 1 })
                    }
                    options={[
                      { value: 'difficulty_asc', label: 'Sort: Difficulty (1 → 10)' },
                      { value: 'difficulty_desc', label: 'Sort: Difficulty (10 → 1)' },
                      { value: 'bloom_asc', label: 'Sort: Bloom (RE → AN)' },
                      { value: 'bloom_desc', label: 'Sort: Bloom (AN → RE)' },
                      { value: 'topic_asc', label: 'Sort: Topic (A → Z)' },
                      { value: 'topic_desc', label: 'Sort: Topic (Z → A)' },
                      {
                        value: 'empirical_hardest',
                        label: 'Sort: Global Accuracy (Lowest First)',
                      },
                      {
                        value: 'empirical_easiest',
                        label: 'Sort: Global Accuracy (Highest First)',
                      },
                      {
                        value: 'discrimination_asc',
                        label: 'Sort: Discrimination r_pb (Lowest First)',
                      },
                    ]}
                    className="shrink-0"
                    triggerClassName="whitespace-nowrap"
                  />
                )}
              </div>
              <BankQuestionPositionLabel
                store={activeBankFocusStore}
                displayedItems={displayedItems}
                activeQuestionRanges={activeQuestionRanges}
                displayedQuestionTotal={displayedQuestionTotal}
              />
              <div className="flex min-w-fit flex-1 flex-wrap items-center justify-end gap-2">
                {loadingMore && (
                  <span className="text-xs text-[var(--text-secondary)]">Loading more…</span>
                )}
                <QueryStatusLabel
                  mode={sidebarMode}
                  isRunning={
                    sidebarMode === 'explore' ? isExploreModeLoading : isSearchSearching
                  }
                  startedAt={
                    sidebarMode === 'explore'
                      ? exploreStartedAtRef.current
                      : searchStartedAtRef.current
                  }
                  completedMs={
                    sidebarMode === 'explore' ? exploreCompleteMs : completedSearchMs
                  }
                  runId={sidebarMode === 'explore' ? exploreRunId : searchRunId}
                />
              </div>
            </Card>
          );
        })()}
    </div>
  );
}

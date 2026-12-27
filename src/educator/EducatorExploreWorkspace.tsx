import React from 'react';
import { ChevronsRight, Database, X } from 'lucide-react';
import {
  FilterSidebar,
  type SemanticBankCounts,
  type SemanticSearchHistoryEntry,
  type SidebarMode,
  TopicsFilterSummaryCard,
} from '@/components/FilterSidebar';
import type { QuizSidebarMode } from '@/components/QuizBuilderSidebar';
import {
  QuizReturnCard,
  QuizTopicBreakdown,
  type QuizTopicFilter,
} from '@/components/QuizTopicBreakdown';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Button, Skeleton } from '@/components/ui/primitives';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import type { ModeQueryData } from '@/hooks/useModeQueryData';
import type { ActiveQuestionStore } from '@/lib/activeQuestionStore';
import type {
  QuestionRating,
  QuizWorkspaceRecord,
  RemixedQuestionRecord,
  SavedQuestionRecord,
} from '@/lib/db';
import type { VocabularyIndex } from '@/lib/fuzzySearch';
import type { GitHubSession } from '@/lib/githubAuth';
import type { QuestionBenchmark, QuestionBenchmarkCatalogResponse } from '@/lib/learnerApi';
import type { BackupStatus } from '@/lib/quizStore';
import type { QuizAddTarget, QuizContainerRef } from '@/lib/quizStructure';
import type { QuestionRange } from '@/lib/variantGrouping';
import { cn } from '@/lib/utils';
import type {
  AdaptivePresetId,
  FilterState,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';
import { EducatorBankPane } from './EducatorBankPane';
import { EducatorQuizAside } from './EducatorQuizAside';
import { EducatorQuizPane } from './EducatorQuizPane';

export interface EducatorExploreWorkspaceProps {
  manifest: ManifestData | null;
  activeView: 'explore' | 'practice' | 'adaptive' | 'courses';
  sidebarCollapsed: boolean;
  setSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  sidebarAutoCollapsedByPrebuiltsRef: React.MutableRefObject<boolean>;
  quizSidebarCollapsed: boolean;
  setQuizSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  mobileFiltersOpen: boolean;
  setMobileFiltersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  mobileQuizBuilderOpen: boolean;
  setMobileQuizBuilderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isPrebuiltsMode: boolean;
  handleQuizBuilderModeChange: (mode: QuizSidebarMode) => void;
  isManagingQuiz: boolean;
  isManageTransitioning: boolean;
  showBankPane: boolean;
  showQuizPane: boolean;
  manageTransitionSlid: boolean;
  manageTrackView: 'bank' | 'manage';
  clearManageTransitionTimers: () => void;
  onEndManageTransition: (toBank: boolean) => void;
  questionListRef: React.RefObject<HTMLDivElement | null>;
  scrollTopByModeRef: React.MutableRefObject<Record<SidebarMode, number>>;
  bankFocusStores: Record<SidebarMode, ActiveQuestionStore>;
  activeBankFocusStore: ActiveQuestionStore;
  sidebarMode: SidebarMode;
  sidebarModeRef: React.MutableRefObject<SidebarMode>;
  setSidebarMode: React.Dispatch<React.SetStateAction<SidebarMode>>;
  filters: FilterState;
  filtersByMode: { explore: FilterState; search: FilterState };
  setExploreFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  setSearchFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  updateExploreFilters: (patch: Partial<FilterState>) => void;
  updateSearchFilters: (patch: Partial<FilterState>) => void;
  updateFilters: (patch: Partial<FilterState>) => void;
  resetFilters: () => void;
  exploreQueryData: ModeQueryData;
  searchQueryData: ModeQueryData;
  activeModeData: ModeQueryData;
  benchmarkCounts: {
    total: number;
    easy: number;
    moderate: number;
    hard: number;
    review: number;
    fair: number;
    good: number;
  } | null;
  benchmarkCatalog: QuestionBenchmarkCatalogResponse | null;
  questionBenchmarks: Record<string, QuestionBenchmark>;
  searchVocabulary: VocabularyIndex | null;
  ensureTopicFacets: (codes: string[]) => void;
  activeSemanticShards: string[];
  unloadedSelectedShards: string[];
  semanticPrompt: string;
  semanticLoading: boolean;
  semanticError: string | null;
  semanticBankCounts: SemanticBankCounts | null;
  semanticSearchHistory: SemanticSearchHistoryEntry[];
  activeSemanticHistoryId: string | null;
  isSemanticActive: boolean;
  hasSearchSemantic: boolean;
  semanticResults: Array<{ question: QuestionRecord }>;
  semanticQuestionRanges: Record<string, QuestionRange>;
  semanticRawTotal: number;
  semanticVisibleCount: number;
  setSemanticVisibleCount: React.Dispatch<React.SetStateAction<number>>;
  semanticLoadTimeMs: number | null;
  unfilteredSemanticVariantIdsByRep: Record<string, string[]>;
  openSemanticModal: (preselect?: string[], promptHint?: string) => void;
  handleSubmitSemanticPrompt: (prompt: string) => void;
  handleClearSemanticPrompt: () => void;
  handleClearKeywordSearch: () => void;
  handleRestoreSemanticHistory: (entryId: string) => void;
  setSemanticLogModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  exploreRunId: number;
  exploreCompleteMs: number | null;
  exploreStartedAtRef: React.MutableRefObject<number | null>;
  isExploreModeLoading: boolean;
  searchRunId: number;
  searchCompleteMs: number | null;
  searchStartedAtRef: React.MutableRefObject<number | null>;
  displayedItems: Array<{
    question: QuestionRecord;
    semanticMatch?: { semanticScore: number | null; keywordMatched: boolean };
  }>;
  globalReveal: boolean;
  handleToggleGlobalReveal: () => void;
  quizzes: QuizWorkspaceRecord[];
  activeQuiz: QuizWorkspaceRecord | null;
  savedMarksById: Map<string, SavedQuestionRecord>;
  getSavedMark: (id: string) => SavedQuestionRecord | null;
  remixesByParent: Record<string, RemixedQuestionRecord[]>;
  backupStatus: BackupStatus | null;
  displayManagedQuiz: QuizWorkspaceRecord | null;
  displayManagedPrebuilt: PreBuiltQuizSummary | null;
  managedQuizId: string | null;
  managedPrebuilt: PreBuiltQuizSummary | null;
  managedQuestions: QuestionRecord[];
  managedQuestionsLoading: boolean;
  quizTopicFilter: QuizTopicFilter | null;
  setQuizTopicFilter: React.Dispatch<React.SetStateAction<QuizTopicFilter | null>>;
  adaptivePresetId: AdaptivePresetId;
  setAdaptivePresetId: React.Dispatch<React.SetStateAction<AdaptivePresetId>>;
  cloningStaticCopy: boolean;
  returnCardCueSeq: number;
  scrollToQuizQuestionRequest: { questionId: string; seq: number } | null;
  scrollToDisciplineRequest: { disciplineCode: string; seq: number } | null;
  activeAdaptiveDisciplineCode: string | null;
  setActiveAdaptiveDisciplineCode: React.Dispatch<React.SetStateAction<string | null>>;
  activeQuizGroupId: string | null;
  setActiveQuizGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  activeQuizQuestionStore: ActiveQuestionStore;
  handleManageQuizChange: (nextQuizId: string | null) => void;
  handleManagePrebuiltChange: (nextPrebuilt: PreBuiltQuizSummary | null) => void;
  handleInspectAdaptiveDiscipline: (disciplineCode: string, closeMobileModal?: boolean) => void;
  handleInspectManagedQuestion: (
    quizId: string,
    question: QuestionRecord,
    closeMobileModal?: boolean,
  ) => void;
  handleSelectActiveQuiz: (quizId: string | null) => Promise<void>;
  handleCreateQuizInline: (name: string) => Promise<void>;
  handlePracticePrebuilt: (item: PreBuiltQuizSummary) => Promise<void>;
  handleClonePrebuilt: (item: PreBuiltQuizSummary, overrideCount?: number) => Promise<void>;
  handleCloneQuiz: (quiz: QuizWorkspaceRecord) => Promise<void>;
  handleRenameQuizInline: (quizId: string, name: string) => Promise<void>;
  handleDeleteQuizInline: (quizId: string) => Promise<void>;
  handleAddToQuiz: (quizId: string, questionId: string, target?: QuizAddTarget) => Promise<void>;
  handleRemoveFromQuiz: (quizId: string, questionId: string) => Promise<void>;
  handleQuickCreateAndAdd: (questionId: string) => Promise<void>;
  handleUpdateMark: (
    questionId: string,
    patch: { rating?: QuestionRating | null; personalNote?: string },
  ) => Promise<void>;
  setErrataQuestion: React.Dispatch<React.SetStateAction<QuestionRecord | null>>;
  handleOpenRemix: (
    sourceQuestion: QuestionRecord,
    parentQuestionId: string,
    editingRemix?: RemixedQuestionRecord,
  ) => void;
  handleDeleteRemix: (remixId: string) => Promise<void>;
  handleReorderQuizQuestion: (quizId: string, fromIndex: number, toIndex: number) => Promise<void>;
  handleAddQuizSection: (quizId: string, insertAt?: number) => Promise<void>;
  handleUpdateQuizSection: (
    quizId: string,
    sectionId: string,
    patch: { title?: string; description?: string; shuffle?: boolean },
  ) => Promise<void>;
  handleDeleteQuizSection: (
    quizId: string,
    sectionId: string,
    mode: 'keep_items' | 'delete_items',
  ) => Promise<void>;
  handleAddQuizGroup: (
    quizId: string,
    sectionId?: string | null,
    insertAt?: number,
  ) => Promise<void>;
  handleUpdateQuizGroup: (
    quizId: string,
    groupId: string,
    patch: { title?: string; pickCount?: number; points?: number },
  ) => Promise<void>;
  handleDeleteQuizGroup: (
    quizId: string,
    groupId: string,
    mode: 'keep_items' | 'delete_items',
  ) => Promise<void>;
  handleMoveQuizQuestion: (
    quizId: string,
    questionId: string,
    target: { sectionId?: string | null; groupId?: string | null; index?: number },
  ) => Promise<void>;
  handleMoveQuizGroup: (
    quizId: string,
    groupId: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ) => Promise<void>;
  handleMoveQuizSection: (quizId: string, sectionId: string, toIndex: number) => Promise<void>;
  handleReorderQuizContainerItem: (
    quizId: string,
    container: QuizContainerRef,
    fromIndex: number,
    toIndex: number,
  ) => Promise<void>;
  handleBulkGroupQuestions: (quizId: string, questionIds: string[]) => Promise<void>;
  handleBulkMoveQuestionsToSection: (
    quizId: string,
    questionIds: string[],
    targetSectionId: string | null,
  ) => Promise<void>;
  handleAddVariantsToGroup: (
    quizId: string,
    groupId: string,
    variantIds: string[],
  ) => Promise<void>;
  handleConvertPoolGroupToFixed: (
    quizId: string,
    groupId: string,
    multiplier: 1 | 2 | 3,
  ) => Promise<void>;
  handlePreviewQuiz: (quiz: QuizWorkspaceRecord, loadedQuestions: QuestionRecord[]) => Promise<void>;
  githubSession: GitHubSession | null;
  githubAuthBusy: boolean;
  setLocalOnlyModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showNotice: (msg: string) => void;
  refreshWorkspace: (preferredActiveId?: string | null) => Promise<void>;
}

export function EducatorExploreWorkspace(props: EducatorExploreWorkspaceProps): React.ReactElement {
  const {
    manifest,
    sidebarCollapsed,
    setSidebarCollapsed,
    sidebarAutoCollapsedByPrebuiltsRef,
    mobileFiltersOpen,
    setMobileFiltersOpen,
    isManagingQuiz,
    isManageTransitioning,
    showBankPane,
    showQuizPane,
    manageTransitionSlid,
    manageTrackView,
    clearManageTransitionTimers,
    onEndManageTransition,
    sidebarMode,
    setSidebarMode,
    filters,
    filtersByMode,
    updateExploreFilters,
    updateSearchFilters,
    updateFilters,
    resetFilters,
    exploreQueryData,
    searchQueryData,
    activeModeData,
    benchmarkCounts,
    searchVocabulary,
    ensureTopicFacets,
    activeSemanticShards,
    unloadedSelectedShards,
    semanticPrompt,
    semanticLoading,
    semanticBankCounts,
    semanticSearchHistory,
    activeSemanticHistoryId,
    isSemanticActive,
    hasSearchSemantic,
    semanticResults,
    semanticRawTotal,
    openSemanticModal,
    handleSubmitSemanticPrompt,
    handleClearSemanticPrompt,
    handleClearKeywordSearch,
    handleRestoreSemanticHistory,
    setSemanticLogModalOpen,
    backupStatus,
    displayManagedQuiz,
    displayManagedPrebuilt,
    managedQuestions,
    managedQuestionsLoading,
    quizTopicFilter,
    setQuizTopicFilter,
    adaptivePresetId,
    returnCardCueSeq,
    handleManageQuizChange,
    handleManagePrebuiltChange,
  } = props;

  const {
    rawTotalCount,
    ascpPathFacets,
    facetsLoading,
    availableBloomLevels,
    bloomCounts,
    markCounts,
    showTopicSelectionPrompt,
    loadedQuestionCount,
  } = activeModeData;

  const displayedSelectedCount = isSemanticActive
    ? Math.max(semanticRawTotal, semanticResults.length)
    : rawTotalCount;

  const unsyncedCount =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);
  const effectiveSidebarCollapsed =
    sidebarCollapsed && !isManagingQuiz && !isManageTransitioning;

  const sharedFilterSidebarProps = manifest
    ? {
        manifest,
        filters,
        sidebarMode,
        benchmarkCounts,
        onChangeSidebarMode: setSidebarMode,
        exploreFilters: filtersByMode.explore,
        searchFilters: filtersByMode.search,
        explorePanelData: {
          ascpPathFacets: exploreQueryData.ascpPathFacets,
          availableBloomLevels: exploreQueryData.availableBloomLevels,
          bloomCounts: exploreQueryData.bloomCounts,
          difficultyCount: exploreQueryData.showTopicSelectionPrompt
            ? 0
            : exploreQueryData.rawTotalCount,
          markCounts: exploreQueryData.markCounts,
          loadedCount: exploreQueryData.loadedQuestionCount,
          facetsLoading: exploreQueryData.facetsLoading,
        },
        searchPanelData: {
          ascpPathFacets: searchQueryData.ascpPathFacets,
          availableBloomLevels: searchQueryData.availableBloomLevels,
          bloomCounts: searchQueryData.bloomCounts,
          difficultyCount: searchQueryData.showTopicSelectionPrompt
            ? 0
            : hasSearchSemantic
              ? Math.max(semanticRawTotal, semanticResults.length)
              : searchQueryData.rawTotalCount,
          markCounts: searchQueryData.markCounts,
          loadedCount: searchQueryData.loadedQuestionCount,
          facetsLoading: searchQueryData.facetsLoading,
        },
        onUpdateExploreFilters: updateExploreFilters,
        onUpdateSearchFilters: updateSearchFilters,
        ascpPathFacets,
        availableBloomLevels,
        bloomCounts,
        difficultyCount: showTopicSelectionPrompt ? 0 : displayedSelectedCount,
        markCounts,
        loadedCount: loadedQuestionCount,
        facetsLoading,
        onEnsureTopicFacets: ensureTopicFacets,
        activeSemanticShards,
        unloadedSemanticShards: unloadedSelectedShards,
        semanticPrompt,
        semanticLoading,
        semanticBankCounts: hasSearchSemantic
          ? semanticBankCounts
          : searchQueryData.hasSearchKeyword
            ? searchQueryData.keywordBankCounts
            : null,
        semanticSearchHistory,
        activeSemanticHistoryId,
        searchVocabulary,
        onUpdateFilters: updateFilters,
        onResetFilters: resetFilters,
        onSubmitSemanticPrompt: handleSubmitSemanticPrompt,
        onClearSemanticPrompt: handleClearSemanticPrompt,
        onClearKeywordSearch: handleClearKeywordSearch,
        onRestoreSemanticHistory: handleRestoreSemanticHistory,
      }
    : null;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 gap-6 px-4 py-6 sm:px-6">
      {/* Desktop Sidebar */}
      <div
        className={`hidden shrink-0 lg:relative lg:flex lg:h-full lg:flex-col lg:overflow-hidden transition-[width] duration-300 ease-in-out ${
          effectiveSidebarCollapsed ? 'lg:w-12' : 'lg:w-80'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            sidebarAutoCollapsedByPrebuiltsRef.current = false;
            setSidebarCollapsed(false);
          }}
          aria-label="Expand filters sidebar"
          title={
            manifest
              ? `Expand filters (${manifest.totalQuestions.toLocaleString()} questions)`
              : 'Expand filters'
          }
          tabIndex={effectiveSidebarCollapsed ? 0 : -1}
          inert={!effectiveSidebarCollapsed}
          className={`absolute top-0 left-0 z-10 flex w-12 flex-col items-center justify-center gap-1 pt-3.5 pb-[11px] rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-2xs transition-all duration-300 ease-in-out hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer ${
            effectiveSidebarCollapsed
              ? 'scale-100 opacity-100 pointer-events-auto'
              : 'scale-95 opacity-0 pointer-events-none'
          }`}
        >
          <Database className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <ChevronsRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>

        <div
          data-tour-id="filter-sidebar"
          inert={effectiveSidebarCollapsed}
          className={`flex h-full w-80 flex-col transition-all duration-300 ease-in-out ${
            effectiveSidebarCollapsed
              ? '-translate-x-full opacity-0 pointer-events-none'
              : 'translate-x-0 opacity-100'
          }`}
        >
          <div className="min-h-0 flex-1 -mx-1 overflow-x-hidden">
            <div
              className={cn(
                'flex h-full min-h-0 items-stretch',
                manageTransitionSlid
                  ? 'transition-transform duration-300 ease-in-out'
                  : 'transition-none',
                isManageTransitioning ? 'w-[200%]' : 'w-full',
                isManageTransitioning && manageTrackView === 'manage'
                  ? '-translate-x-1/2'
                  : 'translate-x-0',
              )}
            >
              {showBankPane && (
                <div
                  inert={isManagingQuiz}
                  className={cn(
                    'flex h-full min-h-0 flex-col gap-4 px-1',
                    isManageTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                    isManagingQuiz && 'pointer-events-none',
                  )}
                >
                  {manifest ? (
                    <TopicsFilterSummaryCard
                      totalQuestions={manifest.totalQuestions}
                      loadedCount={loadedQuestionCount}
                      selectedCount={showTopicSelectionPrompt ? 0 : displayedSelectedCount}
                      onCollapse={() => {
                        sidebarAutoCollapsedByPrebuiltsRef.current = false;
                        setSidebarCollapsed(true);
                      }}
                    />
                  ) : (
                    <Skeleton className="h-24 w-full shrink-0" />
                  )}
                  <OverflowBlurScrollArea className="min-h-0 flex-1" scrollClassName="lg:pr-1">
                    {sharedFilterSidebarProps ? (
                      <FilterSidebar
                        {...sharedFilterSidebarProps}
                        onOpenSemanticModal={() => openSemanticModal()}
                        onIncludeUnloadedSemanticShards={() =>
                          openSemanticModal(
                            Array.from(
                              new Set([...activeSemanticShards, ...unloadedSelectedShards]),
                            ),
                          )
                        }
                        onOpenSemanticLogModal={() => setSemanticLogModalOpen(true)}
                      />
                    ) : (
                      <div className="space-y-4">
                        <Skeleton className="h-44 w-full" />
                        <Skeleton className="h-96 w-full" />
                      </div>
                    )}
                  </OverflowBlurScrollArea>
                </div>
              )}

              {showQuizPane && (
                <div
                  inert={!isManagingQuiz}
                  className={cn(
                    'flex h-full min-h-0 flex-col gap-3 px-1',
                    isManageTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                    !isManagingQuiz && 'pointer-events-none',
                  )}
                >
                  <QuizTopicBreakdown
                    quizId={displayManagedQuiz?.id ?? displayManagedPrebuilt?.id ?? null}
                    questions={managedQuestions}
                    structure={displayManagedQuiz?.structure ?? null}
                    manifest={manifest}
                    loading={managedQuestionsLoading}
                    activeFilter={quizTopicFilter}
                    onToggleFilter={setQuizTopicFilter}
                    adaptivePrebuilt={
                      displayManagedPrebuilt && isAdaptivePrebuilt(displayManagedPrebuilt)
                        ? displayManagedPrebuilt
                        : null
                    }
                    adaptiveQuestionCount={
                      displayManagedPrebuilt?.adaptiveConfig?.presets.find(
                        (p) => p.id === adaptivePresetId,
                      )?.questionCount
                    }
                  />
                  <QuizReturnCard
                    onReturn={() => {
                      handleManageQuizChange(null);
                      handleManagePrebuiltChange(null);
                    }}
                    cueSeq={returnCardCueSeq}
                    isActive={isManagingQuiz}
                    ready={isManagingQuiz && !isManageTransitioning && !managedQuestionsLoading}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Filter Modal */}
      {manifest && (
        <ModalDialog
          open={mobileFiltersOpen}
          onClose={() => setMobileFiltersOpen(false)}
          ariaLabel={isManagingQuiz ? 'Topic Breakdown' : 'Filters'}
          containerClassName="z-40 lg:hidden"
          panelClassName="max-w-md bg-[var(--bg-primary)]"
        >
          <div className="flex shrink-0 items-center justify-between px-4 pt-4 pb-3">
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {isManagingQuiz ? 'Topic Breakdown' : 'Filters'}
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileFiltersOpen(false)}
              aria-label={isManagingQuiz ? 'Close Topic Breakdown' : 'Close Filters'}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          {isManagingQuiz ? (
            <div className="flex h-[75vh] max-h-[640px] min-h-0 flex-col px-4 pb-4">
              <QuizTopicBreakdown
                quizId={displayManagedQuiz?.id ?? displayManagedPrebuilt?.id ?? null}
                questions={managedQuestions}
                structure={displayManagedQuiz?.structure ?? null}
                manifest={manifest}
                loading={managedQuestionsLoading}
                activeFilter={quizTopicFilter}
                onToggleFilter={setQuizTopicFilter}
                adaptivePrebuilt={
                  displayManagedPrebuilt && isAdaptivePrebuilt(displayManagedPrebuilt)
                    ? displayManagedPrebuilt
                    : null
                }
                adaptiveQuestionCount={
                  displayManagedPrebuilt?.adaptiveConfig?.presets.find(
                    (p) => p.id === adaptivePresetId,
                  )?.questionCount
                }
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-4">
              <div className="shrink-0 px-4">
                <TopicsFilterSummaryCard
                  totalQuestions={manifest.totalQuestions}
                  loadedCount={loadedQuestionCount}
                  selectedCount={showTopicSelectionPrompt ? 0 : displayedSelectedCount}
                />
              </div>
              <OverflowBlurScrollArea className="flex-1 min-h-0" contentClassName="px-4 pb-4">
                {sharedFilterSidebarProps && (
                  <FilterSidebar
                    {...sharedFilterSidebarProps}
                    onOpenSemanticModal={() => {
                      setMobileFiltersOpen(false);
                      openSemanticModal();
                    }}
                    onIncludeUnloadedSemanticShards={() => {
                      setMobileFiltersOpen(false);
                      openSemanticModal(
                        Array.from(
                          new Set([...activeSemanticShards, ...unloadedSelectedShards]),
                        ),
                      );
                    }}
                    onOpenSemanticLogModal={() => {
                      setMobileFiltersOpen(false);
                      setSemanticLogModalOpen(true);
                    }}
                  />
                )}
              </OverflowBlurScrollArea>
            </div>
          )}
        </ModalDialog>
      )}

      {/* Main Content Area */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 -mx-1 overflow-x-hidden">
          <div
            onTransitionEnd={(e) => {
              if (
                e.target === e.currentTarget &&
                e.propertyName === 'transform' &&
                manageTransitionSlid
              ) {
                clearManageTransitionTimers();
                onEndManageTransition(manageTrackView === 'bank');
              }
            }}
            className={cn(
              'flex h-full min-h-0 items-stretch',
              manageTransitionSlid
                ? 'transition-transform duration-300 ease-in-out'
                : 'transition-none',
              isManageTransitioning ? 'w-[200%]' : 'w-full',
              isManageTransitioning && manageTrackView === 'manage'
                ? '-translate-x-1/2'
                : 'translate-x-0',
            )}
          >
            {showBankPane && <EducatorBankPane workspace={props} />}

            {showQuizPane && <EducatorQuizPane workspace={props} />}
          </div>
        </div>
      </main>

      <EducatorQuizAside workspace={props} unsyncedCount={unsyncedCount} />
    </div>
  );
}

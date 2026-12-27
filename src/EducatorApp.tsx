import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { SidebarMode } from '@/components/FilterSidebar';
import { Navbar } from '@/components/Navbar';
import type { QuizSidebarMode } from '@/components/QuizBuilderSidebar';
import {
  questionMatchesTopicFilter,
  type QuizTopicFilter,
} from '@/components/QuizTopicBreakdown';
import { getGitHubConfig } from '@/config/github';
import { useTelemetryLifecycle } from '@/hooks/useTelemetryLifecycle';
import { useThemePreference } from '@/hooks/useThemePreference';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import { createActiveQuestionStore } from '@/lib/activeQuestionStore';
import { readEducatorViewFromUrl, syncEducatorViewToUrl } from '@/lib/authReturnState';
import type { RemixedQuestionRecord } from '@/lib/db';
import { startGitHubOAuthFlow } from '@/lib/githubAuth';
import { fetchManifest } from '@/lib/manifest';
import {
  type AdaptivePresetId,
  type ManifestData,
  type PreBuiltQuizSummary,
  type QuestionRecord,
} from '@/types/question';
import {
  EducatorDeliveryView,
  EducatorManifestErrorView,
} from './educator/EducatorDeliveryView';
import { EducatorExploreWorkspace } from './educator/EducatorExploreWorkspace';
import { EducatorModals } from './educator/EducatorModals';
import { useEducatorPrebuiltAndDelivery } from './educator/useEducatorPrebuiltAndDelivery';
import { useEducatorQuizActions } from './educator/useEducatorQuizActions';
import { useEducatorSearch } from './educator/useEducatorSearch';
import { useEducatorSessionSync } from './educator/useEducatorSessionSync';

export function EducatorApp(): React.ReactElement {
  const { theme, toggleTheme } = useThemePreference({
    storageKey: 'oer_theme',
    legacyStorageKey: 'mls_oer_theme',
  });

  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<'explore' | 'practice' | 'adaptive' | 'courses'>(
    () => readEducatorViewFromUrl(),
  );
  const urlViewSyncedOnceRef = useRef<boolean>(false);

  useEffect(() => {
    if (activeView !== 'explore' && activeView !== 'courses') return;
    if (!urlViewSyncedOnceRef.current) {
      urlViewSyncedOnceRef.current = true;
      syncEducatorViewToUrl(activeView, { replace: true });
      return;
    }
    syncEducatorViewToUrl(activeView, { replace: false });
  }, [activeView]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setActiveView(readEducatorViewFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    fetchManifest()
      .then((data) => {
        if (active) {
          setManifest(data);
          setManifestError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setManifestError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const [syncBackupOpen, setSyncBackupOpen] = useState<boolean>(false);
  const [telemetrySettingsOpen, setTelemetrySettingsOpen] = useState<boolean>(false);
  const [feedbackDrawerOpen, setFeedbackDrawerOpen] = useState<boolean>(false);
  const [errataQuestion, setErrataQuestion] = useState<QuestionRecord | null>(null);
  const [remixModalState, setRemixModalState] = useState<{
    sourceQuestion: QuestionRecord;
    parentQuestionId: string;
    editingRemix?: RemixedQuestionRecord;
  } | null>(null);
  const [inspectedQuizQuestion, setInspectedQuizQuestion] = useState<{
    quizId: string;
    question: QuestionRecord;
  } | null>(null);

  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = useCallback((msg: string) => {
    if (!msg) return;
    setNoticeMessage(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNoticeMessage(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  // Synchronized 3-column Quiz Management View State
  const [managedQuizId, setManagedQuizId] = useState<string | null>(null);
  const [displayManagedQuizId, setDisplayManagedQuizId] = useState<string | null>(null);
  const [managedPrebuilt, setManagedPrebuilt] = useState<PreBuiltQuizSummary | null>(null);
  const [displayManagedPrebuilt, setDisplayManagedPrebuilt] =
    useState<PreBuiltQuizSummary | null>(null);
  const [adaptivePresetId, setAdaptivePresetId] = useState<AdaptivePresetId>('full');
  const [returnCardCueSeq, setReturnCardCueSeq] = useState(0);
  const [manageTransition, setManageTransition] = useState<{
    from: 'bank' | 'manage';
    to: 'bank' | 'manage';
    slid: boolean;
  } | null>(null);
  const manageTimerRef = useRef<number | null>(null);
  const manageRaf1Ref = useRef<number | null>(null);
  const manageRaf2Ref = useRef<number | null>(null);
  const managedQuizIdRef = useRef<string | null>(managedQuizId);
  managedQuizIdRef.current = managedQuizId;
  const managedPrebuiltRef = useRef<PreBuiltQuizSummary | null>(managedPrebuilt);
  managedPrebuiltRef.current = managedPrebuilt;

  const [quizTopicFilter, setQuizTopicFilter] = useState<QuizTopicFilter | null>(null);
  const [scrollToQuizQuestionRequest, setScrollToQuizQuestionRequest] = useState<{
    questionId: string;
    seq: number;
  } | null>(null);
  const [scrollToDisciplineRequest, setScrollToDisciplineRequest] = useState<{
    disciplineCode: string;
    seq: number;
  } | null>(null);
  const [activeAdaptiveDisciplineCode, setActiveAdaptiveDisciplineCode] = useState<string | null>(
    null,
  );
  const [activeQuizGroupId, setActiveQuizGroupId] = useState<string | null>(null);
  const activeQuizQuestionStore = useMemo(() => createActiveQuestionStore(), []);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [quizBuilderMode, setQuizBuilderMode] = useState<QuizSidebarMode>('myQuizzes');
  const isPrebuiltsMode = quizBuilderMode === 'prebuilts';
  const sidebarAutoCollapsedByPrebuiltsRef = useRef<boolean>(false);
  const handleQuizBuilderModeChange = useCallback(
    (mode: QuizSidebarMode) => {
      setQuizBuilderMode(mode);
      if (mode === 'prebuilts') {
        if (!sidebarCollapsed) {
          sidebarAutoCollapsedByPrebuiltsRef.current = true;
          setSidebarCollapsed(true);
        }
      } else if (sidebarAutoCollapsedByPrebuiltsRef.current) {
        sidebarAutoCollapsedByPrebuiltsRef.current = false;
        setSidebarCollapsed(false);
      }
    },
    [sidebarCollapsed],
  );
  const [quizSidebarCollapsed, setQuizSidebarCollapsed] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [mobileQuizBuilderOpen, setMobileQuizBuilderOpen] = useState<boolean>(false);

  const questionListRef = useRef<HTMLDivElement>(null);
  const scrollTopByModeRef = useRef<Record<SidebarMode, number>>({ explore: 0, search: 0 });
  const bankFocusStores = useMemo(
    () => ({
      explore: createActiveQuestionStore(),
      search: createActiveQuestionStore(),
    }),
    [],
  );

  // Refs bridging search & quiz actions without circular hook dependencies
  const setSemanticSearchHistoryRef = useRef<
    React.Dispatch<React.SetStateAction<import('@/components/FilterSidebar').SemanticSearchHistoryEntry[]>>
  >(() => {});
  const loadedQuestionsSourcesRef = useRef<{
    exploreQuestions: QuestionRecord[];
    searchQuestions: QuestionRecord[];
    semanticQuestions: QuestionRecord[];
  }>({ exploreQuestions: [], searchQuestions: [], semanticQuestions: [] });

  const quizActions = useEducatorQuizActions({
    manifest,
    displayManagedQuizId,
    displayManagedPrebuilt,
    isAdaptivePrebuiltFn: (p) => Boolean(p && isAdaptivePrebuilt(p)),
    setManagedQuizId,
    setInspectedQuizQuestion,
    setSemanticSearchHistory: useCallback((updater) => {
      setSemanticSearchHistoryRef.current(updater);
    }, []),
    setRemixModalState,
    showNotice,
    loadedQuestionsSourcesRef,
  });

  const searchState = useEducatorSearch({
    manifest,
    activeView,
    setActiveView,
    savedMarksById: quizActions.savedMarksById,
    questionListRef,
    scrollTopByModeRef,
  });

  setSemanticSearchHistoryRef.current = searchState.setSemanticSearchHistory;
  loadedQuestionsSourcesRef.current = {
    exploreQuestions: searchState.exploreQueryData.questions,
    searchQuestions: searchState.searchQueryData.questions,
    semanticQuestions: searchState.unfilteredSemanticResults.map((r) => r.question),
  };

  const sessionSync = useEducatorSessionSync({
    manifest,
    activeView,
    setActiveView,
    sidebarMode: searchState.sidebarMode,
    setSidebarMode: searchState.setSidebarMode,
    filtersByMode: searchState.filtersByMode,
    setFiltersByMode: searchState.setFiltersByMode,
    quizBuilderMode,
    setQuizBuilderMode,
    managedQuizId,
    setManagedQuizId,
    setDisplayManagedQuizId,
    managedPrebuilt,
    setManagedPrebuilt,
    setDisplayManagedPrebuilt,
    syncBackupOpen,
    setSyncBackupOpen,
    feedbackDrawerOpen,
    setFeedbackDrawerOpen,
    errataQuestion,
    setErrataQuestion,
    remixModalState,
    setRemixModalState,
    quizzes: quizActions.quizzes,
    activeQuizId: quizActions.activeQuizId,
    savedMarksById: quizActions.savedMarksById,
    remixesByParent: quizActions.remixesByParent,
    semanticSearchHistory: searchState.semanticSearchHistory,
    refreshWorkspace: quizActions.refreshWorkspace,
    setLocalGuestSnapshot: quizActions.setLocalGuestSnapshot,
    setLastLocalImportBatch: quizActions.setLastLocalImportBatch,
    showNotice,
  });

  useTelemetryLifecycle({
    viewKey: activeView,
    githubSession: sessionSync.githubSession,
    consentSyncReady: sessionSync.consentSyncReady,
  });

  const clearManageTransitionTimers = useCallback(() => {
    if (manageTimerRef.current !== null) {
      window.clearTimeout(manageTimerRef.current);
      manageTimerRef.current = null;
    }
    if (manageRaf1Ref.current !== null) {
      window.cancelAnimationFrame(manageRaf1Ref.current);
      manageRaf1Ref.current = null;
    }
    if (manageRaf2Ref.current !== null) {
      window.cancelAnimationFrame(manageRaf2Ref.current);
      manageRaf2Ref.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearManageTransitionTimers();
    };
  }, [clearManageTransitionTimers]);

  const startManageTransition = useCallback(
    (from: 'bank' | 'manage', to: 'bank' | 'manage') => {
      clearManageTransitionTimers();
      setManageTransition({ from, to, slid: false });
      manageRaf1Ref.current = window.requestAnimationFrame(() => {
        manageRaf1Ref.current = null;
        manageRaf2Ref.current = window.requestAnimationFrame(() => {
          manageRaf2Ref.current = null;
          setManageTransition((prev) => (prev ? { ...prev, slid: true } : null));
        });
      });
      manageTimerRef.current = window.setTimeout(() => {
        if (to === 'bank') {
          setDisplayManagedQuizId(null);
          setDisplayManagedPrebuilt(null);
        }
        setManageTransition(null);
        manageTimerRef.current = null;
      }, 340);
    },
    [clearManageTransitionTimers],
  );

  useEffect(() => {
    if (managedQuizId && !quizActions.quizzes.some((q) => q.id === managedQuizId)) {
      clearManageTransitionTimers();
      setManageTransition(null);
      setManagedQuizId(null);
      setDisplayManagedQuizId(null);
      setQuizTopicFilter(null);
      setScrollToQuizQuestionRequest(null);
    }
  }, [managedQuizId, quizActions.quizzes, clearManageTransitionTimers]);

  useEffect(() => {
    if (
      !quizTopicFilter ||
      quizActions.managedQuestionsLoading ||
      isAdaptivePrebuilt(displayManagedPrebuilt)
    ) {
      return;
    }
    if (
      quizActions.managedQuestions.length === 0 ||
      !quizActions.managedQuestions.some((q) =>
        questionMatchesTopicFilter(q, quizTopicFilter.key),
      )
    ) {
      setQuizTopicFilter(null);
    }
  }, [
    quizTopicFilter,
    quizActions.managedQuestions,
    quizActions.managedQuestionsLoading,
    displayManagedPrebuilt,
  ]);

  const handleManageQuizChange = useCallback(
    (nextQuizId: string | null) => {
      const prevQuizId = managedQuizIdRef.current;
      const prevPrebuilt = managedPrebuiltRef.current;
      if (nextQuizId === prevQuizId && (nextQuizId !== null || prevPrebuilt === null)) return;

      const wasManaging = prevQuizId !== null || prevPrebuilt !== null;
      if (nextQuizId !== null && !wasManaging) {
        if (questionListRef.current) {
          scrollTopByModeRef.current[searchState.sidebarModeRef.current] =
            questionListRef.current.scrollTop;
        }
        setDisplayManagedPrebuilt(null);
        setDisplayManagedQuizId(nextQuizId);
        setQuizTopicFilter(null);
        setScrollToQuizQuestionRequest(null);
        setScrollToDisciplineRequest(null);
        setReturnCardCueSeq((prev) => prev + 1);
        startManageTransition('bank', 'manage');
        setManagedPrebuilt(null);
        setManagedQuizId(nextQuizId);
        return;
      }

      if (nextQuizId === null && wasManaging) {
        setQuizTopicFilter(null);
        setScrollToQuizQuestionRequest(null);
        setScrollToDisciplineRequest(null);
        startManageTransition('manage', 'bank');
        setManagedPrebuilt(null);
        setManagedQuizId(null);
        return;
      }

      setDisplayManagedPrebuilt(null);
      setDisplayManagedQuizId(nextQuizId);
      setQuizTopicFilter(null);
      setScrollToQuizQuestionRequest(null);
      setScrollToDisciplineRequest(null);
      setManagedPrebuilt(null);
      setManagedQuizId(nextQuizId);
    },
    [startManageTransition, searchState.sidebarModeRef],
  );

  const handleManagePrebuiltChange = useCallback(
    (nextPrebuilt: PreBuiltQuizSummary | null) => {
      const prevQuizId = managedQuizIdRef.current;
      const prevPrebuilt = managedPrebuiltRef.current;
      if (
        (nextPrebuilt?.id ?? null) === (prevPrebuilt?.id ?? null) &&
        (nextPrebuilt !== null || prevQuizId === null)
      ) {
        return;
      }

      const wasManaging = prevQuizId !== null || prevPrebuilt !== null;
      if (nextPrebuilt !== null) {
        setAdaptivePresetId(nextPrebuilt.adaptiveConfig?.defaultPresetId ?? 'full');
      }

      if (nextPrebuilt !== null && !wasManaging) {
        if (questionListRef.current) {
          scrollTopByModeRef.current[searchState.sidebarModeRef.current] =
            questionListRef.current.scrollTop;
        }
        setDisplayManagedQuizId(null);
        setDisplayManagedPrebuilt(nextPrebuilt);
        setQuizTopicFilter(null);
        setScrollToQuizQuestionRequest(null);
        setScrollToDisciplineRequest(null);
        setReturnCardCueSeq((prev) => prev + 1);
        startManageTransition('bank', 'manage');
        setManagedQuizId(null);
        setManagedPrebuilt(nextPrebuilt);
        return;
      }

      if (nextPrebuilt === null && wasManaging) {
        setQuizTopicFilter(null);
        setScrollToQuizQuestionRequest(null);
        setScrollToDisciplineRequest(null);
        startManageTransition('manage', 'bank');
        setManagedQuizId(null);
        setManagedPrebuilt(null);
        return;
      }

      setDisplayManagedQuizId(null);
      setDisplayManagedPrebuilt(nextPrebuilt);
      setQuizTopicFilter(null);
      setScrollToQuizQuestionRequest(null);
      setScrollToDisciplineRequest(null);
      setManagedQuizId(null);
      setManagedPrebuilt(nextPrebuilt);
    },
    [startManageTransition, searchState.sidebarModeRef],
  );

  const handleInspectAdaptiveDiscipline = useCallback(
    (disciplineCode: string, closeMobileModal = false) => {
      if (closeMobileModal) {
        setMobileQuizBuilderOpen(false);
      }
      if (quizTopicFilter && quizTopicFilter.key !== `disc:${disciplineCode}`) {
        setQuizTopicFilter(null);
      }
      setScrollToDisciplineRequest((prev) => ({
        disciplineCode,
        seq: (prev?.seq ?? 0) + 1,
      }));
    },
    [quizTopicFilter],
  );

  const handleInspectManagedQuestion = useCallback(
    (_quizId: string, question: QuestionRecord, closeMobileModal = false) => {
      if (closeMobileModal) {
        setMobileQuizBuilderOpen(false);
      }
      if (quizTopicFilter && !questionMatchesTopicFilter(question, quizTopicFilter.key)) {
        setQuizTopicFilter(null);
      }
      setScrollToQuizQuestionRequest((prev) => ({
        questionId: question.id,
        seq: (prev?.seq ?? 0) + 1,
      }));
    },
    [quizTopicFilter],
  );

  const delivery = useEducatorPrebuiltAndDelivery({
    manifest,
    authRestored: sessionSync.authRestored,
    adaptivePresetId,
    setActiveView,
    setQuizSidebarCollapsed,
    setMobileQuizBuilderOpen,
    handleManageQuizChange,
    handleManagePrebuiltChange,
    refreshWorkspace: quizActions.refreshWorkspace,
    showNotice,
  });

  const isManagingQuiz = managedQuizId !== null || managedPrebuilt !== null;
  const isManageTransitioning = manageTransition !== null;
  const showBankPane = !isManagingQuiz || isManageTransitioning;
  const showQuizPane = isManagingQuiz || isManageTransitioning;
  const manageTrackView: 'bank' | 'manage' = manageTransition
    ? manageTransition.slid
      ? manageTransition.to
      : manageTransition.from
    : isManagingQuiz
      ? 'manage'
      : 'bank';

  if (manifestError) {
    return (
      <EducatorManifestErrorView
        manifestError={manifestError}
        quizCount={quizActions.quizzes.length}
        activeQuizQuestionCount={quizActions.activeQuiz?.questionIds.length ?? 0}
        backupStatus={quizActions.backupStatus}
        githubSession={sessionSync.githubSession}
        githubAuthBusy={sessionSync.githubAuthBusy}
        theme={theme}
        toggleTheme={toggleTheme}
        setSyncBackupOpen={setSyncBackupOpen}
        refreshWorkspace={quizActions.refreshWorkspace}
        setActiveView={setActiveView}
        feedbackDrawerOpen={feedbackDrawerOpen}
        setFeedbackDrawerOpen={setFeedbackDrawerOpen}
        telemetrySettingsOpen={telemetrySettingsOpen}
        setTelemetrySettingsOpen={setTelemetrySettingsOpen}
        syncStatusLabel={sessionSync.syncStatusLabel}
        handleGitHubLogout={sessionSync.handleGitHubLogout}
        handleClearLocalData={sessionSync.handleClearLocalData}
        handleGitHubSessionChange={sessionSync.handleGitHubSessionChange}
        localOnlyModalOpen={sessionSync.localOnlyModalOpen}
        setLocalOnlyModalOpen={sessionSync.setLocalOnlyModalOpen}
        showNotice={showNotice}
      />
    );
  }

  const isExploreView = !(activeView === 'practice' && delivery.practiceSession);

  return (
    <div
      className={
        isExploreView
          ? 'flex h-screen flex-col overflow-hidden bg-[var(--bg-primary)]'
          : 'min-h-screen bg-[var(--bg-primary)] flex flex-col'
      }
    >
      <Navbar
        manifest={manifest}
        activeView={activeView}
        activeSemanticShardCount={searchState.activeSemanticShards.length}
        quizCount={quizActions.quizzes.length}
        activeQuizQuestionCount={quizActions.activeQuizDeliveredCount}
        backupStatus={quizActions.backupStatus}
        githubSession={sessionSync.githubSession}
        githubAuthBusy={sessionSync.githubAuthBusy}
        githubUsername={sessionSync.githubSession?.username ?? null}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSelectView={(v) => setActiveView(v)}
        onOpenSemanticModal={() => searchState.openSemanticModal()}
        onOpenSyncBackup={() => setSyncBackupOpen(true)}
        onWorkspaceChanged={quizActions.refreshWorkspace}
        onOpenCourses={() => setActiveView('courses')}
        onOpenFeedback={() => setFeedbackDrawerOpen(true)}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        settingsModalOpen={telemetrySettingsOpen}
        syncStatusLabel={sessionSync.syncStatusLabel}
        onGitHubLogin={(options) => {
          if (sessionSync.githubSession) {
            setSyncBackupOpen(true);
            return;
          }
          if (getGitHubConfig().isOAuthConfigured) {
            void startGitHubOAuthFlow({
              ...options,
              onError: (msg) => {
                showNotice(msg);
                setFeedbackDrawerOpen(true);
              },
            });
          } else {
            setFeedbackDrawerOpen(true);
          }
        }}
        onGitHubLogout={(options) => {
          void sessionSync.handleGitHubLogout(options);
        }}
        onClearLocalData={sessionSync.handleClearLocalData}
        onOpenMobileQuizBuilder={() => setMobileQuizBuilderOpen(true)}
        onNotice={showNotice}
        localOnlyOpen={sessionSync.localOnlyModalOpen}
        onLocalOnlyOpenChange={sessionSync.setLocalOnlyModalOpen}
      />

      {activeView === 'courses' ||
      (activeView === 'adaptive' && delivery.adaptiveSession && manifest) ||
      delivery.preparingPractice ||
      (activeView === 'practice' && delivery.practiceSession) ? (
        <EducatorDeliveryView
          activeView={activeView}
          setActiveView={setActiveView}
          manifest={manifest}
          githubSession={sessionSync.githubSession}
          setGithubSession={sessionSync.setGithubSession}
          githubAuthBusy={sessionSync.githubAuthBusy}
          setLocalOnlyModalOpen={sessionSync.setLocalOnlyModalOpen}
          adaptiveSession={delivery.adaptiveSession}
          setAdaptiveSession={delivery.setAdaptiveSession}
          preparingPractice={delivery.preparingPractice}
          setPreparingPractice={delivery.setPreparingPractice}
          practiceSession={delivery.practiceSession}
          setPracticeSession={delivery.setPracticeSession}
          quizzesRef={quizActions.quizzesRef}
          refreshQuizzesOnly={quizActions.refreshQuizzesOnly}
          showNotice={showNotice}
        />
      ) : (
        <EducatorExploreWorkspace
          manifest={manifest}
          activeView={activeView}
          sidebarCollapsed={sidebarCollapsed}
          setSidebarCollapsed={setSidebarCollapsed}
          sidebarAutoCollapsedByPrebuiltsRef={sidebarAutoCollapsedByPrebuiltsRef}
          quizSidebarCollapsed={quizSidebarCollapsed}
          setQuizSidebarCollapsed={setQuizSidebarCollapsed}
          mobileFiltersOpen={mobileFiltersOpen}
          setMobileFiltersOpen={setMobileFiltersOpen}
          mobileQuizBuilderOpen={mobileQuizBuilderOpen}
          setMobileQuizBuilderOpen={setMobileQuizBuilderOpen}
          isPrebuiltsMode={isPrebuiltsMode}
          handleQuizBuilderModeChange={handleQuizBuilderModeChange}
          isManagingQuiz={isManagingQuiz}
          isManageTransitioning={isManageTransitioning}
          showBankPane={showBankPane}
          showQuizPane={showQuizPane}
          manageTransitionSlid={Boolean(manageTransition?.slid)}
          manageTrackView={manageTrackView}
          clearManageTransitionTimers={clearManageTransitionTimers}
          onEndManageTransition={(toBank) => {
            if (toBank) {
              setDisplayManagedQuizId(null);
            }
            setManageTransition(null);
          }}
          questionListRef={questionListRef}
          scrollTopByModeRef={scrollTopByModeRef}
          bankFocusStores={bankFocusStores}
          activeBankFocusStore={bankFocusStores[searchState.sidebarMode]}
          sidebarMode={searchState.sidebarMode}
          sidebarModeRef={searchState.sidebarModeRef}
          setSidebarMode={searchState.setSidebarMode}
          filters={searchState.filters}
          filtersByMode={searchState.filtersByMode}
          setExploreFilters={searchState.setExploreFilters}
          setSearchFilters={searchState.setSearchFilters}
          updateExploreFilters={searchState.updateExploreFilters}
          updateSearchFilters={searchState.updateSearchFilters}
          updateFilters={searchState.updateFilters}
          resetFilters={searchState.resetFilters}
          exploreQueryData={searchState.exploreQueryData}
          searchQueryData={searchState.searchQueryData}
          activeModeData={searchState.activeModeData}
          benchmarkCounts={searchState.benchmarkCounts}
          benchmarkCatalog={searchState.benchmarkCatalog}
          questionBenchmarks={searchState.questionBenchmarks}
          searchVocabulary={searchState.searchVocabulary}
          ensureTopicFacets={searchState.ensureTopicFacets}
          activeSemanticShards={searchState.activeSemanticShards}
          unloadedSelectedShards={searchState.unloadedSelectedShards}
          semanticPrompt={searchState.semanticPrompt}
          semanticLoading={searchState.semanticLoading}
          semanticError={searchState.semanticError}
          semanticBankCounts={searchState.semanticBankCounts}
          semanticSearchHistory={searchState.semanticSearchHistory}
          activeSemanticHistoryId={searchState.activeSemanticHistoryId}
          isSemanticActive={searchState.isSemanticActive}
          hasSearchSemantic={searchState.hasSearchSemantic}
          semanticResults={searchState.semanticResults}
          semanticQuestionRanges={searchState.semanticQuestionRanges}
          semanticRawTotal={searchState.semanticRawTotal}
          semanticVisibleCount={searchState.semanticVisibleCount}
          setSemanticVisibleCount={searchState.setSemanticVisibleCount}
          semanticLoadTimeMs={searchState.semanticLoadTimeMs}
          unfilteredSemanticVariantIdsByRep={searchState.unfilteredSemanticVariantIdsByRep}
          openSemanticModal={searchState.openSemanticModal}
          handleSubmitSemanticPrompt={searchState.handleSubmitSemanticPrompt}
          handleClearSemanticPrompt={searchState.handleClearSemanticPrompt}
          handleClearKeywordSearch={searchState.handleClearKeywordSearch}
          handleRestoreSemanticHistory={searchState.handleRestoreSemanticHistory}
          setSemanticLogModalOpen={searchState.setSemanticLogModalOpen}
          exploreRunId={searchState.exploreRunId}
          exploreCompleteMs={searchState.exploreCompleteMs}
          exploreStartedAtRef={searchState.exploreStartedAtRef}
          isExploreModeLoading={searchState.isExploreModeLoading}
          searchRunId={searchState.searchRunId}
          searchCompleteMs={searchState.searchCompleteMs}
          searchStartedAtRef={searchState.searchStartedAtRef}
          displayedItems={searchState.displayedItems}
          globalReveal={quizActions.globalReveal}
          handleToggleGlobalReveal={quizActions.handleToggleGlobalReveal}
          quizzes={quizActions.quizzes}
          activeQuiz={quizActions.activeQuiz}
          savedMarksById={quizActions.savedMarksById}
          getSavedMark={quizActions.getSavedMark}
          remixesByParent={quizActions.remixesByParent}
          backupStatus={quizActions.backupStatus}
          displayManagedQuiz={quizActions.displayManagedQuiz}
          displayManagedPrebuilt={displayManagedPrebuilt}
          managedQuizId={managedQuizId}
          managedPrebuilt={managedPrebuilt}
          managedQuestions={quizActions.managedQuestions}
          managedQuestionsLoading={quizActions.managedQuestionsLoading}
          quizTopicFilter={quizTopicFilter}
          setQuizTopicFilter={setQuizTopicFilter}
          adaptivePresetId={adaptivePresetId}
          setAdaptivePresetId={setAdaptivePresetId}
          cloningStaticCopy={delivery.cloningStaticCopy}
          returnCardCueSeq={returnCardCueSeq}
          scrollToQuizQuestionRequest={scrollToQuizQuestionRequest}
          scrollToDisciplineRequest={scrollToDisciplineRequest}
          activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
          setActiveAdaptiveDisciplineCode={setActiveAdaptiveDisciplineCode}
          activeQuizGroupId={activeQuizGroupId}
          setActiveQuizGroupId={setActiveQuizGroupId}
          activeQuizQuestionStore={activeQuizQuestionStore}
          handleManageQuizChange={handleManageQuizChange}
          handleManagePrebuiltChange={handleManagePrebuiltChange}
          handleInspectAdaptiveDiscipline={handleInspectAdaptiveDiscipline}
          handleInspectManagedQuestion={handleInspectManagedQuestion}
          handleSelectActiveQuiz={quizActions.handleSelectActiveQuiz}
          handleCreateQuizInline={quizActions.handleCreateQuizInline}
          handlePracticePrebuilt={delivery.handlePracticePrebuilt}
          handleClonePrebuilt={delivery.handleClonePrebuilt}
          handleCloneQuiz={delivery.handleCloneQuiz}
          handleRenameQuizInline={quizActions.handleRenameQuizInline}
          handleDeleteQuizInline={quizActions.handleDeleteQuizInline}
          handleAddToQuiz={quizActions.handleAddToQuiz}
          handleRemoveFromQuiz={quizActions.handleRemoveFromQuiz}
          handleQuickCreateAndAdd={quizActions.handleQuickCreateAndAdd}
          handleUpdateMark={quizActions.handleUpdateMark}
          setErrataQuestion={setErrataQuestion}
          handleOpenRemix={quizActions.handleOpenRemix}
          handleDeleteRemix={quizActions.handleDeleteRemix}
          handleReorderQuizQuestion={quizActions.handleReorderQuizQuestion}
          handleAddQuizSection={quizActions.handleAddQuizSection}
          handleUpdateQuizSection={quizActions.handleUpdateQuizSection}
          handleDeleteQuizSection={quizActions.handleDeleteQuizSection}
          handleAddQuizGroup={quizActions.handleAddQuizGroup}
          handleUpdateQuizGroup={quizActions.handleUpdateQuizGroup}
          handleDeleteQuizGroup={quizActions.handleDeleteQuizGroup}
          handleMoveQuizQuestion={quizActions.handleMoveQuizQuestion}
          handleMoveQuizGroup={quizActions.handleMoveQuizGroup}
          handleMoveQuizSection={quizActions.handleMoveQuizSection}
          handleReorderQuizContainerItem={quizActions.handleReorderQuizContainerItem}
          handleBulkGroupQuestions={quizActions.handleBulkGroupQuestions}
          handleBulkMoveQuestionsToSection={quizActions.handleBulkMoveQuestionsToSection}
          handleAddVariantsToGroup={quizActions.handleAddVariantsToGroup}
          handleConvertPoolGroupToFixed={quizActions.handleConvertPoolGroupToFixed}
          handlePreviewQuiz={delivery.handlePreviewQuiz}
          githubSession={sessionSync.githubSession}
          githubAuthBusy={sessionSync.githubAuthBusy}
          setLocalOnlyModalOpen={sessionSync.setLocalOnlyModalOpen}
          showNotice={showNotice}
          refreshWorkspace={quizActions.refreshWorkspace}
        />
      )}

      <EducatorModals
        manifest={manifest}
        githubSession={sessionSync.githubSession}
        backupStatus={quizActions.backupStatus}
        quizzes={quizActions.quizzes}
        activeQuiz={quizActions.activeQuiz}
        savedMarksById={quizActions.savedMarksById}
        getSavedMark={quizActions.getSavedMark}
        remixesByParent={quizActions.remixesByParent}
        globalReveal={quizActions.globalReveal}
        handleToggleGlobalReveal={quizActions.handleToggleGlobalReveal}
        semanticModalOpen={searchState.semanticModalOpen}
        setSemanticModalOpen={searchState.setSemanticModalOpen}
        modalPreselectShards={searchState.modalPreselectShards}
        setModalPreselectShards={searchState.setModalPreselectShards}
        modalInitialPrompt={searchState.modalInitialPrompt}
        activeSemanticShards={searchState.activeSemanticShards}
        setActiveSemanticShards={searchState.setActiveSemanticShards}
        setSemanticPrompt={searchState.setSemanticPrompt}
        setUnfilteredSemanticResults={searchState.setUnfilteredSemanticResults}
        setUnfilteredSemanticRanges={searchState.setUnfilteredSemanticRanges}
        setActiveView={setActiveView}
        handleSubmitSemanticPrompt={searchState.handleSubmitSemanticPrompt}
        updateFilters={searchState.updateFilters}
        syncBackupOpen={syncBackupOpen}
        setSyncBackupOpen={setSyncBackupOpen}
        handleGitHubSessionChange={sessionSync.handleGitHubSessionChange}
        refreshWorkspace={quizActions.refreshWorkspace}
        showNotice={showNotice}
        localGuestSnapshot={quizActions.localGuestSnapshot}
        lastLocalImportBatch={quizActions.lastLocalImportBatch}
        localImportModalOpen={sessionSync.localImportModalOpen}
        setLocalImportModalOpen={sessionSync.setLocalImportModalOpen}
        localImportBusy={sessionSync.localImportBusy}
        handleImportLocalData={sessionSync.handleImportLocalData}
        handleUndoLocalImport={sessionSync.handleUndoLocalImport}
        handleClearLocalData={sessionSync.handleClearLocalData}
        semanticLogModalOpen={searchState.semanticLogModalOpen}
        setSemanticLogModalOpen={searchState.setSemanticLogModalOpen}
        semanticSearchHistory={searchState.semanticSearchHistory}
        isSemanticActive={searchState.isSemanticActive}
        hasSearchKeyword={searchState.activeModeData.hasSearchKeyword}
        activeSemanticHistoryId={searchState.activeSemanticHistoryId}
        handleRestoreSemanticHistory={searchState.handleRestoreSemanticHistory}
        handleToggleSemanticLock={searchState.handleToggleSemanticLock}
        handleDeleteSemanticHistory={searchState.handleDeleteSemanticHistory}
        handleClearUnlockedSemanticHistory={searchState.handleClearUnlockedSemanticHistory}
        handleToggleSemanticQuizLink={searchState.handleToggleSemanticQuizLink}
        handleUpdateSemanticNote={searchState.handleUpdateSemanticNote}
        inspectedQuizQuestion={inspectedQuizQuestion}
        setInspectedQuizQuestion={setInspectedQuizQuestion}
        handleReorderQuizQuestion={quizActions.handleReorderQuizQuestion}
        handleAddToQuiz={quizActions.handleAddToQuiz}
        handleRemoveFromQuiz={quizActions.handleRemoveFromQuiz}
        handleQuickCreateAndAdd={quizActions.handleQuickCreateAndAdd}
        handleUpdateMark={quizActions.handleUpdateMark}
        handleOpenRemix={quizActions.handleOpenRemix}
        handleDeleteRemix={quizActions.handleDeleteRemix}
        feedbackDrawerOpen={feedbackDrawerOpen}
        setFeedbackDrawerOpen={setFeedbackDrawerOpen}
        errataQuestion={errataQuestion}
        setErrataQuestion={setErrataQuestion}
        remixModalState={remixModalState}
        setRemixModalState={setRemixModalState}
        refreshRemixesOnly={quizActions.refreshRemixesOnly}
        noticeMessage={noticeMessage}
        setNoticeMessage={setNoticeMessage}
        telemetrySettingsOpen={telemetrySettingsOpen}
        setTelemetrySettingsOpen={setTelemetrySettingsOpen}
      />
    </div>
  );
}

export default EducatorApp;

import React, {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useThemePreference } from '@/hooks/useThemePreference';
import { useTelemetryLifecycle } from '@/hooks/useTelemetryLifecycle';
import { TelemetryConsentBanner } from '@/components/TelemetryConsentBanner';
import { TelemetrySettingsModal } from '@/components/TelemetrySettingsModal';
import {
  AlertCircle,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  Database,
  X,
} from 'lucide-react';
import {
  FilterSidebar,
  type SemanticBankCounts,
  type SemanticSearchHistoryEntry,
  type SidebarMode,
  TopicsFilterSummaryCard,
} from '@/components/FilterSidebar';
import { Navbar } from '@/components/Navbar';
import { QueryStatusLabel } from '@/components/QueryStatusLabel';
import { QuestionCard, QuestionCardListLayoutProvider, type QuestionCardProps } from '@/components/QuestionCard';
import {
  QuizBuilderSidebar,
  type QuizSidebarMode,
} from '@/components/QuizBuilderSidebar';
import { QuizQuestionsPanel } from '@/components/QuizQuestionsPanel';
import { createActiveQuestionStore, type ActiveQuestionStore } from '@/lib/activeQuestionStore';
import { doesAscpPathMatchShard } from '@/lib/topicHierarchyMatch';
import {
  QuizReturnCard,
  QuizTopicBreakdown,
  questionMatchesTopicFilter,
  type QuizTopicFilter,
} from '@/components/QuizTopicBreakdown';
import {
  ASSESSMENT_PREPARE_HOLD_MS,
  AssessmentDeliveryLayout,
  AssessmentPreparingCard,
} from '@/components/AssessmentDeliveryShell';
import { SearchingPlaceholderList } from '@/components/SearchingPlaceholderList';
import { TopicSelectionPromptCarousel } from '@/components/TopicSelectionPromptCarousel';

const AdaptiveExamView = lazy(() =>
  import('@/components/AdaptiveExamView').then((m) => ({ default: m.AdaptiveExamView })),
);
const StudentPracticeView = lazy(() =>
  import('@/components/StudentPracticeView').then((m) => ({ default: m.StudentPracticeView })),
);
const PrebuiltAdaptiveQuestionsPanel = lazy(() =>
  import('@/components/PrebuiltAdaptiveQuestionsPanel').then((m) => ({
    default: m.PrebuiltAdaptiveQuestionsPanel,
  })),
);
const SyncBackupModal = lazy(() =>
  import('@/components/SyncBackupModal').then((m) => ({ default: m.SyncBackupModal })),
);
const SemanticSearchModal = lazy(() =>
  import('@/components/SemanticSearchModal').then((m) => ({ default: m.SemanticSearchModal })),
);
const SemanticSearchLogModal = lazy(() =>
  import('@/components/SemanticSearchLogModal').then((m) => ({
    default: m.SemanticSearchLogModal,
  })),
);
const QuizQuestionPreviewModal = lazy(() =>
  import('@/components/QuizQuestionPreviewModal').then((m) => ({
    default: m.QuizQuestionPreviewModal,
  })),
);
const FeedbackDrawer = lazy(() =>
  import('@/components/FeedbackDrawer').then((m) => ({ default: m.FeedbackDrawer })),
);
const LocalImportModal = lazy(() =>
  import('@/components/LocalImportModal').then((m) => ({ default: m.LocalImportModal })),
);
const QuestionErrataModal = lazy(() =>
  import('@/components/QuestionErrataModal').then((m) => ({ default: m.QuestionErrataModal })),
);
const QuestionRemixModal = lazy(() =>
  import('@/components/QuestionRemixModal').then((m) => ({ default: m.QuestionRemixModal })),
);
const CoursesLearnersView = lazy(() =>
  import('@/components/courses/CoursesLearnersView').then((m) => ({
    default: m.CoursesLearnersView,
  })),
);
import { OverflowBlurScrollArea } from '@/components/ui/OverflowBlurScrollArea';
import { Select } from '@/components/ui/Select';
import { TruncatedTextTooltip } from '@/components/ui/TruncatedTextTooltip';
import { Button, Card, Skeleton } from '@/components/ui/primitives';
import { getDataBaseUrl } from '@/config/dataSource';
import { getGitHubConfig } from '@/config/github';
import { useModeQueryData } from '@/hooks/useModeQueryData';
import {
  clearLocalGuestWorkspace,
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  type QuestionRating,
  type QuizWorkspaceRecord,
  type RemixedQuestionRecord,
  type SavedQuestionRecord,
} from '@/lib/db';
import { isAdaptivePrebuilt } from '@/lib/adaptiveCatalog';
import { fetchQuestionsByIds, resolveCandidateShards } from '@/lib/duckdb';
import {
  buildStructureFromAdaptivePrebuilt,
  materializeQuizStructureForDelivery,
  samplePoolGroupQuestionIds,
} from '@/lib/poolGroupSampler';
import {
  fetchPrebuiltFromGist,
} from '@/lib/githubApi';
import { subscribeAdaptiveAttemptsChanged } from '@/lib/adaptiveStore';
import {
  clearOAuthReturnSnapshot,
  peekOAuthReturnSnapshot,
  readEducatorViewFromUrl,
  registerOAuthReturnSnapshotProvider,
  restoreUrlFromOAuthSnapshot,
  syncEducatorViewToUrl,
  type EducatorOpenModalSnapshot,
} from '@/lib/authReturnState';
import {
  completeGitHubOAuthCallback,
  getUserScopeKey,
  restoreGitHubSession,
  signOutGitHub,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import {
  getLastLocalImportBatch,
  importSelectedLocalDataToActiveUser,
  inspectLocalGuestWorkspace,
  isFromCurrentLocalSession,
  undoLastLocalImport,
  type LastLocalImportBatch,
  type LocalGuestSnapshot,
  type LocalImportSelection,
} from '@/lib/localImport';
import {
  fetchEducatorWorkspace,
  fetchLearnerProfile,
  fetchQuestionBenchmarkCatalog,
  fetchQuestionBenchmarks,
  isLearnerApiConfigured,
  saveEducatorWorkspace,
  updateLearnerSettings,
  type QuestionBenchmark,
  type QuestionBenchmarkCatalogResponse,
} from '@/lib/learnerApi';
import {
  reconcileTelemetryConsentFromRemote,
  subscribeTelemetryPrefs,
} from '@/lib/telemetryStore';
import {
  getEmpiricalDifficultyTier,
  matchesDiscriminationFilter,
} from '@/lib/psychometrics';
import { VocabularyIndex } from '@/lib/fuzzySearch';
import type { HybridRankedItem } from '@/lib/hybridRanker';
import { fetchManifest, fetchPrebuiltCatalog, fetchVocabulary } from '@/lib/manifest';
import {
  clonePrebuiltToWorkspace,
  parsePrebuiltLocationHash,
  type PrebuiltSharePayload,
} from '@/lib/prebuiltShare';
import {
  EMPTY_BANK_SELECTION,
  EMPTY_BLOOM_SELECTION,
  setSearchVocabulary,
} from '@/lib/queryBuilder';
import {
  addQuestionsToQuiz,
  addQuizGroup,
  addQuizSection,
  buildMarkQueryConstraint,
  bulkGroupQuizQuestions,
  bulkMoveQuizQuestionsToSection,
  recordQuizTopicCodes,
  clearUnlockedSemanticSearchHistory,
  convertPoolGroupToFixed,
  createQuiz,
  deleteQuiz,
  deleteQuizGroup,
  deleteQuizSection,
  deleteSemanticSearchHistory,
  exportWorkspacePayload,
  getActiveQuizId,
  getBackupStatus,
  importWorkspacePayload,
  listQuizzes,
  listSavedQuestions,
  listSemanticSearchHistory,
  makeUniqueQuizName,
  moveQuizGroup,
  moveQuizQuestion,
  moveQuizSection,
  removeQuestionFromQuiz,
  renameQuiz,
  reorderQuizContainerItem,
  reorderQuizQuestion,
  setActiveQuizId as persistActiveQuizId,
  updateQuestionMark,
  updateQuizGroup,
  updateQuizSection,
  upsertSemanticSearchHistory,
  type BackupStatus,
} from '@/lib/quizStore';
import {
  findGroupNode,
  getQuizDeliveredAndPoolCounts,
  hasPoolBackedGroups,
  type QuizAddTarget,
  type QuizContainerRef,
  type QuizStructure,
} from '@/lib/quizStructure';
import { deleteRemixedQuestion, listAllRemixes } from '@/lib/remixStore';
import { runHybridSemanticSearch } from '@/lib/semanticClient';
import { getAutoUnlockCachedShardIds } from '@/lib/shardCache';
import { cn } from '@/lib/utils';
import { buildQuestionRanges, type QuestionRange } from '@/lib/variantGrouping';
import {
  DEFAULT_FILTERS,
  type AdaptiveMode,
  type AdaptivePresetId,
  type FilterState,
  type ManifestData,
  type PreBuiltQuizSummary,
  type QuestionRecord,
  type SortOption,
} from '@/types/question';

const EMPTY_REMIXES: RemixedQuestionRecord[] = [];

const BankQuestionPositionLabel = memo(function BankQuestionPositionLabel({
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

const SubscribedBankQuestionCard = memo(function SubscribedBankQuestionCard({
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

export function EducatorApp(): React.ReactElement {
  const { theme, toggleTheme } = useThemePreference({
    storageKey: 'oer_theme',
    legacyStorageKey: 'mls_oer_theme',
  });

  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [searchVocabulary, setSearchVocabularyState] = useState<VocabularyIndex | null>(null);

  const [activeView, setActiveView] = useState<'explore' | 'practice' | 'adaptive' | 'courses'>(
    () => readEducatorViewFromUrl(),
  );
  const urlViewSyncedOnceRef = useRef<boolean>(false);
  const pendingRestorePrebuiltIdRef = useRef<string | null>(null);
  const pendingRestoreErrataIdRef = useRef<string | null>(null);
  const pendingRestoreRemixRef = useRef<{
    sourceQuestionId: string | null;
    parentQuestionId: string | null;
    editingRemixId: string | null;
  } | null>(null);
  const [pendingRestoreTick, setPendingRestoreTick] = useState<number>(0);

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
  const [syncBackupOpen, setSyncBackupOpen] = useState<boolean>(false);
  const [syncStatusLabel, setSyncStatusLabel] = useState<string | null>(null);
  const [adaptiveRevision, setAdaptiveRevision] = useState<number>(0);
  const workspaceHydratedRef = useRef<boolean>(false);
  const lastSyncedWorkspaceSigRef = useRef<string | null>(null);
  const lastPushedConsentTsRef = useRef<string | null>(null);
  const autoSyncInFlightRef = useRef<boolean>(false);
  const autoSyncFailedSigRef = useRef<string | null>(null);
  const [telemetrySettingsOpen, setTelemetrySettingsOpen] = useState<boolean>(false);

  // Phase 4: Multi-Quiz & Marks State (IndexedDB)
  const [quizzes, setQuizzes] = useState<QuizWorkspaceRecord[]>([]);
  const quizzesRef = useRef<QuizWorkspaceRecord[]>(quizzes);
  quizzesRef.current = quizzes;
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [savedMarksById, setSavedMarksById] = useState<Map<string, SavedQuestionRecord>>(
    () => new Map(),
  );
  const savedMarksByIdRef = useRef<Map<string, SavedQuestionRecord>>(savedMarksById);
  savedMarksByIdRef.current = savedMarksById;
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);

  // Pre-Built & Practice Routing State
  const [practiceSession, setPracticeSession] = useState<{
    title: string;
    subtitle?: string;
    questions: QuestionRecord[];
    structure?: QuizStructure;
    customPoints?: Record<string, number>;
    isEducatorPreview?: boolean;
    returnView?: 'explore';
  } | null>(null);
  const [preparingPractice, setPreparingPractice] = useState<{
    title: string;
    progress: number | null;
    error: string | null;
    returnView: 'explore' | 'courses';
    retry: () => void;
  } | null>(null);
  const [adaptiveSession, setAdaptiveSession] = useState<{
    catalogItem: PreBuiltQuizSummary;
    presetId?: AdaptivePresetId;
    initialMode?: AdaptiveMode;
    initialQuestionCount?: number;
    autoStart?: boolean;
    isEducatorPreview?: boolean;
    returnView: 'explore' | 'courses';
  } | null>(null);
  const [inspectedQuizQuestion, setInspectedQuizQuestion] = useState<{
    quizId: string;
    question: QuestionRecord;
  } | null>(null);

  // Synchronized 3-column Quiz Management View State
  const [managedQuizId, setManagedQuizId] = useState<string | null>(null);
  const [displayManagedQuizId, setDisplayManagedQuizId] = useState<string | null>(null);
  const [managedPrebuilt, setManagedPrebuilt] = useState<PreBuiltQuizSummary | null>(null);
  const [displayManagedPrebuilt, setDisplayManagedPrebuilt] = useState<PreBuiltQuizSummary | null>(
    null,
  );
  const [adaptivePresetId, setAdaptivePresetId] = useState<AdaptivePresetId>('full');
  const [cloningStaticCopy, setCloningStaticCopy] = useState(false);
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
  const [managedQuestions, setManagedQuestions] = useState<QuestionRecord[]>([]);
  const [managedQuestionsLoading, setManagedQuestionsLoading] = useState<boolean>(false);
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

  // Phase 5: GitHub Auth, Feedback Drawer & Errata Modal State
  const [githubSession, setGithubSession] = useState<GitHubSession | null>(null);

  useTelemetryLifecycle({
    viewKey: activeView,
    githubSession,
  });
  const [githubAuthBusy, setGithubAuthBusy] = useState<boolean>(false);
  const [localOnlyModalOpen, setLocalOnlyModalOpen] = useState<boolean>(false);
  const [localGuestSnapshot, setLocalGuestSnapshot] = useState<LocalGuestSnapshot | null>(null);
  const [localImportModalOpen, setLocalImportModalOpen] = useState<boolean>(false);
  const [localImportBusy, setLocalImportBusy] = useState<boolean>(false);
  const [lastLocalImportBatch, setLastLocalImportBatch] = useState<LastLocalImportBatch | null>(
    null,
  );
  const [feedbackDrawerOpen, setFeedbackDrawerOpen] = useState<boolean>(false);
  const [errataQuestion, setErrataQuestion] = useState<QuestionRecord | null>(null);

  // Explorer Query State (independent filter states for Explore vs Search modes)
  const [sidebarMode, setSidebarMode] = useState<'explore' | 'search'>('explore');
  const sidebarModeRef = useRef<SidebarMode>(sidebarMode);
  sidebarModeRef.current = sidebarMode;
  const [filtersByMode, setFiltersByMode] = useState<{
    explore: FilterState;
    search: FilterState;
  }>({
    explore: DEFAULT_FILTERS,
    search: DEFAULT_FILTERS,
  });
  const filters = filtersByMode[sidebarMode];
  const setExploreFilters = useCallback((updater: React.SetStateAction<FilterState>) => {
    setFiltersByMode((prev) => ({
      ...prev,
      explore: typeof updater === 'function' ? updater(prev.explore) : updater,
    }));
  }, []);
  const setSearchFilters = useCallback((updater: React.SetStateAction<FilterState>) => {
    setFiltersByMode((prev) => ({
      ...prev,
      search: typeof updater === 'function' ? updater(prev.search) : updater,
    }));
  }, []);
  const [semanticLoadTimeMs, setSemanticLoadTimeMs] = useState<number | null>(null);
  const [searchRunId, setSearchRunId] = useState<number>(0);
  const [searchCompleteMs, setSearchCompleteMs] = useState<number | null>(null);
  const searchStartedAtRef = useRef<number | null>(null);
  const wasSearchingRef = useRef<boolean>(false);
  const [exploreRunId, setExploreRunId] = useState<number>(0);
  const [exploreCompleteMs, setExploreCompleteMs] = useState<number | null>(null);
  const exploreStartedAtRef = useRef<number | null>(null);
  const wasExploringRef = useRef<boolean>(false);
  const [semanticVisibleCount, setSemanticVisibleCount] = useState<number>(
    DEFAULT_FILTERS.pageSize,
  );
  const [requestedTopicCodes, setRequestedTopicCodes] = useState<string[]>([]);

  // Phase 3: Consent-gated multi-shard hybrid semantic search state
  const [semanticModalOpen, setSemanticModalOpen] = useState<boolean>(false);
  const [modalPreselectShards, setModalPreselectShards] = useState<string[] | null>(null);
  const [modalInitialPrompt, setModalInitialPrompt] = useState<string>('');
  const [activeSemanticShards, setActiveSemanticShards] = useState<string[]>([]);
  const [semanticPrompt, setSemanticPrompt] = useState<string>('');
  const [unfilteredSemanticResults, setUnfilteredSemanticResults] = useState<HybridRankedItem[]>([]);
  const [unfilteredSemanticRanges, setUnfilteredSemanticRanges] = useState<
    Record<string, QuestionRange>
  >({});
  const [unfilteredSemanticVariantIdsByRep, setUnfilteredSemanticVariantIdsByRep] = useState<
    Record<string, string[]>
  >({});
  const [semanticLoading, setSemanticLoading] = useState<boolean>(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [semanticSearchHistory, setSemanticSearchHistory] = useState<
    SemanticSearchHistoryEntry[]
  >([]);
  const [semanticLogModalOpen, setSemanticLogModalOpen] = useState<boolean>(false);
  const [activeSemanticHistoryId, setActiveSemanticHistoryId] = useState<string | null>(null);
  const activeSemanticHistoryIdRef = useRef<string | null>(null);
  const activeKeywordHistoryIdRef = useRef<string | null>(null);
  const semanticSearchHistoryRef = useRef<SemanticSearchHistoryEntry[]>([]);
  useEffect(() => {
    semanticSearchHistoryRef.current = semanticSearchHistory;
  }, [semanticSearchHistory]);

  const [globalReveal, setGlobalReveal] = useState<boolean>(false);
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
  const [remixesByParent, setRemixesByParent] = useState<Record<string, RemixedQuestionRecord[]>>({});
  const [remixModalState, setRemixModalState] = useState<{
    sourceQuestion: QuestionRecord;
    parentQuestionId: string;
    editingRemix?: RemixedQuestionRecord;
  } | null>(null);

  const semanticSeqRef = useRef(0);
  const questionListRef = useRef<HTMLDivElement>(null);
  const scrollTopByModeRef = useRef<Record<SidebarMode, number>>({ explore: 0, search: 0 });
  const prevSidebarModeRef = useRef<SidebarMode>(sidebarMode);
  const bankFocusStores = useMemo(
    () => ({
      explore: createActiveQuestionStore(),
      search: createActiveQuestionStore(),
    }),
    [],
  );
  const activeBankFocusStore = bankFocusStores[sidebarMode];

  const hasSearchSemantic =
    semanticPrompt.trim().length > 0 && activeSemanticShards.length > 0;
  const isSemanticActive = sidebarMode === 'search' && hasSearchSemantic;

  const searchModeFilters = filtersByMode.search;

  const matchesSemanticBankScope = useCallback(
    (q: QuestionRecord) => {
      if (
        searchModeFilters.disciplines.includes(EMPTY_BANK_SELECTION) ||
        searchModeFilters.topicCodes.includes(EMPTY_BANK_SELECTION)
      ) {
        return false;
      }
      const hasBankSelection =
        searchModeFilters.disciplines.length > 0 ||
        searchModeFilters.topicCodes.length > 0 ||
        searchModeFilters.ascpPaths.length > 0;
      if (!hasBankSelection) return true;
      if (searchModeFilters.disciplines.includes(q.disciplineCode)) return true;
      if (searchModeFilters.topicCodes.includes(q.topicCode)) return true;
      if (
        q.ascpPath &&
        searchModeFilters.ascpPaths.some(
          (p) => q.ascpPath === p || q.ascpPath.startsWith(`${p} > `),
        )
      ) {
        return true;
      }
      return false;
    },
    [
      searchModeFilters.disciplines,
      searchModeFilters.topicCodes,
      searchModeFilters.ascpPaths,
    ],
  );

  const semanticBankScopedResults = useMemo(() => {
    if (!hasSearchSemantic) return [];
    return unfilteredSemanticResults.filter((item) => matchesSemanticBankScope(item.question));
  }, [hasSearchSemantic, unfilteredSemanticResults, matchesSemanticBankScope]);

  const semanticResults = useMemo(() => {
    if (!hasSearchSemantic) return [];
    let list = semanticBankScopedResults;
    if (searchModeFilters.guidelines.length > 0) {
      const allowedGuidelines = new Set(searchModeFilters.guidelines);
      list = list.filter((item) =>
        (item.question.guidelines ?? []).some((g) => allowedGuidelines.has(g)),
      );
    }
    if (searchModeFilters.bloomLevels.length === 0) return list;
    if (searchModeFilters.bloomLevels.includes(EMPTY_BLOOM_SELECTION)) return [];
    const allowedBloom = new Set(searchModeFilters.bloomLevels);
    return list.filter((item) => allowedBloom.has(item.question.bloomLevel));
  }, [
    hasSearchSemantic,
    semanticBankScopedResults,
    searchModeFilters.guidelines,
    searchModeFilters.bloomLevels,
  ]);

  const semanticQuestionRanges = useMemo(() => {
    if (!hasSearchSemantic) return {};
    const ids: string[] = [];
    const counts: number[] = [];
    for (const item of semanticResults) {
      const id = item.question.id;
      const range = unfilteredSemanticRanges[id];
      const baseCount = range ? range.end - range.start + 1 : 1;
      ids.push(id);
      counts.push(baseCount);
    }
    return buildQuestionRanges(ids, counts, 1);
  }, [hasSearchSemantic, semanticResults, unfilteredSemanticRanges]);

  const semanticRawTotal = useMemo(() => {
    if (!hasSearchSemantic) return 0;
    let total = 0;
    for (const item of semanticResults) {
      const range = semanticQuestionRanges[item.question.id];
      total += range ? range.end - range.start + 1 : 1;
    }
    return total;
  }, [hasSearchSemantic, semanticResults, semanticQuestionRanges]);

  const semanticBankCounts = useMemo<SemanticBankCounts | null>(() => {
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
  }, [hasSearchSemantic, unfilteredSemanticResults, unfilteredSemanticRanges]);

  const { scopedSemanticShards, unloadedSelectedShards } = useMemo(() => {
    const hasBankSelection =
      searchModeFilters.disciplines.length > 0 ||
      searchModeFilters.topicCodes.length > 0 ||
      searchModeFilters.ascpPaths.length > 0;
    if (!manifest || !hasBankSelection) {
      return {
        scopedSemanticShards: activeSemanticShards,
        unloadedSelectedShards: [] as string[],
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
  }, [
    manifest,
    activeSemanticShards,
    searchModeFilters.disciplines,
    searchModeFilters.topicCodes,
    searchModeFilters.ascpPaths,
  ]);

  const refreshWorkspace = useCallback(async (preferredActiveId?: string | null) => {
    const shouldInspectGuest = getActiveWorkspaceScope() !== 'local';
    const [quizList, storedActive, savedList, allRemixes, searchHistory, guestSnap, importBatch] =
      await Promise.all([
        listQuizzes(),
        getActiveQuizId(),
        listSavedQuestions(),
        listAllRemixes(),
        listSemanticSearchHistory(),
        shouldInspectGuest ? inspectLocalGuestWorkspace() : Promise.resolve(null),
        getLastLocalImportBatch(),
      ]);
    const status = await getBackupStatus({
      quizzes: quizList,
      savedQuestions: savedList,
    });
    setQuizzes(quizList);
    setSemanticSearchHistory(searchHistory);
    setLocalGuestSnapshot(guestSnap);
    setLastLocalImportBatch(importBatch);
    const resolvedActive =
      preferredActiveId !== undefined
        ? preferredActiveId
        : storedActive && quizList.some((q) => q.id === storedActive)
          ? storedActive
          : null;
    setActiveQuizId(resolvedActive);
    setSavedMarksById(new Map(savedList.map((s) => [s.questionId, s])));
    setBackupStatus(status);

    const grouped: Record<string, RemixedQuestionRecord[]> = {};
    for (const rec of allRemixes) {
      if (!grouped[rec.parentQuestionId]) {
        grouped[rec.parentQuestionId] = [];
      }
      grouped[rec.parentQuestionId].push(rec);
    }
    setRemixesByParent(grouped);
  }, []);

  const refreshQuizzesOnly = useCallback(async (preferredActiveId?: string | null) => {
    const [quizList, storedActive] = await Promise.all([listQuizzes(), getActiveQuizId()]);
    const status = await getBackupStatus({
      quizzes: quizList,
      savedQuestions: Array.from(savedMarksByIdRef.current.values()),
    });
    setQuizzes(quizList);
    const resolvedActive =
      preferredActiveId !== undefined
        ? preferredActiveId
        : storedActive && quizList.some((q) => q.id === storedActive)
          ? storedActive
          : null;
    setActiveQuizId(resolvedActive);
    setBackupStatus(status);
  }, []);

  const refreshRemixesOnly = useCallback(async () => {
    const allRemixes = await listAllRemixes();
    const grouped: Record<string, RemixedQuestionRecord[]> = {};
    for (const rec of allRemixes) {
      if (!grouped[rec.parentQuestionId]) {
        grouped[rec.parentQuestionId] = [];
      }
      grouped[rec.parentQuestionId].push(rec);
    }
    setRemixesByParent(grouped);
  }, []);

  useEffect(() => {
    refreshWorkspace().catch(() => {});
  }, [refreshWorkspace]);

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

  useEffect(() => {
    if (!manifest) return;
    let active = true;
    getAutoUnlockCachedShardIds(manifest)
      .then((cachedIds) => {
        if (!active || cachedIds.length === 0) return;
        setActiveSemanticShards((prev) => (prev.length === 0 ? cachedIds : prev));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [manifest]);

  useEffect(() => {
    if (!manifest || searchVocabulary) return;
    let active = true;
    const loadVocab = () => {
      fetchVocabulary(manifest)
        .then((entries) => {
          if (!active) return;
          const idx = new VocabularyIndex(entries);
          setSearchVocabulary(idx);
          setSearchVocabularyState(idx);
        })
        .catch(() => {
          // Gracefully fall back to exact matching if vocabulary.json is unavailable
        });
    };

    if (sidebarMode === 'search') {
      loadVocab();
      return () => {
        active = false;
      };
    }

    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(loadVocab, { timeout: 1500 });
      return () => {
        active = false;
        window.cancelIdleCallback(idleId);
      };
    }

    const timerId = window.setTimeout(loadVocab, 600);
    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [manifest, sidebarMode, searchVocabulary]);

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

  const activateAuthenticatedSession = useCallback(
    async (session: GitHubSession, options: { isFreshLogin: boolean }): Promise<number> => {
      workspaceHydratedRef.current = false;
      setActiveWorkspaceScope(`user:${getUserScopeKey(session)}`);
      setGithubSession(session);

      let autoImportedCount = 0;
      const snapshotBeforeImport = await inspectLocalGuestWorkspace();
      if (options.isFreshLogin && snapshotBeforeImport.currentSessionCount > 0) {
        const curSessionId = snapshotBeforeImport.currentSessionId;
        try {
          const imported = await importSelectedLocalDataToActiveUser({
            quizIds: snapshotBeforeImport.quizzes
              .filter((q) => isFromCurrentLocalSession(q, curSessionId))
              .map((q) => q.id),
            savedQuestionIds: snapshotBeforeImport.savedQuestions
              .filter((b) => isFromCurrentLocalSession(b, curSessionId))
              .map((b) => b.questionId),
            remixIds: snapshotBeforeImport.remixedQuestions
              .filter((r) => isFromCurrentLocalSession(r, curSessionId))
              .map((r) => r.id),
            searchHistoryIds: snapshotBeforeImport.semanticSearchHistory
              .filter((s) => isFromCurrentLocalSession(s, curSessionId))
              .map((s) => s.id),
            adaptiveAttemptIds: snapshotBeforeImport.adaptiveAttempts
              .filter((a) => isFromCurrentLocalSession(a, curSessionId))
              .map((a) => a.id),
            clearImportedFromLocal: true,
          });
          autoImportedCount =
            imported.importedQuizzes +
            imported.importedBookmarks +
            imported.importedRemixes +
            imported.importedSearchHistory +
            imported.importedAdaptiveAttempts;
        } catch {
          // Continue signing in even if local auto-import fails
        }
      }

      if (isLearnerApiConfigured()) {
        setSyncStatusLabel('Syncing...');
        try {
          const [remote, profile] = await Promise.all([
            fetchEducatorWorkspace(session.accessToken),
            fetchLearnerProfile(session.accessToken).catch(() => null),
          ]);
          if (profile) {
            const reconciled = reconcileTelemetryConsentFromRemote({
              cloudConsent: profile.telemetryConsent,
              consentUpdatedAt: profile.telemetryConsentUpdatedAt,
            });
            if (reconciled.winner === 'remote') {
              lastPushedConsentTsRef.current = reconciled.prefs.consentUpdatedAt;
            } else if (reconciled.winner === 'local' && reconciled.prefs.consentUpdatedAt) {
              lastPushedConsentTsRef.current = reconciled.prefs.consentUpdatedAt;
              void updateLearnerSettings(session.accessToken, {
                telemetryConsent: reconciled.prefs.cloudConsent,
                telemetryConsentUpdatedAt: reconciled.prefs.consentUpdatedAt,
              }).catch(() => undefined);
            }
          }
          const localPayload = await exportWorkspacePayload();
          const hasLocalData =
            localPayload.quizzes.length > 0 ||
            localPayload.savedQuestions.length > 0 ||
            (localPayload.remixedQuestions?.length ?? 0) > 0 ||
            (localPayload.semanticSearchHistory?.length ?? 0) > 0 ||
            (localPayload.adaptiveAttempts?.length ?? 0) > 0;

          if (remote.workspace && Array.isArray(remote.workspace.quizzes)) {
            const importMode = autoImportedCount > 0 ? 'merge' : 'replace';
            await importWorkspacePayload(remote.workspace, importMode);
            if (autoImportedCount > 0) {
              const merged = await exportWorkspacePayload();
              await saveEducatorWorkspace(session.accessToken, merged);
              const { exportedAt: _ignored, ...rest } = merged;
              lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
            } else {
              const hydrated = await exportWorkspacePayload();
              const { exportedAt: _ignored, ...rest } = hydrated;
              lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
            }
          } else if (hasLocalData) {
            await saveEducatorWorkspace(session.accessToken, localPayload);
            const { exportedAt: _ignored, ...rest } = localPayload;
            lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
          } else {
            const { exportedAt: _ignored, ...rest } = localPayload;
            lastSyncedWorkspaceSigRef.current = JSON.stringify(rest);
          }
          autoSyncFailedSigRef.current = null;
          setSyncStatusLabel('Synced');
        } catch {
          setSyncStatusLabel('Offline (local saved)');
        }
      }

      await refreshWorkspace();
      workspaceHydratedRef.current = true;
      const [batch, snapshot] = await Promise.all([
        getLastLocalImportBatch(),
        inspectLocalGuestWorkspace(),
      ]);
      setLastLocalImportBatch(batch);
      setLocalGuestSnapshot(snapshot);
      return autoImportedCount;
    },
    [refreshWorkspace],
  );

  const handleGitHubLogout = useCallback(
    async (options?: { clearUserCache?: boolean }) => {
      workspaceHydratedRef.current = false;
      lastSyncedWorkspaceSigRef.current = null;
      autoSyncFailedSigRef.current = null;
      setSyncStatusLabel(null);
      await signOutGitHub(options);
      setGithubSession(null);
      setLocalImportModalOpen(false);
      setLastLocalImportBatch(null);
      await refreshWorkspace();
      showNotice('Signed out of GitHub. Switched to Local Only workspace.');
    },
    [refreshWorkspace, showNotice],
  );

  const handleGitHubSessionChange = useCallback(
    (session: GitHubSession | null) => {
      if (session) {
        void activateAuthenticatedSession(session, { isFreshLogin: true });
      } else {
        void handleGitHubLogout();
      }
    },
    [activateAuthenticatedSession, handleGitHubLogout],
  );

  const handleImportLocalData = useCallback(
    async (selection: LocalImportSelection) => {
      setLocalImportBusy(true);
      try {
        const res = await importSelectedLocalDataToActiveUser(selection);
        await refreshWorkspace();
        setLocalImportModalOpen(false);
        const total =
          res.importedQuizzes +
          res.importedBookmarks +
          res.importedRemixes +
          res.importedSearchHistory +
          res.importedAdaptiveAttempts;
        showNotice(
          `Imported ${total} local item(s) into your synced workspace (${res.importedQuizzes} quiz(zes), ${res.importedBookmarks} bookmark(s)).`,
        );
      } catch (err) {
        showNotice(err instanceof Error ? err.message : String(err));
      } finally {
        setLocalImportBusy(false);
      }
    },
    [refreshWorkspace, showNotice],
  );

  const handleUndoLocalImport = useCallback(async () => {
    try {
      const res = await undoLastLocalImport();
      await refreshWorkspace();
      showNotice(
        res.removedCount > 0
          ? `Removed ${res.removedCount} imported local item(s) from your synced workspace.`
          : 'No recent local import batch to undo.',
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  }, [refreshWorkspace, showNotice]);

  const handleClearLocalData = useCallback(async () => {
    try {
      await clearLocalGuestWorkspace({ includeLearnerData: true });
      setLocalImportModalOpen(false);
      await refreshWorkspace();
      showNotice('Cleared Local Only workspace data from this browser.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : String(err));
    }
  }, [refreshWorkspace, showNotice]);

  const oauthReturnStateRef = useRef({
    activeView,
    sidebarMode,
    filtersByMode,
    quizBuilderMode,
    managedQuizId,
    managedPrebuilt,
    syncBackupOpen,
    feedbackDrawerOpen,
    errataQuestion,
    remixModalState,
  });
  oauthReturnStateRef.current = {
    activeView,
    sidebarMode,
    filtersByMode,
    quizBuilderMode,
    managedQuizId,
    managedPrebuilt,
    syncBackupOpen,
    feedbackDrawerOpen,
    errataQuestion,
    remixModalState,
  };

  useEffect(() => {
    registerOAuthReturnSnapshotProvider(() => {
      const s = oauthReturnStateRef.current;
      let openModal: EducatorOpenModalSnapshot = null;
      if (s.syncBackupOpen) {
        openModal = { type: 'sync' };
      } else if (s.feedbackDrawerOpen) {
        openModal = { type: 'feedback' };
      } else if (s.errataQuestion) {
        openModal = { type: 'errata', questionId: s.errataQuestion.id };
      } else if (s.remixModalState) {
        openModal = {
          type: 'remix',
          sourceQuestionId: s.remixModalState.sourceQuestion.id,
          parentQuestionId: s.remixModalState.parentQuestionId,
          editingRemixId: s.remixModalState.editingRemix?.id ?? null,
        };
      }
      return {
        appMode: 'educator',
        activeView: s.activeView === 'courses' ? 'courses' : 'explore',
        sidebarMode: s.sidebarMode,
        filtersByMode: s.filtersByMode,
        quizBuilderMode: s.quizBuilderMode,
        managedQuizId: s.managedQuizId,
        managedPrebuiltId: s.managedPrebuilt?.id ?? null,
        openModal,
      };
    });
    return () => {
      registerOAuthReturnSnapshotProvider(null);
    };
  }, []);

  useEffect(() => {
    if (!manifest) return;
    const prebuiltId = pendingRestorePrebuiltIdRef.current;
    const errataId = pendingRestoreErrataIdRef.current;
    const remixPayload = pendingRestoreRemixRef.current;
    if (!prebuiltId && !errataId && !remixPayload) return;

    let cancelled = false;
    pendingRestorePrebuiltIdRef.current = null;
    pendingRestoreErrataIdRef.current = null;
    pendingRestoreRemixRef.current = null;

    (async () => {
      if (prebuiltId) {
        try {
          const catalog = await fetchPrebuiltCatalog(manifest);
          if (!cancelled) {
            const match = catalog.find((p) => p.id === prebuiltId);
            if (match) {
              setManagedQuizId(null);
              setDisplayManagedQuizId(null);
              setManagedPrebuilt(match);
              setDisplayManagedPrebuilt(match);
            }
          }
        } catch {
          // ignore prebuilt restore errors
        }
      }

      if (errataId) {
        try {
          const found = await fetchQuestionsByIds(manifest, [errataId]);
          if (!cancelled && found.length > 0) {
            setErrataQuestion(found[0]);
          }
        } catch {
          // ignore errata restore errors
        }
      }

      if (remixPayload) {
        try {
          const [sourceQuestions, allRemixes] = await Promise.all([
            remixPayload.sourceQuestionId
              ? fetchQuestionsByIds(manifest, [remixPayload.sourceQuestionId])
              : Promise.resolve([]),
            remixPayload.editingRemixId ? listAllRemixes() : Promise.resolve([]),
          ]);
          if (!cancelled && sourceQuestions.length > 0) {
            const editingRemix = remixPayload.editingRemixId
              ? allRemixes.find((r) => r.id === remixPayload.editingRemixId)
              : undefined;
            setRemixModalState({
              sourceQuestion: sourceQuestions[0],
              parentQuestionId: remixPayload.parentQuestionId ?? sourceQuestions[0].id,
              editingRemix,
            });
          }
        } catch {
          // ignore remix restore errors
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [manifest, pendingRestoreTick]);

  useEffect(() => {
    let active = true;
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const hasOAuthParams = Boolean(search && (search.includes('code=') || search.includes('error=')));
    if (hasOAuthParams) {
      setGithubAuthBusy(true);
    }
    const applyOAuthReturnSnapshot = async () => {
      const snap = peekOAuthReturnSnapshot('educator');
      if (!snap || !active) return;
      restoreUrlFromOAuthSnapshot(snap);
      setActiveView(snap.activeView);
      setSidebarMode(snap.sidebarMode);
      setFiltersByMode(snap.filtersByMode);
      setQuizBuilderMode(snap.quizBuilderMode);

      if (snap.managedQuizId) {
        const availableQuizzes = await listQuizzes();
        if (active && availableQuizzes.some((q) => q.id === snap.managedQuizId)) {
          setManagedPrebuilt(null);
          setDisplayManagedPrebuilt(null);
          setManagedQuizId(snap.managedQuizId);
          setDisplayManagedQuizId(snap.managedQuizId);
        }
      } else if (snap.managedPrebuiltId) {
        pendingRestorePrebuiltIdRef.current = snap.managedPrebuiltId;
        setPendingRestoreTick((n) => n + 1);
      }

      if (snap.openModal) {
        if (snap.openModal.type === 'sync') {
          setSyncBackupOpen(true);
        } else if (snap.openModal.type === 'feedback') {
          setFeedbackDrawerOpen(true);
        } else if (snap.openModal.type === 'errata') {
          pendingRestoreErrataIdRef.current = snap.openModal.questionId;
          setPendingRestoreTick((n) => n + 1);
        } else if (snap.openModal.type === 'remix') {
          pendingRestoreRemixRef.current = {
            sourceQuestionId: snap.openModal.sourceQuestionId,
            parentQuestionId: snap.openModal.parentQuestionId,
            editingRemixId: snap.openModal.editingRemixId,
          };
          setPendingRestoreTick((n) => n + 1);
        }
      }

      clearOAuthReturnSnapshot();
    };

    (async () => {
      try {
        const oauthRes = await completeGitHubOAuthCallback();
        if (!active) return;
        if (oauthRes.handled) {
          if (oauthRes.session) {
            const importedCount = await activateAuthenticatedSession(oauthRes.session, {
              isFreshLogin: true,
            });
            await applyOAuthReturnSnapshot();
            if (active) {
              showNotice(
                importedCount > 0
                  ? `Signed in with GitHub as @${oauthRes.session.username}. Synced ${importedCount} local item(s).`
                  : `Signed in with GitHub as @${oauthRes.session.username}.`,
              );
            }
          } else {
            await applyOAuthReturnSnapshot();
            if (oauthRes.error) {
              showNotice(oauthRes.error);
            }
          }
          return;
        }
        const { session: existing } = await restoreGitHubSession();
        if (active && existing) {
          await activateAuthenticatedSession(existing, { isFreshLogin: false });
        }
        if (active) {
          await applyOAuthReturnSnapshot();
        }
      } finally {
        if (active && hasOAuthParams) {
          setGithubAuthBusy(false);
        }
      }
    })().catch(() => {
      if (active) setGithubAuthBusy(false);
    });
    return () => {
      active = false;
    };
  }, [activateAuthenticatedSession, showNotice]);

  const prevRelevantMarkedIdsRef = useRef<string[]>([]);
  const relevantMarkedIds = useMemo(() => {
    const ids: string[] = [];
    for (const [id, rec] of savedMarksById.entries()) {
      if (rec.rating === 'good' || rec.rating === 'bad' || rec.personalNote.trim().length > 0) {
        ids.push(id);
      }
    }
    const prev = prevRelevantMarkedIdsRef.current;
    if (prev.length === ids.length && prev.every((id, idx) => id === ids[idx])) {
      return prev;
    }
    prevRelevantMarkedIdsRef.current = ids;
    return ids;
  }, [savedMarksById]);

  const handleExploreInitialQueryStart = useCallback(() => {
    scrollTopByModeRef.current.explore = 0;
    exploreStartedAtRef.current = performance.now();
    setExploreCompleteMs(null);
    setExploreRunId((prev) => prev + 1);
    if (sidebarModeRef.current === 'explore') {
      questionListRef.current?.scrollTo({ top: 0 });
    }
  }, []);

  const handleSearchInitialQueryStart = useCallback(() => {
    scrollTopByModeRef.current.search = 0;
    searchStartedAtRef.current = performance.now();
    setSearchCompleteMs(null);
    setSearchRunId((prev) => prev + 1);
    if (sidebarModeRef.current === 'search') {
      questionListRef.current?.scrollTo({ top: 0 });
    }
  }, []);

  const handleKeywordQuerySuccess = useCallback(
    (rawTotal: number, trimmedKeyword: string, snapshotFilters: FilterState) => {
      const currentKwId = activeKeywordHistoryIdRef.current;
      const existingKw = currentKwId
        ? semanticSearchHistoryRef.current.find((entry) => entry.id === currentKwId)
        : undefined;
      if (existingKw && existingKw.prompt === trimmedKeyword && !existingKw.locked) {
        const updated: SemanticSearchHistoryEntry = {
          ...existingKw,
          kind: 'keyword',
          prompt: trimmedKeyword,
          resultCount: rawTotal,
          filters: snapshotFilters,
          timestamp: Date.now(),
        };
        activeSemanticHistoryIdRef.current = existingKw.id;
        setActiveSemanticHistoryId(existingKw.id);
        setSemanticSearchHistory((prev) =>
          prev.map((entry) => (entry.id === existingKw.id ? updated : entry)),
        );
        upsertSemanticSearchHistory(updated).catch(() => {});
      } else if (!existingKw || existingKw.prompt !== trimmedKeyword) {
        const newId = `kw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const created: SemanticSearchHistoryEntry = {
          id: newId,
          kind: 'keyword',
          prompt: trimmedKeyword,
          resultCount: rawTotal,
          filters: snapshotFilters,
          activeSemanticShards: [],
          timestamp: Date.now(),
        };
        activeKeywordHistoryIdRef.current = newId;
        activeSemanticHistoryIdRef.current = newId;
        setActiveSemanticHistoryId(newId);
        setSemanticSearchHistory((prev) => [created, ...prev]);
        upsertSemanticSearchHistory(created).catch(() => {});
      }
    },
    [],
  );

  const handleKeywordQueryCleared = useCallback(() => {
    activeKeywordHistoryIdRef.current = null;
    const activeEntry = activeSemanticHistoryIdRef.current
      ? semanticSearchHistoryRef.current.find((e) => e.id === activeSemanticHistoryIdRef.current)
      : undefined;
    if (activeEntry?.kind === 'keyword') {
      activeSemanticHistoryIdRef.current = null;
      setActiveSemanticHistoryId(null);
    }
  }, []);

  const [benchmarkCatalog, setBenchmarkCatalog] = useState<QuestionBenchmarkCatalogResponse | null>(
    null,
  );
  const [questionBenchmarks, setQuestionBenchmarks] = useState<Record<string, QuestionBenchmark>>(
    {},
  );
  const fetchedBenchmarkIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isLearnerApiConfigured()) return;
    let cancelled = false;
    void fetchQuestionBenchmarkCatalog()
      .then((res) => {
        if (!cancelled) setBenchmarkCatalog(res);
      })
      .catch(() => {
        if (!cancelled) setBenchmarkCatalog(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const benchmarkCounts = useMemo(() => {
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
  }, [benchmarkCatalog]);

  const buildBenchmarkConstraintForFilters = useCallback(
    (modeFilters: FilterState) => {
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
    },
    [benchmarkCatalog],
  );

  const exploreFiltersWithBenchmarks = useMemo(
    () => ({
      ...filtersByMode.explore,
      benchmarkConstraint: buildBenchmarkConstraintForFilters(filtersByMode.explore),
    }),
    [filtersByMode.explore, buildBenchmarkConstraintForFilters],
  );

  const searchFiltersWithBenchmarks = useMemo(
    () => ({
      ...filtersByMode.search,
      benchmarkConstraint: buildBenchmarkConstraintForFilters(filtersByMode.search),
    }),
    [filtersByMode.search, buildBenchmarkConstraintForFilters],
  );

  const exploreQueryData = useModeQueryData({
    mode: 'explore',
    manifest,
    activeView,
    filters: exploreFiltersWithBenchmarks,
    setModeFilters: setExploreFilters,
    savedMarksById,
    relevantMarkedIds,
    requestedTopicCodes,
    onInitialQueryStart: handleExploreInitialQueryStart,
  });

  const searchQueryData = useModeQueryData({
    mode: 'search',
    manifest,
    activeView,
    filters: searchFiltersWithBenchmarks,
    setModeFilters: setSearchFilters,
    savedMarksById,
    relevantMarkedIds,
    requestedTopicCodes,
    onInitialQueryStart: handleSearchInitialQueryStart,
    onKeywordQuerySuccess: handleKeywordQuerySuccess,
    onKeywordQueryCleared: handleKeywordQueryCleared,
    hasSearchSemantic,
    semanticBankScopedResults,
    semanticResults,
    unfilteredSemanticRanges,
    scopedSemanticShards,
  });

  const activeModeData = sidebarMode === 'explore' ? exploreQueryData : searchQueryData;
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
    ascpPathFacets,
    facetsLoading,
    availableBloomLevels,
    bloomCounts,
    markCounts,
    hasSearchKeyword,
    showTopicSelectionPrompt,
    loadedQuestionCount,
  } = activeModeData;

  const searchMarkConstraint = useMemo(
    () => buildMarkQueryConstraint(searchModeFilters.marks, savedMarksById),
    [searchModeFilters.marks, savedMarksById],
  );

  const effectiveSearchFilters = useMemo(
    () => ({ ...searchModeFilters, markConstraint: searchMarkConstraint }),
    [searchModeFilters, searchMarkConstraint],
  );

  const semanticBaseFilterKey = useMemo(
    () =>
      JSON.stringify({
        subtopics: searchModeFilters.subtopics,
        leafTopics: searchModeFilters.leafTopics,
        difficultyMin: searchModeFilters.difficultyMin,
        difficultyMax: searchModeFilters.difficultyMax,
        guidelines: searchModeFilters.guidelines,
        subsetTags: searchModeFilters.subsetTags,
        questionTypes: searchModeFilters.questionTypes,
        marks: searchModeFilters.marks,
        markConstraint: searchMarkConstraint,
      }),
    [searchModeFilters, searchMarkConstraint],
  );

  const certShardsForSemantic = useMemo(() => {
    if (!manifest || searchModeFilters.guidelines.length === 0) return activeSemanticShards;
    const shardById = new Map(manifest.shards.map((s) => [s.shardId, s]));
    return activeSemanticShards.filter((shardId) => {
      const shard = shardById.get(shardId);
      if (!shard?.guidelineHistogram) return true;
      return searchModeFilters.guidelines.some((g) => (shard.guidelineHistogram?.[g] ?? 0) > 0);
    });
  }, [manifest, activeSemanticShards, searchModeFilters.guidelines]);

  useEffect(() => {
    if (!manifest || !hasSearchSemantic) {
      semanticSeqRef.current += 1;
      searchStartedAtRef.current = null;
      setSearchCompleteMs(null);
      setUnfilteredSemanticResults([]);
      setUnfilteredSemanticRanges({});
      setSemanticLoadTimeMs(null);
      return;
    }
    const seq = ++semanticSeqRef.current;
    searchStartedAtRef.current = performance.now();
    setSearchCompleteMs(null);
    setSearchRunId((prev) => prev + 1);
    setUnfilteredSemanticResults([]);
    setUnfilteredSemanticRanges({});
    setUnfilteredSemanticVariantIdsByRep({});
    setSemanticLoadTimeMs(null);
    setSemanticLoading(true);
    setSemanticError(null);

    const unfilteredFilters: FilterState = {
      ...effectiveSearchFilters,
      disciplines: [],
      topicCodes: [],
      ascpPaths: [],
      bloomLevels: [],
    };

    runHybridSemanticSearch(manifest, semanticPrompt, certShardsForSemantic, unfilteredFilters)
      .then((out) => {
        if (seq !== semanticSeqRef.current) return;
        setUnfilteredSemanticResults(out.items);
        setUnfilteredSemanticRanges(out.questionRanges);
        setUnfilteredSemanticVariantIdsByRep(out.selectedVariantIdsByRep);
        setSemanticVisibleCount(DEFAULT_FILTERS.pageSize);
        scrollTopByModeRef.current.search = 0;
        if (sidebarModeRef.current === 'search') {
          questionListRef.current?.scrollTo({ top: 0 });
        }
        setSemanticLoadTimeMs(out.totalMs);
        setSemanticLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== semanticSeqRef.current) return;
        setSemanticLoadTimeMs(null);
        setSemanticError(err instanceof Error ? err.message : String(err));
        setSemanticLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, hasSearchSemantic, semanticPrompt, certShardsForSemantic, semanticBaseFilterKey]);

  useEffect(() => {
    if (!manifest || !hasSearchSemantic || semanticLoading) return;
    const resultCount = Math.max(semanticRawTotal, semanticResults.length);
    const snapshotFilters: FilterState = {
      ...searchModeFilters,
      disciplines: [...searchModeFilters.disciplines],
      topicCodes: [...searchModeFilters.topicCodes],
      subtopics: [...searchModeFilters.subtopics],
      leafTopics: [...searchModeFilters.leafTopics],
      ascpPaths: [...searchModeFilters.ascpPaths],
      bloomLevels: [...searchModeFilters.bloomLevels],
      guidelines: [...searchModeFilters.guidelines],
      subsetTags: [...searchModeFilters.subsetTags],
      questionTypes: [...searchModeFilters.questionTypes],
      marks: [...searchModeFilters.marks],
      markConstraint: searchModeFilters.markConstraint
        ? {
            ...searchModeFilters.markConstraint,
            includeIds: searchModeFilters.markConstraint.includeIds
              ? [...searchModeFilters.markConstraint.includeIds]
              : undefined,
            allMarkedIds: searchModeFilters.markConstraint.allMarkedIds
              ? [...searchModeFilters.markConstraint.allMarkedIds]
              : undefined,
            excludeIds: searchModeFilters.markConstraint.excludeIds
              ? [...searchModeFilters.markConstraint.excludeIds]
              : undefined,
          }
        : undefined,
    };
    const currentId = activeSemanticHistoryIdRef.current;
    const existing = currentId
      ? semanticSearchHistoryRef.current.find((entry) => entry.id === currentId)
      : undefined;
    if (existing && !existing.locked) {
      const updated: SemanticSearchHistoryEntry = {
        ...existing,
        resultCount,
        filters: snapshotFilters,
        activeSemanticShards: [...activeSemanticShards],
        timestamp: Date.now(),
      };
      setSemanticSearchHistory((prev) =>
        prev.map((entry) => (entry.id === existing.id ? updated : entry)),
      );
      upsertSemanticSearchHistory(updated).catch(() => {});
    } else if (!existing) {
      const newId = `sem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const created: SemanticSearchHistoryEntry = {
        id: newId,
        kind: 'semantic',
        prompt: semanticPrompt.trim(),
        resultCount,
        filters: snapshotFilters,
        activeSemanticShards: [...activeSemanticShards],
        timestamp: Date.now(),
      };
      activeSemanticHistoryIdRef.current = newId;
      setActiveSemanticHistoryId(newId);
      setSemanticSearchHistory((prev) => [created, ...prev]);
      upsertSemanticSearchHistory(created).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    manifest,
    hasSearchSemantic,
    semanticLoading,
    semanticPrompt,
    semanticResults,
    semanticRawTotal,
    activeSemanticShards,
    searchModeFilters.disciplines,
    searchModeFilters.topicCodes,
    searchModeFilters.ascpPaths,
    searchModeFilters.bloomLevels,
    searchModeFilters.difficultyMin,
    searchModeFilters.difficultyMax,
    searchModeFilters.questionTypes,
    searchModeFilters.guidelines,
    searchModeFilters.subsetTags,
    searchModeFilters.marks,
    searchModeFilters.markConstraint,
  ]);

  const ensureTopicFacets = useCallback((codes: string[]) => {
    setRequestedTopicCodes((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const c of codes) {
        if (c && !next.has(c)) {
          next.add(c);
          changed = true;
        }
      }
      return changed ? Array.from(next) : prev;
    });
  }, []);

  const applyModeFilterPatch = useCallback(
    (
      prev: Record<SidebarMode, FilterState>,
      targetMode: SidebarMode,
      patch: Partial<FilterState>,
    ): Record<SidebarMode, FilterState> => ({
      ...prev,
      [targetMode]: { ...prev[targetMode], ...patch },
    }),
    [],
  );

  const updateExploreFilters = useCallback(
    (patch: Partial<FilterState>) => {
      setFiltersByMode((prev) => applyModeFilterPatch(prev, 'explore', patch));
    },
    [applyModeFilterPatch],
  );

  const updateSearchFilters = useCallback(
    (patch: Partial<FilterState>) => {
      if (typeof patch.keyword === 'string' && patch.keyword.trim().length > 0) {
        activeSemanticHistoryIdRef.current = null;
        setActiveSemanticHistoryId(null);
        setSemanticPrompt('');
        setUnfilteredSemanticResults([]);
        setUnfilteredSemanticRanges({});
      }
      setFiltersByMode((prev) => applyModeFilterPatch(prev, 'search', patch));
    },
    [applyModeFilterPatch],
  );

  const updateFilters = useCallback(
    (patch: Partial<FilterState>) => {
      if (
        sidebarMode === 'search' &&
        typeof patch.keyword === 'string' &&
        patch.keyword.trim().length > 0
      ) {
        activeSemanticHistoryIdRef.current = null;
        setActiveSemanticHistoryId(null);
        setSemanticPrompt('');
        setUnfilteredSemanticResults([]);
        setUnfilteredSemanticRanges({});
      }
      setFiltersByMode((prev) => applyModeFilterPatch(prev, sidebarMode, patch));
    },
    [applyModeFilterPatch, sidebarMode],
  );

  const resetFilters = useCallback(() => {
    setFiltersByMode((prev) => applyModeFilterPatch(prev, sidebarMode, DEFAULT_FILTERS));
    if (sidebarMode === 'search') {
      activeKeywordHistoryIdRef.current = null;
      activeSemanticHistoryIdRef.current = null;
      setActiveSemanticHistoryId(null);
      setSemanticPrompt('');
      setUnfilteredSemanticResults([]);
      setUnfilteredSemanticRanges({});
    }
  }, [applyModeFilterPatch, sidebarMode]);

  const handleClearKeywordSearch = useCallback(() => {
    activeKeywordHistoryIdRef.current = null;
    activeSemanticHistoryIdRef.current = null;
    setActiveSemanticHistoryId(null);
    setFiltersByMode((prev) =>
      applyModeFilterPatch(prev, 'search', {
        ...DEFAULT_FILTERS,
        guidelines: prev.search.guidelines,
      }),
    );
  }, [applyModeFilterPatch]);

  const handleSubmitSemanticPrompt = useCallback(
    (prompt: string) => {
      activeKeywordHistoryIdRef.current = null;
      activeSemanticHistoryIdRef.current = null;
      setActiveSemanticHistoryId(null);
      setSemanticPrompt(prompt);
      updateSearchFilters({
        keyword: '',
        disciplines: [],
        topicCodes: [],
        ascpPaths: [],
        subtopics: [],
        leafTopics: [],
        bloomLevels: [],
        page: 1,
      });
    },
    [updateSearchFilters],
  );

  const handleClearSemanticPrompt = useCallback(() => {
    activeSemanticHistoryIdRef.current = null;
    setActiveSemanticHistoryId(null);
    setSemanticPrompt('');
    setUnfilteredSemanticResults([]);
    setUnfilteredSemanticRanges({});
    setFiltersByMode((prev) =>
      applyModeFilterPatch(prev, 'search', {
        ...DEFAULT_FILTERS,
        guidelines: prev.search.guidelines,
      }),
    );
  }, [applyModeFilterPatch]);

  const handleRestoreSemanticHistory = useCallback(
    (entryId: string) => {
      const entry = semanticSearchHistory.find((item) => item.id === entryId);
      if (!entry) return;
      activeSemanticHistoryIdRef.current = entry.id;
      setActiveSemanticHistoryId(entry.id);
      setActiveView('explore');
      setSidebarMode('search');
      if (entry.kind === 'keyword') {
        activeKeywordHistoryIdRef.current = entry.id;
        setSemanticPrompt('');
        setUnfilteredSemanticResults([]);
        setUnfilteredSemanticRanges({});
        setFiltersByMode((prev) =>
          applyModeFilterPatch(prev, 'search', {
            ...DEFAULT_FILTERS,
            ...entry.filters,
            keyword: entry.prompt,
            page: 1,
          }),
        );
      } else {
        activeKeywordHistoryIdRef.current = null;
        setSemanticPrompt(entry.prompt);
        setFiltersByMode((prev) =>
          applyModeFilterPatch(prev, 'search', {
            ...DEFAULT_FILTERS,
            ...entry.filters,
            keyword: '',
            page: 1,
          }),
        );
      }
    },
    [applyModeFilterPatch, semanticSearchHistory],
  );

  const handleToggleSemanticLock = useCallback((entryId: string) => {
    setSemanticSearchHistory((prev) =>
      prev.map((entry) => {
        if (entry.id !== entryId) return entry;
        const updated = { ...entry, locked: !entry.locked };
        upsertSemanticSearchHistory(updated).catch(() => {});
        return updated;
      }),
    );
  }, []);

  const handleDeleteSemanticHistory = useCallback((entryId: string) => {
    const target = semanticSearchHistoryRef.current.find((e) => e.id === entryId);
    if (target?.locked) return;
    setSemanticSearchHistory((prev) => prev.filter((entry) => entry.id !== entryId));
    if (activeKeywordHistoryIdRef.current === entryId) {
      activeKeywordHistoryIdRef.current = null;
    }
    if (activeSemanticHistoryIdRef.current === entryId) {
      activeSemanticHistoryIdRef.current = null;
      setActiveSemanticHistoryId(null);
    }
    deleteSemanticSearchHistory(entryId).catch(() => {});
  }, []);

  const handleClearUnlockedSemanticHistory = useCallback(() => {
    setSemanticSearchHistory((prev) => prev.filter((entry) => Boolean(entry.locked)));
    const activeKwEntry = activeKeywordHistoryIdRef.current
      ? semanticSearchHistoryRef.current.find((e) => e.id === activeKeywordHistoryIdRef.current)
      : undefined;
    if (activeKwEntry && !activeKwEntry.locked) {
      activeKeywordHistoryIdRef.current = null;
    }
    const activeEntry = activeSemanticHistoryIdRef.current
      ? semanticSearchHistoryRef.current.find((e) => e.id === activeSemanticHistoryIdRef.current)
      : undefined;
    if (activeEntry && !activeEntry.locked) {
      activeSemanticHistoryIdRef.current = null;
      setActiveSemanticHistoryId(null);
    }
    clearUnlockedSemanticSearchHistory().catch(() => {});
  }, []);

  const handleToggleSemanticQuizLink = useCallback((entryId: string, quizId: string) => {
    setSemanticSearchHistory((prev) =>
      prev.map((entry) => {
        if (entry.id !== entryId) return entry;
        const current = entry.linkedQuizIds ?? [];
        const nextLinked = current.includes(quizId)
          ? current.filter((id) => id !== quizId)
          : [...current, quizId];
        const updated = { ...entry, linkedQuizIds: nextLinked };
        upsertSemanticSearchHistory(updated).catch(() => {});
        return updated;
      }),
    );
  }, []);

  const handleUpdateSemanticNote = useCallback((entryId: string, note: string) => {
    setSemanticSearchHistory((prev) =>
      prev.map((entry) => {
        if (entry.id !== entryId) return entry;
        const updated = { ...entry, note: note || undefined };
        upsertSemanticSearchHistory(updated).catch(() => {});
        return updated;
      }),
    );
  }, []);

  const openSemanticModal = useCallback(
    (preselect?: string[], promptHint?: string) => {
      setModalPreselectShards(preselect ?? null);
      setModalInitialPrompt(promptHint ?? semanticPrompt);
      setSemanticModalOpen(true);
    },
    [semanticPrompt],
  );

  const activeQuiz = useMemo(
    () => (activeQuizId ? (quizzes.find((q) => q.id === activeQuizId) ?? null) : null),
    [quizzes, activeQuizId],
  );
  const activeQuizDeliveredCount = useMemo(
    () => (activeQuiz ? getQuizDeliveredAndPoolCounts(activeQuiz, manifest).deliveredCount : 0),
    [activeQuiz, manifest],
  );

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

  const displayManagedQuiz = useMemo(
    () => (displayManagedQuizId ? quizzes.find((q) => q.id === displayManagedQuizId) ?? null : null),
    [quizzes, displayManagedQuizId],
  );

  const staticManagedPrebuilt =
    displayManagedPrebuilt && !isAdaptivePrebuilt(displayManagedPrebuilt)
      ? displayManagedPrebuilt
      : null;
  const activeManagedQuestionIds =
    displayManagedQuiz?.questionIds ?? staticManagedPrebuilt?.questionIds ?? [];
  const activeManagedQuestionsOwnerId =
    displayManagedQuiz?.id ?? staticManagedPrebuilt?.id ?? null;
  const displayManagedQuestionIdsKey = activeManagedQuestionIds.join('|');
  const activeManagedTopicHintsKey = useMemo(() => {
    const codes = new Set<string>();
    if (displayManagedQuiz?.topicCodes) {
      for (const tc of displayManagedQuiz.topicCodes) {
        if (tc) codes.add(tc);
      }
    }
    if (displayManagedQuiz?.structure) {
      for (const item of displayManagedQuiz.structure.items) {
        if (item.type === 'group' && item.poolQuery?.topicCodes) {
          for (const tc of item.poolQuery.topicCodes) {
            if (tc) codes.add(tc);
          }
        } else if (item.type === 'section') {
          for (const child of item.items) {
            if (child.type === 'group' && child.poolQuery?.topicCodes) {
              for (const tc of child.poolQuery.topicCodes) {
                if (tc) codes.add(tc);
              }
            }
          }
        }
      }
    }
    return Array.from(codes).sort().join('|');
  }, [displayManagedQuiz]);

  const activeManagedDiscHintsKey = useMemo(() => {
    const discs = new Set<string>();
    if (staticManagedPrebuilt?.disciplineCounts) {
      for (const d of Object.keys(staticManagedPrebuilt.disciplineCounts)) {
        if (d) discs.add(d);
      }
    }
    if (displayManagedQuiz?.structure) {
      for (const item of displayManagedQuiz.structure.items) {
        if (item.type === 'group' && item.poolQuery?.disciplineCode) {
          discs.add(item.poolQuery.disciplineCode);
        } else if (item.type === 'section') {
          for (const child of item.items) {
            if (child.type === 'group' && child.poolQuery?.disciplineCode) {
              discs.add(child.poolQuery.disciplineCode);
            }
          }
        }
      }
    }
    return Array.from(discs).sort().join('|');
  }, [displayManagedQuiz, staticManagedPrebuilt]);

  useEffect(() => {
    if (!manifest || !activeManagedQuestionsOwnerId || activeManagedQuestionIds.length === 0) {
      setManagedQuestions([]);
      setManagedQuestionsLoading(false);
      return;
    }
    let cancelled = false;
    setManagedQuestionsLoading(true);
    const candidateShards = resolveCandidateShards(manifest, {
      topicCodes: activeManagedTopicHintsKey ? activeManagedTopicHintsKey.split('|') : undefined,
      disciplineCodes: activeManagedDiscHintsKey
        ? activeManagedDiscHintsKey.split('|')
        : undefined,
    });
    fetchQuestionsByIds(manifest, activeManagedQuestionIds, candidateShards)
      .then((res) => {
        if (!cancelled) {
          const byId = new Map(res.map((q) => [q.id, q]));
          const ordered = activeManagedQuestionIds
            .map((id) => byId.get(id))
            .filter((q): q is QuestionRecord => q !== undefined);
          setManagedQuestions(ordered);
          setManagedQuestionsLoading(false);
          if (
            displayManagedQuiz &&
            (!displayManagedQuiz.topicCodes || displayManagedQuiz.topicCodes.length === 0) &&
            ordered.length > 0
          ) {
            const discoveredTopics = Array.from(
              new Set(ordered.map((q) => q.topicCode).filter(Boolean)),
            );
            void recordQuizTopicCodes(displayManagedQuiz.id, discoveredTopics);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setManagedQuestions([]);
          setManagedQuestionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    manifest,
    activeManagedQuestionsOwnerId,
    displayManagedQuestionIdsKey,
    activeManagedTopicHintsKey,
    activeManagedDiscHintsKey,
  ]);

  // Exit manage mode cleanly if the managed quiz is deleted externally.
  useEffect(() => {
    if (managedQuizId && !quizzes.some((q) => q.id === managedQuizId)) {
      clearManageTransitionTimers();
      setManageTransition(null);
      setManagedQuizId(null);
      setDisplayManagedQuizId(null);
      setQuizTopicFilter(null);
      setScrollToQuizQuestionRequest(null);
    }
  }, [managedQuizId, quizzes, clearManageTransitionTimers]);

  // Clear topic filter automatically if removals leave no matching quiz questions.
  useEffect(() => {
    if (!quizTopicFilter || managedQuestionsLoading || isAdaptivePrebuilt(displayManagedPrebuilt)) {
      return;
    }
    if (
      managedQuestions.length === 0 ||
      !managedQuestions.some((q) => questionMatchesTopicFilter(q, quizTopicFilter.key))
    ) {
      setQuizTopicFilter(null);
    }
  }, [quizTopicFilter, managedQuestions, managedQuestionsLoading, displayManagedPrebuilt]);

  const handleManageQuizChange = useCallback(
    (nextQuizId: string | null) => {
      const prevQuizId = managedQuizIdRef.current;
      const prevPrebuilt = managedPrebuiltRef.current;
      if (nextQuizId === prevQuizId && (nextQuizId !== null || prevPrebuilt === null)) return;

      const wasManaging = prevQuizId !== null || prevPrebuilt !== null;
      if (nextQuizId !== null && !wasManaging) {
        if (questionListRef.current) {
          scrollTopByModeRef.current[sidebarModeRef.current] = questionListRef.current.scrollTop;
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
    [startManageTransition],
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
          scrollTopByModeRef.current[sidebarModeRef.current] = questionListRef.current.scrollTop;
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
    [startManageTransition],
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

  const handleSelectActiveQuiz = useCallback(
    async (quizId: string | null) => {
      await persistActiveQuizId(quizId);
      setActiveQuizId(quizId);
    },
    [],
  );

  const handleCreateQuizInline = useCallback(
    async (name: string) => {
      const created = await createQuiz(name, '', { activate: true });
      await refreshQuizzesOnly(created.id);
      showNotice(`Created "${created.name}".`);
    },
    [refreshQuizzesOnly, showNotice],
  );

  // Subscribe to adaptive attempt IndexedDB changes so workspace auto-sync picks them up
  useEffect(() => subscribeAdaptiveAttemptsChanged(() => setAdaptiveRevision((r) => r + 1)), []);

  // Push local Usage Study consent changes to D1 profile so Educator/Learner & devices stay synced
  useEffect(() => {
    if (!githubSession || !isLearnerApiConfigured()) return;
    return subscribeTelemetryPrefs((prefs) => {
      if (prefs.cloudConsent === 'undecided' || !prefs.consentUpdatedAt) return;
      if (prefs.consentUpdatedAt === lastPushedConsentTsRef.current) return;
      lastPushedConsentTsRef.current = prefs.consentUpdatedAt;
      void updateLearnerSettings(githubSession.accessToken, {
        telemetryConsent: prefs.cloudConsent,
        telemetryConsentUpdatedAt: prefs.consentUpdatedAt,
      }).catch(() => {
        if (lastPushedConsentTsRef.current === prefs.consentUpdatedAt) {
          lastPushedConsentTsRef.current = null;
        }
      });
    });
  }, [githubSession]);

  // Debounced auto-sync of full Educator workspace to Cloudflare D1 when signed in
  useEffect(() => {
    if (!githubSession || !isLearnerApiConfigured() || !workspaceHydratedRef.current) {
      autoSyncFailedSigRef.current = null;
      return;
    }
    const timer = window.setTimeout(async () => {
      if (autoSyncInFlightRef.current || !workspaceHydratedRef.current) return;
      let sig: string | null = null;
      try {
        const payload = await exportWorkspacePayload();
        const { exportedAt: _ignored, ...rest } = payload;
        sig = JSON.stringify(rest);
        if (sig === lastSyncedWorkspaceSigRef.current || sig === autoSyncFailedSigRef.current) {
          return;
        }
        autoSyncInFlightRef.current = true;
        setSyncStatusLabel('Syncing...');
        await saveEducatorWorkspace(githubSession.accessToken, payload);
        lastSyncedWorkspaceSigRef.current = sig;
        autoSyncFailedSigRef.current = null;
        setSyncStatusLabel('Synced');
      } catch {
        if (sig) autoSyncFailedSigRef.current = sig;
        setSyncStatusLabel('Offline (local saved)');
      } finally {
        autoSyncInFlightRef.current = false;
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [
    githubSession,
    quizzes,
    activeQuizId,
    savedMarksById,
    remixesByParent,
    semanticSearchHistory,
    adaptiveRevision,
  ]);

  const launchPracticeWithPreparingScreen = useCallback(
    async (opts: {
      title: string;
      returnView?: 'explore' | 'courses';
      task: (setProgress: (pct: number) => void) => Promise<{
        title: string;
        subtitle?: string;
        questions: QuestionRecord[];
        structure?: QuizStructure;
        customPoints?: Record<string, number>;
        isEducatorPreview?: boolean;
        returnView?: 'explore';
      }>;
    }) => {
      const returnView = opts.returnView ?? 'explore';
      const run = async () => {
        setPreparingPractice({
          title: opts.title,
          progress: 15,
          error: null,
          returnView,
          retry: () => void run(),
        });
        const setProgress = (pct: number) => {
          setPreparingPractice((prev) => (prev ? { ...prev, progress: pct } : prev));
        };
        try {
          const session = await opts.task(setProgress);
          setProgress(100);
          await new Promise<void>((resolve) => setTimeout(resolve, ASSESSMENT_PREPARE_HOLD_MS));
          setPracticeSession(session);
          setPreparingPractice(null);
          setActiveView('practice');
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to start practice.';
          setPreparingPractice((prev) => (prev ? { ...prev, error: msg, progress: null } : prev));
        }
      };
      await run();
    },
    [],
  );

  const handlePracticePrebuilt = useCallback(
    async (item: PreBuiltQuizSummary) => {
      if (!manifest) return;
      if (isAdaptivePrebuilt(item)) {
        setAdaptiveSession({
          catalogItem: item,
          presetId: adaptivePresetId,
          isEducatorPreview: true,
          returnView: 'explore',
        });
        setActiveView('adaptive');
        return;
      }
      await launchPracticeWithPreparingScreen({
        title: item.title,
        returnView: 'explore',
        task: async (setProgress) => {
          setProgress(45);
          const candidateShards = resolveCandidateShards(manifest, {
            disciplineCodes: Object.keys(item.disciplineCounts ?? {}),
          });
          const qs = await fetchQuestionsByIds(manifest, item.questionIds, candidateShards);
          setProgress(85);
          return {
            title: item.title,
            subtitle: item.description,
            questions: qs,
            returnView: 'explore',
          };
        },
      });
    },
    [manifest, adaptivePresetId, launchPracticeWithPreparingScreen],
  );

  const handleClonePrebuilt = useCallback(
    async (item: PreBuiltQuizSummary, overrideQuestionCount?: number) => {
      setCloningStaticCopy(true);
      try {
        let questionIdsToClone = item.questionIds;
        let cloneTitle = item.title;
        let cloneDesc = item.description;
        let cloneTags = item.tags;
        let cloneStructure: QuizStructure | undefined;
        let adaptiveClonedCount = 0;
        let adaptiveGroupCount = 0;

        if (isAdaptivePrebuilt(item) && item.adaptiveConfig && manifest) {
          const built = buildStructureFromAdaptivePrebuilt(
            item,
            manifest,
            adaptivePresetId,
            overrideQuestionCount,
          );
          cloneStructure = built.structure;
          adaptiveClonedCount = built.targetCount;
          adaptiveGroupCount = built.structure.items.length;
          questionIdsToClone = [];
          cloneTitle = `${item.title} (${built.targetCount} Qs)`;
          cloneDesc = `Editable grouped-pool copy of ${item.title} (${built.targetCount} Qs drawn across ${adaptiveGroupCount} groups, non-adaptive).`;
          cloneTags = [
            ...item.tags.filter((t) => t !== 'Pre-Built' && t !== 'Adaptive'),
            'grouped-pools',
          ];
        }

        const created = await clonePrebuiltToWorkspace(
          {
            title: cloneTitle,
            description: cloneDesc,
            author: item.author,
            institution: item.institution,
            tags: cloneTags,
            questionIds: questionIdsToClone,
            ...(cloneStructure ? { structure: cloneStructure } : {}),
            license: (item.license || 'CC0-1.0') as 'CC0-1.0',
          },
          item.id,
        );
        await refreshWorkspace(created.id);
        handleManageQuizChange(created.id);
        showNotice(
          isAdaptivePrebuilt(item)
            ? `Cloned "${item.title}" (${adaptiveClonedCount} Qs across ${adaptiveGroupCount} grouped pools) into My Quizzes.`
            : `Cloned "${item.title}" into My Quizzes.`,
        );
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Failed to clone pre-built quiz: ${err.message}`
            : 'Failed to clone pre-built quiz.',
        );
      } finally {
        setCloningStaticCopy(false);
      }
    },
    [manifest, adaptivePresetId, refreshWorkspace, handleManageQuizChange, showNotice],
  );

  const handleCloneQuiz = useCallback(
    async (quiz: QuizWorkspaceRecord) => {
      try {
        const existing = await listQuizzes();
        const cloneName = makeUniqueQuizName(
          quiz.name,
          existing.map((q) => q.name),
          { suffixLabel: 'Copy' },
        );
        const clonedStructure = quiz.structure
          ? (JSON.parse(JSON.stringify(quiz.structure)) as QuizStructure)
          : undefined;
        const created = await createQuiz(cloneName, quiz.description, {
          questionIds: [...quiz.questionIds],
          topicCodes: quiz.topicCodes ? [...quiz.topicCodes] : undefined,
          customPoints: { ...quiz.customPoints },
          structure: clonedStructure,
          tags: quiz.tags ? [...quiz.tags] : undefined,
          activate: true,
        });
        await refreshWorkspace(created.id);
        handleManageQuizChange(created.id);
        showNotice(`Cloned "${quiz.name}" as "${created.name}".`);
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Failed to clone quiz: ${err.message}`
            : 'Failed to clone quiz.',
        );
      }
    },
    [refreshWorkspace, handleManageQuizChange, showNotice],
  );

  const openEducatorRemixInManager = useCallback(
    async (
      payload: PrebuiltSharePayload,
      sourcePrebuiltId?: string,
      shareUrl?: string,
    ) => {
      try {
        const created = await clonePrebuiltToWorkspace(
          payload,
          sourcePrebuiltId,
          shareUrl,
        );
        await refreshWorkspace(created.id);
        setActiveView('explore');
        setQuizSidebarCollapsed(false);
        if (
          typeof window !== 'undefined' &&
          window.matchMedia('(max-width: 1279px)').matches
        ) {
          setMobileQuizBuilderOpen(true);
        }
        handleManageQuizChange(created.id);
        showNotice(`Loaded "${created.name}" into Quiz Manager for remixing.`);
      } catch (err) {
        showNotice(
          err instanceof Error
            ? `Failed to load educator remix: ${err.message}`
            : 'Failed to load educator remix.',
        );
      }
    },
    [handleManageQuizChange, refreshWorkspace, showNotice],
  );

  // Resolve #prebuilt=... deep links on mount and hashchange
  useEffect(() => {
    if (!manifest) return;
    const handleHash = async () => {
      const parsed = parsePrebuiltLocationHash(window.location.hash);
      if (!parsed) return;

      const shareUrl = window.location.href;
      if (parsed.mode === 'educator') {
        // Clear hash synchronously before async cloning so StrictMode or refresh does not re-clone
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
      }

      if (parsed.kind === 'lz' && parsed.payload) {
        if (parsed.mode === 'practice') {
          let qs = await fetchQuestionsByIds(manifest, parsed.payload.questionIds);
          let practiceStructure = parsed.payload.structure;
          if (hasPoolBackedGroups(practiceStructure)) {
            const materialized = await materializeQuizStructureForDelivery(
              manifest,
              { questionIds: parsed.payload.questionIds, structure: practiceStructure },
              qs,
              { mode: 'drawn' },
            );
            qs = materialized.questions;
            practiceStructure = materialized.structure;
          }
          setPracticeSession({
            title: parsed.payload.title,
            subtitle: parsed.payload.description,
            questions: qs,
            structure: practiceStructure,
            customPoints: parsed.payload.customPoints,
            isEducatorPreview: false,
          });
          setActiveView('practice');
        } else {
          await openEducatorRemixInManager(parsed.payload, undefined, shareUrl);
        }
      } else if (parsed.kind === 'catalog' && parsed.refId) {
        const catalog = await fetchPrebuiltCatalog(manifest);
        const found = catalog.find((c) => c.id === parsed.refId);
        if (found) {
          if (parsed.mode === 'practice') {
            if (isAdaptivePrebuilt(found)) {
              setAdaptiveSession({
                catalogItem: found,
                isEducatorPreview: false,
                returnView: 'explore',
              });
              setActiveView('adaptive');
            } else {
              const candidateShards = resolveCandidateShards(manifest, {
                disciplineCodes: Object.keys(found.disciplineCounts ?? {}),
              });
              const qs = await fetchQuestionsByIds(manifest, found.questionIds, candidateShards);
              setPracticeSession({
                title: found.title,
                subtitle: found.description,
                questions: qs,
                returnView: 'explore',
              });
              setActiveView('practice');
            }
          } else if (isAdaptivePrebuilt(found)) {
            setActiveView('explore');
            setQuizSidebarCollapsed(false);
            handleManagePrebuiltChange(found);
          } else {
            await openEducatorRemixInManager(
              {
                title: found.title,
                description: found.description,
                author: found.author,
                institution: found.institution,
                tags: found.tags,
                questionIds: found.questionIds,
                license: (found.license || 'CC0-1.0') as 'CC0-1.0',
              },
              found.id,
              shareUrl,
            );
          }
        }
      } else if (parsed.kind === 'gist' && parsed.refId) {
        try {
          const gistPayload = await fetchPrebuiltFromGist(parsed.refId);
          if (parsed.mode === 'practice') {
            let qs = await fetchQuestionsByIds(manifest, gistPayload.questionIds);
            let practiceStructure = gistPayload.structure;
            if (hasPoolBackedGroups(practiceStructure)) {
              const materialized = await materializeQuizStructureForDelivery(
                manifest,
                { questionIds: gistPayload.questionIds, structure: practiceStructure },
                qs,
                { mode: 'drawn' },
              );
              qs = materialized.questions;
              practiceStructure = materialized.structure;
            }
            setPracticeSession({
              title: gistPayload.title,
              subtitle: gistPayload.description,
              questions: qs,
              structure: practiceStructure,
              customPoints: gistPayload.customPoints,
              isEducatorPreview: false,
            });
            setActiveView('practice');
          } else {
            await openEducatorRemixInManager(gistPayload, undefined, shareUrl);
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? `Failed to load Pre-Built Gist: ${err.message}`
              : 'Failed to load Pre-Built Gist.',
          );
        }
      }
    };

    handleHash().catch(() => {});
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, [manifest, openEducatorRemixInManager, handleManagePrebuiltChange, showNotice]);

  const resolveLoadedTopicCodes = useCallback(
    (questionIds: string[]): string[] => {
      const idSet = new Set(questionIds);
      const topics = new Set<string>();
      for (const q of exploreQueryData.questions) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      for (const q of searchQueryData.questions) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      for (const item of unfilteredSemanticResults) {
        if (idSet.has(item.question.id) && item.question.topicCode) {
          topics.add(item.question.topicCode);
        }
      }
      for (const q of managedQuestions) {
        if (idSet.has(q.id) && q.topicCode) topics.add(q.topicCode);
      }
      return Array.from(topics);
    },
    [
      exploreQueryData.questions,
      searchQueryData.questions,
      unfilteredSemanticResults,
      managedQuestions,
    ],
  );

  const handleAddToQuiz = useCallback(
    async (quizId: string, questionId: string, target?: QuizAddTarget) => {
      const topicHints = resolveLoadedTopicCodes([questionId]);
      await addQuestionsToQuiz(quizId, [questionId], target, topicHints);
      await persistActiveQuizId(quizId);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly, resolveLoadedTopicCodes],
  );

  const handleRemoveFromQuiz = useCallback(
    async (quizId: string, questionId: string) => {
      await removeQuestionFromQuiz(quizId, questionId);
      setInspectedQuizQuestion((prev) =>
        prev && prev.quizId === quizId && prev.question.id === questionId ? null : prev,
      );
      await refreshQuizzesOnly();
    },
    [refreshQuizzesOnly],
  );

  const handleRenameQuizInline = useCallback(
    async (quizId: string, name: string) => {
      const existing = quizzes.find((q) => q.id === quizId);
      await renameQuiz(quizId, name, existing?.description ?? '');
      await refreshQuizzesOnly(quizId);
      showNotice(`Renamed quiz to "${name.trim()}".`);
    },
    [quizzes, refreshQuizzesOnly, showNotice],
  );

  const handleDeleteQuizInline = useCallback(
    async (quizId: string) => {
      const existing = quizzes.find((q) => q.id === quizId);
      await deleteQuiz(quizId);
      setManagedQuizId((prev) => (prev === quizId ? null : prev));
      setInspectedQuizQuestion((prev) => (prev && prev.quizId === quizId ? null : prev));
      await refreshWorkspace();
      if (existing) {
        showNotice(`Deleted quiz "${existing.name}".`);
      }
    },
    [quizzes, refreshWorkspace, showNotice],
  );

  const handleReorderQuizQuestion = useCallback(
    async (quizId: string, fromIndex: number, toIndex: number) => {
      await reorderQuizQuestion(quizId, fromIndex, toIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleAddQuizSection = useCallback(
    async (quizId: string, insertAt?: number) => {
      await addQuizSection(quizId, { insertAt });
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleUpdateQuizSection = useCallback(
    async (
      quizId: string,
      sectionId: string,
      patch: { title?: string; description?: string; shuffle?: boolean },
    ) => {
      await updateQuizSection(quizId, sectionId, patch);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleDeleteQuizSection = useCallback(
    async (
      quizId: string,
      sectionId: string,
      mode: 'keep_items' | 'delete_items',
    ) => {
      await deleteQuizSection(quizId, sectionId, mode);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleAddQuizGroup = useCallback(
    async (quizId: string, sectionId: string | null = null, insertAt?: number) => {
      await addQuizGroup(quizId, { sectionId, insertAt });
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleUpdateQuizGroup = useCallback(
    async (
      quizId: string,
      groupId: string,
      patch: { title?: string; pickCount?: number; points?: number },
    ) => {
      await updateQuizGroup(quizId, groupId, patch);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleDeleteQuizGroup = useCallback(
    async (
      quizId: string,
      groupId: string,
      mode: 'keep_items' | 'delete_items',
    ) => {
      await deleteQuizGroup(quizId, groupId, mode);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleMoveQuizQuestion = useCallback(
    async (
      quizId: string,
      questionId: string,
      target: { sectionId?: string | null; groupId?: string | null; index?: number },
    ) => {
      await moveQuizQuestion(quizId, questionId, target);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleMoveQuizGroup = useCallback(
    async (
      quizId: string,
      groupId: string,
      targetSectionId: string | null,
      targetIndex?: number,
    ) => {
      await moveQuizGroup(quizId, groupId, targetSectionId, targetIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleMoveQuizSection = useCallback(
    async (quizId: string, sectionId: string, toIndex: number) => {
      await moveQuizSection(quizId, sectionId, toIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleReorderQuizContainerItem = useCallback(
    async (
      quizId: string,
      container: QuizContainerRef,
      fromIndex: number,
      toIndex: number,
    ) => {
      await reorderQuizContainerItem(quizId, container, fromIndex, toIndex);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleBulkGroupQuestions = useCallback(
    async (quizId: string, questionIds: string[]) => {
      await bulkGroupQuizQuestions(quizId, questionIds);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleBulkMoveQuestionsToSection = useCallback(
    async (quizId: string, questionIds: string[], targetSectionId: string | null) => {
      await bulkMoveQuizQuestionsToSection(quizId, questionIds, targetSectionId);
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleAddVariantsToGroup = useCallback(
    async (quizId: string, groupId: string, variantIds: string[]) => {
      await addQuestionsToQuiz(quizId, variantIds, { groupId });
      await refreshQuizzesOnly(quizId);
    },
    [refreshQuizzesOnly],
  );

  const handleConvertPoolGroupToFixed = useCallback(
    async (quizId: string, groupId: string, multiplier: 1 | 2 | 3) => {
      if (!manifest) return;
      const quiz = quizzes.find((q) => q.id === quizId);
      if (!quiz?.structure) return;
      const found = findGroupNode(quiz.structure, groupId);
      if (!found) return;
      const targetCount = Math.max(1, found.group.pickCount) * multiplier;
      const sampledIds = await samplePoolGroupQuestionIds(
        manifest,
        found.group,
        targetCount,
        new Set(quiz.questionIds),
      );
      if (sampledIds.length === 0) {
        showNotice('No eligible questions found to materialize this pool group.');
        return;
      }
      await convertPoolGroupToFixed(quizId, groupId, sampledIds);
      await refreshQuizzesOnly(quizId);
      showNotice(
        `Converted "${found.group.title || 'Random Question Group'}" to a fixed pool of ${sampledIds.length} questions.`,
      );
    },
    [manifest, quizzes, refreshQuizzesOnly, showNotice],
  );

  const handlePreviewQuiz = useCallback(
    async (quiz: QuizWorkspaceRecord, loadedQuestions: QuestionRecord[]) => {
      let qs = loadedQuestions;
      if (qs.length === 0 && quiz.questionIds.length > 0 && manifest) {
        const candidateShards = resolveCandidateShards(manifest, {
          topicCodes: quiz.topicCodes,
        });
        const fetched = await fetchQuestionsByIds(manifest, quiz.questionIds, candidateShards);
        const byId = new Map(fetched.map((q) => [q.id, q]));
        qs = quiz.questionIds
          .map((id) => byId.get(id))
          .filter((q): q is QuestionRecord => q !== undefined);
      }
      let previewStructure = quiz.structure;
      if (hasPoolBackedGroups(previewStructure) && manifest) {
        const materialized = await materializeQuizStructureForDelivery(
          manifest,
          quiz,
          qs,
          { mode: 'drawn' },
        );
        qs = materialized.questions;
        previewStructure = materialized.structure;
      }
      if (qs.length === 0) return;
      setPracticeSession({
        title: quiz.name,
        subtitle: quiz.description || undefined,
        questions: qs,
        structure: previewStructure,
        customPoints: quiz.customPoints,
        isEducatorPreview: true,
        returnView: 'explore',
      });
      setActiveView('practice');
    },
    [manifest],
  );

  const handleQuickCreateAndAdd = useCallback(
    async (questionId: string) => {
      const uniqueName = makeUniqueQuizName(
        'My Quiz 1',
        quizzes.map((q) => q.name),
      );
      const topicHints = resolveLoadedTopicCodes([questionId]);
      const created = await createQuiz(uniqueName, '', {
        questionIds: [questionId],
        topicCodes: topicHints,
        activate: true,
      });
      await refreshQuizzesOnly(created.id);
    },
    [quizzes, refreshQuizzesOnly, resolveLoadedTopicCodes],
  );

  const handleUpdateMark = useCallback(
    async (
      questionId: string,
      patch: { rating?: QuestionRating | null; personalNote?: string },
    ) => {
      const updated = await updateQuestionMark(questionId, patch);
      const nextMap = new Map(savedMarksByIdRef.current);
      if (updated) {
        nextMap.set(questionId, updated);
      } else {
        nextMap.delete(questionId);
      }
      savedMarksByIdRef.current = nextMap;
      setSavedMarksById(nextMap);
      const status = await getBackupStatus({
        quizzes: quizzesRef.current,
        savedQuestions: Array.from(nextMap.values()),
      });
      setBackupStatus(status);
    },
    [],
  );

  const handleToggleGlobalReveal = useCallback(() => {
    setGlobalReveal((prev) => !prev);
  }, []);

  const getSavedMark = useCallback(
    (id: string) => savedMarksByIdRef.current.get(id) ?? null,
    [],
  );

  const handleOpenRemix = useCallback(
    (
      sourceQuestion: QuestionRecord,
      parentQuestionId: string,
      editingRemix?: RemixedQuestionRecord,
    ) => {
      setRemixModalState({ sourceQuestion, parentQuestionId, editingRemix });
    },
    [],
  );

  const handleDeleteRemix = useCallback(
    async (remixId: string) => {
      await deleteRemixedQuestion(remixId);
      await refreshRemixesOnly();
      showNotice('Removed local question remix.');
    },
    [refreshRemixesOnly, showNotice],
  );

  const displayedTotal = isSemanticActive ? semanticResults.length : totalCount;
  const displayedSelectedCount = isSemanticActive
    ? Math.max(semanticRawTotal, semanticResults.length)
    : rawTotalCount;
  const displayedItems = useMemo(() => {
    if (isSemanticActive) {
      return semanticResults.slice(0, semanticVisibleCount).map((item) => ({
        question: item.question,
        semanticMatch: {
          semanticScore: item.semanticScore,
          keywordMatched: item.keywordMatched,
        },
      }));
    }
    return questions.map((question) => ({
      question,
      semanticMatch: undefined,
    }));
  }, [isSemanticActive, semanticResults, semanticVisibleCount, questions]);

  useEffect(() => {
    if (!isLearnerApiConfigured() || displayedItems.length === 0) return;
    const missingIds = displayedItems
      .map((item) => item.question.id)
      .filter((id) => !fetchedBenchmarkIdsRef.current.has(id));
    if (missingIds.length === 0) return;
    const batch = Array.from(new Set(missingIds)).slice(0, 250);
    for (const id of batch) fetchedBenchmarkIdsRef.current.add(id);
    let cancelled = false;
    void fetchQuestionBenchmarks(batch)
      .then((res) => {
        if (!cancelled) {
          setQuestionBenchmarks((prev) => ({ ...prev, ...res.questions }));
        }
      })
      .catch(() => {
        for (const id of batch) fetchedBenchmarkIdsRef.current.delete(id);
      });
    return () => {
      cancelled = true;
    };
  }, [displayedItems]);

  const prevShowBankPaneRef = useRef<boolean>(showBankPane);
  useLayoutEffect(() => {
    const wasShowing = prevShowBankPaneRef.current;
    prevShowBankPaneRef.current = showBankPane;
    if (!wasShowing && showBankPane && questionListRef.current) {
      questionListRef.current.scrollTop = scrollTopByModeRef.current[sidebarMode];
    }
  }, [showBankPane, sidebarMode]);

  useLayoutEffect(() => {
    if (prevSidebarModeRef.current === sidebarMode) return;
    prevSidebarModeRef.current = sidebarMode;
    const container = questionListRef.current;
    if (!container) return;
    container.scrollTop = scrollTopByModeRef.current[sidebarMode];
  }, [sidebarMode]);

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
    displayedItems,
    showTopicSelectionPrompt,
    showBankPane,
    isManagingQuiz,
    rowVirtualizer,
  ]);

  const isBusy = isSemanticActive ? semanticLoading : loading;
  const isSearchSearching = isSemanticActive
    ? semanticLoading
    : hasSearchKeyword && loading;
  const isSearchModeSearching = hasSearchSemantic
    ? semanticLoading
    : searchQueryData.hasSearchKeyword && searchQueryData.loading;
  const isExploreModeLoading =
    !exploreQueryData.showTopicSelectionPrompt && exploreQueryData.loading;

  useEffect(() => {
    const hasCompletedQuery = hasSearchSemantic
      ? semanticLoadTimeMs !== null
      : searchQueryData.hasSearchKeyword && searchQueryData.keywordLoadTimeMs !== null;

    if (!isSearchModeSearching) {
      if (wasSearchingRef.current && hasCompletedQuery && searchStartedAtRef.current !== null) {
        setSearchCompleteMs(performance.now() - searchStartedAtRef.current);
      } else if (!hasSearchSemantic && !searchQueryData.hasSearchKeyword) {
        searchStartedAtRef.current = null;
        setSearchCompleteMs(null);
      }
      wasSearchingRef.current = false;
      return;
    }

    wasSearchingRef.current = true;
    if (searchStartedAtRef.current === null) {
      searchStartedAtRef.current = performance.now();
    }
  }, [
    isSearchModeSearching,
    searchRunId,
    sidebarMode,
    hasSearchSemantic,
    searchQueryData.hasSearchKeyword,
    semanticLoadTimeMs,
    searchQueryData.keywordLoadTimeMs,
  ]);

  useEffect(() => {
    if (!isExploreModeLoading) {
      if (
        wasExploringRef.current &&
        !exploreQueryData.showTopicSelectionPrompt &&
        exploreStartedAtRef.current !== null
      ) {
        setExploreCompleteMs(performance.now() - exploreStartedAtRef.current);
      } else if (exploreQueryData.showTopicSelectionPrompt) {
        exploreStartedAtRef.current = null;
        setExploreCompleteMs(null);
      }
      wasExploringRef.current = false;
      return;
    }

    wasExploringRef.current = true;
    if (exploreStartedAtRef.current === null) {
      exploreStartedAtRef.current = performance.now();
    }
  }, [
    isExploreModeLoading,
    exploreRunId,
    sidebarMode,
    exploreQueryData.showTopicSelectionPrompt,
  ]);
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
  ]);

  if (manifestError) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] flex flex-col">
        <Navbar
          manifest={null}
          activeView="explore"
          activeSemanticShardCount={0}
          quizCount={quizzes.length}
          activeQuizQuestionCount={activeQuiz?.questionIds.length ?? 0}
          backupStatus={backupStatus}
          githubSession={githubSession}
          githubAuthBusy={githubAuthBusy}
          githubUsername={githubSession?.username ?? null}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSelectView={() => {}}
          onOpenSemanticModal={() => {}}
          onOpenSyncBackup={() => setSyncBackupOpen(true)}
          onWorkspaceChanged={refreshWorkspace}
          onOpenCourses={() => setActiveView('courses')}
          onOpenFeedback={() => setFeedbackDrawerOpen(true)}
          onOpenSettings={() => setTelemetrySettingsOpen(true)}
          settingsModalOpen={telemetrySettingsOpen}
          syncStatusLabel={syncStatusLabel}
          onGitHubLogin={(options) => {
            if (githubSession) {
              setFeedbackDrawerOpen(true);
              return;
            }
            if (getGitHubConfig().isOAuthConfigured) {
              try {
                startGitHubOAuthFlow(options);
              } catch (err: unknown) {
                showNotice(
                  err instanceof Error ? err.message : 'Unable to start GitHub OAuth flow.',
                );
                setFeedbackDrawerOpen(true);
              }
            } else {
              setFeedbackDrawerOpen(true);
            }
          }}
          onGitHubLogout={(options) => {
            void handleGitHubLogout(options);
          }}
          onClearLocalData={handleClearLocalData}
          onNotice={showNotice}
          localOnlyOpen={localOnlyModalOpen}
          onLocalOnlyOpenChange={setLocalOnlyModalOpen}
        />
        <main className="mx-auto max-w-2xl px-4 py-16">
          <Card className="p-6 border-rose-200 bg-rose-50/60">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-2 text-sm text-rose-950">
                <h2 className="font-semibold">Unable to connect to Question Bank Data Source</h2>
                <p className="text-rose-800">{manifestError}</p>
                <p className="text-xs text-rose-800">
                  Data Base URL: <code className="font-mono">{getDataBaseUrl()}</code>
                </p>
                <p className="text-xs text-rose-800">
                  For local testing, run{' '}
                  <code className="rounded bg-rose-100 px-1.5 py-0.5 font-mono">
                    python local.py --skip-etl
                  </code>{' '}
                  to serve <code className="font-mono">./local_data</code> with HTTP 206 Range + CORS.
                </p>
              </div>
            </div>
          </Card>
        </main>
        <FeedbackDrawer
          open={feedbackDrawerOpen}
          onClose={() => setFeedbackDrawerOpen(false)}
          githubSession={githubSession}
          onSessionChange={handleGitHubSessionChange}
          onNotice={showNotice}
        />
      </div>
    );
  }

  const unsyncedCount =
    (backupStatus?.unsyncedQuizCount ?? 0) + (backupStatus?.unsyncedBookmarkCount ?? 0);

  const effectiveSidebarCollapsed =
    sidebarCollapsed && !isManagingQuiz && !isManageTransitioning;

  const isExploreView = !(activeView === 'practice' && practiceSession);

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
        activeSemanticShardCount={activeSemanticShards.length}
        quizCount={quizzes.length}
        activeQuizQuestionCount={activeQuizDeliveredCount}
        backupStatus={backupStatus}
        githubSession={githubSession}
        githubAuthBusy={githubAuthBusy}
        githubUsername={githubSession?.username ?? null}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSelectView={(v) => setActiveView(v)}
        onOpenSemanticModal={() => openSemanticModal()}
        onOpenSyncBackup={() => setSyncBackupOpen(true)}
        onWorkspaceChanged={refreshWorkspace}
        onOpenCourses={() => setActiveView('courses')}
        onOpenFeedback={() => setFeedbackDrawerOpen(true)}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        settingsModalOpen={telemetrySettingsOpen}
        syncStatusLabel={syncStatusLabel}
        onGitHubLogin={(options) => {
          if (githubSession) {
            setSyncBackupOpen(true);
            return;
          }
          if (getGitHubConfig().isOAuthConfigured) {
            try {
              startGitHubOAuthFlow(options);
            } catch (err: unknown) {
              showNotice(
                err instanceof Error ? err.message : 'Unable to start GitHub OAuth flow.',
              );
              setFeedbackDrawerOpen(true);
            }
          } else {
            setFeedbackDrawerOpen(true);
          }
        }}
        onGitHubLogout={(options) => {
          void handleGitHubLogout(options);
        }}
        onClearLocalData={handleClearLocalData}
        onOpenMobileQuizBuilder={() => setMobileQuizBuilderOpen(true)}
        onNotice={showNotice}
        localOnlyOpen={localOnlyModalOpen}
        onLocalOnlyOpenChange={setLocalOnlyModalOpen}
      />

      {activeView === 'courses' ? (
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
              Loading Courses &amp; Learners…
            </div>
          }
        >
        <div data-tour-id="educator-courses-root" className="contents">
          <CoursesLearnersView
            githubToken={githubSession?.accessToken ?? null}
            githubSession={githubSession}
            onSessionChange={setGithubSession}
            githubAuthBusy={githubAuthBusy}
            onOpenSignIn={() => setLocalOnlyModalOpen(true)}
            manifest={manifest}
            onStartAdaptivePreview={(quiz, options) => {
              setAdaptiveSession({
                catalogItem: quiz,
                initialMode: options.mode,
                initialQuestionCount: options.questionCount,
                autoStart: options.autoStart,
                isEducatorPreview: true,
                returnView: 'courses',
              });
              setActiveView('adaptive');
            }}
            onExit={() => setActiveView('explore')}
            onNotice={showNotice}
          />
        </div>
        </Suspense>
      ) : activeView === 'adaptive' && adaptiveSession && manifest ? (
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
              Loading adaptive exam…
            </div>
          }
        >
          <AdaptiveExamView
            key={adaptiveSession.catalogItem.id}
            manifest={manifest}
            catalogItem={adaptiveSession.catalogItem}
            initialPresetId={adaptiveSession.presetId}
            initialMode={adaptiveSession.initialMode}
            initialQuestionCount={adaptiveSession.initialQuestionCount}
            autoStart={adaptiveSession.autoStart}
            isEducatorPreview={adaptiveSession.isEducatorPreview ?? true}
            isAuthenticated={Boolean(githubSession)}
            githubAuthBusy={githubAuthBusy}
            onOpenLocalOnlyModal={() => setLocalOnlyModalOpen(true)}
            onExit={() => {
              const nextView = adaptiveSession.returnView ?? 'explore';
              setAdaptiveSession(null);
              setActiveView(nextView);
            }}
            onCreateRemediationQuiz={async (missedIds, suggestedTitle) => {
              const examLabel = adaptiveSession.catalogItem.adaptiveConfig?.shortLabel ?? 'ASCP MLS';
              const examTag = examLabel.replace(/\s+/g, '-');
              const uniqueName = makeUniqueQuizName(
                suggestedTitle,
                quizzes.map((q) => q.name),
              );
              const created = await createQuiz(
                uniqueName,
                `Remediation quiz generated from missed questions in the ${examLabel} Adaptive CAT simulation.`,
                {
                  questionIds: missedIds,
                  tags: [examTag, 'remediation'],
                  activate: true,
                },
              );
              await refreshQuizzesOnly(created.id);
              showNotice(`Created "${created.name}" (${missedIds.length} missed questions) in My Quizzes.`);
            }}
            onNotice={showNotice}
          />
        </Suspense>
      ) : preparingPractice ? (
        <AssessmentDeliveryLayout>
          <AssessmentPreparingCard
            action="preparing"
            title={preparingPractice.title}
            progress={preparingPractice.progress}
            error={preparingPractice.error}
            onBack={() => {
              const target = preparingPractice.returnView;
              setPreparingPractice(null);
              setActiveView(target);
            }}
            onRetry={preparingPractice.retry}
          />
        </AssessmentDeliveryLayout>
      ) : activeView === 'practice' && practiceSession ? (
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
              Loading practice session…
            </div>
          }
        >
          <StudentPracticeView
            title={practiceSession.title}
            subtitle={practiceSession.subtitle}
            questions={practiceSession.questions}
            structure={practiceSession.structure}
            customPoints={practiceSession.customPoints}
            isEducatorPreview={practiceSession.isEducatorPreview}
            onExit={() => {
              const nextView = practiceSession.returnView ?? 'explore';
              setPracticeSession(null);
              setActiveView(nextView);
            }}
          />
        </Suspense>
      ) : (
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
                    manageTransition?.slid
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
                      <OverflowBlurScrollArea
                        className="min-h-0 flex-1"
                        scrollClassName="lg:pr-1"
                      >
                        {manifest ? (
                          <FilterSidebar
                            manifest={manifest}
                            filters={filters}
                            sidebarMode={sidebarMode}
                            benchmarkCounts={benchmarkCounts}
                            onChangeSidebarMode={setSidebarMode}
                            exploreFilters={filtersByMode.explore}
                            searchFilters={filtersByMode.search}
                            explorePanelData={{
                              ascpPathFacets: exploreQueryData.ascpPathFacets,
                              availableBloomLevels: exploreQueryData.availableBloomLevels,
                              bloomCounts: exploreQueryData.bloomCounts,
                              difficultyCount: exploreQueryData.showTopicSelectionPrompt
                                ? 0
                                : exploreQueryData.rawTotalCount,
                              markCounts: exploreQueryData.markCounts,
                              loadedCount: exploreQueryData.loadedQuestionCount,
                              facetsLoading: exploreQueryData.facetsLoading,
                            }}
                            searchPanelData={{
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
                            }}
                            onUpdateExploreFilters={updateExploreFilters}
                            onUpdateSearchFilters={updateSearchFilters}
                            ascpPathFacets={ascpPathFacets}
                            availableBloomLevels={availableBloomLevels}
                            bloomCounts={bloomCounts}
                            difficultyCount={showTopicSelectionPrompt ? 0 : displayedSelectedCount}
                            markCounts={markCounts}
                            loadedCount={loadedQuestionCount}
                            facetsLoading={facetsLoading}
                            onEnsureTopicFacets={ensureTopicFacets}
                            activeSemanticShards={activeSemanticShards}
                            unloadedSemanticShards={unloadedSelectedShards}
                            semanticPrompt={semanticPrompt}
                            semanticLoading={semanticLoading}
                            semanticBankCounts={
                              hasSearchSemantic
                                ? semanticBankCounts
                                : searchQueryData.hasSearchKeyword
                                  ? searchQueryData.keywordBankCounts
                                  : null
                            }
                            semanticSearchHistory={semanticSearchHistory}
                            activeSemanticHistoryId={activeSemanticHistoryId}
                            searchVocabulary={searchVocabulary}
                            onUpdateFilters={updateFilters}
                            onResetFilters={resetFilters}
                            onOpenSemanticModal={() => openSemanticModal()}
                            onIncludeUnloadedSemanticShards={() =>
                              openSemanticModal(
                                Array.from(
                                  new Set([...activeSemanticShards, ...unloadedSelectedShards]),
                                ),
                              )
                            }
                            onSubmitSemanticPrompt={handleSubmitSemanticPrompt}
                            onClearSemanticPrompt={handleClearSemanticPrompt}
                            onClearKeywordSearch={handleClearKeywordSearch}
                            onRestoreSemanticHistory={handleRestoreSemanticHistory}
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
          {mobileFiltersOpen && manifest && (
            <div
              className="fixed inset-0 z-40 flex items-center justify-center p-4 lg:hidden"
              role="dialog"
              aria-modal="true"
              aria-label={isManagingQuiz ? 'Topic Breakdown' : 'Filters'}
            >
              <div
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
                onClick={() => setMobileFiltersOpen(false)}
                aria-hidden="true"
              />
              <div className="relative z-10 flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-primary)] shadow-2xl">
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
                      <FilterSidebar
                        manifest={manifest}
                        filters={filters}
                        sidebarMode={sidebarMode}
                        benchmarkCounts={benchmarkCounts}
                        onChangeSidebarMode={setSidebarMode}
                        exploreFilters={filtersByMode.explore}
                        searchFilters={filtersByMode.search}
                        explorePanelData={{
                          ascpPathFacets: exploreQueryData.ascpPathFacets,
                          availableBloomLevels: exploreQueryData.availableBloomLevels,
                          bloomCounts: exploreQueryData.bloomCounts,
                          difficultyCount: exploreQueryData.showTopicSelectionPrompt
                            ? 0
                            : exploreQueryData.rawTotalCount,
                          markCounts: exploreQueryData.markCounts,
                          loadedCount: exploreQueryData.loadedQuestionCount,
                          facetsLoading: exploreQueryData.facetsLoading,
                        }}
                        searchPanelData={{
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
                        }}
                        onUpdateExploreFilters={updateExploreFilters}
                        onUpdateSearchFilters={updateSearchFilters}
                        ascpPathFacets={ascpPathFacets}
                        availableBloomLevels={availableBloomLevels}
                        bloomCounts={bloomCounts}
                        difficultyCount={showTopicSelectionPrompt ? 0 : displayedSelectedCount}
                        markCounts={markCounts}
                        loadedCount={loadedQuestionCount}
                        facetsLoading={facetsLoading}
                        onEnsureTopicFacets={ensureTopicFacets}
                        activeSemanticShards={activeSemanticShards}
                        unloadedSemanticShards={unloadedSelectedShards}
                        semanticPrompt={semanticPrompt}
                        semanticLoading={semanticLoading}
                        semanticBankCounts={
                          hasSearchSemantic
                            ? semanticBankCounts
                            : searchQueryData.hasSearchKeyword
                              ? searchQueryData.keywordBankCounts
                              : null
                        }
                        semanticSearchHistory={semanticSearchHistory}
                        activeSemanticHistoryId={activeSemanticHistoryId}
                        searchVocabulary={searchVocabulary}
                        onUpdateFilters={updateFilters}
                        onResetFilters={resetFilters}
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
                        onSubmitSemanticPrompt={handleSubmitSemanticPrompt}
                        onClearSemanticPrompt={handleClearSemanticPrompt}
                        onClearKeywordSearch={handleClearKeywordSearch}
                        onRestoreSemanticHistory={handleRestoreSemanticHistory}
                        onOpenSemanticLogModal={() => {
                          setMobileFiltersOpen(false);
                          setSemanticLogModalOpen(true);
                        }}
                      />
                    </OverflowBlurScrollArea>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main Content Area */}
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 -mx-1 overflow-x-hidden">
              <div
                onTransitionEnd={(e) => {
                  if (
                    e.target === e.currentTarget &&
                    e.propertyName === 'transform' &&
                    manageTransition?.slid
                  ) {
                    clearManageTransitionTimers();
                    if (manageTransition.to === 'bank') {
                      setDisplayManagedQuizId(null);
                    }
                    setManageTransition(null);
                  }
                }}
                className={cn(
                  'flex h-full min-h-0 items-stretch',
                  manageTransition?.slid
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
                    {(queryError || semanticError) && (
                      <Card className="shrink-0 border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-900">
                        <strong className="font-semibold">Query Error: </strong>
                        {semanticError || queryError}
                      </Card>
                    )}

                    {/* Question List */}
                    {showTopicSelectionPrompt || isPrebuiltsMode ? (
                      <TopicSelectionPromptCarousel
                        sidebarMode={sidebarMode}
                        bothModesEmpty={
                          exploreQueryData.showTopicSelectionPrompt &&
                          searchQueryData.showTopicSelectionPrompt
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

                    {/* Question Position Status */}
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
                              accented={loadedQuestionCount > 0}
                              aria-label="Sort questions"
                              value={filters.sortBy}
                              onChange={(val) => updateFilters({ sortBy: val as SortOption, page: 1 })}
                              options={[
                                { value: 'difficulty_asc', label: 'Sort: Difficulty (1 → 10)' },
                                { value: 'difficulty_desc', label: 'Sort: Difficulty (10 → 1)' },
                                { value: 'bloom_asc', label: 'Sort: Bloom (RE → AN)' },
                                { value: 'bloom_desc', label: 'Sort: Bloom (AN → RE)' },
                                { value: 'topic_asc', label: 'Sort: Topic (A → Z)' },
                                { value: 'topic_desc', label: 'Sort: Topic (Z → A)' },
                                { value: 'empirical_hardest', label: 'Sort: Global Accuracy (Lowest First)' },
                                { value: 'empirical_easiest', label: 'Sort: Global Accuracy (Highest First)' },
                                { value: 'discrimination_asc', label: 'Sort: Discrimination r_pb (Lowest First)' },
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
                            <span className="text-xs text-[var(--text-secondary)]">
                              Loading more…
                            </span>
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
                )}

                {showQuizPane && (
                  <div
                    inert={!isManagingQuiz}
                    aria-label="Quiz Questions"
                    className={cn(
                      'flex h-full min-h-0 flex-col gap-4 px-1',
                      isManageTransitioning ? 'w-1/2 shrink-0' : 'w-full',
                      !isManagingQuiz && 'pointer-events-none',
                    )}
                  >
                    {displayManagedPrebuilt &&
                    isAdaptivePrebuilt(displayManagedPrebuilt) &&
                    manifest ? (
                      <Suspense
                        fallback={
                          <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--text-secondary)]">
                            Loading adaptive blueprint…
                          </div>
                        }
                      >
                        <PrebuiltAdaptiveQuestionsPanel
                          prebuilt={displayManagedPrebuilt}
                          manifest={manifest}
                          presetId={adaptivePresetId}
                          onSelectPresetId={setAdaptivePresetId}
                          activeTopicFilter={quizTopicFilter}
                          onClearTopicFilter={() => setQuizTopicFilter(null)}
                          onReturnToBank={() => handleManagePrebuiltChange(null)}
                          onCloneStaticCopy={() => handleClonePrebuilt(displayManagedPrebuilt)}
                          cloningStaticCopy={cloningStaticCopy}
                          scrollToDisciplineRequest={scrollToDisciplineRequest}
                          onActiveDisciplineChange={setActiveAdaptiveDisciplineCode}
                          questionCardProps={{
                            manifest,
                            globalReveal,
                            onToggleGlobalReveal: () => setGlobalReveal((prev) => !prev),
                            getMark: (id) => savedMarksById.get(id) ?? null,
                            onUpdateMark: handleUpdateMark,
                            onSuggestCorrection: setErrataQuestion,
                          }}
                        />
                      </Suspense>
                    ) : (
                      <QuizQuestionsPanel
                        quiz={
                          displayManagedQuiz ??
                          (displayManagedPrebuilt
                            ? {
                                id: displayManagedPrebuilt.id,
                                name: displayManagedPrebuilt.title,
                                description: displayManagedPrebuilt.description,
                                questionIds: displayManagedPrebuilt.questionIds,
                                customPoints: {},
                                tags: displayManagedPrebuilt.tags,
                                createdAt: '',
                                updatedAt: '',
                              }
                            : null)
                        }
                        questions={managedQuestions}
                        loading={managedQuestionsLoading}
                        activeTopicFilter={quizTopicFilter}
                        onClearTopicFilter={() => setQuizTopicFilter(null)}
                        onReturnToBank={() => {
                          handleManageQuizChange(null);
                          handleManagePrebuiltChange(null);
                        }}
                        onReorderQuestion={handleReorderQuizQuestion}
                        scrollToQuestionRequest={scrollToQuizQuestionRequest}
                        onActiveGroupChange={setActiveQuizGroupId}
                        onFocusedQuestionChange={activeQuizQuestionStore.set}
                        remixesByParent={remixesByParent}
                        onAddSection={handleAddQuizSection}
                        onUpdateSection={handleUpdateQuizSection}
                        onDeleteSection={handleDeleteQuizSection}
                        onAddGroup={handleAddQuizGroup}
                        onUpdateGroup={handleUpdateQuizGroup}
                        onDeleteGroup={handleDeleteQuizGroup}
                        onMoveQuestion={handleMoveQuizQuestion}
                        onMoveGroup={handleMoveQuizGroup}
                        onMoveSection={handleMoveQuizSection}
                        onReorderContainerItem={handleReorderQuizContainerItem}
                        onBulkGroupQuestions={handleBulkGroupQuestions}
                        onBulkMoveQuestionsToSection={handleBulkMoveQuestionsToSection}
                        onAddVariantsToGroup={handleAddVariantsToGroup}
                        manifest={manifest}
                        onConvertPoolGroupToFixed={handleConvertPoolGroupToFixed}
                        readOnlyPrebuilt={
                          displayManagedPrebuilt
                            ? {
                                title: displayManagedPrebuilt.title,
                                tags: displayManagedPrebuilt.tags,
                                onClone: () => handleClonePrebuilt(displayManagedPrebuilt),
                              }
                            : null
                        }
                        questionCardProps={{
                          manifest,
                          globalReveal,
                          onToggleGlobalReveal: () => setGlobalReveal((prev) => !prev),
                          quizzes,
                          activeQuizId: displayManagedQuiz?.id ?? activeQuiz?.id ?? null,
                          getMark: (id) => savedMarksById.get(id) ?? null,
                          onAddToQuiz: handleAddToQuiz,
                          onRemoveFromQuiz: handleRemoveFromQuiz,
                          onQuickCreateAndAdd: handleQuickCreateAndAdd,
                          onUpdateMark: handleUpdateMark,
                          onSuggestCorrection: setErrataQuestion,
                          onOpenRemix: (sourceQuestion, parentQuestionId, editingRemix) =>
                            setRemixModalState({ sourceQuestion, parentQuestionId, editingRemix }),
                          onDeleteRemix: async (remixId) => {
                            await deleteRemixedQuestion(remixId);
                            await refreshRemixesOnly();
                            showNotice('Removed local question remix.');
                          },
                          onDeferredAction: showNotice,
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </main>

          {/* Desktop Right Aside: Quiz Builder */}
          <aside
            className={`hidden shrink-0 lg:relative lg:flex lg:h-full lg:flex-col lg:overflow-hidden transition-[width] duration-300 ease-in-out ${
              quizSidebarCollapsed ? 'lg:w-12' : 'lg:w-80'
            }`}
            aria-label="Quiz Builder"
          >
            <button
              type="button"
              onClick={() => setQuizSidebarCollapsed(false)}
              aria-label="Expand Quiz Builder sidebar"
              title={
                unsyncedCount > 0
                  ? `Expand Quiz Builder — ${unsyncedCount} unsaved change(s) since last backup`
                  : 'Expand Quiz Builder'
              }
              tabIndex={quizSidebarCollapsed ? 0 : -1}
              inert={!quizSidebarCollapsed}
              className={`absolute top-0 right-0 z-10 flex w-12 flex-col items-center justify-center pt-3.5 pb-[11px] ${
                unsyncedCount > 0 ? 'gap-2' : 'gap-1'
              } rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-2xs transition-all duration-300 ease-in-out hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer ${
                quizSidebarCollapsed
                  ? 'scale-100 opacity-100 pointer-events-auto'
                  : 'scale-95 opacity-0 pointer-events-none'
              }`}
            >
              <ClipboardList className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {unsyncedCount > 0 && (
                <span
                  title={`${unsyncedCount} unsaved change(s) since last backup`}
                  aria-label={`${unsyncedCount} unsaved changes`}
                  className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                />
              )}
              <ChevronsLeft
                className={`h-4 w-4 shrink-0${unsyncedCount > 0 ? ' -mt-1' : ''}`}
                aria-hidden="true"
              />
            </button>

            <div
              inert={quizSidebarCollapsed}
              className={`flex h-full w-80 flex-col gap-4 transition-all duration-300 ease-in-out ${
                quizSidebarCollapsed
                  ? 'translate-x-full opacity-0 pointer-events-none'
                  : 'translate-x-0 opacity-100'
              }`}
            >
              <div data-tour-id="quiz-builder-sidebar" className="contents">
              <QuizBuilderSidebar
                manifest={manifest}
                quizzes={quizzes}
                activeQuizId={activeQuiz?.id ?? null}
                backupStatus={backupStatus}
                onSelectActiveQuiz={handleSelectActiveQuiz}
                onCreateQuiz={handleCreateQuizInline}
                onPreviewPrebuilt={handlePracticePrebuilt}
                onClonePrebuilt={handleClonePrebuilt}
                onCloneQuiz={handleCloneQuiz}
                onInspectAdaptiveDiscipline={(code) => handleInspectAdaptiveDiscipline(code, false)}
                onRenameQuiz={handleRenameQuizInline}
                onDeleteQuiz={handleDeleteQuizInline}
                onReorderQuizQuestion={handleReorderQuizQuestion}
                onMoveQuizQuestion={handleMoveQuizQuestion}
                onMoveQuizGroup={handleMoveQuizGroup}
                onMoveQuizSection={handleMoveQuizSection}
                onReorderQuizContainerItem={handleReorderQuizContainerItem}
                onAddQuizSection={handleAddQuizSection}
                onAddQuizGroup={handleAddQuizGroup}
                onRemoveQuestionFromQuiz={handleRemoveFromQuiz}
                onPreviewQuiz={handlePreviewQuiz}
                managedQuizId={managedQuizId}
                onManageQuizChange={handleManageQuizChange}
                managedPrebuilt={managedPrebuilt}
                onManagePrebuiltChange={handleManagePrebuiltChange}
                adaptivePresetId={adaptivePresetId}
                activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
                activeQuizGroupId={activeQuizGroupId}
                activeQuizQuestionStore={activeQuizQuestionStore}
                managedQuestions={managedQuestions}
                managedQuestionsLoading={managedQuestionsLoading}
                onInspectQuestion={(quizId, question) =>
                  handleInspectManagedQuestion(quizId, question, false)
                }
                showReturnButton={false}
                githubSession={githubSession}
                githubAuthBusy={githubAuthBusy}
                onOpenLocalOnlyModal={() => setLocalOnlyModalOpen(true)}
                onNotice={showNotice}
                onWorkspaceChanged={refreshWorkspace}
                onCollapse={() => setQuizSidebarCollapsed(true)}
                onModeChange={handleQuizBuilderModeChange}
              />
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Quiz Builder Modal */}
      {mobileQuizBuilderOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Quiz Builder"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileQuizBuilderOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-primary)] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between px-4 pt-4 pb-3">
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                Quiz Builder
              </span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileQuizBuilderOpen(false)}
                aria-label="Close Quiz Builder"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex h-[75vh] max-h-[640px] min-h-0 flex-col gap-4 px-4 pb-4">
              <div data-tour-id="quiz-builder-sidebar" className="contents">
              <QuizBuilderSidebar
                manifest={manifest}
                quizzes={quizzes}
                activeQuizId={activeQuiz?.id ?? null}
                backupStatus={backupStatus}
                onSelectActiveQuiz={handleSelectActiveQuiz}
                onCreateQuiz={handleCreateQuizInline}
                onPreviewPrebuilt={async (item) => {
                  setMobileQuizBuilderOpen(false);
                  await handlePracticePrebuilt(item);
                }}
                onClonePrebuilt={handleClonePrebuilt}
                onCloneQuiz={handleCloneQuiz}
                onInspectAdaptiveDiscipline={(code) => handleInspectAdaptiveDiscipline(code, true)}
                onRenameQuiz={handleRenameQuizInline}
                onDeleteQuiz={handleDeleteQuizInline}
                onReorderQuizQuestion={handleReorderQuizQuestion}
                onMoveQuizQuestion={handleMoveQuizQuestion}
                onMoveQuizGroup={handleMoveQuizGroup}
                onMoveQuizSection={handleMoveQuizSection}
                onReorderQuizContainerItem={handleReorderQuizContainerItem}
                onAddQuizSection={handleAddQuizSection}
                onAddQuizGroup={handleAddQuizGroup}
                onRemoveQuestionFromQuiz={handleRemoveFromQuiz}
                onPreviewQuiz={async (quiz, loadedQuestions) => {
                  setMobileQuizBuilderOpen(false);
                  await handlePreviewQuiz(quiz, loadedQuestions);
                }}
                managedQuizId={managedQuizId}
                onManageQuizChange={handleManageQuizChange}
                managedPrebuilt={managedPrebuilt}
                onManagePrebuiltChange={handleManagePrebuiltChange}
                adaptivePresetId={adaptivePresetId}
                activeAdaptiveDisciplineCode={activeAdaptiveDisciplineCode}
                activeQuizGroupId={activeQuizGroupId}
                activeQuizQuestionStore={activeQuizQuestionStore}
                managedQuestions={managedQuestions}
                managedQuestionsLoading={managedQuestionsLoading}
                onInspectQuestion={(quizId, question) =>
                  handleInspectManagedQuestion(quizId, question, true)
                }
                githubSession={githubSession}
                githubAuthBusy={githubAuthBusy}
                onOpenLocalOnlyModal={() => setLocalOnlyModalOpen(true)}
                onNotice={showNotice}
                onWorkspaceChanged={refreshWorkspace}
              />
              </div>
            </div>
          </div>
        </div>
      )}

      {manifest && (
        <>
          {semanticModalOpen && (
            <Suspense fallback={null}>
              <SemanticSearchModal
                open={semanticModalOpen}
                manifest={manifest}
                activeShardIds={modalPreselectShards ?? activeSemanticShards}
                initialPrompt={modalInitialPrompt}
                onClose={() => {
                  setSemanticModalOpen(false);
                  setModalPreselectShards(null);
                }}
                onActivate={(shardIds, promptHint) => {
                  setActiveSemanticShards(shardIds);
                  if (shardIds.length === 0) {
                    setSemanticPrompt('');
                    setUnfilteredSemanticResults([]);
                    setUnfilteredSemanticRanges({});
                  } else {
                    const selectedSet = new Set(shardIds);
                    const byDisc = new Map<string, typeof manifest.shards>();
                    for (const s of manifest.shards) {
                      const arr = byDisc.get(s.disciplineCode) ?? [];
                      arr.push(s);
                      byDisc.set(s.disciplineCode, arr);
                    }
                    const nextDisciplines: string[] = [];
                    const nextTopicCodes: string[] = [];
                    for (const [discCode, shards] of byDisc.entries()) {
                      const matching = shards.filter((s) => selectedSet.has(s.shardId));
                      if (matching.length === shards.length && shards.length > 0) {
                        nextDisciplines.push(discCode);
                      } else {
                        for (const m of matching) {
                          nextTopicCodes.push(m.topicCode);
                        }
                      }
                    }
                    if (promptHint) {
                      setActiveView('explore');
                      handleSubmitSemanticPrompt(promptHint);
                    } else {
                      updateFilters({
                        disciplines: nextDisciplines,
                        topicCodes: nextTopicCodes,
                        ascpPaths: [],
                        subtopics: [],
                        leafTopics: [],
                        page: 1,
                      });
                    }
                  }
                }}
              />
            </Suspense>
          )}
          {syncBackupOpen && (
            <Suspense fallback={null}>
              <SyncBackupModal
                open={syncBackupOpen}
                onClose={() => setSyncBackupOpen(false)}
                githubSession={githubSession}
                onGitHubSessionChange={handleGitHubSessionChange}
                backupStatus={backupStatus}
                onWorkspaceChanged={refreshWorkspace}
                onNotice={showNotice}
                localGuestCount={localGuestSnapshot?.totalCount ?? 0}
                lastLocalImportBatch={lastLocalImportBatch}
                onOpenLocalImportModal={() => setLocalImportModalOpen(true)}
                onUndoLocalImport={handleUndoLocalImport}
              />
            </Suspense>
          )}
          {semanticLogModalOpen && (
            <Suspense fallback={null}>
              <SemanticSearchLogModal
                open={semanticLogModalOpen}
                onClose={() => setSemanticLogModalOpen(false)}
                entries={semanticSearchHistory}
                activeEntryId={isSemanticActive || hasSearchKeyword ? activeSemanticHistoryId : null}
                quizzes={quizzes}
                onRestoreEntry={handleRestoreSemanticHistory}
                onToggleLock={handleToggleSemanticLock}
                onDeleteEntry={handleDeleteSemanticHistory}
                onClearUnlocked={handleClearUnlockedSemanticHistory}
                onToggleQuizLink={handleToggleSemanticQuizLink}
                onUpdateNote={handleUpdateSemanticNote}
              />
            </Suspense>
          )}
          {(() => {
            const inspectedQuiz = inspectedQuizQuestion
              ? quizzes.find((q) => q.id === inspectedQuizQuestion.quizId) ?? null
              : null;
            const inspectedIndex =
              inspectedQuiz && inspectedQuizQuestion
                ? inspectedQuiz.questionIds.indexOf(inspectedQuizQuestion.question.id)
                : -1;
            const modalOpen = Boolean(
              inspectedQuizQuestion && inspectedQuiz && inspectedIndex >= 0,
            );
            if (!modalOpen) return null;
            return (
              <Suspense fallback={null}>
                <QuizQuestionPreviewModal
                  open={modalOpen}
                  quizName={inspectedQuiz?.name ?? ''}
                  question={inspectedQuizQuestion!.question}
                  questionIndex={inspectedIndex}
                  totalQuestions={inspectedQuiz?.questionIds.length ?? 0}
                  onClose={() => setInspectedQuizQuestion(null)}
                  onMoveUp={
                    inspectedQuiz
                      ? () => {
                          if (inspectedIndex > 0) {
                            void handleReorderQuizQuestion(
                              inspectedQuiz.id,
                              inspectedIndex,
                              inspectedIndex - 1,
                            );
                          }
                        }
                      : undefined
                  }
                  onMoveDown={
                    inspectedQuiz
                      ? () => {
                          if (
                            inspectedIndex >= 0 &&
                            inspectedIndex < inspectedQuiz.questionIds.length - 1
                          ) {
                            void handleReorderQuizQuestion(
                              inspectedQuiz.id,
                              inspectedIndex,
                              inspectedIndex + 1,
                            );
                          }
                        }
                      : undefined
                  }
                  onRemoveFromQuiz={
                    inspectedQuiz && inspectedQuizQuestion
                      ? () => {
                          void handleRemoveFromQuiz(
                            inspectedQuiz.id,
                            inspectedQuizQuestion.question.id,
                          );
                        }
                      : undefined
                  }
                  questionCardProps={{
                    manifest,
                    globalReveal,
                    onToggleGlobalReveal: () => setGlobalReveal((prev) => !prev),
                    quizzes,
                    activeQuizId: activeQuiz?.id ?? null,
                    mark: inspectedQuizQuestion
                      ? (savedMarksById.get(inspectedQuizQuestion.question.id) ?? null)
                      : null,
                    getMark: (id) => savedMarksById.get(id) ?? null,
                    onAddToQuiz: handleAddToQuiz,
                    onRemoveFromQuiz: handleRemoveFromQuiz,
                    onQuickCreateAndAdd: handleQuickCreateAndAdd,
                    onUpdateMark: handleUpdateMark,
                    onSuggestCorrection: setErrataQuestion,
                    localRemixes: inspectedQuizQuestion
                      ? (remixesByParent[inspectedQuizQuestion.question.id] ?? [])
                      : [],
                    onOpenRemix: (sourceQuestion, parentQuestionId, editingRemix) =>
                      setRemixModalState({ sourceQuestion, parentQuestionId, editingRemix }),
                    onDeleteRemix: async (remixId) => {
                      await deleteRemixedQuestion(remixId);
                      await refreshRemixesOnly();
                      showNotice('Removed local question remix.');
                    },
                    onDeferredAction: showNotice,
                  }}
                />
              </Suspense>
            );
          })()}
        </>
      )}

      {feedbackDrawerOpen && (
        <Suspense fallback={null}>
          <FeedbackDrawer
            open={feedbackDrawerOpen}
            onClose={() => setFeedbackDrawerOpen(false)}
            githubSession={githubSession}
            onSessionChange={handleGitHubSessionChange}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {githubSession && localImportModalOpen && (
        <Suspense fallback={null}>
          <LocalImportModal
            open={localImportModalOpen}
            username={githubSession.username}
            snapshot={localGuestSnapshot}
            busy={localImportBusy}
            onSkip={() => setLocalImportModalOpen(false)}
            onImport={handleImportLocalData}
            onDiscardLocal={handleClearLocalData}
          />
        </Suspense>
      )}

      {errataQuestion !== null && (
        <Suspense fallback={null}>
          <QuestionErrataModal
            open={errataQuestion !== null}
            question={errataQuestion}
            githubSession={githubSession}
            onClose={() => setErrataQuestion(null)}
            onOpenFeedbackAuth={() => setFeedbackDrawerOpen(true)}
            onSubmitted={(issueUrl, issueNumber) =>
              showNotice(`Submitted Errata GitHub Issue #${issueNumber} (${issueUrl}).`)
            }
          />
        </Suspense>
      )}

      {remixModalState !== null && (
        <Suspense fallback={null}>
          <QuestionRemixModal
            open={remixModalState !== null}
            sourceQuestion={remixModalState?.sourceQuestion ?? null}
            parentQuestionId={remixModalState?.parentQuestionId ?? null}
            editingRemix={remixModalState?.editingRemix ?? null}
            manifest={manifest}
            githubSession={githubSession}
            onClose={() => setRemixModalState(null)}
            onOpenFeedbackAuth={() => setFeedbackDrawerOpen(true)}
            onSavedLocal={() => {
              void refreshRemixesOnly();
              showNotice('Saved remixed variant locally.');
            }}
            onSubmittedCommunity={(_record, issueUrl, issueNumber) => {
              void refreshRemixesOnly();
              showNotice(`Saved locally & submitted Variant Issue #${issueNumber} (${issueUrl}).`);
            }}
          />
        </Suspense>
      )}

      {noticeMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[80] flex max-w-md items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-900 shadow-lg dark:border-indigo-800 dark:bg-indigo-950/95 dark:text-indigo-100"
        >
          <span className="min-w-0 flex-1 break-words">{noticeMessage}</span>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <TruncatedTextTooltip />

      <TelemetryConsentBanner
        githubSession={githubSession}
        onOpenSettings={() => setTelemetrySettingsOpen(true)}
        onNotice={showNotice}
      />

      <TelemetrySettingsModal
        open={telemetrySettingsOpen}
        onClose={() => setTelemetrySettingsOpen(false)}
        githubSession={githubSession}
        onNotice={showNotice}
      />
    </div>
  );
}

export default EducatorApp;

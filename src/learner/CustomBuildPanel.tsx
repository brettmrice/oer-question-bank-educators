import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { QuestionMasteryRecord } from '@/lib/db';
import { querySemanticCandidates } from '@/lib/duckdb';
import {
  computeHybridRrfRanking,
  extractClinicalQueryTokens,
} from '@/lib/hybridRanker';
import {
  assembleCustomBuildQuestionIds,
  computeCustomBuildDeliverySummary,
  distributeEvenGroupWeights,
  rebalanceCustomGroupWeightsOnChange,
  scaleCustomGroupWeightsOnAdd,
  scaleCustomGroupWeightsOnRemove,
} from '@/lib/learnerAssessmentBuilder';
import {
  createInitialCustomBuildSessionState,
  type CustomBuildSessionState,
  type ManagedCustomBuildGroup,
  type QuestionCountChoice,
  type SearchPreview,
} from '@/learner/assessmentsSessionState';
import {
  buildCertBreakdown,
  buildCertBreakdownBySection,
  computeEffectiveExcludedSet,
  getQuestionCertBucket,
  toggleCertInList,
  toggleRowInList,
  useAnimatedCountMap,
  type CertSection,
} from '@/learner/customBuild/certBreakdown';
import { CustomBuildFooter } from '@/learner/customBuild/CustomBuildFooter';
import {
  CustomBuildGroupsTable,
  type EffectiveGroupEntry,
} from '@/learner/customBuild/CustomBuildGroupsTable';
import {
  CustomBuildHeader,
  CustomBuildPreviewAccordion,
} from '@/learner/customBuild/CustomBuildHeaderAndPreview';
import {
  AiSemanticConsentModal,
  CustomBuildPostExitModal,
} from '@/learner/customBuild/CustomBuildModals';
import {
  cancelActiveDownloads,
  downloadAndActivateShards,
  runHybridSemanticSearch,
  type SemanticDownloadSnapshot,
} from '@/lib/semanticClient';
import { getAutoUnlockCachedShardIds } from '@/lib/shardCache';
import { DEFAULT_FILTERS, type ManifestData, type QuestionRecord } from '@/types/question';

export type { QuestionCountChoice };

const APPROX_MODEL_BYTES = 33 * 1024 * 1024;
const EMPTY_QUESTIONS: QuestionRecord[] = [];

export interface CustomBuildLaunchPayload {
  title: string;
  mode: 'tutor' | 'exam';
  timeLimitSeconds: number | null;
  questionIds: string[];
  endless?: boolean;
}

export interface ExitedCustomBuildPrompt {
  title: string;
  savedToHistory: boolean;
}

export interface CustomBuildPanelProps {
  manifest: ManifestData | null;
  mastery: QuestionMasteryRecord[];
  sessionState?: CustomBuildSessionState;
  onSessionStateChange?: React.Dispatch<React.SetStateAction<CustomBuildSessionState>>;
  isLaunching?: boolean;
  onLaunchCustomBuild: (payload: CustomBuildLaunchPayload) => Promise<void> | void;
  exitedCustomBuild?: ExitedCustomBuildPrompt | null;
  onEditExistingCustomBuild?: () => void;
  onStartNewCustomBuild?: () => Promise<void> | void;
}

export function CustomBuildPanel({
  manifest,
  mastery,
  sessionState,
  onSessionStateChange,
  isLaunching = false,
  onLaunchCustomBuild,
  exitedCustomBuild = null,
  onEditExistingCustomBuild,
  onStartNewCustomBuild,
}: CustomBuildPanelProps): React.ReactElement {
  const [internalSession, setInternalSession] = useState<CustomBuildSessionState>(
    createInitialCustomBuildSessionState,
  );
  const session = sessionState ?? internalSession;
  const setSession = onSessionStateChange ?? setInternalSession;

  const {
    step = 'build',
    buildTitle,
    query,
    searchMode,
    showSearchedStatus,
    searchError,
    preview,
    excludedPreviewCerts,
    groups,
    shuffleAll,
    selectedQuestionCount,
    deliveryMode,
  } = session;

  const updateSession = useCallback(
    (patch: Partial<CustomBuildSessionState>) => {
      setSession((prev) => ({ ...prev, ...patch }));
    },
    [setSession],
  );

  const setBuildTitle = useCallback((next: string) => updateSession({ buildTitle: next }), [updateSession]);
  const setQuery = useCallback((next: string) => updateSession({ query: next }), [updateSession]);
  const setSearchMode = useCallback((next: 'lexical' | 'semantic') => updateSession({ searchMode: next }), [updateSession]);
  const setShowSearchedStatus = useCallback((next: boolean) => updateSession({ showSearchedStatus: next }), [updateSession]);
  const setSearchError = useCallback((next: string | null) => updateSession({ searchError: next }), [updateSession]);
  const setPreview = useCallback(
    (next: SearchPreview | null | ((prev: SearchPreview | null) => SearchPreview | null)) => {
      setSession((prev) => ({
        ...prev,
        preview: typeof next === 'function' ? next(prev.preview) : next,
      }));
    },
    [setSession],
  );
  const setExcludedPreviewCerts = useCallback(
    (next: string[] | ((prev: string[]) => string[])) => {
      setSession((prev) => ({
        ...prev,
        excludedPreviewCerts: typeof next === 'function' ? next(prev.excludedPreviewCerts) : next,
      }));
    },
    [setSession],
  );
  const setGroups = useCallback(
    (
      next:
        | ManagedCustomBuildGroup[]
        | ((prev: ManagedCustomBuildGroup[]) => ManagedCustomBuildGroup[]),
    ) => {
      setSession((prev) => ({
        ...prev,
        groups: typeof next === 'function' ? next(prev.groups) : next,
      }));
    },
    [setSession],
  );
  const setShuffleAll = useCallback((next: boolean) => updateSession({ shuffleAll: next }), [updateSession]);
  const setSelectedQuestionCount = useCallback((next: QuestionCountChoice) => updateSession({ selectedQuestionCount: next }), [updateSession]);
  const setDeliveryMode = useCallback((next: 'tutor' | 'exam') => updateSession({ deliveryMode: next }), [updateSession]);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(buildTitle);
  const skipTitleBlurCommitRef = useRef(false);
  const preEditGroupTitlesRef = useRef<Record<string, string>>({});
  const skipGroupBlurIdRef = useRef<string | null>(null);

  const [cachedShardIds, setCachedShardIds] = useState<string[]>([]);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [isSavingNewSearch, setIsSavingNewSearch] = useState(false);
  const [downloadSnapshot, setDownloadSnapshot] = useState<SemanticDownloadSnapshot | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [isSearching, setIsSearching] = useState(false);
  const [searchElapsedSeconds, setSearchElapsedSeconds] = useState(0);
  const searchRunIdRef = useRef(0);
  const searchStartMsRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isSearching) return;
    if (searchStartMsRef.current === null) {
      searchStartMsRef.current = performance.now();
    }
    const timer = window.setInterval(() => {
      const startMs = searchStartMsRef.current;
      if (startMs === null) return;
      const elapsed = Math.max(0, (performance.now() - startMs) / 1000);
      setSearchElapsedSeconds(elapsed);
    }, 100);
    return () => {
      window.clearInterval(timer);
    };
  }, [isSearching]);

  const masteryMap = useMemo(
    () => new Map(mastery.map((m) => [m.questionId, m])),
    [mastery],
  );

  const estimatedDownloadBytes = useMemo(() => {
    if (!manifest) return APPROX_MODEL_BYTES;
    return (
      APPROX_MODEL_BYTES +
      manifest.shards.reduce((sum, s) => sum + s.vectors.bytes + s.ids.bytes, 0)
    );
  }, [manifest]);

  const refreshCachedShards = useCallback(async () => {
    if (!manifest) {
      setCachedShardIds([]);
      return;
    }
    try {
      const ids = await getAutoUnlockCachedShardIds(manifest);
      setCachedShardIds(ids);
    } catch {
      setCachedShardIds([]);
    }
  }, [manifest]);

  useEffect(() => {
    void refreshCachedShards();
  }, [refreshCachedShards]);

  const previewQuestions = preview?.questions ?? EMPTY_QUESTIONS;

  const previewCertRows = useMemo(
    () => buildCertBreakdownBySection(previewQuestions, { includeZeroCerts: true }),
    [previewQuestions],
  );

  const allVisiblePreviewCodes = useMemo(
    () =>
      previewCertRows.flatMap((row) =>
        row.items.filter((item) => item.count > 0).map((item) => item.code),
      ),
    [previewCertRows],
  );

  const effectiveExcludedSet = useMemo(
    () => computeEffectiveExcludedSet(allVisiblePreviewCodes, excludedPreviewCerts),
    [allVisiblePreviewCodes, excludedPreviewCerts],
  );

  const activePreviewQuestions = useMemo(() => {
    if (effectiveExcludedSet.size === 0) return previewQuestions;
    return previewQuestions.filter((q) => {
      const bucket = getQuestionCertBucket(q);
      if (!bucket) return true;
      return !effectiveExcludedSet.has(bucket.code);
    });
  }, [previewQuestions, effectiveExcludedSet]);

  const targetPreviewCountMap = useMemo(() => {
    const map = new Map<string, number>();
    map.set('__total__', activePreviewQuestions.length);
    for (const row of previewCertRows) {
      for (const item of row.items) {
        map.set(item.code, item.count);
      }
    }
    return map;
  }, [activePreviewQuestions.length, previewCertRows]);

  const displayPreviewCountMap = useAnimatedCountMap(targetPreviewCountMap, isSearching);
  const displayedPreviewTotal =
    displayPreviewCountMap.get('__total__') ?? activePreviewQuestions.length;

  const effectiveGroupEntries = useMemo<EffectiveGroupEntry[]>(() => {
    return groups.map((g) => {
      const pool = g.poolQuestions;
      const rows = buildCertBreakdownBySection(pool);
      const visibleCodes = rows.flatMap((row) => row.items.map((item) => item.code));
      const effExcluded = computeEffectiveExcludedSet(visibleCodes, g.excludedCerts);
      const activeQuestions =
        effExcluded.size === 0
          ? pool
          : pool.filter((q) => {
              const bucket = getQuestionCertBucket(q);
              if (!bucket) return true;
              return !effExcluded.has(bucket.code);
            });
      const activeIds = activeQuestions.map((q) => q.id);
      return {
        group: {
          ...g,
          matchedIds: activeIds,
          pickCount: activeIds.length,
        },
        rows,
        visibleCodes,
        effExcluded,
      };
    });
  }, [groups]);

  const effectiveGroups = useMemo(
    () => effectiveGroupEntries.map((entry) => entry.group),
    [effectiveGroupEntries],
  );

  const deliverySummary = useMemo(
    () => computeCustomBuildDeliverySummary(effectiveGroups),
    [effectiveGroups],
  );

  const totalGroupWeight = useMemo(
    () => groups.reduce((sum, g) => sum + g.weightPct, 0),
    [groups],
  );

  const evenGroupWeights = useMemo(
    () => distributeEvenGroupWeights(groups.length),
    [groups.length],
  );

  const isAlreadyEvenWeights = useMemo(
    () =>
      groups.length <= 1 ||
      groups.every((g, idx) => g.weightPct === evenGroupWeights[idx]),
    [groups, evenGroupWeights],
  );

  const togglePreviewCert = (code: string) => {
    setExcludedPreviewCerts((prev) =>
      toggleCertInList(code, allVisiblePreviewCodes, effectiveExcludedSet, prev),
    );
  };

  const togglePreviewRow = (section: CertSection) => {
    setExcludedPreviewCerts((prev) =>
      toggleRowInList(section, previewCertRows, allVisiblePreviewCodes, effectiveExcludedSet, prev),
    );
  };

  const handleSelectSearchMode = (mode: 'lexical' | 'semantic') => {
    setShowSearchedStatus(false);
    if (mode === 'lexical') {
      setSearchMode('lexical');
      return;
    }
    if (cachedShardIds.length > 0) {
      setSearchMode('semantic');
      return;
    }
    setDownloadError(null);
    setDownloadSnapshot(null);
    setConsentModalOpen(true);
  };

  const handleDenyConsent = () => {
    if (downloadSnapshot?.isDownloading) {
      cancelActiveDownloads();
    }
    setDownloadSnapshot(null);
    setDownloadError(null);
    setConsentModalOpen(false);
    setSearchMode('lexical');
  };

  const handleAllowDownload = async () => {
    if (!manifest) return;
    setDownloadError(null);
    try {
      const allShardIds = manifest.shards.map((s) => s.shardId);
      const activated = await downloadAndActivateShards(
        manifest,
        allShardIds,
        setDownloadSnapshot,
      );
      if (activated.length === 0) {
        setSearchMode('lexical');
        setConsentModalOpen(false);
        return;
      }
      setCachedShardIds(activated);
      await refreshCachedShards();
      setSearchMode('semantic');
      setShowSearchedStatus(false);
      setConsentModalOpen(false);
      setDownloadSnapshot(null);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : 'Failed to download the AI semantic model.',
      );
      setDownloadSnapshot(null);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = query.trim();
    if (!manifest) return;
    if (trimmed.length < 2) {
      setSearchError('Enter at least 2 characters to search topics.');
      return;
    }

    const runId = ++searchRunIdRef.current;
    const searchStart = performance.now();
    searchStartMsRef.current = searchStart;

    const allShardIds = manifest.shards.map((s) => s.shardId);
    const useSemantic = searchMode === 'semantic' && cachedShardIds.length > 0;
    const initialSource: 'semantic' | 'lexical' = useSemantic ? 'semantic' : 'lexical';

    setSearchError(null);
    setSearchElapsedSeconds(0);
    setShowSearchedStatus(false);
    setIsSearching(true);
    setPreview({
      query: trimmed,
      questions: [],
      matchSource: initialSource,
      elapsedSeconds: null,
    });

    const streamedSeen = new Set<string>();
    const streamedQuestions: QuestionRecord[] = [];
    const handleBatch = (batch: QuestionRecord[]) => {
      if (searchRunIdRef.current !== runId) return;
      let added = false;
      for (const q of batch) {
        if (!q.id || streamedSeen.has(q.id)) continue;
        streamedSeen.add(q.id);
        streamedQuestions.push(q);
        added = true;
      }
      if (added) {
        const snapshot = [...streamedQuestions];
        setPreview((prev) => (prev ? { ...prev, questions: snapshot } : prev));
      }
    };

    try {
      let matchedQuestions: QuestionRecord[] = [];
      let matchSource: 'semantic' | 'lexical' = initialSource;

      if (useSemantic) {
        const semOut = await runHybridSemanticSearch(
          manifest,
          trimmed,
          cachedShardIds,
          DEFAULT_FILTERS,
          handleBatch,
        );
        matchedQuestions = semOut.items.map((item) => item.question);
        matchSource = 'semantic';
      } else {
        const tokens = extractClinicalQueryTokens(trimmed);
        const candidates = await querySemanticCandidates(
          manifest,
          allShardIds,
          DEFAULT_FILTERS,
          [],
          tokens,
          handleBatch,
        );
        const ranked = computeHybridRrfRanking(candidates, trimmed, [], 100);
        matchedQuestions = ranked.map((r) => r.question);
        matchSource = 'lexical';
      }

      if (searchRunIdRef.current !== runId) return;

      const seen = new Set<string>();
      const uniqueQuestions: QuestionRecord[] = [];
      for (const q of matchedQuestions) {
        if (!q.id || seen.has(q.id)) continue;
        seen.add(q.id);
        uniqueQuestions.push(q);
      }

      const elapsedSeconds = Math.max(0, (performance.now() - searchStart) / 1000);
      setSearchElapsedSeconds(elapsedSeconds);
      setShowSearchedStatus(true);
      setPreview({
        query: trimmed,
        questions: uniqueQuestions,
        matchSource,
        elapsedSeconds,
      });
    } catch (err) {
      if (searchRunIdRef.current !== runId) return;
      setSearchError(err instanceof Error ? err.message : 'Search failed. Please try again.');
      setShowSearchedStatus(false);
      setPreview(null);
    } finally {
      if (searchRunIdRef.current === runId) {
        searchStartMsRef.current = null;
        setIsSearching(false);
      }
    }
  };

  const handleAddGroup = () => {
    if (!preview || activePreviewQuestions.length === 0) return;
    const matchedIds = activePreviewQuestions.map((q) => q.id);
    const newGroup: ManagedCustomBuildGroup = {
      id: `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: preview.query,
      query: preview.query,
      matchedIds,
      deliveryMode: 'all',
      pickCount: matchedIds.length,
      disciplineBreakdown: buildCertBreakdown(activePreviewQuestions),
      topicBreakdown: [],
      matchSource: preview.matchSource,
      poolQuestions: preview.questions,
      excludedCerts: Array.from(effectiveExcludedSet),
      isRefining: false,
      weightPct: 100,
    };
    setSession((prev) => {
      const nextWeights = scaleCustomGroupWeightsOnAdd(prev.groups.map((g) => g.weightPct));
      const updatedExisting = prev.groups.map((g, idx) => ({
        ...g,
        weightPct: nextWeights[idx] ?? g.weightPct,
      }));
      return {
        ...prev,
        groups: [
          ...updatedExisting,
          { ...newGroup, weightPct: nextWeights[nextWeights.length - 1] ?? 100 },
        ],
        query: '',
        preview: null,
        showSearchedStatus: false,
        searchError: null,
      };
    });
  };

  const updateGroup = (id: string, patch: Partial<ManagedCustomBuildGroup>) => {
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  };

  const toggleGroupRefine = (group: ManagedCustomBuildGroup) => {
    if (group.isRefining) {
      updateGroup(group.id, {
        isRefining: false,
        title: group.title.trim() || group.query,
      });
    } else {
      setSession((prev) => ({
        ...prev,
        step: 'build',
        groups: prev.groups.map((g) =>
          g.id === group.id ? { ...g, isRefining: true } : g,
        ),
      }));
    }
  };

  const removeGroup = (id: string) => {
    setSession((prev) => {
      const removedIndex = prev.groups.findIndex((g) => g.id === id);
      if (removedIndex === -1) return prev;
      const nextWeights = scaleCustomGroupWeightsOnRemove(
        prev.groups.map((g) => g.weightPct),
        removedIndex,
      );
      const remaining = prev.groups
        .filter((g) => g.id !== id)
        .map((g, idx) => ({
          ...g,
          weightPct: nextWeights[idx] ?? g.weightPct,
        }));
      return {
        ...prev,
        step: remaining.length === 0 ? 'build' : prev.step,
        groups: remaining,
      };
    });
  };

  const handleGroupWeightChange = (id: string, nextWeight: number) => {
    setGroups((prev) => {
      const idx = prev.findIndex((g) => g.id === id);
      if (idx === -1) return prev;
      const nextWeights = rebalanceCustomGroupWeightsOnChange(
        prev.map((g) => g.weightPct),
        idx,
        nextWeight,
      );
      return prev.map((g, i) => ({
        ...g,
        weightPct: nextWeights[i] ?? g.weightPct,
      }));
    });
  };

  const handleResetEvenWeights = () => {
    setGroups((prev) => {
      const nextWeights = distributeEvenGroupWeights(prev.length);
      return prev.map((g, idx) => ({
        ...g,
        weightPct: nextWeights[idx] ?? g.weightPct,
      }));
    });
  };

  const isEndless = selectedQuestionCount === 'endless';
  const deliverableCount = isEndless
    ? deliverySummary.uniquePoolTotal
    : groups.length > 0
      ? Math.min(selectedQuestionCount, deliverySummary.uniquePoolTotal)
      : selectedQuestionCount;
  const estimatedExamMinutes = isEndless ? 0 : Math.round(deliverableCount * 1.5);

  const handleBegin = async () => {
    if (effectiveGroups.length === 0 || deliverySummary.uniquePoolTotal === 0) return;
    const questionIds = assembleCustomBuildQuestionIds(effectiveGroups, {
      shuffleAll,
      targetCount: isEndless ? deliverySummary.uniquePoolTotal : selectedQuestionCount,
      masteryMap,
    });
    if (questionIds.length === 0) return;

    const label = buildTitle.trim() || 'Custom Build';

    await onLaunchCustomBuild({
      title: label,
      mode: deliveryMode,
      timeLimitSeconds:
        !isEndless && deliveryMode === 'exam'
          ? Math.max(1, Math.round(questionIds.length * 1.5)) * 60
          : null,
      questionIds,
      endless: isEndless,
    });
  };

  const isConfigureStep = step === 'configure' && groups.length > 0;
  const canProceed = effectiveGroups.length > 0 && deliverySummary.uniquePoolTotal > 0;

  const handleNext = () => {
    if (!canProceed) return;
    setSession((prev) => ({
      ...prev,
      step: 'configure',
      groups: prev.groups.map((g) =>
        g.isRefining
          ? { ...g, isRefining: false, title: g.title.trim() || g.query }
          : g,
      ),
    }));
  };

  const handleBack = () => {
    updateSession({ step: 'build' });
  };

  const hasGroups = groups.length > 0;
  const canBegin = canProceed && !isLaunching;

  const startTitleEdit = () => {
    skipTitleBlurCommitRef.current = false;
    setTitleDraft(buildTitle);
    setIsEditingTitle(true);
  };

  const commitTitleEdit = () => {
    if (skipTitleBlurCommitRef.current) {
      skipTitleBlurCommitRef.current = false;
      return;
    }
    const nextTitle = titleDraft.trim() || 'Custom Build';
    setBuildTitle(nextTitle);
    setTitleDraft(nextTitle);
    setIsEditingTitle(false);
  };

  const cancelTitleEdit = () => {
    skipTitleBlurCommitRef.current = true;
    setTitleDraft(buildTitle);
    setIsEditingTitle(false);
  };

  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <CustomBuildHeader
        manifest={manifest}
        buildTitle={buildTitle}
        isEditingTitle={isEditingTitle}
        titleDraft={titleDraft}
        onTitleDraftChange={setTitleDraft}
        onStartTitleEdit={startTitleEdit}
        onCommitTitleEdit={commitTitleEdit}
        onCancelTitleEdit={cancelTitleEdit}
        isConfigureStep={isConfigureStep}
        searchMode={searchMode}
        onSelectSearchMode={handleSelectSearchMode}
        query={query}
        onQueryChange={(next) => {
          setQuery(next);
          setShowSearchedStatus(false);
        }}
        isSearching={isSearching}
        searchElapsedSeconds={searchElapsedSeconds}
        showSearchedStatus={showSearchedStatus}
        previewElapsedSeconds={preview?.elapsedSeconds}
        searchError={searchError}
        onSearchSubmit={handleSearch}
      />

      {/* Scrollable middle section: preview + groups list */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {preview && (
          <CustomBuildPreviewAccordion
            preview={preview}
            isConfigureStep={isConfigureStep}
            isSearching={isSearching}
            displayedPreviewTotal={displayedPreviewTotal}
            activePreviewQuestions={activePreviewQuestions}
            previewCertRows={previewCertRows}
            effectiveExcludedSet={effectiveExcludedSet}
            displayPreviewCountMap={displayPreviewCountMap}
            onClearPreview={() => {
              searchRunIdRef.current += 1;
              setPreview(null);
              setShowSearchedStatus(false);
            }}
            onAddGroup={handleAddGroup}
            onToggleCert={togglePreviewCert}
            onToggleRow={togglePreviewRow}
          />
        )}

        <CustomBuildGroupsTable
          groups={groups}
          effectiveGroupEntries={effectiveGroupEntries}
          shuffleAll={shuffleAll}
          totalGroupWeight={totalGroupWeight}
          uniquePoolTotal={deliverySummary.uniquePoolTotal}
          overlapCount={deliverySummary.overlapCount}
          isAlreadyEvenWeights={isAlreadyEvenWeights}
          preEditGroupTitlesRef={preEditGroupTitlesRef}
          skipGroupBlurIdRef={skipGroupBlurIdRef}
          onSetShuffleAll={setShuffleAll}
          onToggleGroupRefine={toggleGroupRefine}
          onUpdateGroup={updateGroup}
          onRemoveGroup={removeGroup}
          onGroupWeightChange={handleGroupWeightChange}
          onResetEvenWeights={handleResetEvenWeights}
        />
      </div>

      <CustomBuildFooter
        isConfigureStep={isConfigureStep}
        hasGroups={hasGroups}
        canProceed={canProceed}
        canBegin={canBegin}
        isLaunching={isLaunching}
        isEndless={isEndless}
        selectedQuestionCount={selectedQuestionCount}
        deliveryMode={deliveryMode}
        deliverableCount={deliverableCount}
        estimatedExamMinutes={estimatedExamMinutes}
        onSelectQuestionCount={setSelectedQuestionCount}
        onSelectDeliveryMode={setDeliveryMode}
        onNext={handleNext}
        onBack={handleBack}
        onBegin={handleBegin}
      />

      {exitedCustomBuild && (
        <CustomBuildPostExitModal
          open={Boolean(exitedCustomBuild) && !consentModalOpen}
          title={exitedCustomBuild.title}
          savedToHistory={exitedCustomBuild.savedToHistory}
          isSavingNewSearch={isSavingNewSearch}
          onEditExisting={() => {
            if (onEditExistingCustomBuild) {
              onEditExistingCustomBuild();
            } else {
              updateSession({ step: 'build' });
            }
          }}
          onNewSearch={async () => {
            setIsSavingNewSearch(true);
            try {
              await onStartNewCustomBuild?.();
            } finally {
              setIsSavingNewSearch(false);
            }
          }}
        />
      )}

      <AiSemanticConsentModal
        open={consentModalOpen}
        manifest={manifest}
        estimatedDownloadBytes={estimatedDownloadBytes}
        downloadSnapshot={downloadSnapshot}
        downloadError={downloadError}
        onDeny={handleDenyConsent}
        onAllowDownload={() => void handleAllowDownload()}
      />
    </div>
  );
}

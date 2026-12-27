import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  SemanticSearchHistoryEntry,
  SidebarMode,
} from '@/components/FilterSidebar';
import { useModeQueryData } from '@/hooks/useModeQueryData';
import type { SavedQuestionRecord } from '@/lib/db';
import { VocabularyIndex } from '@/lib/fuzzySearch';
import type { HybridRankedItem } from '@/lib/hybridRanker';
import { fetchVocabulary } from '@/lib/manifest';
import {
  EMPTY_BANK_SELECTION,
  EMPTY_BLOOM_SELECTION,
  setSearchVocabulary,
} from '@/lib/queryBuilder';
import {
  buildMarkQueryConstraint,
  upsertSemanticSearchHistory,
} from '@/lib/quizStore';
import { runHybridSemanticSearch } from '@/lib/semanticClient';
import { getAutoUnlockCachedShardIds } from '@/lib/shardCache';
import { buildQuestionRanges, type QuestionRange } from '@/lib/variantGrouping';
import {
  DEFAULT_FILTERS,
  type FilterState,
  type ManifestData,
  type QuestionRecord,
} from '@/types/question';
import {
  computeScopedSemanticShards,
  computeSemanticBankCounts,
} from './EducatorQueryHelpers';
import {
  useEducatorBenchmarkCatalog,
  useQuestionBenchmarksLru,
} from './useEducatorBenchmarkData';
import { useSemanticHistoryActions } from './useSemanticHistoryActions';

interface UseEducatorSearchOptions {
  manifest: ManifestData | null;
  activeView: 'explore' | 'practice' | 'adaptive' | 'courses';
  setActiveView: React.Dispatch<
    React.SetStateAction<'explore' | 'practice' | 'adaptive' | 'courses'>
  >;
  savedMarksById: Map<string, SavedQuestionRecord>;
  questionListRef: React.RefObject<HTMLDivElement | null>;
  scrollTopByModeRef: React.MutableRefObject<Record<SidebarMode, number>>;
}

export function useEducatorSearch({
  manifest,
  activeView,
  setActiveView,
  savedMarksById,
  questionListRef,
  scrollTopByModeRef,
}: UseEducatorSearchOptions) {
  const [searchVocabulary, setSearchVocabularyState] = useState<VocabularyIndex | null>(null);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('explore');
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

  const semanticSeqRef = useRef(0);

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
        .catch(() => {});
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

  const semanticBankCounts = useMemo(
    () =>
      computeSemanticBankCounts(
        hasSearchSemantic,
        unfilteredSemanticResults,
        unfilteredSemanticRanges,
      ),
    [hasSearchSemantic, unfilteredSemanticResults, unfilteredSemanticRanges],
  );

  const { scopedSemanticShards, unloadedSelectedShards } = useMemo(
    () => computeScopedSemanticShards(manifest, activeSemanticShards, searchModeFilters),
    [
      manifest,
      activeSemanticShards,
      searchModeFilters,
    ],
  );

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
  }, [questionListRef, scrollTopByModeRef]);

  const handleSearchInitialQueryStart = useCallback(() => {
    scrollTopByModeRef.current.search = 0;
    searchStartedAtRef.current = performance.now();
    setSearchCompleteMs(null);
    setSearchRunId((prev) => prev + 1);
    if (sidebarModeRef.current === 'search') {
      questionListRef.current?.scrollTo({ top: 0 });
    }
  }, [questionListRef, scrollTopByModeRef]);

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

  const {
    benchmarkCatalog,
    benchmarkCounts,
    exploreFiltersWithBenchmarks,
    searchFiltersWithBenchmarks,
  } = useEducatorBenchmarkCatalog(filtersByMode.explore, filtersByMode.search);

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

  const {
    handleRestoreSemanticHistory,
    handleToggleSemanticLock,
    handleDeleteSemanticHistory,
    handleClearUnlockedSemanticHistory,
    handleToggleSemanticQuizLink,
    handleUpdateSemanticNote,
  } = useSemanticHistoryActions({
    semanticSearchHistory,
    semanticSearchHistoryRef,
    activeKeywordHistoryIdRef,
    activeSemanticHistoryIdRef,
    setSemanticSearchHistory,
    setActiveSemanticHistoryId,
    setActiveView,
    setSidebarMode,
    setSemanticPrompt,
    setUnfilteredSemanticResults,
    setUnfilteredSemanticRanges,
    setFiltersByMode,
    applyModeFilterPatch,
  });

  const openSemanticModal = useCallback(
    (preselect?: string[], promptHint?: string) => {
      setModalPreselectShards(preselect ?? null);
      setModalInitialPrompt(promptHint ?? semanticPrompt);
      setSemanticModalOpen(true);
    },
    [semanticPrompt],
  );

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
    return activeModeData.questions.map((question) => ({
      question,
      semanticMatch: undefined,
    }));
  }, [isSemanticActive, semanticResults, semanticVisibleCount, activeModeData.questions]);

  const questionBenchmarks = useQuestionBenchmarksLru(displayedItems);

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

  return {
    searchVocabulary,
    sidebarMode,
    sidebarModeRef,
    setSidebarMode,
    filtersByMode,
    setFiltersByMode,
    filters,
    setExploreFilters,
    setSearchFilters,
    updateExploreFilters,
    updateSearchFilters,
    updateFilters,
    resetFilters,
    exploreQueryData,
    searchQueryData,
    activeModeData,
    benchmarkCatalog,
    benchmarkCounts,
    questionBenchmarks,
    hasSearchSemantic,
    isSemanticActive,
    semanticModalOpen,
    setSemanticModalOpen,
    modalPreselectShards,
    setModalPreselectShards,
    modalInitialPrompt,
    activeSemanticShards,
    setActiveSemanticShards,
    scopedSemanticShards,
    unloadedSelectedShards,
    semanticPrompt,
    setSemanticPrompt,
    unfilteredSemanticResults,
    setUnfilteredSemanticResults,
    unfilteredSemanticRanges,
    setUnfilteredSemanticRanges,
    unfilteredSemanticVariantIdsByRep,
    semanticResults,
    semanticQuestionRanges,
    semanticRawTotal,
    semanticBankCounts,
    semanticLoading,
    semanticError,
    semanticLoadTimeMs,
    semanticVisibleCount,
    setSemanticVisibleCount,
    semanticSearchHistory,
    setSemanticSearchHistory,
    semanticLogModalOpen,
    setSemanticLogModalOpen,
    activeSemanticHistoryId,
    exploreRunId,
    exploreCompleteMs,
    exploreStartedAtRef,
    isExploreModeLoading,
    searchRunId,
    searchCompleteMs,
    searchStartedAtRef,
    isSearchModeSearching,
    ensureTopicFacets,
    openSemanticModal,
    handleSubmitSemanticPrompt,
    handleClearSemanticPrompt,
    handleClearKeywordSearch,
    handleRestoreSemanticHistory,
    handleToggleSemanticLock,
    handleDeleteSemanticHistory,
    handleClearUnlockedSemanticHistory,
    handleToggleSemanticQuizLink,
    handleUpdateSemanticNote,
    displayedItems,
  };
}

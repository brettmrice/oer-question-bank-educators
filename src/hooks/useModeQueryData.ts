import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MarkCounts, SemanticBankCounts, SidebarMode } from '@/components/FilterSidebar';
import type { SavedQuestionRecord } from '@/lib/db';
import {
  queryAscpPathFacets,
  queryAvailableBloomLevels,
  queryBloomCounts,
  queryKeywordBankCounts,
  queryMatchingQuestionIds,
  queryQuestions,
} from '@/lib/duckdb';
import { trackGaEvent } from '@/lib/googleAnalytics';
import type { HybridRankedItem } from '@/lib/hybridRanker';
import {
  EMPTY_BLOOM_SELECTION,
  selectTargetShards,
} from '@/lib/queryBuilder';
import { buildMarkQueryConstraint } from '@/lib/quizStore';
import type { QuestionRange } from '@/lib/variantGrouping';
import type {
  AscpPathFacet,
  FilterState,
  ManifestData,
  MarkQueryConstraint,
  QuestionRecord,
  ShardManifest,
} from '@/types/question';

export interface UseModeQueryDataOptions {
  mode: SidebarMode;
  manifest: ManifestData | null;
  activeView: 'explore' | 'practice' | 'adaptive' | 'courses';
  filters: FilterState;
  setModeFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  savedMarksById: Map<string, SavedQuestionRecord>;
  relevantMarkedIds: string[];
  requestedTopicCodes: string[];
  recordLoadTime?: (ms: number) => void;
  onInitialQueryStart?: () => void;
  onKeywordQuerySuccess?: (
    rawTotal: number,
    trimmedKeyword: string,
    snapshotFilters: FilterState,
  ) => void;
  onKeywordQueryCleared?: () => void;
  hasSearchSemantic?: boolean;
  semanticBankScopedResults?: HybridRankedItem[];
  semanticResults?: HybridRankedItem[];
  unfilteredSemanticRanges?: Record<string, QuestionRange>;
  scopedSemanticShards?: string[];
}

export interface ModeQueryData {
  questions: QuestionRecord[];
  questionRanges: Record<string, QuestionRange>;
  selectedVariantIdsByRep: Record<string, string[]>;
  totalCount: number;
  rawTotalCount: number;
  loading: boolean;
  loadingMore: boolean;
  queryError: string | null;
  keywordLoadTimeMs: number | null;
  ascpPathFacets: AscpPathFacet[];
  facetsLoading: boolean;
  availableBloomLevels: string[] | null;
  bloomCounts: Record<string, number> | null;
  markCounts: MarkCounts;
  keywordBankCounts: SemanticBankCounts | null;
  hasSelectedTopics: boolean;
  hasSearchKeyword: boolean;
  isSemanticActive: boolean;
  showTopicSelectionPrompt: boolean;
  loadedQuestionCount: number;
}

const EMPTY_SEMANTIC_RESULTS: HybridRankedItem[] = [];
const EMPTY_SEMANTIC_RANGES: Record<string, QuestionRange> = {};
const EMPTY_SHARDS: string[] = [];

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areOptionalStringArraysEqual(a?: string[], b?: string[]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return areStringArraysEqual(a, b);
}

function areMarkConstraintsEqual(
  a: MarkQueryConstraint | undefined,
  b: MarkQueryConstraint | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Boolean(a.includeUnmarked) === Boolean(b.includeUnmarked) &&
    areOptionalStringArraysEqual(a.includeIds, b.includeIds) &&
    areOptionalStringArraysEqual(a.allMarkedIds, b.allMarkedIds) &&
    areOptionalStringArraysEqual(a.excludeIds, b.excludeIds)
  );
}

function withReconciledBloomLevels(prev: FilterState, nextBloomLevels: string[]): FilterState {
  if (areStringArraysEqual(prev.bloomLevels, nextBloomLevels) && prev.page === 1) {
    return prev;
  }
  return { ...prev, bloomLevels: nextBloomLevels, page: 1 };
}

function reconcileBloomSelection(
  prev: FilterState,
  presentLevels: string[],
  preserveEmptySelection: boolean,
): FilterState {
  if (!preserveEmptySelection) {
    return withReconciledBloomLevels(prev, presentLevels);
  }
  if (prev.bloomLevels.includes(EMPTY_BLOOM_SELECTION)) {
    return presentLevels.length === 0 ? withReconciledBloomLevels(prev, []) : prev;
  }
  if (prev.bloomLevels.length === 0) {
    return presentLevels.length === 0 ? prev : withReconciledBloomLevels(prev, presentLevels);
  }
  const presentSet = new Set(presentLevels);
  const filtered = prev.bloomLevels.filter((c) => presentSet.has(c));
  if (filtered.length === 0 && presentLevels.length > 0) {
    return withReconciledBloomLevels(prev, [EMPTY_BLOOM_SELECTION]);
  }
  return withReconciledBloomLevels(prev, filtered);
}

const BLOOM_LEVEL_ORDER = ['RE', 'UN', 'AP', 'AN'] as const;

function deriveSyncBloomLevelsFromShards(
  shards: ShardManifest[],
  guidelines: string[],
): string[] | null {
  if (shards.length === 0) return null;
  const totals: Record<string, number> = {};
  if (guidelines.length > 0) {
    for (const shard of shards) {
      if (!shard.guidelineStats) return null;
      for (const g of guidelines) {
        const hist = shard.guidelineStats[g]?.bloomHistogram;
        if (!hist) continue;
        for (const [code, cnt] of Object.entries(hist)) {
          totals[code] = (totals[code] ?? 0) + cnt;
        }
      }
    }
  } else {
    for (const shard of shards) {
      const hist = shard.bloomHistogram;
      if (!hist || Object.keys(hist).length === 0) return null;
      for (const [code, cnt] of Object.entries(hist)) {
        totals[code] = (totals[code] ?? 0) + cnt;
      }
    }
  }
  return BLOOM_LEVEL_ORDER.filter((code) => (totals[code] ?? 0) > 0);
}

/**
 * Manages independent query results, facets, counts, and Bloom availability
 * for a single sidebar mode ('explore' or 'search') so toggling between modes
 * never clears, re-fetches, or resets the other mode's state.
 */
export function useModeQueryData({
  mode,
  manifest,
  activeView,
  filters,
  setModeFilters,
  savedMarksById,
  relevantMarkedIds,
  requestedTopicCodes,
  recordLoadTime,
  onInitialQueryStart,
  onKeywordQuerySuccess,
  onKeywordQueryCleared,
  hasSearchSemantic = false,
  semanticBankScopedResults = EMPTY_SEMANTIC_RESULTS,
  semanticResults = EMPTY_SEMANTIC_RESULTS,
  unfilteredSemanticRanges = EMPTY_SEMANTIC_RANGES,
  scopedSemanticShards = EMPTY_SHARDS,
}: UseModeQueryDataOptions): ModeQueryData {
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [questionRanges, setQuestionRanges] = useState<Record<string, QuestionRange>>({});
  const [selectedVariantIdsByRep, setSelectedVariantIdsByRep] = useState<Record<string, string[]>>({});
  const [totalCount, setTotalCount] = useState<number>(0);
  const [rawTotalCount, setRawTotalCount] = useState<number>(0);
  const [keywordLoadTimeMs, setKeywordLoadTimeMs] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [ascpPathFacets, setAscpPathFacets] = useState<AscpPathFacet[]>([]);
  const [availableBloomLevels, setAvailableBloomLevels] = useState<string[] | null>(null);
  const [facetsLoading, setFacetsLoading] = useState<boolean>(false);
  const [bloomCounts, setBloomCounts] = useState<Record<string, number> | null>(null);
  const [scopedMarkedIds, setScopedMarkedIds] = useState<Set<string> | null>(null);
  const [keywordBankCounts, setKeywordBankCounts] = useState<SemanticBankCounts | null>(null);

  const querySeqRef = useRef(0);
  const facetSeqRef = useRef(0);
  const bloomSeqRef = useRef(0);
  const bloomCountsSeqRef = useRef(0);
  const markCountsSeqRef = useRef(0);
  const keywordBankSeqRef = useRef(0);

  const onInitialQueryStartRef = useRef(onInitialQueryStart);
  onInitialQueryStartRef.current = onInitialQueryStart;
  const onKeywordQuerySuccessRef = useRef(onKeywordQuerySuccess);
  onKeywordQuerySuccessRef.current = onKeywordQuerySuccess;
  const onKeywordQueryClearedRef = useRef(onKeywordQueryCleared);
  onKeywordQueryClearedRef.current = onKeywordQueryCleared;
  const lastGaSearchKeyRef = useRef<string | null>(null);
  const recordLoadTimeRef = useRef(recordLoadTime);
  recordLoadTimeRef.current = recordLoadTime;

  const isSemanticActive = mode === 'search' && hasSearchSemantic;
  useEffect(() => {
    if (!isSemanticActive || semanticResults.length === 0) return;
    const gaSearchKey = `semantic:${semanticResults.length}`;
    if (lastGaSearchKeyRef.current === gaSearchKey) return;
    lastGaSearchKeyRef.current = gaSearchKey;
    trackGaEvent('search_used', {
      search_mode: 'semantic',
      result_count: semanticResults.length,
    });
  }, [isSemanticActive, semanticResults.length]);
  const hasSelectedTopics =
    filters.disciplines.length > 0 ||
    filters.topicCodes.length > 0 ||
    filters.subtopics.length > 0 ||
    filters.leafTopics.length > 0 ||
    filters.ascpPaths.length > 0;
  const hasSearchKeyword = mode === 'search' && filters.keyword.trim().length > 0;
  const hasPsychometricFilters =
    (filters.empiricalDifficulty?.length ?? 0) > 0 ||
    (filters.discriminationFlags?.length ?? 0) > 0 ||
    Boolean(filters.benchmarkConstraint?.includeIds);
  const showTopicSelectionPrompt =
    !hasSelectedTopics && !isSemanticActive && !hasSearchKeyword;

  const prevMarkConstraintRef = useRef<MarkQueryConstraint | undefined>(undefined);
  const markConstraint = useMemo(() => {
    const next = buildMarkQueryConstraint(filters.marks, savedMarksById);
    if (areMarkConstraintsEqual(prevMarkConstraintRef.current, next)) {
      return prevMarkConstraintRef.current;
    }
    prevMarkConstraintRef.current = next;
    return next;
  }, [filters.marks, savedMarksById]);

  const effectiveFilters = useMemo(
    () => ({ ...filters, markConstraint }),
    [filters, markConstraint],
  );

  useEffect(() => {
    if (!manifest || showTopicSelectionPrompt || relevantMarkedIds.length === 0) {
      markCountsSeqRef.current += 1;
      setScopedMarkedIds(null);
      return;
    }

    if (isSemanticActive) {
      markCountsSeqRef.current += 1;
      const semanticIds = new Set(semanticResults.map((item) => item.question.id));
      setScopedMarkedIds(new Set(relevantMarkedIds.filter((id) => semanticIds.has(id))));
      return;
    }

    const targetShards = selectTargetShards(manifest, filters);
    if (targetShards.length === 0) {
      markCountsSeqRef.current += 1;
      setScopedMarkedIds(new Set());
      return;
    }

    const seq = ++markCountsSeqRef.current;
    queryMatchingQuestionIds(targetShards, filters, relevantMarkedIds)
      .then((matchingIds) => {
        if (seq !== markCountsSeqRef.current) return;
        setScopedMarkedIds(matchingIds);
      })
      .catch(() => {
        if (seq !== markCountsSeqRef.current) return;
        setScopedMarkedIds(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    manifest,
    showTopicSelectionPrompt,
    relevantMarkedIds,
    isSemanticActive,
    semanticResults,
    filters.disciplines,
    filters.topicCodes,
    filters.ascpPaths,
    filters.subtopics,
    filters.leafTopics,
    filters.bloomLevels,
    filters.difficultyMin,
    filters.difficultyMax,
    filters.guidelines,
    filters.subsetTags,
    filters.questionTypes,
    filters.keyword,
    filters.marks,
    filters.empiricalDifficulty,
    filters.discriminationFlags,
    filters.benchmarkConstraint,
  ]);

  const markCounts = useMemo<MarkCounts>(() => {
    if (showTopicSelectionPrompt || !scopedMarkedIds) {
      return { good: 0, bad: 0, notes: 0 };
    }
    let good = 0;
    let bad = 0;
    let notes = 0;
    for (const id of scopedMarkedIds) {
      const rec = savedMarksById.get(id);
      if (!rec) continue;
      if (rec.rating === 'good') good += 1;
      if (rec.rating === 'bad') bad += 1;
      if (rec.personalNote.trim().length > 0) notes += 1;
    }
    return { good, bad, notes };
  }, [showTopicSelectionPrompt, scopedMarkedIds, savedMarksById]);

  useEffect(() => {
    if (!manifest || isSemanticActive || activeView !== 'explore') return;
    if (showTopicSelectionPrompt) {
      querySeqRef.current += 1;
      setQuestions([]);
      setQuestionRanges({});
      setSelectedVariantIdsByRep({});
      setTotalCount(0);
      setRawTotalCount(0);
      setKeywordLoadTimeMs(null);
      setLoading(false);
      setLoadingMore(false);
      setQueryError(null);
      return;
    }
    const isInitialPage = effectiveFilters.page <= 1;
    const seq = ++querySeqRef.current;
    if (isInitialPage) {
      if (hasSearchKeyword) {
        setQuestions([]);
        setQuestionRanges({});
        setSelectedVariantIdsByRep({});
        setTotalCount(0);
        setRawTotalCount(0);
        setKeywordLoadTimeMs(null);
      }
      setLoading(true);
      setLoadingMore(false);
      onInitialQueryStartRef.current?.();
    } else {
      setLoadingMore(true);
    }
    setQueryError(null);

    queryQuestions(manifest, effectiveFilters)
      .then((res) => {
        if (seq !== querySeqRef.current) return;
        if (isInitialPage) {
          setQuestions(res.items);
          setQuestionRanges(res.questionRanges);
          setSelectedVariantIdsByRep(res.selectedVariantIdsByRep);
        } else {
          setQuestions((prev) => {
            const seen = new Set(prev.map((q) => q.id));
            const next = [...prev];
            for (const item of res.items) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                next.push(item);
              }
            }
            return next;
          });
          setQuestionRanges((prev) => ({ ...prev, ...res.questionRanges }));
          setSelectedVariantIdsByRep((prev) => ({ ...prev, ...res.selectedVariantIdsByRep }));
        }
        setTotalCount(res.total);
        setRawTotalCount(res.rawTotal);
        recordLoadTimeRef.current?.(res.elapsedMs);
        if (isInitialPage) {
          setKeywordLoadTimeMs(hasSearchKeyword ? res.elapsedMs : null);
        }
        setLoading(false);
        setLoadingMore(false);

        if (isInitialPage && hasSearchKeyword && !isSemanticActive) {
          const trimmedKeyword = filters.keyword.trim();
          const snapshotFilters: FilterState = {
            ...filters,
            disciplines: [...filters.disciplines],
            topicCodes: [...filters.topicCodes],
            subtopics: [...filters.subtopics],
            leafTopics: [...filters.leafTopics],
            ascpPaths: [...filters.ascpPaths],
            bloomLevels: [...filters.bloomLevels],
            subsetTags: [...filters.subsetTags],
            questionTypes: [...filters.questionTypes],
            marks: [...filters.marks],
            markConstraint: filters.markConstraint
              ? {
                  ...filters.markConstraint,
                  includeIds: filters.markConstraint.includeIds
                    ? [...filters.markConstraint.includeIds]
                    : undefined,
                  allMarkedIds: filters.markConstraint.allMarkedIds
                    ? [...filters.markConstraint.allMarkedIds]
                    : undefined,
                  excludeIds: filters.markConstraint.excludeIds
                    ? [...filters.markConstraint.excludeIds]
                    : undefined,
                }
              : undefined,
          };
          onKeywordQuerySuccessRef.current?.(res.rawTotal, trimmedKeyword, snapshotFilters);
          const gaSearchKey = `keyword:${trimmedKeyword.length}:${res.rawTotal}`;
          if (lastGaSearchKeyRef.current !== gaSearchKey) {
            lastGaSearchKeyRef.current = gaSearchKey;
            trackGaEvent('search_used', {
              search_mode: 'keyword',
              result_count: res.rawTotal,
            });
          }
        } else if (!hasSearchKeyword) {
          lastGaSearchKeyRef.current = null;
          onKeywordQueryClearedRef.current?.();
        }
      })
      .catch((err: unknown) => {
        if (seq !== querySeqRef.current) return;
        if (isInitialPage) {
          setKeywordLoadTimeMs(null);
        }
        setQueryError(err instanceof Error ? err.message : String(err));
        setLoading(false);
        setLoadingMore(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, effectiveFilters, isSemanticActive, activeView, showTopicSelectionPrompt]);

  const facetKey = useMemo(
    () =>
      JSON.stringify({
        requestedTopicCodes,
        disciplines: filters.disciplines,
        topicCodes: filters.topicCodes,
        ascpPaths: filters.ascpPaths,
        bloomLevels: filters.bloomLevels,
        difficultyMin: filters.difficultyMin,
        difficultyMax: filters.difficultyMax,
        guidelines: filters.guidelines,
        subsetTags: filters.subsetTags,
        questionTypes: filters.questionTypes,
        marks: filters.marks,
        markConstraint,
        empiricalDifficulty: filters.empiricalDifficulty,
        discriminationFlags: filters.discriminationFlags,
        benchmarkConstraint: filters.benchmarkConstraint,
        keyword: mode === 'search' ? filters.keyword : '',
      }),
    [filters, requestedTopicCodes, mode, markConstraint],
  );

  useEffect(() => {
    if (!manifest) return;
    const requestedSet = new Set(requestedTopicCodes);
    const activeShards =
      filters.disciplines.length > 0 ||
      filters.topicCodes.length > 0 ||
      filters.ascpPaths.length > 0
        ? selectTargetShards(manifest, filters)
        : [];
    for (const s of activeShards) {
      requestedSet.add(s.topicCode);
    }
    const targetShards = manifest.shards.filter((s) => requestedSet.has(s.topicCode));
    if (targetShards.length === 0) {
      setAscpPathFacets([]);
      setFacetsLoading(false);
      return;
    }
    const seq = ++facetSeqRef.current;
    setFacetsLoading(true);
    queryAscpPathFacets(targetShards, effectiveFilters)
      .then((facets) => {
        if (seq !== facetSeqRef.current) return;
        setAscpPathFacets(facets);
        setFacetsLoading(false);
      })
      .catch(() => {
        if (seq !== facetSeqRef.current) return;
        setAscpPathFacets([]);
        setFacetsLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, facetKey]);

  const keywordBankKey = useMemo(
    () =>
      JSON.stringify({
        keyword: filters.keyword,
        difficultyMin: filters.difficultyMin,
        difficultyMax: filters.difficultyMax,
        guidelines: filters.guidelines,
        subsetTags: filters.subsetTags,
        questionTypes: filters.questionTypes,
        marks: filters.marks,
        markConstraint,
        empiricalDifficulty: filters.empiricalDifficulty,
        discriminationFlags: filters.discriminationFlags,
        benchmarkConstraint: filters.benchmarkConstraint,
      }),
    [filters, markConstraint],
  );

  useEffect(() => {
    if (mode !== 'search' || !manifest || !hasSearchKeyword || isSemanticActive) {
      keywordBankSeqRef.current += 1;
      setKeywordBankCounts(null);
      return;
    }
    const seq = ++keywordBankSeqRef.current;
    queryKeywordBankCounts(manifest.shards, effectiveFilters)
      .then((counts) => {
        if (seq !== keywordBankSeqRef.current) return;
        setKeywordBankCounts(counts);
      })
      .catch(() => {
        if (seq !== keywordBankSeqRef.current) return;
        setKeywordBankCounts(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, manifest, hasSearchKeyword, isSemanticActive, keywordBankKey]);

  const bloomScopeKey = useMemo(
    () =>
      JSON.stringify({
        disciplines: filters.disciplines,
        topicCodes: filters.topicCodes,
        ascpPaths: filters.ascpPaths,
        subtopics: filters.subtopics,
        leafTopics: filters.leafTopics,
        guidelines: filters.guidelines,
        marks: filters.marks,
        empiricalDifficulty: filters.empiricalDifficulty,
        discriminationFlags: filters.discriminationFlags,
        benchmarkConstraint: filters.benchmarkConstraint,
        keyword: mode === 'search' ? filters.keyword : '',
      }),
    [
      filters.disciplines,
      filters.topicCodes,
      filters.ascpPaths,
      filters.subtopics,
      filters.leafTopics,
      filters.guidelines,
      filters.marks,
      filters.empiricalDifficulty,
      filters.discriminationFlags,
      filters.benchmarkConstraint,
      filters.keyword,
      mode,
    ],
  );

  useEffect(() => {
    if (!manifest) return;
    if (isSemanticActive) {
      bloomSeqRef.current += 1;
      const presentSet = new Set<string>();
      for (const item of semanticBankScopedResults) {
        if (item.question.bloomLevel) {
          presentSet.add(item.question.bloomLevel);
        }
      }
      const presentLevels = (['RE', 'UN', 'AP', 'AN'] as const).filter((c) => presentSet.has(c));
      setAvailableBloomLevels(presentLevels);
      setModeFilters((prev) => reconcileBloomSelection(prev, presentLevels, true));
      return;
    }

    const hasTopicScope =
      filters.disciplines.length > 0 ||
      filters.topicCodes.length > 0 ||
      filters.ascpPaths.length > 0;
    if (!hasTopicScope && !hasSearchKeyword) {
      bloomSeqRef.current += 1;
      setAvailableBloomLevels(null);
      setModeFilters((prev) =>
        prev.bloomLevels.length === 0 ? prev : { ...prev, bloomLevels: [], page: 1 },
      );
      return;
    }

    const targetShards = selectTargetShards(manifest, filters);
    if (targetShards.length === 0) {
      bloomSeqRef.current += 1;
      setAvailableBloomLevels([]);
      setModeFilters((prev) =>
        prev.bloomLevels.length === 0 ? prev : { ...prev, bloomLevels: [], page: 1 },
      );
      return;
    }

    if (
      !hasSearchKeyword &&
      !hasPsychometricFilters &&
      filters.ascpPaths.length === 0 &&
      filters.subtopics.length === 0 &&
      filters.leafTopics.length === 0 &&
      filters.marks.length === 0
    ) {
      const syncLevels = deriveSyncBloomLevelsFromShards(targetShards, filters.guidelines);
      if (syncLevels !== null) {
        bloomSeqRef.current += 1;
        setAvailableBloomLevels(syncLevels);
        setModeFilters((prev) => reconcileBloomSelection(prev, syncLevels, false));
        return;
      }
    }

    const seq = ++bloomSeqRef.current;
    queryAvailableBloomLevels(targetShards, effectiveFilters, {
      includeKeyword: hasSearchKeyword,
    })
      .then((presentLevels) => {
        if (seq !== bloomSeqRef.current) return;
        setAvailableBloomLevels(presentLevels);
        setModeFilters((prev) =>
          reconcileBloomSelection(prev, presentLevels, hasSearchKeyword),
        );
      })
      .catch(() => {
        if (seq !== bloomSeqRef.current) return;
        setAvailableBloomLevels(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, bloomScopeKey, isSemanticActive, semanticBankScopedResults, hasSearchKeyword]);

  const bloomCountsKey = useMemo(
    () =>
      JSON.stringify({
        disciplines: filters.disciplines,
        topicCodes: filters.topicCodes,
        ascpPaths: filters.ascpPaths,
        subtopics: filters.subtopics,
        leafTopics: filters.leafTopics,
        guidelines: filters.guidelines,
        difficultyMin: filters.difficultyMin,
        difficultyMax: filters.difficultyMax,
        subsetTags: filters.subsetTags,
        questionTypes: filters.questionTypes,
        marks: filters.marks,
        markConstraint,
        empiricalDifficulty: filters.empiricalDifficulty,
        discriminationFlags: filters.discriminationFlags,
        benchmarkConstraint: filters.benchmarkConstraint,
        keyword: mode === 'search' ? filters.keyword : '',
      }),
    [
      filters.disciplines,
      filters.topicCodes,
      filters.ascpPaths,
      filters.subtopics,
      filters.leafTopics,
      filters.guidelines,
      filters.difficultyMin,
      filters.difficultyMax,
      filters.subsetTags,
      filters.questionTypes,
      filters.keyword,
      filters.marks,
      filters.empiricalDifficulty,
      filters.discriminationFlags,
      filters.benchmarkConstraint,
      markConstraint,
      mode,
    ],
  );

  useEffect(() => {
    if (!manifest || showTopicSelectionPrompt) {
      bloomCountsSeqRef.current += 1;
      setBloomCounts(null);
      return;
    }

    if (isSemanticActive) {
      bloomCountsSeqRef.current += 1;
      const counts: Record<string, number> = {};
      for (const item of semanticBankScopedResults) {
        const code = item.question.bloomLevel;
        if (code) {
          const range = unfilteredSemanticRanges[item.question.id];
          const count = range ? range.end - range.start + 1 : 1;
          counts[code] = (counts[code] ?? 0) + count;
        }
      }
      setBloomCounts(counts);
      return;
    }

    const targetShards = selectTargetShards(manifest, filters);
    if (targetShards.length === 0) {
      bloomCountsSeqRef.current += 1;
      setBloomCounts({});
      return;
    }

    const seq = ++bloomCountsSeqRef.current;
    queryBloomCounts(targetShards, effectiveFilters)
      .then((counts) => {
        if (seq !== bloomCountsSeqRef.current) return;
        setBloomCounts(counts);
      })
      .catch(() => {
        if (seq !== bloomCountsSeqRef.current) return;
        setBloomCounts(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    manifest,
    showTopicSelectionPrompt,
    isSemanticActive,
    semanticBankScopedResults,
    unfilteredSemanticRanges,
    bloomCountsKey,
  ]);

  const loadedQuestionCount = useMemo(() => {
    if (!manifest || showTopicSelectionPrompt) return 0;
    if (isSemanticActive) {
      const activeSet = new Set(scopedSemanticShards);
      return manifest.shards
        .filter((s) => activeSet.has(s.shardId))
        .reduce((sum, s) => sum + s.questionCount, 0);
    }
    return selectTargetShards(manifest, filters).reduce(
      (sum, s) => sum + s.questionCount,
      0,
    );
  }, [manifest, showTopicSelectionPrompt, isSemanticActive, scopedSemanticShards, filters]);

  return {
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
    keywordBankCounts,
    hasSelectedTopics,
    hasSearchKeyword,
    isSemanticActive,
    showTopicSelectionPrompt,
    loadedQuestionCount,
  };
}

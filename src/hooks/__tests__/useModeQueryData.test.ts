import { useState } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModeQueryData } from '@/hooks/useModeQueryData';
import * as duckdb from '@/lib/duckdb';
import { DEFAULT_FILTERS, type FilterState, type ManifestData } from '@/types/question';

vi.mock('@/lib/duckdb', () => ({
  queryQuestions: vi.fn(),
  queryAscpPathFacets: vi.fn(),
  queryAvailableBloomLevels: vi.fn(),
  queryBloomCounts: vi.fn(),
  queryKeywordBankCounts: vi.fn(),
  queryMatchingQuestionIds: vi.fn(),
}));

const MOCK_MANIFEST: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-01-01T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 100,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'test',
  sourceEmbeddingModel: 'test',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c.bin', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'p.json', bytes: 0, sha256: '', count: 0 },
  disciplines: {
    CH: {
      disciplineCode: 'CH',
      disciplineName: 'Chemistry',
      blueprintWeights: {},
      totalMappedTopics: 1,
      level2Topics: {},
    },
  },
  subsetTags: [],
  parseSummary: {},
  shards: [
    {
      shardId: 'CH_01',
      disciplineCode: 'CH',
      disciplineName: 'Chemistry',
      topicCode: 'CH_01',
      topicName: 'Electrolytes',
      questionCount: 50,
      parquet: { path: '/topics/CH_01.parquet', bytes: 1000, sha256: 'a' },
      vectors: { path: '/vectors/CH_01.vec.bin', bytes: 1000, sha256: 'b' },
      ids: { path: '/vectors/CH_01.ids.json', bytes: 100, sha256: 'c' },
      bloomHistogram: { RE: 50 },
      difficultyHistogram: { '1': 50 },
      questionTypeHistogram: { MCQ: 50 },
      topKeywords: [],
    },
  ],
};

describe('useModeQueryData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(duckdb.queryAscpPathFacets).mockResolvedValue([]);
    vi.mocked(duckdb.queryAvailableBloomLevels).mockResolvedValue(['RE', 'UN']);
    vi.mocked(duckdb.queryBloomCounts).mockResolvedValue({ RE: 10, UN: 5 });
    vi.mocked(duckdb.queryKeywordBankCounts).mockResolvedValue({
      byDiscipline: new Map(),
      byTopicCode: new Map(),
      byAscpPath: new Map(),
    });
    vi.mocked(duckdb.queryMatchingQuestionIds).mockResolvedValue(new Set());
  });

  it('maintains independent cached state for explore and search without re-querying on parent re-renders', async () => {
    vi.mocked(duckdb.queryQuestions).mockImplementation(async (_manifest, filters) => ({
      items: [
        {
          id: filters.keyword ? `search-${filters.keyword}` : 'explore-q1',
          displayId: filters.keyword ? `search-${filters.keyword}` : 'explore-q1',
          disciplineCode: 'CH',
          disciplineName: 'Chemistry',
          topicCode: 'CH_01',
          topicName: 'Electrolytes',
          taxonomicCode: 'CH_01',
          ascpSubtopic: '',
          leafTopic: '',
          ascpPath: '',
          bloomLevel: 'RE',
          difficulty: 0.5,
          difficultyRationale: '',
          questionType: 'MCQ',
          objective: '',
          questionText: 'Sample stem',
          options: [
            { label: 'A', text: 'A', weight: 1, feedback: '' },
            { label: 'B', text: 'B', weight: 0, feedback: '' },
          ],
          hint: '',
          similarIds: [],
          sourceFiles: [],
          subsetTags: [],
        },
      ],
      questionRanges: {},
      selectedVariantIdsByRep: {},
      shardsQueried: 1,
      total: filters.keyword ? 12 : 42,
      rawTotal: filters.keyword ? 12 : 42,
      elapsedMs: 5,
    }));

    const exploreFilters: FilterState = {
      ...DEFAULT_FILTERS,
      disciplines: ['CH'],
    };
    const searchFilters: FilterState = {
      ...DEFAULT_FILTERS,
      keyword: 'sodium',
    };
    const setExploreFilters = vi.fn();
    const setSearchFilters = vi.fn();
    const savedMarksById = new Map();
    const relevantMarkedIds: string[] = [];
    const requestedTopicCodes: string[] = [];
    const recordLoadTime = vi.fn();

    const { result, rerender } = renderHook(
      ({ activeSidebarMode }: { activeSidebarMode: 'explore' | 'search' }) => {
        const explore = useModeQueryData({
          mode: 'explore',
          manifest: MOCK_MANIFEST,
          activeView: 'explore',
          filters: exploreFilters,
          setModeFilters: setExploreFilters,
          savedMarksById,
          relevantMarkedIds,
          requestedTopicCodes,
          recordLoadTime,
        });
        const search = useModeQueryData({
          mode: 'search',
          manifest: MOCK_MANIFEST,
          activeView: 'explore',
          filters: searchFilters,
          setModeFilters: setSearchFilters,
          savedMarksById,
          relevantMarkedIds,
          requestedTopicCodes,
          recordLoadTime,
        });
        return { activeSidebarMode, explore, search };
      },
      { initialProps: { activeSidebarMode: 'explore' as 'explore' | 'search' } },
    );

    await waitFor(() => {
      expect(result.current.explore.totalCount).toBe(42);
      expect(result.current.search.totalCount).toBe(12);
    });

    const queryCallsAfterMount = vi.mocked(duckdb.queryQuestions).mock.calls.length;
    const bloomCallsAfterMount = vi.mocked(duckdb.queryAvailableBloomLevels).mock.calls.length;
    const bloomCountCallsAfterMount = vi.mocked(duckdb.queryBloomCounts).mock.calls.length;

    // Toggle sidebarMode back and forth; neither hook should re-query or lose state
    rerender({ activeSidebarMode: 'search' });
    rerender({ activeSidebarMode: 'explore' });

    expect(vi.mocked(duckdb.queryQuestions).mock.calls.length).toBe(queryCallsAfterMount);
    expect(vi.mocked(duckdb.queryAvailableBloomLevels).mock.calls.length).toBe(
      bloomCallsAfterMount,
    );
    expect(vi.mocked(duckdb.queryBloomCounts).mock.calls.length).toBe(
      bloomCountCallsAfterMount,
    );
    expect(result.current.explore.questions[0]?.id).toBe('explore-q1');
    expect(result.current.search.questions[0]?.id).toBe('search-sodium');
  });

  it('does not re-run queryQuestions when bloom reconciliation leaves bloomLevels and page unchanged (e.g. log restore)', async () => {
    vi.mocked(duckdb.queryQuestions).mockResolvedValue({
      items: [
        {
          id: 'search-sodium',
          displayId: 'search-sodium',
          disciplineCode: 'CH',
          disciplineName: 'Chemistry',
          topicCode: 'CH_01',
          topicName: 'Electrolytes',
          taxonomicCode: 'CH_01',
          ascpSubtopic: '',
          leafTopic: '',
          ascpPath: '',
          bloomLevel: 'RE',
          difficulty: 0.5,
          difficultyRationale: '',
          questionType: 'MCQ',
          objective: '',
          questionText: 'Sample stem',
          options: [
            { label: 'A', text: 'A', weight: 1, feedback: '' },
            { label: 'B', text: 'B', weight: 0, feedback: '' },
          ],
          hint: '',
          similarIds: [],
          sourceFiles: [],
          subsetTags: [],
        },
      ],
      questionRanges: {},
      selectedVariantIdsByRep: {},
      shardsQueried: 1,
      total: 1,
      rawTotal: 1,
      elapsedMs: 5,
    });

    let resolveBloom!: (levels: string[]) => void;
    vi.mocked(duckdb.queryAvailableBloomLevels).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBloom = resolve;
        }),
    );

    const onInitialQueryStart = vi.fn();
    const savedMarksById = new Map();
    const relevantMarkedIds: string[] = [];
    const requestedTopicCodes: string[] = [];
    const recordLoadTime = vi.fn();

    const { result } = renderHook(() => {
      const [filters, setFilters] = useState<FilterState>({
        ...DEFAULT_FILTERS,
        keyword: 'sodium',
        bloomLevels: ['RE', 'UN'],
        page: 1,
      });
      return useModeQueryData({
        mode: 'search',
        manifest: MOCK_MANIFEST,
        activeView: 'explore',
        filters,
        setModeFilters: setFilters,
        savedMarksById,
        relevantMarkedIds,
        requestedTopicCodes,
        recordLoadTime,
        onInitialQueryStart,
      });
    });

    await waitFor(() => {
      expect(result.current.totalCount).toBe(1);
      expect(result.current.loading).toBe(false);
    });

    expect(vi.mocked(duckdb.queryQuestions)).toHaveBeenCalledTimes(1);
    expect(onInitialQueryStart).toHaveBeenCalledTimes(1);

    resolveBloom(['RE', 'UN']);

    await waitFor(() => {
      expect(result.current.availableBloomLevels).toEqual(['RE', 'UN']);
    });

    expect(vi.mocked(duckdb.queryQuestions)).toHaveBeenCalledTimes(1);
    expect(onInitialQueryStart).toHaveBeenCalledTimes(1);
  });

  it('does not re-run queryQuestions when savedMarksById updates an existing mark while filters.marks is empty', async () => {
    vi.mocked(duckdb.queryQuestions).mockResolvedValue({
      items: [],
      questionRanges: {},
      selectedVariantIdsByRep: {},
      shardsQueried: 1,
      total: 10,
      rawTotal: 10,
      elapsedMs: 4,
    });

    const onInitialQueryStart = vi.fn();
    const filters: FilterState = { ...DEFAULT_FILTERS, disciplines: ['CH'], page: 1 };
    const setModeFilters = vi.fn();
    const relevantMarkedIds = ['q_1'];
    const requestedTopicCodes: string[] = [];
    const recordLoadTime = vi.fn();

    const initialMarks = new Map([
      [
        'q_1',
        {
          questionId: 'q_1',
          bookmarkedAt: '2026-01-01T00:00:00Z',
          personalNote: 'initial note',
          rating: 'good' as const,
        },
      ],
    ]);

    const { rerender } = renderHook(
      ({ savedMarksById }) =>
        useModeQueryData({
          mode: 'explore',
          manifest: MOCK_MANIFEST,
          activeView: 'explore',
          filters,
          setModeFilters,
          savedMarksById,
          relevantMarkedIds,
          requestedTopicCodes,
          recordLoadTime,
          onInitialQueryStart,
        }),
      { initialProps: { savedMarksById: initialMarks } },
    );

    await waitFor(() => {
      expect(vi.mocked(duckdb.queryQuestions)).toHaveBeenCalledTimes(1);
    });

    const updatedMarks = new Map([
      [
        'q_1',
        {
          questionId: 'q_1',
          bookmarkedAt: '2026-01-01T00:00:00Z',
          personalNote: 'edited note',
          rating: 'good' as const,
        },
      ],
    ]);
    rerender({ savedMarksById: updatedMarks });

    expect(vi.mocked(duckdb.queryQuestions)).toHaveBeenCalledTimes(1);
    expect(onInitialQueryStart).toHaveBeenCalledTimes(1);
  });

  it('does not re-run queryBloomCounts on infinite-scroll page++, sortBy, or bloomLevels changes', async () => {
    vi.mocked(duckdb.queryQuestions).mockResolvedValue({
      items: [],
      questionRanges: {},
      selectedVariantIdsByRep: {},
      shardsQueried: 1,
      total: 50,
      rawTotal: 50,
      elapsedMs: 4,
    });

    const savedMarksById = new Map();
    const relevantMarkedIds: string[] = [];
    const requestedTopicCodes: string[] = [];
    const recordLoadTime = vi.fn();

    const { rerender } = renderHook(
      ({ filters }) =>
        useModeQueryData({
          mode: 'explore',
          manifest: MOCK_MANIFEST,
          activeView: 'explore',
          filters,
          setModeFilters: vi.fn(),
          savedMarksById,
          relevantMarkedIds,
          requestedTopicCodes,
          recordLoadTime,
        }),
      {
        initialProps: {
          filters: { ...DEFAULT_FILTERS, disciplines: ['CH'], page: 1 } as FilterState,
        },
      },
    );

    await waitFor(() => {
      expect(vi.mocked(duckdb.queryBloomCounts)).toHaveBeenCalledTimes(1);
    });

    rerender({
      filters: {
        ...DEFAULT_FILTERS,
        disciplines: ['CH'],
        page: 2,
        sortBy: 'difficulty_desc',
        bloomLevels: ['RE'],
      },
    });

    await waitFor(() => {
      expect(vi.mocked(duckdb.queryQuestions)).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(duckdb.queryBloomCounts)).toHaveBeenCalledTimes(1);
  });

  it('re-queries secondary counts and bypasses sync shard bloom shortcut when psychometric filters change', async () => {
    vi.mocked(duckdb.queryQuestions).mockResolvedValue({
      items: [],
      questionRanges: {},
      selectedVariantIdsByRep: {},
      shardsQueried: 1,
      total: 10,
      rawTotal: 10,
      elapsedMs: 4,
    });

    const savedMarksById = new Map();
    const relevantMarkedIds = ['q_1'];
    const requestedTopicCodes: string[] = [];
    const recordLoadTime = vi.fn();

    const { rerender } = renderHook(
      ({ filters }) =>
        useModeQueryData({
          mode: 'explore',
          manifest: MOCK_MANIFEST,
          activeView: 'explore',
          filters,
          setModeFilters: vi.fn(),
          savedMarksById,
          relevantMarkedIds,
          requestedTopicCodes,
          recordLoadTime,
        }),
      {
        initialProps: {
          filters: { ...DEFAULT_FILTERS, disciplines: ['CH'], page: 1 } as FilterState,
        },
      },
    );

    await waitFor(() => {
      expect(vi.mocked(duckdb.queryBloomCounts)).toHaveBeenCalledTimes(1);
    });
    // Initially without psychometric filters, deriveSyncBloomLevelsFromShards succeeds synchronously without DuckDB query
    expect(vi.mocked(duckdb.queryAvailableBloomLevels)).toHaveBeenCalledTimes(0);
    expect(vi.mocked(duckdb.queryMatchingQuestionIds)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(duckdb.queryAscpPathFacets)).toHaveBeenCalledTimes(1);

    rerender({
      filters: {
        ...DEFAULT_FILTERS,
        disciplines: ['CH'],
        page: 1,
        empiricalDifficulty: ['hard'],
        discriminationFlags: ['review'],
        benchmarkConstraint: { includeIds: ['q_1'] },
      },
    });

    await waitFor(() => {
      expect(vi.mocked(duckdb.queryBloomCounts)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(duckdb.queryAvailableBloomLevels)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(duckdb.queryMatchingQuestionIds)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(duckdb.queryAscpPathFacets)).toHaveBeenCalledTimes(2);
    });
  });
});

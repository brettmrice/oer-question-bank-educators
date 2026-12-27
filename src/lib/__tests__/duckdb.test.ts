import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterState, ManifestData, ShardManifest } from '@/types/question';
import { DEFAULT_FILTERS } from '@/types/question';

const mockRegisterFileBuffer = vi.fn(async () => {});
const mockDropFile = vi.fn(async () => {});
const mockConnQuery = vi.fn();

vi.mock('@duckdb/duckdb-wasm', () => {
  class MockAsyncDuckDB {
    async instantiate() {}
    async connect() {
      return {
        query: (...args: unknown[]) => mockConnQuery(...args),
      };
    }
    registerFileBuffer = mockRegisterFileBuffer;
    dropFile = mockDropFile;
  }
  class MockVoidLogger {}
  return {
    selectBundle: vi.fn(async () => ({
      mainModule: 'mock.wasm',
      mainWorker: 'mock.worker.js',
    })),
    AsyncDuckDB: MockAsyncDuckDB,
    VoidLogger: MockVoidLogger,
  };
});

vi.mock('@/lib/shardCache', () => ({
  loadOrFetchParquetShard: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));

function makeShard(idx: number): ShardManifest {
  const code = `SH_${String(idx).padStart(3, '0')}`;
  return {
    shardId: code,
    topicCode: code,
    topicName: `Topic ${idx}`,
    disciplineCode: 'CH',
    disciplineName: 'Chemistry',
    questionCount: 10,
    parquet: { path: `topics/${code}.parquet`, bytes: 100, sha256: `sha_${idx}` },
    vectors: { path: `vectors/${code}.vec.bin`, bytes: 100, sha256: `v_${idx}` },
    ids: { path: `vectors/${code}.ids.json`, bytes: 50, sha256: `i_${idx}` },
    bloomHistogram: { AP: 10 },
    difficultyHistogram: { '5': 10 },
    questionTypeHistogram: { MC: 10 },
    topKeywords: ['test'],
  };
}

function makeManifest(shards: ShardManifest[], questionsWithSiblings = 0): ManifestData {
  return {
    version: '1.0.0',
    generatedAt: '2026-01-01T00:00:00Z',
    license: 'CC0-1.0',
    totalQuestions: shards.length * 10,
    questionsWithSiblings,
    similarityThreshold: 0.9,
    embeddingModel: 'Xenova/bge-small-en-v1.5',
    sourceEmbeddingModel: 'BAAI/bge-small-en-v1.5',
    embeddingDim: 384,
    vectorQuantization: 'int8',
    centroids: {
      path: 'vectors/topic_centroids.bin',
      bytes: 100,
      sha256: 'c',
      dtype: 'float32',
      dim: 384,
      shardOrder: shards.map((s) => s.shardId),
    },
    prebuiltCatalog: { path: 'prebuilt_quizzes.json', bytes: 10, sha256: 'p', count: 0 },
    disciplines: {},
    shards,
    subsetTags: [],
    parseSummary: {},
  };
}

function makeTable(rows: Array<Record<string, unknown>>) {
  return {
    toArray: () => rows.map((row) => ({ toJSON: () => row })),
  };
}

describe('duckdb.ts reliability and performance contracts', () => {
  const originalWorker = globalThis.Worker;

  beforeEach(async () => {
    vi.clearAllMocks();
    globalThis.Worker = class {
      terminate() {}
    } as unknown as typeof Worker;
    const duckdbMod = await import('@/lib/duckdb');
    duckdbMod.resetRegisteredShardsCache();
  });

  afterEach(() => {
    globalThis.Worker = originalWorker;
  });

  it('exports MAX_REGISTERED_PARQUET_SHARDS = 128 and DEFAULT_MAX_KEYWORD_CANDIDATES = 800', async () => {
    const { MAX_REGISTERED_PARQUET_SHARDS, DEFAULT_MAX_KEYWORD_CANDIDATES } = await import(
      '@/lib/duckdb'
    );
    expect(MAX_REGISTERED_PARQUET_SHARDS).toBe(128);
    expect(DEFAULT_MAX_KEYWORD_CANDIDATES).toBe(800);
  });

  it('forwards sortOrderIds on fast path (questionsWithSiblings === 0)', async () => {
    const { queryQuestions } = await import('@/lib/duckdb');
    const manifest = makeManifest([makeShard(1)], 0);

    mockConnQuery
      .mockResolvedValueOnce(makeTable([{ cnt: 2 }]))
      .mockResolvedValueOnce(
        makeTable([
          { id: 'q_b', display_id: 'CH-2', discipline_code: 'CH', topic_code: 'SH_001' },
          { id: 'q_a', display_id: 'CH-1', discipline_code: 'CH', topic_code: 'SH_001' },
        ]),
      );

    const filters: FilterState = {
      ...DEFAULT_FILTERS,
      topicCodes: ['SH_001'],
      sortBy: 'empirical_hardest',
      benchmarkConstraint: { sortOrderIds: ['q_b', 'q_a'] },
    };

    const res = await queryQuestions(manifest, filters);
    expect(res.items.map((q) => q.id)).toEqual(['q_b', 'q_a']);
    const pageSql = String(mockConnQuery.mock.calls[1]?.[0] ?? '');
    expect(pageSql).toContain("ORDER BY CASE id WHEN 'q_b' THEN 0 WHEN 'q_a' THEN 1 ELSE 999999 END ASC");
  });

  it('forwards sortOrderIds in variant index path and includes it in cacheKey', async () => {
    const { queryQuestions } = await import('@/lib/duckdb');
    const manifest = makeManifest([makeShard(2)], 1);

    mockConnQuery
      // First query: index + page rows
      .mockResolvedValueOnce(
        makeTable([
          { id: 'q_2', similar_ids_json: '[]' },
          { id: 'q_1', similar_ids_json: '[]' },
        ]),
      )
      .mockResolvedValueOnce(
        makeTable([
          { id: 'q_2', display_id: 'CH-2', discipline_code: 'CH', topic_code: 'SH_002' },
          { id: 'q_1', display_id: 'CH-1', discipline_code: 'CH', topic_code: 'SH_002' },
        ]),
      )
      // Second query with different sortOrderIds must miss cache and re-query index
      .mockResolvedValueOnce(
        makeTable([
          { id: 'q_1', similar_ids_json: '[]' },
          { id: 'q_2', similar_ids_json: '[]' },
        ]),
      )
      .mockResolvedValueOnce(
        makeTable([
          { id: 'q_1', display_id: 'CH-1', discipline_code: 'CH', topic_code: 'SH_002' },
          { id: 'q_2', display_id: 'CH-2', discipline_code: 'CH', topic_code: 'SH_002' },
        ]),
      );

    await queryQuestions(manifest, {
      ...DEFAULT_FILTERS,
      topicCodes: ['SH_002'],
      sortBy: 'empirical_hardest',
      benchmarkConstraint: { sortOrderIds: ['q_2', 'q_1'] },
    });
    const firstIndexSql = String(mockConnQuery.mock.calls[0]?.[0] ?? '');
    expect(firstIndexSql).toContain("WHEN 'q_2' THEN 0 WHEN 'q_1' THEN 1");

    await queryQuestions(manifest, {
      ...DEFAULT_FILTERS,
      topicCodes: ['SH_002'],
      sortBy: 'empirical_easiest',
      benchmarkConstraint: { sortOrderIds: ['q_1', 'q_2'] },
    });
    expect(mockConnQuery).toHaveBeenCalledTimes(4);
    const secondIndexSql = String(mockConnQuery.mock.calls[2]?.[0] ?? '');
    expect(secondIndexSql).toContain("WHEN 'q_1' THEN 0 WHEN 'q_2' THEN 1");
  });

  it('prevents dropFile eviction on shards with active reader leases until query finishes', async () => {
    const {
      ensureShardsRegistered,
      getDuckDB,
      MAX_REGISTERED_PARQUET_SHARDS,
      queryBloomCounts,
    } = await import('@/lib/duckdb');

    const leasedShard = makeShard(0);
    let releaseQuery!: () => void;
    const queryGate = new Promise<void>((resolve) => {
      releaseQuery = resolve;
    });

    mockConnQuery.mockImplementationOnce(async () => {
      await queryGate;
      return makeTable([{ bloom_level: 'AP', cnt: 5 }]);
    });

    const queryPromise = queryBloomCounts([leasedShard], DEFAULT_FILTERS);
    await vi.waitFor(() => {
      expect(mockConnQuery).toHaveBeenCalledTimes(1);
    });

    // Register MAX_REGISTERED_PARQUET_SHARDS + 5 other shards while queryPromise still holds lease on leasedShard
    const { db } = await getDuckDB();
    const extraShards = Array.from(
      { length: MAX_REGISTERED_PARQUET_SHARDS + 5 },
      (_, idx) => makeShard(idx + 1),
    );
    await ensureShardsRegistered(db, extraShards);

    expect(mockDropFile).not.toHaveBeenCalledWith(leasedShard.parquet.path);

    // Finish leased query and trigger another registration -> leasedShard can now be evicted
    releaseQuery();
    await queryPromise;

    await ensureShardsRegistered(db, [makeShard(MAX_REGISTERED_PARQUET_SHARDS + 10)]);
    expect(mockDropFile).toHaveBeenCalledWith(leasedShard.parquet.path);
  });

  it('caps querySemanticCandidates keywordSql at 800 by default and allows override', async () => {
    const { querySemanticCandidates } = await import('@/lib/duckdb');
    const shard = makeShard(1);
    const manifest = makeManifest([shard], 0);
    mockConnQuery.mockResolvedValue(makeTable([]));

    await querySemanticCandidates(
      manifest,
      [shard.shardId],
      DEFAULT_FILTERS,
      [],
      ['hemoglobin'],
    );
    const defaultSql = String(mockConnQuery.mock.calls[0]?.[0] ?? '');
    expect(defaultSql).toContain('LIMIT 800');

    mockConnQuery.mockClear();
    await querySemanticCandidates(
      manifest,
      [shard.shardId],
      DEFAULT_FILTERS,
      [],
      ['hemoglobin'],
      undefined,
      { maxKeywordCandidates: 150 },
    );
    const customSql = String(mockConnQuery.mock.calls[0]?.[0] ?? '');
    expect(customSql).toContain('LIMIT 150');
  });
});

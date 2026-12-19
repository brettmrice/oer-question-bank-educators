import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadAndCacheShard, getAutoUnlockCachedShardIds } from '@/lib/shardCache';
import type { DownloadedShardRecord } from '@/lib/db';
import type { ManifestData } from '@/types/question';

const mockGetAppState = vi.fn();
const mockToArrayDownloadedShards = vi.fn<() => Promise<DownloadedShardRecord[]>>();
const mockPutDownloadedShard = vi.fn(async (_record: DownloadedShardRecord) => undefined);

vi.mock('@/lib/db', () => {
  const mockDb = {
    appState: {
      get: (...args: unknown[]) => mockGetAppState(...args),
    },
    downloadedShards: {
      toArray: () => mockToArrayDownloadedShards(),
      put: (record: DownloadedShardRecord) => mockPutDownloadedShard(record),
    },
  };
  return {
    db: mockDb,
    localDb: mockDb,
  };
});

const manifest: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-11-21T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 300,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'Xenova/bge-small-en-v1.5',
  sourceEmbeddingModel: 'BAAI/bge-small-en-v1.5',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: {
    path: 'vectors/topic_centroids.bin',
    bytes: 1024,
    sha256: 'cent',
    dtype: 'float32',
    dim: 384,
    shardOrder: ['CH_01', 'HE_01', 'MI_01'],
  },
  prebuiltCatalog: { path: 'p.json', bytes: 0, sha256: '', count: 0 },
  disciplines: {},
  shards: [
    {
      shardId: 'CH_01',
      disciplineCode: 'CH',
      disciplineName: 'Chemistry',
      topicCode: 'CH_01',
      topicName: 'Electrolytes',
      questionCount: 100,
      parquet: { path: 'topics/CH_01.parquet', bytes: 100, sha256: 'p1' },
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: 100, sha256: 'vec-ch-v2' },
      ids: { path: 'vectors/CH_01.ids.json', bytes: 50, sha256: 'ids-ch-v2' },
      bloomHistogram: {},
      difficultyHistogram: {},
      questionTypeHistogram: {},
      topKeywords: [],
    },
    {
      shardId: 'HE_01',
      disciplineCode: 'HE',
      disciplineName: 'Hematology',
      topicCode: 'HE_01',
      topicName: 'Anemias',
      questionCount: 100,
      parquet: { path: 'topics/HE_01.parquet', bytes: 100, sha256: 'p2' },
      vectors: { path: 'vectors/HE_01.vec.bin', bytes: 100, sha256: 'vec-he-v2' },
      ids: { path: 'vectors/HE_01.ids.json', bytes: 50, sha256: 'ids-he-v2' },
      bloomHistogram: {},
      difficultyHistogram: {},
      questionTypeHistogram: {},
      topKeywords: [],
    },
    {
      shardId: 'MI_01',
      disciplineCode: 'MI',
      disciplineName: 'Microbiology',
      topicCode: 'MI_01',
      topicName: 'Bacteriology',
      questionCount: 100,
      parquet: { path: 'topics/MI_01.parquet', bytes: 100, sha256: 'p3' },
      vectors: { path: 'vectors/MI_01.vec.bin', bytes: 100, sha256: 'vec-mi-v1' },
      ids: { path: 'vectors/MI_01.ids.json', bytes: 50, sha256: 'ids-mi-v1' },
      bloomHistogram: {},
      difficultyHistogram: {},
      questionTypeHistogram: {},
      topKeywords: [],
    },
  ],
  subsetTags: [],
  parseSummary: {},
};

describe('getAutoUnlockCachedShardIds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns [] when the embedding model is not cached, even if shards are cached', async () => {
    mockGetAppState.mockResolvedValue(undefined);
    mockToArrayDownloadedShards.mockResolvedValue([
      {
        shardId: 'CH_01',
        topicCode: 'CH_01',
        vecSha256: 'vec-ch-v2',
        idsSha256: 'ids-ch-v2',
        totalBytes: 150,
        cachedAt: '2026-11-21T00:00:00Z',
      },
    ]);

    expect(await getAutoUnlockCachedShardIds(manifest)).toEqual([]);
  });

  it('returns [] when the embedding model is cached but no shards are cached', async () => {
    mockGetAppState.mockResolvedValue({ key: 'semanticModelReady', value: true });
    mockToArrayDownloadedShards.mockResolvedValue([]);

    expect(await getAutoUnlockCachedShardIds(manifest)).toEqual([]);
  });

  it('returns only up-to-date cached shards when the model is cached, excluding update_available and not_downloaded', async () => {
    mockGetAppState.mockResolvedValue({ key: 'semanticModelReady', value: true });
    mockToArrayDownloadedShards.mockResolvedValue([
      {
        shardId: 'CH_01',
        topicCode: 'CH_01',
        vecSha256: 'vec-ch-v2',
        idsSha256: 'ids-ch-v2',
        totalBytes: 150,
        cachedAt: '2026-11-21T00:00:00Z',
      },
      {
        shardId: 'HE_01',
        topicCode: 'HE_01',
        vecSha256: 'vec-he-v1-stale',
        idsSha256: 'ids-he-v2',
        totalBytes: 150,
        cachedAt: '2026-11-20T00:00:00Z',
      },
    ]);

    expect(await getAutoUnlockCachedShardIds(manifest)).toEqual(['CH_01']);
  });
});

describe('downloadAndCacheShard', () => {
  it('downloads and decompresses vectorsGzip in parallel with ids.json when supported', async () => {
    if (
      typeof CompressionStream !== 'function' ||
      typeof DecompressionStream !== 'function'
    ) {
      return;
    }

    const rawVec = new Int8Array([12, -34, 56, -78, 90, 0, -1, 127]);
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    void writer.write(new Uint8Array(rawVec.buffer)).then(() => writer.close());
    const compressedBuf = await new Response(cs.readable).arrayBuffer();
    const idsJsonBytes = new TextEncoder().encode('["q_1"]');

    const shardWithGzip = {
      ...manifest.shards[0],
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: rawVec.byteLength, sha256: 'vec-ch-v2' },
      vectorsGzip: {
        path: 'vectors/CH_01.vec.bin.gz',
        bytes: compressedBuf.byteLength,
        sha256: 'vec-gz-v2',
      },
      ids: { path: 'vectors/CH_01.ids.json', bytes: idsJsonBytes.byteLength, sha256: 'ids-ch-v2' },
    };

    const requestedUrls: string[] = [];
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.endsWith('vectors/CH_01.vec.bin.gz')) {
          return new Response(compressedBuf, { status: 200 });
        }
        if (url.endsWith('vectors/CH_01.ids.json')) {
          return new Response(idsJsonBytes, { status: 200 });
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

    try {
      const progressEvents: number[] = [];
      const result = await downloadAndCacheShard(shardWithGzip, (loaded) => {
        progressEvents.push(loaded);
      });

      expect(requestedUrls.some((u) => u.endsWith('vectors/CH_01.vec.bin.gz'))).toBe(true);
      expect(requestedUrls.some((u) => u.endsWith('vectors/CH_01.vec.bin'))).toBe(false);
      expect(Array.from(new Int8Array(result.vecBuffer))).toEqual(Array.from(rawVec));
      expect(result.ids).toEqual(['q_1']);
      expect(progressEvents.length).toBeGreaterThan(0);
      expect(mockPutDownloadedShard).toHaveBeenCalledWith(
        expect.objectContaining({
          shardId: 'CH_01',
          vecSha256: 'vec-ch-v2',
          totalBytes: rawVec.byteLength + idsJsonBytes.byteLength,
        }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

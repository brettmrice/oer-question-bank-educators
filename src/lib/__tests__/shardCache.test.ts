import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decompressGzipBounded,
  downloadAndCacheShard,
  fetchWithProgress,
  getAutoUnlockCachedShardIds,
} from '@/lib/shardCache';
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
    const sha256Hex = (data: ArrayBuffer | Uint8Array): string =>
      createHash('sha256')
        .update(data instanceof Uint8Array ? data : new Uint8Array(data))
        .digest('hex');

    const rawVecSha = sha256Hex(rawVec.buffer);
    const gzSha = sha256Hex(compressedBuf);
    const idsSha = sha256Hex(idsJsonBytes);

    const shardWithGzip = {
      ...manifest.shards[0],
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: rawVec.byteLength, sha256: rawVecSha },
      vectorsGzip: {
        path: 'vectors/CH_01.vec.bin.gz',
        bytes: compressedBuf.byteLength,
        sha256: gzSha,
      },
      ids: { path: 'vectors/CH_01.ids.json', bytes: idsJsonBytes.byteLength, sha256: idsSha },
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
          vecSha256: rawVecSha,
          totalBytes: rawVec.byteLength + idsJsonBytes.byteLength,
        }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('fails closed on invalid digest, tampered bytes, and oversized gzip output', async () => {
    const rawVec = new Int8Array([1, 2, 3, 4]);
    const idsJsonBytes = new TextEncoder().encode('["q_1"]');
    const validIdsSha = createHash('sha256').update(idsJsonBytes).digest('hex');

    // Invalid (non-64-hex) SHA-256 digest must reject
    const invalidDigestShard = {
      ...manifest.shards[0],
      vectors: { path: 'vectors/CH_01.vec.bin', bytes: rawVec.byteLength, sha256: 'not-a-sha256' },
      ids: { path: 'vectors/CH_01.ids.json', bytes: idsJsonBytes.byteLength, sha256: validIdsSha },
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('.vec.bin')) return new Response(rawVec.buffer, { status: 200 });
        return new Response(idsJsonBytes, { status: 200 });
      });
    try {
      await expect(downloadAndCacheShard(invalidDigestShard, () => {})).rejects.toThrow(/SHA-256|integrity|digest/i);

      // Tampered bytes with mismatched valid 64-hex digest must reject
      const wrongSha = '0'.repeat(64);
      const tamperedShard = {
        ...invalidDigestShard,
        vectors: { path: 'vectors/CH_01.vec.bin', bytes: rawVec.byteLength, sha256: wrongSha },
      };
      await expect(downloadAndCacheShard(tamperedShard, () => {})).rejects.toThrow(/integrity|mismatch/i);
    } finally {
      fetchSpy.mockRestore();
    }

    // Gzip bomb guard: decompressed size exceeding maxBytes must throw
    if (typeof CompressionStream === 'function' && typeof DecompressionStream === 'function') {
      const payload = new Uint8Array(1024);
      const cs = new CompressionStream('gzip');
      const w = cs.writable.getWriter();
      void w.write(payload).then(() => w.close());
      const gz = await new Response(cs.readable).arrayBuffer();
      await expect(decompressGzipBounded(gz, 64)).rejects.toThrow(/limit|exceeded/i);
    }

    // Streamed network response exceeding expected byte ceiling must abort and throw
    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(70_000));
        controller.close();
      },
    });
    const streamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(oversizedStream, { status: 200 }));
    try {
      await expect(
        fetchWithProgress('https://data-educators.mlsascp.prof/test.bin', 100, () => {}),
      ).rejects.toThrow(/exceeded expected byte limit/i);
    } finally {
      streamSpy.mockRestore();
    }
  });
});

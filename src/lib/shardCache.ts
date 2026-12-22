import { getAssetUrl } from '@/config/dataSource';
import { localDb, type DownloadedShardRecord } from '@/lib/db';
import { verifySha256Strict } from '@/lib/integrity';
import { resetManifestCaches, VOCAB_CACHE_NAME } from '@/lib/manifest';
import type { ManifestData, ShardManifest } from '@/types/question';

export { verifySha256Strict };

export const SHARD_CACHE_NAME = 'mls-oer-semantic-shards-v1';
export const PARQUET_SHARD_CACHE_NAME = 'mls-oer-parquet-shards-v1';
const MAX_ASSET_STREAM_BYTES = 64 * 1024 * 1024;

function resolveMaxStreamBytes(expectedBytes: number): number {
  return expectedBytes > 0
    ? Math.max(expectedBytes * 2, expectedBytes + 65_536)
    : MAX_ASSET_STREAM_BYTES;
}

export type ShardCacheStatus = 'cached' | 'update_available' | 'not_downloaded';

export function getShardCacheStatus(
  shard: ShardManifest,
  record?: DownloadedShardRecord | null,
): ShardCacheStatus {
  if (!record) return 'not_downloaded';
  if (
    record.vecSha256 === shard.vectors.sha256 &&
    record.idsSha256 === shard.ids.sha256
  ) {
    return 'cached';
  }
  return 'update_available';
}

export async function decompressGzipBounded(
  compressedBuffer: ArrayBuffer,
  maxBytes: number,
): Promise<ArrayBuffer> {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(compressedBuffer)).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        loadedBytes += value.byteLength;
        if (loadedBytes > maxBytes) {
          await reader.cancel('Decompressed payload exceeded expected byte limit.');
          throw new Error(`Decompressed gzip payload exceeded ${maxBytes} bytes.`);
        }
        chunks.push(value);
      }
    }
    await writePromise;
  } catch (err) {
    await writePromise.catch(() => undefined);
    throw err;
  }

  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

export async function fetchWithProgress(
  url: string,
  expectedBytes: number,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (signal?.aborted) {
    throw new DOMException('Download aborted', 'AbortError');
  }

  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} fetching ${url}`);
  }

  const headerLength = Number(response.headers.get('content-length') || 0);
  const totalBytes = headerLength > 0 ? headerLength : expectedBytes;
  const maxAllowedBytes = resolveMaxStreamBytes(expectedBytes);
  if (headerLength > maxAllowedBytes) {
    throw new Error(`Response for ${url} exceeded expected byte limit (${maxAllowedBytes} bytes).`);
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxAllowedBytes) {
      throw new Error(`Response for ${url} exceeded expected byte limit (${maxAllowedBytes} bytes).`);
    }
    onProgress(buffer.byteLength, totalBytes || buffer.byteLength);
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      loadedBytes += value.byteLength;
      if (loadedBytes > maxAllowedBytes) {
        await reader.cancel('Response payload exceeded expected byte limit.');
        throw new Error(`Response for ${url} exceeded expected byte limit (${maxAllowedBytes} bytes).`);
      }
      chunks.push(value);
      onProgress(loadedBytes, totalBytes || loadedBytes);
    }
  }

  const merged = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onProgress(loadedBytes, totalBytes || loadedBytes);
  return merged.buffer;
}

export async function loadCachedShard(
  shard: ShardManifest,
  options?: {
    cache?: Cache | null;
    meta?: DownloadedShardRecord | null;
  },
): Promise<{ vecBuffer: ArrayBuffer; ids: string[] } | null> {
  const record =
    options?.meta !== undefined
      ? options.meta
      : await localDb.downloadedShards.get(shard.shardId);
  if (getShardCacheStatus(shard, record) !== 'cached') {
    return null;
  }
  if (!('caches' in globalThis)) {
    return null;
  }

  const cache = options?.cache ?? (await caches.open(SHARD_CACHE_NAME));
  const vecKey = `${getAssetUrl(shard.vectors.path)}?sha256=${shard.vectors.sha256}`;
  const idsKey = `${getAssetUrl(shard.ids.path)}?sha256=${shard.ids.sha256}`;

  const [vecResp, idsResp] = await Promise.all([cache.match(vecKey), cache.match(idsKey)]);
  if (!vecResp || !idsResp) {
    return null;
  }

  const [vecBuffer, idsText] = await Promise.all([vecResp.arrayBuffer(), idsResp.text()]);
  const ids = JSON.parse(idsText) as string[];
  return { vecBuffer, ids };
}

export async function downloadAndCacheShard(
  shard: ShardManifest,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal,
): Promise<{ vecBuffer: ArrayBuffer; ids: string[] }> {
  const useGzip = Boolean(shard.vectorsGzip && typeof DecompressionStream === 'function');
  const vecAsset = useGzip ? shard.vectorsGzip! : shard.vectors;
  const wireTotalBytes = vecAsset.bytes + shard.ids.bytes;

  let vecLoaded = 0;
  let idsLoaded = 0;
  const emitProgress = () => {
    onProgress(Math.min(vecLoaded + idsLoaded, wireTotalBytes), wireTotalBytes);
  };

  const [downloadedVecBuf, idsBuffer] = await Promise.all([
    fetchWithProgress(
      getAssetUrl(vecAsset.path),
      vecAsset.bytes,
      (loaded) => {
        vecLoaded = loaded;
        emitProgress();
      },
      signal,
    ),
    fetchWithProgress(
      getAssetUrl(shard.ids.path),
      shard.ids.bytes,
      (loaded) => {
        idsLoaded = loaded;
        emitProgress();
      },
      signal,
    ),
  ]);

  let vecBuffer = downloadedVecBuf;
  if (useGzip) {
    try {
      const decompressed = await decompressGzipBounded(downloadedVecBuf, shard.vectors.bytes);
      if (decompressed.byteLength === shard.vectors.bytes) {
        vecBuffer = decompressed;
      } else {
        vecBuffer = await fetchWithProgress(
          getAssetUrl(shard.vectors.path),
          shard.vectors.bytes,
          () => {},
          signal,
        );
      }
    } catch {
      vecBuffer = await fetchWithProgress(
        getAssetUrl(shard.vectors.path),
        shard.vectors.bytes,
        () => {},
        signal,
      );
    }
  }

  // Fail closed: never cache or return unverified vector/ID payloads.
  await Promise.all([
    verifySha256Strict(vecBuffer, shard.vectors.sha256, shard.vectors.path),
    verifySha256Strict(idsBuffer, shard.ids.sha256, shard.ids.path),
  ]);

  const totalBytes = shard.vectors.bytes + shard.ids.bytes;
  const idsText = new TextDecoder().decode(idsBuffer);
  const ids = JSON.parse(idsText) as string[];

  if ('caches' in globalThis) {
    const cache = await caches.open(SHARD_CACHE_NAME);
    const vecKey = `${getAssetUrl(shard.vectors.path)}?sha256=${shard.vectors.sha256}`;
    const idsKey = `${getAssetUrl(shard.ids.path)}?sha256=${shard.ids.sha256}`;
    await Promise.all([
      cache.put(
        vecKey,
        new Response(vecBuffer, {
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
      ),
      cache.put(
        idsKey,
        new Response(idsText, {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ]);
  }

  await localDb.downloadedShards.put({
    shardId: shard.shardId,
    topicCode: shard.topicCode,
    vecSha256: shard.vectors.sha256,
    idsSha256: shard.ids.sha256,
    totalBytes,
    cachedAt: new Date().toISOString(),
  });

  onProgress(wireTotalBytes, wireTotalBytes);
  return { vecBuffer, ids };
}

export async function downloadOrLoadCentroids(
  manifest: ManifestData,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const cacheKey = `${getAssetUrl(manifest.centroids.path)}?sha256=${manifest.centroids.sha256}`;
  if ('caches' in globalThis) {
    const cache = await caches.open(SHARD_CACHE_NAME);
    const hit = await cache.match(cacheKey);
    if (hit) {
      const buf = await hit.arrayBuffer();
      onProgress?.(buf.byteLength, manifest.centroids.bytes);
      return buf;
    }
  }

  const buf = await fetchWithProgress(
    getAssetUrl(manifest.centroids.path),
    manifest.centroids.bytes,
    (loaded, total) => onProgress?.(loaded, total),
    signal,
  );

  await verifySha256Strict(buf, manifest.centroids.sha256, manifest.centroids.path);

  if ('caches' in globalThis) {
    const cache = await caches.open(SHARD_CACHE_NAME);
    await cache.put(
      cacheKey,
      new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }),
    );
  }
  return buf;
}

export async function getDownloadedShardsMap(): Promise<Map<string, DownloadedShardRecord>> {
  const rows = await localDb.downloadedShards.toArray();
  return new Map(rows.map((r) => [r.shardId, r]));
}

export async function isSemanticModelPreviouslyCached(): Promise<boolean> {
  const state = await localDb.appState.get('semanticModelReady');
  if (!state) return false;
  if ('caches' in globalThis) {
    try {
      const cache = await caches.open('transformers-cache');
      const keys = await cache.keys();
      return keys.length > 0;
    } catch {
      return Boolean(state.value);
    }
  }
  return Boolean(state.value);
}

/**
 * Returns manifest shard IDs that are up-to-date in local cache when the
 * semantic embedding model is also cached, or an empty list otherwise.
 */
export async function getAutoUnlockCachedShardIds(manifest: ManifestData): Promise<string[]> {
  const [modelReady, downloadedMap] = await Promise.all([
    isSemanticModelPreviouslyCached(),
    getDownloadedShardsMap(),
  ]);
  if (!modelReady) {
    return [];
  }
  return manifest.shards
    .filter((shard) => getShardCacheStatus(shard, downloadedMap.get(shard.shardId)) === 'cached')
    .map((shard) => shard.shardId);
}

export async function markSemanticModelCached(modelId: string): Promise<void> {
  await localDb.appState.put({
    key: 'semanticModelReady',
    value: { modelId, cachedAt: new Date().toISOString() },
  });
}

export async function loadOrFetchParquetShard(shard: ShardManifest): Promise<Uint8Array> {
  const cacheKey = `${getAssetUrl(shard.parquet.path)}?sha256=${shard.parquet.sha256}`;

  if ('caches' in globalThis) {
    try {
      const cache = await caches.open(PARQUET_SHARD_CACHE_NAME);
      const hit = await cache.match(cacheKey);
      if (hit) {
        return new Uint8Array(await hit.arrayBuffer());
      }
    } catch {
      // Ignore Cache API read errors in restricted contexts
    }
  }

  const url = getAssetUrl(shard.parquet.path);
  let buffer = await fetchWithProgress(url, shard.parquet.bytes, () => undefined);
  try {
    await verifySha256Strict(buffer, shard.parquet.sha256, shard.parquet.path);
  } catch {
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} ${response.statusText} re-fetching ${shard.parquet.path}`,
      );
    }
    const maxAllowed = resolveMaxStreamBytes(shard.parquet.bytes);
    const cl = Number(response.headers.get('content-length') || 0);
    if (cl > maxAllowed) {
      throw new Error(`Response for ${url} exceeded expected byte limit (${maxAllowed} bytes).`);
    }
    buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxAllowed) {
      throw new Error(`Response for ${url} exceeded expected byte limit (${maxAllowed} bytes).`);
    }
    // Fail closed if the reloaded shard still fails SHA-256 verification.
    await verifySha256Strict(buffer, shard.parquet.sha256, shard.parquet.path);
  }

  if ('caches' in globalThis) {
    const cacheCopy = buffer.slice(0);
    void caches
      .open(PARQUET_SHARD_CACHE_NAME)
      .then((cache) =>
        cache.put(
          cacheKey,
          new Response(cacheCopy, {
            headers: { 'Content-Type': 'application/octet-stream' },
          }),
        ),
      )
      .catch(() => {
        // Ignore Cache API write errors (e.g. quota exceeded)
      });
  }

  return new Uint8Array(buffer);
}

export async function clearAllCachedShards(): Promise<void> {
  if ('caches' in globalThis) {
    await caches.delete(SHARD_CACHE_NAME);
    await caches.delete(PARQUET_SHARD_CACHE_NAME);
    await caches.delete(VOCAB_CACHE_NAME);
    await caches.delete('transformers-cache');
  }
  resetManifestCaches();
  await localDb.downloadedShards.clear();
  await localDb.appState.delete('semanticModelReady');
}

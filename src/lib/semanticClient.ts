import { querySemanticCandidates } from '@/lib/duckdb';
import {
  buildQuestionRanges,
  groupVariantItemsWithCounts,
  type QuestionRange,
} from '@/lib/variantGrouping';
import {
  computeHybridRrfRanking,
  extractClinicalQueryTokens,
  type CentroidSuggestion,
  type DenseShardHit,
  type HybridRankedItem,
} from '@/lib/hybridRanker';
import {
  SHARD_CACHE_NAME,
  clearAllCachedShards,
  downloadAndCacheShard,
  downloadOrLoadCentroids,
  getDownloadedShardsMap,
  loadCachedShard,
  markSemanticModelCached,
} from '@/lib/shardCache';
import type { FilterState, ManifestData, QuestionRecord } from '@/types/question';

export type DownloadStatus =
  | 'idle'
  | 'queued'
  | 'downloading'
  | 'cached'
  | 'error'
  | 'cancelled';

export interface AssetProgress {
  status: DownloadStatus;
  loaded: number;
  total: number;
  percent: number;
  file?: string;
  error?: string;
}

export interface SemanticDownloadSnapshot {
  isDownloading: boolean;
  model: AssetProgress;
  shards: Record<string, AssetProgress>;
  overallPercent: number;
}

export interface HybridSearchOutput {
  items: HybridRankedItem[];
  rawTotal: number;
  questionRanges: Record<string, QuestionRange>;
  selectedVariantIdsByRep: Record<string, string[]>;
  centroidSuggestions: CentroidSuggestion[];
  embedMs: number;
  searchMs: number;
  totalMs: number;
}

type WorkerOutMessage =
  | { type: 'MODEL_PROGRESS'; file: string; status: string; loaded: number; total: number; percent: number }
  | { type: 'MODEL_READY'; modelId: string }
  | { type: 'SHARD_LOADED'; shardId: string; count: number; evictedShardIds?: string[] }
  | { type: 'SHARDS_UNLOADED' }
  | { type: 'CENTROIDS_LOADED' }
  | {
      type: 'SEARCH_RESULT';
      requestId: number;
      denseHits: DenseShardHit[];
      centroidSuggestions: CentroidSuggestion[];
      embedMs: number;
      searchMs: number;
    }
  | { type: 'SEARCH_ERROR'; requestId: number; error: string }
  | { type: 'WORKER_ERROR'; requestId?: number; error: string };

let workerInstance: Worker | null = null;
let workerModelReady = false;
let initModelPromise: Promise<void> | null = null;
let workerCentroidsLoaded = false;
const workerLoadedShards = new Set<string>();
let activeAbortController: AbortController | null = null;
let searchSeq = 0;

function getOrCreateWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL('../workers/semantic.worker.ts', import.meta.url),
      { type: 'module' },
    );
  }
  return workerInstance;
}

function sendShardToWorker(
  shardId: string,
  ids: string[],
  vecBuffer: ArrayBuffer,
  dim: number,
): Promise<void> {
  const w = getOrCreateWorker();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', handler);
      w.removeEventListener('error', onError);
    };
    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'Semantic worker error while loading shard.'));
    };
    const handler = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      if (msg.type === 'SHARD_LOADED' && msg.shardId === shardId) {
        cleanup();
        workerLoadedShards.add(shardId);
        if (Array.isArray(msg.evictedShardIds)) {
          for (const evicted of msg.evictedShardIds) {
            workerLoadedShards.delete(evicted);
          }
        }
        resolve();
      } else if (msg.type === 'WORKER_ERROR' && msg.requestId === undefined) {
        cleanup();
        reject(new Error(msg.error));
      }
    };
    w.addEventListener('message', handler);
    w.addEventListener('error', onError);
    w.postMessage({ type: 'LOAD_SHARD', shardId, ids, vecBuffer, dim }, [vecBuffer]);
  });
}

function sendCentroidsToWorker(
  buffer: ArrayBuffer,
  shardOrder: string[],
  dim: number,
): Promise<void> {
  const w = getOrCreateWorker();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', handler);
      w.removeEventListener('error', onError);
    };
    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'Semantic worker error while loading centroids.'));
    };
    const handler = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      if (msg.type === 'CENTROIDS_LOADED') {
        cleanup();
        workerCentroidsLoaded = true;
        resolve();
      } else if (msg.type === 'WORKER_ERROR' && msg.requestId === undefined) {
        cleanup();
        reject(new Error(msg.error));
      }
    };
    w.addEventListener('message', handler);
    w.addEventListener('error', onError);
    w.postMessage({ type: 'LOAD_CENTROIDS', buffer, shardOrder, dim }, [buffer]);
  });
}

function initWorkerModel(
  modelId: string,
  onProgress: (p: AssetProgress) => void,
): Promise<void> {
  if (workerModelReady) {
    onProgress({ status: 'cached', loaded: 1, total: 1, percent: 100 });
    return Promise.resolve();
  }
  if (initModelPromise) {
    return initModelPromise;
  }
  const w = getOrCreateWorker();
  initModelPromise = new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', handler);
      w.removeEventListener('error', onError);
    };
    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'Semantic worker error while initializing model.'));
    };
    const handler = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      if (msg.type === 'MODEL_PROGRESS') {
        onProgress({
          status: 'downloading',
          loaded: msg.loaded,
          total: msg.total,
          percent: msg.percent,
          file: msg.file,
        });
      } else if (msg.type === 'MODEL_READY') {
        cleanup();
        workerModelReady = true;
        markSemanticModelCached(modelId).catch(() => {});
        onProgress({ status: 'cached', loaded: 1, total: 1, percent: 100 });
        resolve();
      } else if (msg.type === 'WORKER_ERROR' && msg.requestId === undefined) {
        cleanup();
        reject(new Error(msg.error));
      }
    };
    w.addEventListener('message', handler);
    w.addEventListener('error', onError);
    w.postMessage({ type: 'INIT_MODEL', modelId });
  }).finally(() => {
    initModelPromise = null;
  });
  return initModelPromise;
}

export async function downloadAndActivateShards(
  manifest: ManifestData,
  shardIds: string[],
  onSnapshot: (snapshot: SemanticDownloadSnapshot) => void,
): Promise<string[]> {
  if (shardIds.length === 0) return [];
  activeAbortController?.abort();
  const controller = new AbortController();
  activeAbortController = controller;

  const targetShards = manifest.shards.filter((s) => shardIds.includes(s.shardId));
  const snapshot: SemanticDownloadSnapshot = {
    isDownloading: true,
    model: {
      status: workerModelReady ? 'cached' : 'queued',
      loaded: 0,
      total: 33 * 1024 * 1024,
      percent: workerModelReady ? 100 : 0,
    },
    shards: Object.fromEntries(
      targetShards.map((s) => [
        s.shardId,
        {
          status: 'queued',
          loaded: 0,
          total: s.vectors.bytes + s.ids.bytes,
          percent: 0,
        },
      ]),
    ),
    overallPercent: 0,
  };

  const emit = () => {
    const shardEntries = Object.values(snapshot.shards);
    const totalCount = shardEntries.length + 1;
    const sumPercent =
      snapshot.model.percent + shardEntries.reduce((acc, s) => acc + s.percent, 0);
    snapshot.overallPercent = Math.round(sumPercent / Math.max(1, totalCount));
    onSnapshot({
      ...snapshot,
      model: { ...snapshot.model },
      shards: { ...snapshot.shards },
    });
  };
  emit();

  const activated: string[] = [];

  try {
    // 1. Initialize Transformers.js model in worker
    await initWorkerModel(manifest.embeddingModel, (modelProg) => {
      snapshot.model = modelProg;
      emit();
    });

    if (controller.signal.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }

    // 2. Load centroids (<100 KB) for Stage 2 cross-topic suggestions
    if (!workerCentroidsLoaded) {
      const centroidBuf = await downloadOrLoadCentroids(manifest, undefined, controller.signal);
      await sendCentroidsToWorker(
        centroidBuf,
        manifest.centroids.shardOrder,
        manifest.centroids.dim,
      );
    }

    // 3. Download (or read from Cache API) selected shards with bounded concurrency (6)
    const [downloadedMap, sharedCache] = await Promise.all([
      getDownloadedShardsMap(),
      'caches' in globalThis ? caches.open(SHARD_CACHE_NAME) : Promise.resolve(null),
    ]);

    const concurrency = Math.min(6, targetShards.length);
    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < targetShards.length) {
        if (controller.signal.aborted) {
          throw new DOMException('Download cancelled', 'AbortError');
        }
        const shard = targetShards[cursor];
        cursor += 1;

        const cached = await loadCachedShard(shard, {
          cache: sharedCache,
          meta: downloadedMap.get(shard.shardId) ?? null,
        });
        if (cached) {
          await sendShardToWorker(
            shard.shardId,
            cached.ids,
            cached.vecBuffer,
            manifest.embeddingDim,
          );
          snapshot.shards[shard.shardId] = {
            status: 'cached',
            loaded: shard.vectors.bytes + shard.ids.bytes,
            total: shard.vectors.bytes + shard.ids.bytes,
            percent: 100,
          };
          activated.push(shard.shardId);
          emit();
          continue;
        }

        snapshot.shards[shard.shardId] = {
          status: 'downloading',
          loaded: 0,
          total: shard.vectors.bytes + shard.ids.bytes,
          percent: 0,
        };
        emit();

        const downloaded = await downloadAndCacheShard(
          shard,
          (loaded, total) => {
            snapshot.shards[shard.shardId] = {
              status: 'downloading',
              loaded,
              total,
              percent: total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0,
            };
            emit();
          },
          controller.signal,
        );

        await sendShardToWorker(
          shard.shardId,
          downloaded.ids,
          downloaded.vecBuffer,
          manifest.embeddingDim,
        );

        snapshot.shards[shard.shardId] = {
          status: 'cached',
          loaded: shard.vectors.bytes + shard.ids.bytes,
          total: shard.vectors.bytes + shard.ids.bytes,
          percent: 100,
        };
        activated.push(shard.shardId);
        emit();
      }
    });
    await Promise.all(workers);

    snapshot.isDownloading = false;
    emit();
    return activated;
  } catch (err: unknown) {
    const isAbort =
      controller.signal.aborted ||
      (err instanceof DOMException && err.name === 'AbortError');
    snapshot.isDownloading = false;
    if (isAbort) {
      if (snapshot.model.status === 'downloading' || snapshot.model.status === 'queued') {
        snapshot.model.status = 'cancelled';
      }
      for (const sid of Object.keys(snapshot.shards)) {
        const st = snapshot.shards[sid].status;
        if (st === 'downloading' || st === 'queued') {
          snapshot.shards[sid].status = 'cancelled';
        }
      }
      emit();
      return activated;
    }
    throw err;
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }
}

export function cancelActiveDownloads(): void {
  activeAbortController?.abort();
}

export async function clearSemanticCache(): Promise<void> {
  cancelActiveDownloads();
  await clearAllCachedShards();
  workerLoadedShards.clear();
  workerModelReady = false;
  workerCentroidsLoaded = false;
  if (workerInstance) {
    workerInstance.postMessage({ type: 'UNLOAD_SHARDS' });
  }
}

export async function ensureShardsLoadedInWorker(
  manifest: ManifestData,
  shardIds: string[],
): Promise<void> {
  if (!workerModelReady) {
    await initWorkerModel(manifest.embeddingModel, () => {});
  }
  if (!workerCentroidsLoaded) {
    const buf = await downloadOrLoadCentroids(manifest);
    await sendCentroidsToWorker(
      buf,
      manifest.centroids.shardOrder,
      manifest.centroids.dim,
    );
  }
  const missingShards = shardIds
    .filter((sid) => !workerLoadedShards.has(sid))
    .map((sid) => manifest.shards.find((s) => s.shardId === sid))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  if (missingShards.length > 0) {
    const [downloadedMap, sharedCache] = await Promise.all([
      getDownloadedShardsMap(),
      'caches' in globalThis ? caches.open(SHARD_CACHE_NAME) : Promise.resolve(null),
    ]);

    const concurrency = Math.min(6, missingShards.length);
    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < missingShards.length) {
        const shard = missingShards[cursor];
        cursor += 1;
        const cached = await loadCachedShard(shard, {
          cache: sharedCache,
          meta: downloadedMap.get(shard.shardId) ?? null,
        });
        if (!cached) {
          throw new Error(`Shard ${shard.shardId} is not cached locally yet.`);
        }
        await sendShardToWorker(shard.shardId, cached.ids, cached.vecBuffer, manifest.embeddingDim);
      }
    });
    await Promise.all(workers);
  }
}

function queryWorkerDense(
  query: string,
  activeShardIds: string[],
  topK = 200,
): Promise<{
  denseHits: DenseShardHit[];
  centroidSuggestions: CentroidSuggestion[];
  embedMs: number;
  searchMs: number;
}> {
  const w = getOrCreateWorker();
  const requestId = ++searchSeq;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', handler);
      w.removeEventListener('error', onError);
    };
    const onError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'Semantic worker error during search.'));
    };
    const handler = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data;
      if (msg.type === 'SEARCH_RESULT' && msg.requestId === requestId) {
        cleanup();
        resolve({
          denseHits: msg.denseHits,
          centroidSuggestions: msg.centroidSuggestions,
          embedMs: msg.embedMs,
          searchMs: msg.searchMs,
        });
      } else if (
        (msg.type === 'SEARCH_ERROR' || msg.type === 'WORKER_ERROR') &&
        (msg.requestId === requestId || msg.requestId === undefined)
      ) {
        cleanup();
        reject(new Error(msg.error));
      }
    };
    w.addEventListener('message', handler);
    w.addEventListener('error', onError);
    w.postMessage({
      type: 'SEARCH',
      requestId,
      query,
      activeShardIds,
      topK,
    });
  });
}

export async function runHybridSemanticSearch(
  manifest: ManifestData,
  query: string,
  activeShardIds: string[],
  filters: FilterState,
  onBatch?: (batchQuestions: QuestionRecord[]) => void,
): Promise<HybridSearchOutput> {
  const start = performance.now();
  await ensureShardsLoadedInWorker(manifest, activeShardIds);

  const workerResult = await queryWorkerDense(query, activeShardIds, 200);
  const clinicalTokens = extractClinicalQueryTokens(query);
  const denseTopIds = workerResult.denseHits.map((h) => h.id);

  const candidates = await querySemanticCandidates(
    manifest,
    activeShardIds,
    filters,
    denseTopIds,
    clinicalTokens,
    onBatch,
  );

  const rankedItems = computeHybridRrfRanking(candidates, query, workerResult.denseHits, 60);
  const groupedEntries = groupVariantItemsWithCounts(
    rankedItems,
    (item) => item.question.id,
    (item) => item.question.similarIds,
  );
  const items = groupedEntries.map((entry) => entry.item);
  const questionRanges = buildQuestionRanges(
    items.map((item) => item.question.id),
    groupedEntries.map((entry) => entry.count),
  );
  const selectedVariantIdsByRep: Record<string, string[]> = {};
  for (const entry of groupedEntries) {
    selectedVariantIdsByRep[entry.item.question.id] = entry.variantIds;
  }
  return {
    items,
    rawTotal: groupedEntries.reduce((sum, entry) => sum + entry.count, 0),
    questionRanges,
    selectedVariantIdsByRep,
    centroidSuggestions: workerResult.centroidSuggestions,
    embedMs: workerResult.embedMs,
    searchMs: workerResult.searchMs,
    totalMs: Math.round(performance.now() - start),
  };
}

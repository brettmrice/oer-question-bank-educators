import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import {
  recommendShardsByCentroids,
  scoreInt8MultiShard,
  type LoadedVectorShard,
} from '@/lib/hybridRanker';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends.onnx.wasm) {
  if (import.meta.env.DEV) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const origin =
      typeof self !== 'undefined' && self.location?.origin && self.location.origin !== 'null'
        ? self.location.origin
        : 'http://localhost';
    env.backends.onnx.wasm.wasmPaths = new URL(`${normalizedBase}ort-wasm/`, origin).href;
  } else {
    env.backends.onnx.wasm.wasmPaths = new URL('../ort-wasm/', import.meta.url).href;
  }
}

const BGE_QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
const ALLOWED_EMBEDDING_MODELS = new Set(['Xenova/bge-small-en-v1.5']);
const PINNED_MODEL_REVISIONS: Record<string, string> = {
  'Xenova/bge-small-en-v1.5': 'ea104dacec62c0de699686887e3f920caeb4f3e3',
};
export const MAX_LOADED_VECTOR_SHARDS = 128;

let extractor: FeatureExtractionPipeline | null = null;
let extractorInitPromise: Promise<FeatureExtractionPipeline> | null = null;
let loadedModelId: string | null = null;
const loadedShards = new Map<string, LoadedVectorShard>();
let centroidsState: {
  centroids: Float32Array;
  shardOrder: string[];
  dim: number;
} | null = null;

type WorkerInMessage =
  | { type: 'INIT_MODEL'; modelId: string }
  | { type: 'LOAD_SHARD'; shardId: string; ids: string[]; vecBuffer: ArrayBuffer; dim: number }
  | { type: 'UNLOAD_SHARDS'; shardIds?: string[] }
  | { type: 'LOAD_CENTROIDS'; buffer: ArrayBuffer; shardOrder: string[]; dim: number }
  | {
      type: 'SEARCH';
      requestId: number;
      query: string;
      activeShardIds: string[];
      topK?: number;
    };

function normalizeL2(vec: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm <= 1e-12) return vec;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

self.onmessage = async (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;

  try {
    if (msg.type === 'INIT_MODEL') {
      if (!ALLOWED_EMBEDDING_MODELS.has(msg.modelId)) {
        self.postMessage({
          type: 'WORKER_ERROR',
          error: `Unsupported embedding model identifier: ${msg.modelId}`,
        });
        return;
      }
      if (extractor && loadedModelId === msg.modelId) {
        self.postMessage({ type: 'MODEL_READY', modelId: msg.modelId });
        return;
      }

      const fileBytes = new Map<string, { loaded: number; total: number }>();

      if (!extractorInitPromise || loadedModelId !== msg.modelId) {
        loadedModelId = msg.modelId;
        extractorInitPromise = (
          pipeline('feature-extraction', msg.modelId, {
            dtype: 'q8',
            revision: PINNED_MODEL_REVISIONS[msg.modelId],
            progress_callback: (info: Record<string, unknown>) => {
              const status = String(info.status ?? '');
              const file = String(info.file ?? '');
              const loaded = Number(info.loaded ?? 0);
              const total = Number(info.total ?? 0);

              if (file && total > 0) {
                fileBytes.set(file, { loaded, total });
              }

              let aggLoaded = 0;
              let aggTotal = 0;
              for (const entry of fileBytes.values()) {
                aggLoaded += entry.loaded;
                aggTotal += entry.total;
              }

              const percent =
                aggTotal > 0
                  ? Math.min(100, Math.round((aggLoaded / aggTotal) * 100))
                  : Number(info.progress ?? 0);

              self.postMessage({
                type: 'MODEL_PROGRESS',
                file,
                status,
                loaded: aggLoaded || loaded,
                total: aggTotal || total || 33 * 1024 * 1024,
                percent,
              });
            },
          }) as unknown as Promise<FeatureExtractionPipeline>
        ).catch((err) => {
          extractorInitPromise = null;
          loadedModelId = null;
          throw err;
        });
      }

      extractor = await extractorInitPromise;
      self.postMessage({ type: 'MODEL_READY', modelId: msg.modelId });
      return;
    }

    if (msg.type === 'LOAD_SHARD') {
      if (
        !Number.isInteger(msg.dim) ||
        msg.dim <= 0 ||
        msg.vecBuffer.byteLength !== msg.ids.length * msg.dim
      ) {
        self.postMessage({
          type: 'WORKER_ERROR',
          error: `Invalid vector buffer dimensions for shard ${msg.shardId}.`,
        });
        return;
      }
      if (loadedShards.has(msg.shardId)) {
        loadedShards.delete(msg.shardId);
      }
      loadedShards.set(msg.shardId, {
        shardId: msg.shardId,
        ids: msg.ids,
        vectors: new Int8Array(msg.vecBuffer),
        dim: msg.dim,
      });
      const evictedShardIds: string[] = [];
      while (loadedShards.size > MAX_LOADED_VECTOR_SHARDS) {
        const oldestKey = loadedShards.keys().next().value;
        if (oldestKey === undefined) break;
        loadedShards.delete(oldestKey);
        evictedShardIds.push(oldestKey);
      }
      self.postMessage({
        type: 'SHARD_LOADED',
        shardId: msg.shardId,
        count: msg.ids.length,
        evictedShardIds,
      });
      return;
    }

    if (msg.type === 'UNLOAD_SHARDS') {
      if (!msg.shardIds) {
        loadedShards.clear();
      } else {
        for (const id of msg.shardIds) {
          loadedShards.delete(id);
        }
      }
      self.postMessage({ type: 'SHARDS_UNLOADED' });
      return;
    }

    if (msg.type === 'LOAD_CENTROIDS') {
      if (
        !Number.isInteger(msg.dim) ||
        msg.dim <= 0 ||
        !Array.isArray(msg.shardOrder) ||
        !msg.buffer ||
        typeof msg.buffer.byteLength !== 'number' ||
        msg.buffer.byteLength !== msg.shardOrder.length * msg.dim * Float32Array.BYTES_PER_ELEMENT
      ) {
        self.postMessage({
          type: 'WORKER_ERROR',
          error: 'Invalid centroids buffer dimensions.',
        });
        return;
      }
      centroidsState = {
        centroids: new Float32Array(msg.buffer),
        shardOrder: msg.shardOrder,
        dim: msg.dim,
      };
      self.postMessage({ type: 'CENTROIDS_LOADED' });
      return;
    }

    if (msg.type === 'SEARCH') {
      if (!extractor) {
        self.postMessage({
          type: 'SEARCH_ERROR',
          requestId: msg.requestId,
          error: 'Semantic model has not been initialized.',
        });
        return;
      }

      const embedStart = performance.now();
      const output = await extractor(BGE_QUERY_PREFIX + msg.query, {
        pooling: 'cls',
        normalize: true,
      });
      const embedMs = Math.round(performance.now() - embedStart);

      const rawData = output.data as Float32Array;
      const queryVec = normalizeL2(rawData);

      const searchStart = performance.now();
      const activeSet = new Set(msg.activeShardIds);
      const targetShards: LoadedVectorShard[] = [];
      for (const sid of activeSet) {
        const shard = loadedShards.get(sid);
        if (shard) {
          // Touch LRU insertion order for recently queried shards.
          loadedShards.delete(sid);
          loadedShards.set(sid, shard);
          targetShards.push(shard);
        }
      }

      const denseHits = scoreInt8MultiShard(
        queryVec,
        targetShards,
        msg.topK ?? 200,
      );

      const centroidSuggestions = centroidsState
        ? recommendShardsByCentroids(
            queryVec,
            centroidsState.centroids,
            centroidsState.shardOrder,
            centroidsState.dim,
            activeSet,
            0.40,
            3,
          )
        : [];
      const searchMs = Math.round(performance.now() - searchStart);

      self.postMessage({
        type: 'SEARCH_RESULT',
        requestId: msg.requestId,
        denseHits,
        centroidSuggestions,
        embedMs,
        searchMs,
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const reqId = 'requestId' in msg ? msg.requestId : undefined;
    self.postMessage({
      type: 'WORKER_ERROR',
      requestId: reqId,
      error: message,
    });
  }
};

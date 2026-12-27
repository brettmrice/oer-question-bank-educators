import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = {
  allowLocalModels: true,
  useBrowserCache: false,
  useWasmCache: true,
  backends: {
    onnx: {
      wasm: {
        wasmPaths: '' as string | Record<string, string>,
      },
    },
  },
};

vi.mock('@huggingface/transformers', () => ({
  env: mockEnv,
  pipeline: vi.fn(),
}));

describe('semantic.worker.ts', () => {
  let postedMessages: Array<Record<string, unknown>> = [];
  let origPostMessage: typeof globalThis.postMessage;

  beforeEach(async () => {
    postedMessages = [];
    origPostMessage = globalThis.postMessage;
    Object.defineProperty(globalThis, 'self', {
      configurable: true,
      value: globalThis,
    });
    globalThis.postMessage = vi.fn((msg: Record<string, unknown>) => {
      postedMessages.push(msg);
    }) as unknown as typeof globalThis.postMessage;
    vi.resetModules();
  });

  afterEach(() => {
    globalThis.postMessage = origPostMessage;
    vi.restoreAllMocks();
  });

  it('disables wasm cache, points wasmPaths to self-hosted ort-wasm/, and raises shard cap to 128', async () => {
    const workerMod = await import('@/workers/semantic.worker');
    expect(workerMod.MAX_LOADED_VECTOR_SHARDS).toBe(128);
    expect(mockEnv.useWasmCache).toBe(false);
    expect(typeof mockEnv.backends.onnx.wasm.wasmPaths).toBe('string');
    expect(String(mockEnv.backends.onnx.wasm.wasmPaths)).toContain('ort-wasm/');
    expect(String(mockEnv.backends.onnx.wasm.wasmPaths)).not.toContain('cdn.jsdelivr.net');
  });

  it('validates LOAD_CENTROIDS buffer dimensions and accepts valid centroids', async () => {
    await import('@/workers/semantic.worker');
    const handler = (globalThis as unknown as { onmessage: (ev: MessageEvent) => Promise<void> })
      .onmessage;

    // Invalid buffer byteLength (expects 2 * 4 * 4 = 32 bytes, passes 16 bytes)
    await handler({
      data: {
        type: 'LOAD_CENTROIDS',
        buffer: new ArrayBuffer(16),
        shardOrder: ['BB_01', 'CH_01'],
        dim: 4,
      },
    } as MessageEvent);

    expect(postedMessages[0]).toEqual({
      type: 'WORKER_ERROR',
      error: 'Invalid centroids buffer dimensions.',
    });

    // Invalid non-positive dim
    await handler({
      data: {
        type: 'LOAD_CENTROIDS',
        buffer: new ArrayBuffer(0),
        shardOrder: [],
        dim: 0,
      },
    } as MessageEvent);
    expect(postedMessages[1]?.type).toBe('WORKER_ERROR');

    // Valid centroids
    await handler({
      data: {
        type: 'LOAD_CENTROIDS',
        buffer: new ArrayBuffer(2 * 4 * Float32Array.BYTES_PER_ELEMENT),
        shardOrder: ['BB_01', 'CH_01'],
        dim: 4,
      },
    } as MessageEvent);
    expect(postedMessages[2]).toEqual({ type: 'CENTROIDS_LOADED' });
  });

  it('retains up to 128 vector shards before LRU eviction', async () => {
    const workerMod = await import('@/workers/semantic.worker');
    const handler = (globalThis as unknown as { onmessage: (ev: MessageEvent) => Promise<void> })
      .onmessage;

    await handler({ data: { type: 'UNLOAD_SHARDS' } } as MessageEvent);
    postedMessages.length = 0;

    for (let i = 0; i < workerMod.MAX_LOADED_VECTOR_SHARDS; i += 1) {
      await handler({
        data: {
          type: 'LOAD_SHARD',
          shardId: `S_${i}`,
          ids: ['q_1'],
          vecBuffer: new ArrayBuffer(4),
          dim: 4,
        },
      } as MessageEvent);
      expect(postedMessages[postedMessages.length - 1]).toEqual({
        type: 'SHARD_LOADED',
        shardId: `S_${i}`,
        count: 1,
        evictedShardIds: [],
      });
    }

    // Loading 129th shard evicts S_0
    await handler({
      data: {
        type: 'LOAD_SHARD',
        shardId: 'S_overflow',
        ids: ['q_1'],
        vecBuffer: new ArrayBuffer(4),
        dim: 4,
      },
    } as MessageEvent);
    expect(postedMessages[postedMessages.length - 1]).toEqual({
      type: 'SHARD_LOADED',
      shardId: 'S_overflow',
      count: 1,
      evictedShardIds: ['S_0'],
    });
  });
});

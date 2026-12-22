import { getAssetUrl } from '@/config/dataSource';
import { buildBuiltinAdaptivePrebuilts } from '@/lib/adaptiveCatalog';
import type { ManifestData, PreBuiltQuizSummary } from '@/types/question';

export const VOCAB_CACHE_NAME = 'mls-oer-vocab-cache-v1';

export type QuestionIndexMap = Record<string, [string, string, number]>;

export function resetManifestCaches(): void {
  cachedManifest = null;
  cachedPrebuilt = null;
  cachedVocabulary = null;
  cachedQuestionIndex = null;
}

let cachedManifest: ManifestData | null = null;
let inFlightManifest: Promise<ManifestData> | null = null;
let cachedPrebuilt: PreBuiltQuizSummary[] | null = null;
let inFlightPrebuilt: Promise<PreBuiltQuizSummary[]> | null = null;
let cachedVocabulary: Array<[string, number]> | null = null;
let inFlightVocabulary: Promise<Array<[string, number]>> | null = null;
let cachedQuestionIndex: QuestionIndexMap | null = null;
let inFlightQuestionIndex: Promise<QuestionIndexMap | null> | null = null;

async function verifyAssetDigestStrict(
  buffer: ArrayBuffer,
  expectedSha256: string | undefined,
  label: string,
): Promise<void> {
  if (!expectedSha256 || !/^[a-f0-9]{64}$/i.test(expectedSha256)) {
    throw new Error(`Integrity check failed: missing or invalid SHA-256 digest for ${label}.`);
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(`Integrity check unavailable: Web Crypto SHA-256 is required for ${label}.`);
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const actualHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (actualHex.toLowerCase() !== expectedSha256.toLowerCase()) {
    throw new Error(`Integrity check failed: SHA-256 mismatch for ${label}.`);
  }
}

export async function fetchManifest(forceRefresh = false): Promise<ManifestData> {
  if (cachedManifest && !forceRefresh) {
    return cachedManifest;
  }
  if (!forceRefresh && inFlightManifest) {
    return inFlightManifest;
  }
  const url = getAssetUrl('manifest.json');
  const promise = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch manifest.json (${response.status} ${response.statusText}) from ${url}`);
    }
    const data = (await response.json()) as ManifestData;
    cachedManifest = data;
    return data;
  })().finally(() => {
    if (inFlightManifest === promise) {
      inFlightManifest = null;
    }
  });
  if (!forceRefresh) {
    inFlightManifest = promise;
  }
  return promise;
}

export async function fetchPrebuiltCatalog(
  manifest: ManifestData,
  forceRefresh = false,
): Promise<PreBuiltQuizSummary[]> {
  if (cachedPrebuilt && !forceRefresh) {
    return cachedPrebuilt;
  }
  if (!forceRefresh && inFlightPrebuilt) {
    return inFlightPrebuilt;
  }
  const relPath = manifest.prebuiltCatalog?.path || 'prebuilt_quizzes.json';
  const url = getAssetUrl(relPath);
  const promise = (async () => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${relPath} (${response.status}) from ${url}`);
    }
    const buf = await response.arrayBuffer();
    await verifyAssetDigestStrict(buf, manifest.prebuiltCatalog?.sha256, relPath);
    const remoteData = JSON.parse(new TextDecoder().decode(buf)) as PreBuiltQuizSummary[];
    const builtins = buildBuiltinAdaptivePrebuilts(manifest);
    const remoteById = new Map(remoteData.map((item) => [item.id, item]));
    const merged: PreBuiltQuizSummary[] = [];
    const seen = new Set<string>();

    for (const builtin of builtins) {
      const override = remoteById.get(builtin.id);
      merged.push(override ?? builtin);
      seen.add(builtin.id);
    }
    for (const item of remoteData) {
      if (!seen.has(item.id)) {
        merged.push(item);
        seen.add(item.id);
      }
    }

    cachedPrebuilt = merged;
    return merged;
  })().finally(() => {
    if (inFlightPrebuilt === promise) {
      inFlightPrebuilt = null;
    }
  });
  if (!forceRefresh) {
    inFlightPrebuilt = promise;
  }
  return promise;
}

export async function fetchVocabulary(
  manifest: ManifestData,
  forceRefresh = false,
): Promise<Array<[string, number]>> {
  if (cachedVocabulary && !forceRefresh) {
    return cachedVocabulary;
  }
  if (!forceRefresh && inFlightVocabulary) {
    return inFlightVocabulary;
  }
  const relPath = manifest.vocabulary?.path || 'vocabulary.json';
  const sha = manifest.vocabulary?.sha256;
  const url = getAssetUrl(relPath);
  const cacheKey = sha ? getAssetUrl(`${relPath}?v=${sha}`) : null;

  const promise = (async () => {
    if (!forceRefresh && cacheKey && 'caches' in globalThis) {
      try {
        const cache = await caches.open(VOCAB_CACHE_NAME);
        const hit = await cache.match(cacheKey);
        if (hit) {
          const cachedData = (await hit.json()) as Array<[string, number]>;
          cachedVocabulary = cachedData;
          return cachedData;
        }
      } catch {
        // Ignore Cache API errors in restricted environments
      }
    }

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${relPath} (${response.status}) from ${url}`);
    }
    const buf = await response.arrayBuffer();
    await verifyAssetDigestStrict(buf, sha, relPath);
    const text = new TextDecoder().decode(buf);
    if (cacheKey && 'caches' in globalThis) {
      void caches
        .open(VOCAB_CACHE_NAME)
        .then((cache) =>
          cache.put(
            cacheKey,
            new Response(text, { headers: { 'Content-Type': 'application/json' } }),
          ),
        )
        .catch(() => {});
    }
    const data = JSON.parse(text) as Array<[string, number]>;
    cachedVocabulary = data;
    return data;
  })().finally(() => {
    if (inFlightVocabulary === promise) {
      inFlightVocabulary = null;
    }
  });
  if (!forceRefresh) {
    inFlightVocabulary = promise;
  }
  return promise;
}

export async function fetchQuestionIndex(
  manifest: ManifestData,
  forceRefresh = false,
): Promise<QuestionIndexMap | null> {
  if (!manifest.questionIndex?.path) {
    return null;
  }
  if (cachedQuestionIndex && !forceRefresh) {
    return cachedQuestionIndex;
  }
  if (!forceRefresh && inFlightQuestionIndex) {
    return inFlightQuestionIndex;
  }
  const relPath = manifest.questionIndex.path;
  const sha = manifest.questionIndex.sha256;
  const url = getAssetUrl(relPath);
  const promise = (async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const buf = await response.arrayBuffer();
      await verifyAssetDigestStrict(buf, sha, relPath);
      const parsed = JSON.parse(new TextDecoder().decode(buf)) as QuestionIndexMap;
      if (parsed && typeof parsed === 'object') {
        cachedQuestionIndex = parsed;
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  })().finally(() => {
    if (inFlightQuestionIndex === promise) {
      inFlightQuestionIndex = null;
    }
  });
  if (!forceRefresh) {
    inFlightQuestionIndex = promise;
  }
  return promise;
}

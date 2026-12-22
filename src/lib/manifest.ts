import { getAssetUrl } from '@/config/dataSource';
import { buildBuiltinAdaptivePrebuilts } from '@/lib/adaptiveCatalog';
import type { ManifestData, PreBuiltQuizSummary } from '@/types/question';

export const VOCAB_CACHE_NAME = 'mls-oer-vocab-cache-v1';

export function resetManifestCaches(): void {
  cachedManifest = null;
  cachedPrebuilt = null;
  cachedVocabulary = null;
}

let cachedManifest: ManifestData | null = null;
let inFlightManifest: Promise<ManifestData> | null = null;
let cachedPrebuilt: PreBuiltQuizSummary[] | null = null;
let inFlightPrebuilt: Promise<PreBuiltQuizSummary[]> | null = null;
let cachedVocabulary: Array<[string, number]> | null = null;
let inFlightVocabulary: Promise<Array<[string, number]>> | null = null;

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
    const remoteData = (await response.json()) as PreBuiltQuizSummary[];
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
    if (cacheKey && 'caches' in globalThis) {
      const clone = response.clone();
      void caches
        .open(VOCAB_CACHE_NAME)
        .then((cache) => cache.put(cacheKey, clone))
        .catch(() => {});
    }
    const data = (await response.json()) as Array<[string, number]>;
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

import { getMatchingLevel2Keys } from '@/lib/topicHierarchyMatch';
import type { ManifestData, QuestionRecord, ShardManifest } from '@/types/question';

export interface LoadedVectorShard {
  shardId: string;
  ids: string[];
  vectors: Int8Array;
  dim: number;
}

export interface DenseShardHit {
  id: string;
  shardId: string;
  cosine: number;
}

export interface ShardKeywordRecommendation {
  shard: ShardManifest;
  score: number;
  matchedTerms: string[];
}

export interface CentroidSuggestion {
  shardId: string;
  cosine: number;
}

export interface HybridRankedItem {
  question: QuestionRecord;
  rrfScore: number;
  semanticScore: number | null;
  bm25Score: number;
  keywordMatched: boolean;
}

const QUERY_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'what', 'which', 'when', 'where', 'why', 'how', 'who', 'whom', 'into',
  'than', 'then', 'have', 'has', 'had', 'will', 'would', 'could', 'should',
  'may', 'might', 'must', 'can', 'not', 'but', 'all', 'any', 'each', 'both',
  'does', 'did', 'about', 'between', 'during', 'after', 'before', 'under',
  'over', 'within', 'without', 'using', 'patient', 'question', 'questions',
  'find', 'search', 'show', 'about', 'related',
]);

function stripBoundaryPunctuation(tok: string): string {
  let s = tok.replace(/^[.,/]+|[.,/]+$/g, '');
  if (s.startsWith('(') && s.endsWith(')')) {
    s = s.slice(1, -1);
  } else if (s.startsWith('(') && !s.includes(')')) {
    s = s.slice(1);
  } else if (s.endsWith(')') && !s.includes('(')) {
    s = s.slice(0, -1);
  }
  return s;
}

export function extractClinicalQueryTokens(query: string): string[] {
  const lower = query.toLowerCase().trim();
  if (!lower) return [];
  const rawTokens = lower.match(/[a-z0-9][a-z0-9\-()./]{1,}/g) ?? [];
  const seen = new Set<string>();
  const tokens: string[] = [];

  for (const tok of rawTokens) {
    const trimmed = stripBoundaryPunctuation(tok);
    if (trimmed.length < 2 || QUERY_STOPWORDS.has(trimmed)) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      tokens.push(trimmed);
    }
    // Also add alphanumeric split parts for hyphenated/parenthesized clinical terms
    if (/[-()/]/.test(trimmed)) {
      for (const sub of trimmed.split(/[-()/]+/)) {
        if (sub.length >= 2 && !QUERY_STOPWORDS.has(sub) && !seen.has(sub)) {
          seen.add(sub);
          tokens.push(sub);
        }
      }
    }
  }
  return tokens;
}

export function scoreInt8MultiShard(
  queryVec: Float32Array,
  loadedShards: LoadedVectorShard[],
  topK = 200,
): DenseShardHit[] {
  if (loadedShards.length === 0 || topK <= 0) return [];
  const inv127 = 1.0 / 127.0;
  const heapDots = new Float64Array(topK);
  const heapShardIdx = new Int32Array(topK);
  const heapRowIdx = new Int32Array(topK);
  let heapSize = 0;

  const siftUp = (idx: number) => {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapDots[parent] <= heapDots[i]) break;
      const tmpDot = heapDots[parent];
      heapDots[parent] = heapDots[i];
      heapDots[i] = tmpDot;
      const tmpShard = heapShardIdx[parent];
      heapShardIdx[parent] = heapShardIdx[i];
      heapShardIdx[i] = tmpShard;
      const tmpRow = heapRowIdx[parent];
      heapRowIdx[parent] = heapRowIdx[i];
      heapRowIdx[i] = tmpRow;
      i = parent;
    }
  };

  const siftDown = (idx: number, size: number) => {
    let i = idx;
    while (true) {
      const left = (i << 1) + 1;
      if (left >= size) break;
      const right = left + 1;
      const smallest = right < size && heapDots[right] < heapDots[left] ? right : left;
      if (heapDots[i] <= heapDots[smallest]) break;
      const tmpDot = heapDots[i];
      heapDots[i] = heapDots[smallest];
      heapDots[smallest] = tmpDot;
      const tmpShard = heapShardIdx[i];
      heapShardIdx[i] = heapShardIdx[smallest];
      heapShardIdx[smallest] = tmpShard;
      const tmpRow = heapRowIdx[i];
      heapRowIdx[i] = heapRowIdx[smallest];
      heapRowIdx[smallest] = tmpRow;
      i = smallest;
    }
  };

  for (let sIdx = 0; sIdx < loadedShards.length; sIdx += 1) {
    const { ids, vectors, dim } = loadedShards[sIdx];
    const count = ids.length;
    const limit8 = dim - 7;
    for (let i = 0; i < count; i += 1) {
      const base = i * dim;
      let dot = 0;
      let d = 0;
      for (; d < limit8; d += 8) {
        dot +=
          queryVec[d] * vectors[base + d] +
          queryVec[d + 1] * vectors[base + d + 1] +
          queryVec[d + 2] * vectors[base + d + 2] +
          queryVec[d + 3] * vectors[base + d + 3] +
          queryVec[d + 4] * vectors[base + d + 4] +
          queryVec[d + 5] * vectors[base + d + 5] +
          queryVec[d + 6] * vectors[base + d + 6] +
          queryVec[d + 7] * vectors[base + d + 7];
      }
      for (; d < dim; d += 1) {
        dot += queryVec[d] * vectors[base + d];
      }

      if (heapSize < topK) {
        heapDots[heapSize] = dot;
        heapShardIdx[heapSize] = sIdx;
        heapRowIdx[heapSize] = i;
        siftUp(heapSize);
        heapSize += 1;
      } else if (dot > heapDots[0]) {
        heapDots[0] = dot;
        heapShardIdx[0] = sIdx;
        heapRowIdx[0] = i;
        siftDown(0, heapSize);
      }
    }
  }

  const hits: DenseShardHit[] = Array.from({ length: heapSize });
  for (let i = 0; i < heapSize; i += 1) {
    const shard = loadedShards[heapShardIdx[i]];
    hits[i] = {
      id: shard.ids[heapRowIdx[i]],
      shardId: shard.shardId,
      cosine: heapDots[i] * inv127,
    };
  }
  hits.sort((a, b) => b.cosine - a.cosine);
  return hits;
}

interface PreparedShardMeta {
  shard: ShardManifest;
  topicCodeLower: string;
  disciplineCodeLower: string;
  topicText: string;
  keywords: string[];
  hierarchyBlob: string;
}

const preparedShardMetaCache = new WeakMap<ManifestData, PreparedShardMeta[]>();

function getPreparedShardMeta(manifest: ManifestData): PreparedShardMeta[] {
  const cached = preparedShardMetaCache.get(manifest);
  if (cached) return cached;
  const prepared: PreparedShardMeta[] = manifest.shards.map((shard) => {
    const discTree = manifest.disciplines[shard.disciplineCode]?.level2Topics ?? {};
    const matchedKeys = getMatchingLevel2Keys(manifest, shard);
    const hierarchyBlob = matchedKeys
      .flatMap((key) =>
        Object.entries(discTree[key] ?? {}).flatMap(([sub, leaves]) => [key, sub, ...leaves]),
      )
      .join(' ')
      .toLowerCase();
    return {
      shard,
      topicCodeLower: shard.topicCode.toLowerCase(),
      disciplineCodeLower: shard.disciplineCode.toLowerCase(),
      topicText: `${shard.topicCode} ${shard.topicName} ${shard.disciplineCode} ${shard.disciplineName}`.toLowerCase(),
      keywords: shard.topKeywords.map((k) => k.toLowerCase()),
      hierarchyBlob,
    };
  });
  preparedShardMetaCache.set(manifest, prepared);
  return prepared;
}

export function recommendShardsByKeywords(
  manifest: ManifestData,
  prompt: string,
  limit = 4,
): ShardKeywordRecommendation[] {
  const tokens = extractClinicalQueryTokens(prompt);
  if (tokens.length === 0) return [];

  const recommendations: ShardKeywordRecommendation[] = [];
  const preparedShards = getPreparedShardMeta(manifest);

  for (const meta of preparedShards) {
    let score = 0;
    const matchedTerms: string[] = [];
    const { shard, topicCodeLower, disciplineCodeLower, topicText, keywords, hierarchyBlob } = meta;

    for (const tok of tokens) {
      let matched = false;
      if (topicCodeLower === tok || disciplineCodeLower === tok) {
        score += 5;
        matched = true;
      }
      if (topicText.includes(tok)) {
        score += 3.5;
        matched = true;
      }
      if (keywords.includes(tok)) {
        score += 3.0;
        matched = true;
      } else if (keywords.some((k) => k.includes(tok) || (tok.length >= 4 && tok.includes(k)))) {
        score += 1.5;
        matched = true;
      }
      if (hierarchyBlob.includes(tok)) {
        score += 2.0;
        matched = true;
      }
      if (matched) {
        matchedTerms.push(tok);
      }
    }

    if (score > 0) {
      recommendations.push({ shard, score, matchedTerms });
    }
  }

  recommendations.sort((a, b) => b.score - a.score || a.shard.shardId.localeCompare(b.shard.shardId));
  return recommendations.slice(0, limit);
}

export function recommendShardsByCentroids(
  queryVec: Float32Array,
  centroids: Float32Array,
  shardOrder: string[],
  dim: number,
  activeShardIds: Set<string>,
  minCosine = 0.40,
  limit = 3,
): CentroidSuggestion[] {
  const suggestions: CentroidSuggestion[] = [];
  for (let i = 0; i < shardOrder.length; i++) {
    const shardId = shardOrder[i];
    if (activeShardIds.has(shardId)) continue;
    const base = i * dim;
    if (base + dim > centroids.length) break;

    let dot = 0;
    for (let d = 0; d < dim; d++) {
      dot += queryVec[d] * centroids[base + d];
    }
    if (dot >= minCosine) {
      suggestions.push({ shardId, cosine: dot });
    }
  }

  suggestions.sort((a, b) => b.cosine - a.cosine);
  return suggestions.slice(0, limit);
}

function tokenizeDocument(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9][a-z0-9\-()./]{1,}/g) ?? [];
}

export function computeHybridRrfRanking(
  candidates: QuestionRecord[],
  query: string,
  denseHits: Array<{ id: string; cosine: number }>,
  rrfK = 60,
): HybridRankedItem[] {
  if (candidates.length === 0) return [];

  const denseRankMap = new Map<string, { rank: number; cosine: number }>();
  denseHits.forEach((hit, idx) => {
    if (!denseRankMap.has(hit.id)) {
      denseRankMap.set(hit.id, { rank: idx + 1, cosine: hit.cosine });
    }
  });

  const queryTokens = extractClinicalQueryTokens(query);
  const rawLower = query.trim().toLowerCase();

  // Build Okapi BM25 scores over candidate documents
  const docs = candidates.map((q) => {
    const stemAndTopicText = [q.questionText, q.leafTopic, q.ascpPath].join(' ').toLowerCase();
    const objectiveText = q.objective.toLowerCase();
    const fullText = [
      q.questionText,
      q.objective,
      q.ascpPath,
      q.leafTopic,
      q.options.map((o) => o.text).join(' '),
    ]
      .join(' ')
      .toLowerCase();
    const tokens = tokenizeDocument(fullText);
    const tf = new Map<string, number>();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }
    return { q, fullText, stemAndTopicText, objectiveText, len: tokens.length, tf };
  });

  const avgDocLen =
    docs.reduce((sum, d) => sum + d.len, 0) / Math.max(1, docs.length);
  const nDocs = docs.length;

  const dfMap = new Map<string, number>();
  for (const tok of queryTokens) {
    let df = 0;
    for (const d of docs) {
      if ((d.tf.get(tok) ?? 0) > 0 || d.fullText.includes(tok)) {
        df += 1;
      }
    }
    dfMap.set(tok, df);
  }

  const k1 = 1.5;
  const b = 0.75;

  const bm25Scores = docs.map((doc) => {
    let score = 0;
    let matchedCount = 0;
    for (const tok of queryTokens) {
      const freq = doc.tf.get(tok) ?? (doc.fullText.includes(tok) ? 1 : 0);
      if (freq > 0) matchedCount += 1;
      if (freq === 0) continue;
      const df = dfMap.get(tok) ?? 0;
      const idf = Math.log((nDocs - df + 0.5) / (df + 0.5) + 1.0);
      const tfNorm = (freq * (k1 + 1)) / (freq + k1 * (1 - b + (b * doc.len) / Math.max(1, avgDocLen)));
      score += idf * tfNorm;
      if (doc.stemAndTopicText.includes(tok)) {
        score += 1.5;
      }
      if (doc.objectiveText.includes(tok)) {
        score += 1.0;
      }
    }
    const exactPhraseHit =
      rawLower.length >= 3 && queryTokens.length > 0 && doc.fullText.includes(rawLower);
    if (exactPhraseHit) {
      score += 2.0;
    }
    const keywordMatched =
      queryTokens.length > 0 &&
      (matchedCount === queryTokens.length || exactPhraseHit);
    return { id: doc.q.id, bm25Score: score, keywordMatched };
  });

  const bm25Sorted = [...bm25Scores]
    .filter((item) => item.bm25Score > 0)
    .sort((a, b) => b.bm25Score - a.bm25Score);
  const bm25RankMap = new Map<string, number>();
  bm25Sorted.forEach((item, idx) => bm25RankMap.set(item.id, idx + 1));

  const bm25MetaMap = new Map(bm25Scores.map((item) => [item.id, item]));

  const ranked: HybridRankedItem[] = candidates.map((question) => {
    const dense = denseRankMap.get(question.id);
    const bm25Rank = bm25RankMap.get(question.id);
    const bm25Meta = bm25MetaMap.get(question.id)!;

    const denseRrf = dense ? 1.0 / (rrfK + dense.rank) : 0;
    const bm25Rrf = bm25Rank ? 0.85 / (rrfK + bm25Rank) : 0;
    const exactBonus = bm25Meta.keywordMatched ? 0.004 : 0;

    return {
      question,
      rrfScore: denseRrf + bm25Rrf + exactBonus,
      semanticScore: dense ? dense.cosine : null,
      bm25Score: bm25Meta.bm25Score,
      keywordMatched: bm25Meta.keywordMatched,
    };
  });

  ranked.sort((a, b) => b.rrfScore - a.rrfScore);
  return ranked;
}

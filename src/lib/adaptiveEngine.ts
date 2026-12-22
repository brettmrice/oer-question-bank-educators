import type {
  AdaptiveDisciplineWeight,
  AdaptiveSnapshotProfile,
  PassFailBand,
} from '@/types/question';

export interface AdaptivePoolItem {
  id: string;
  disciplineCode: string;
  topicCode: string;
  ascpSubtopic: string;
  bloomLevel: string;
  difficulty: number;
  similarIds: string[];
}

const BLOOM_OFFSET: Record<string, number> = {
  RE: -0.12,
  UN: -0.04,
  AP: 0.04,
  AN: 0.12,
};

const EAP_NODE_COUNT = 121;
const EAP_MIN_THETA = -4.0;
const EAP_MAX_THETA = 4.0;
const EAP_PRIOR_SD = 1.25;

const EAP_NODES: number[] = Array.from({ length: EAP_NODE_COUNT }, (_, i) => {
  const frac = i / (EAP_NODE_COUNT - 1);
  return EAP_MIN_THETA + frac * (EAP_MAX_THETA - EAP_MIN_THETA);
});

const EAP_LOG_PRIOR: number[] = EAP_NODES.map(
  (t) => -0.5 * (t / EAP_PRIOR_SD) * (t / EAP_PRIOR_SD),
);

/** Map 1-8 bank difficulty and Bloom level onto the Rasch logit scale. */
export function calibrateItemDifficulty(
  difficulty: number,
  bloomLevel: string,
  cutDifficulty = 3.5,
): number {
  const safeDiff = Number.isFinite(difficulty) ? difficulty : cutDifficulty;
  const bloomAdj = BLOOM_OFFSET[bloomLevel.trim().toUpperCase()] ?? 0;
  return (safeDiff - cutDifficulty) * 0.7 + bloomAdj;
}

/** 1PL Rasch probability of a correct response at ability theta and difficulty b. */
export function raschProbability(theta: number, b: number): number {
  const diff = theta - b;
  if (diff >= 0) {
    const e = Math.exp(-diff);
    return 1 / (1 + e);
  }
  const e = Math.exp(diff);
  return e / (1 + e);
}

/** Fisher information I(theta) = P(theta) * (1 - P(theta)) for 1PL Rasch. */
export function fisherInformation(theta: number, b: number): number {
  const p = raschProbability(theta, b);
  return p * (1 - p);
}

/**
 * Bayesian Expected A Posteriori (EAP) ability estimate and posterior SD.
 * Uses log-sum-exp normalization across 121 quadrature nodes to avoid underflow.
 */
export function estimateAbilityEAP(
  responses: ReadonlyArray<{ b: number; correct: boolean }>,
): { theta: number; se: number } {
  if (responses.length === 0) {
    return { theta: 0, se: EAP_PRIOR_SD };
  }

  const logPosterior = new Float64Array(EAP_NODE_COUNT);
  let maxLogP = Number.NEGATIVE_INFINITY;

  for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
    const theta = EAP_NODES[q];
    let logP = EAP_LOG_PRIOR[q];
    for (let j = 0; j < responses.length; j += 1) {
      const { b, correct } = responses[j];
      const diff = theta - b;
      if (correct) {
        logP += diff >= 0 ? -Math.log1p(Math.exp(-diff)) : diff - Math.log1p(Math.exp(diff));
      } else {
        logP += diff >= 0 ? -diff - Math.log1p(Math.exp(-diff)) : -Math.log1p(Math.exp(diff));
      }
    }
    logPosterior[q] = logP;
    if (logP > maxLogP) maxLogP = logP;
  }

  let weightSum = 0;
  const weights = new Float64Array(EAP_NODE_COUNT);
  for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
    const w = Math.exp(logPosterior[q] - maxLogP);
    weights[q] = w;
    weightSum += w;
  }

  let thetaMean = 0;
  for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
    const normW = weights[q] / weightSum;
    weights[q] = normW;
    thetaMean += normW * EAP_NODES[q];
  }

  let variance = 0;
  for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
    const d = EAP_NODES[q] - thetaMean;
    variance += weights[q] * d * d;
  }

  return {
    theta: thetaMean,
    se: Math.sqrt(Math.max(1e-6, variance)),
  };
}

/**
 * Incremental Bayesian Expected A Posteriori (EAP) ability trajectory across answered items.
 * Updates the 121-node log-posterior in O(121 * M) instead of O(121 * M^2 / 2).
 */
export function estimateAbilityTrajectoryEAP(
  responses: ReadonlyArray<{ b: number; correct: boolean }>,
): Array<{ theta: number; se: number }> {
  if (responses.length === 0) {
    return [];
  }

  const logPosterior = Float64Array.from(EAP_LOG_PRIOR);
  const weights = new Float64Array(EAP_NODE_COUNT);
  const trajectory: Array<{ theta: number; se: number }> = Array.from({ length: responses.length });

  for (let j = 0; j < responses.length; j += 1) {
    const { b, correct } = responses[j];
    let maxLogP = Number.NEGATIVE_INFINITY;

    for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
      const diff = EAP_NODES[q] - b;
      let logLik: number;
      if (correct) {
        logLik = diff >= 0 ? -Math.log1p(Math.exp(-diff)) : diff - Math.log1p(Math.exp(diff));
      } else {
        logLik = diff >= 0 ? -diff - Math.log1p(Math.exp(-diff)) : -Math.log1p(Math.exp(diff));
      }
      const nextLogP = logPosterior[q] + logLik;
      logPosterior[q] = nextLogP;
      if (nextLogP > maxLogP) maxLogP = nextLogP;
    }

    let weightSum = 0;
    for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
      const w = Math.exp(logPosterior[q] - maxLogP);
      weights[q] = w;
      weightSum += w;
    }

    let thetaMean = 0;
    for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
      const normW = weights[q] / weightSum;
      weights[q] = normW;
      thetaMean += normW * EAP_NODES[q];
    }

    let variance = 0;
    for (let q = 0; q < EAP_NODE_COUNT; q += 1) {
      const d = EAP_NODES[q] - thetaMean;
      variance += weights[q] * d * d;
    }

    trajectory[j] = {
      theta: thetaMean,
      se: Math.sqrt(Math.max(1e-6, variance)),
    };
  }

  return trajectory;
}

/** Convert Rasch theta and SE into a 0-999 scaled score, 95% CI, and pass/fail band. */
export function thetaToScaledScore(
  theta: number,
  se: number,
  slope = 100,
  passingScore = 400,
): { score: number; ciLow: number; ciHigh: number; band: PassFailBand } {
  const scale = (t: number) => Math.max(0, Math.min(999, Math.round(passingScore + slope * t)));
  const score = scale(theta);
  const ciLow = scale(theta - 1.96 * se);
  const ciHigh = scale(theta + 1.96 * se);

  let band: PassFailBand;
  if (ciLow >= passingScore) {
    band = 'clear_pass';
  } else if (score >= passingScore) {
    band = 'borderline_pass';
  } else if (ciHigh >= passingScore) {
    band = 'borderline_fail';
  } else {
    band = 'clear_fail';
  }

  return { score, ciLow, ciHigh, band };
}

/** Convert a logit theta back into the bank's 1-8 difficulty-equivalent scale. */
export function thetaToDifficultyEquivalent(theta: number, cutDifficulty = 3.5): number {
  return cutDifficulty + theta / 0.7;
}

/**
 * Allocate integer item quotas per discipline via Hamilton largest-remainder method.
 * Normalizes weights across availableDisciplines so quotas always sum to totalQuestions.
 */
export function allocateDisciplineQuotas(
  totalQuestions: number,
  weights: ReadonlyArray<AdaptiveDisciplineWeight>,
  availableDisciplines: Set<string>,
  rng: () => number = Math.random,
): Record<string, number> {
  const active = weights.filter((w) => availableDisciplines.has(w.disciplineCode) && w.targetPct > 0);
  if (active.length === 0 || totalQuestions <= 0) {
    return {};
  }

  const pctSum = active.reduce((sum, w) => sum + w.targetPct, 0);
  const exactShares = active.map((w) => {
    const exact = (w.targetPct / pctSum) * totalQuestions;
    const floor = Math.floor(exact);
    return {
      code: w.disciplineCode,
      floor,
      remainder: exact - floor,
      tieBreaker: rng(),
    };
  });

  const quotas: Record<string, number> = {};
  let assigned = 0;
  for (const item of exactShares) {
    quotas[item.code] = item.floor;
    assigned += item.floor;
  }

  const remaining = totalQuestions - assigned;
  if (remaining > 0) {
    const sorted = [...exactShares].sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-9) {
        return b.remainder - a.remainder;
      }
      return b.tieBreaker - a.tieBreaker;
    });
    for (let i = 0; i < remaining; i += 1) {
      const target = sorted[i % sorted.length];
      quotas[target.code] += 1;
    }
  }

  return quotas;
}

export interface InterleavedScheduleOptions {
  firstHalfDisciplines?: ReadonlyArray<string>;
  firstHalfRatio?: number;
}

function interleaveFromQuotas(
  quotas: Record<string, number>,
  rng: () => number,
  initialLast1?: string,
  initialLast2?: string,
): string[] {
  const remaining: Record<string, number> = {};
  let total = 0;
  for (const [code, count] of Object.entries(quotas)) {
    if (count > 0) {
      remaining[code] = count;
      total += count;
    }
  }

  const schedule: string[] = [];
  for (let i = 0; i < total; i += 1) {
    const last1 = i === 0 ? initialLast1 : schedule[i - 1];
    const last2 = i === 0 ? initialLast2 : i === 1 ? initialLast1 : schedule[i - 2];
    const blockedCode = last1 && last1 === last2 ? last1 : null;

    let candidates = Object.entries(remaining).filter(
      ([code, count]) => count > 0 && code !== blockedCode,
    );
    if (candidates.length === 0) {
      candidates = Object.entries(remaining).filter(([, count]) => count > 0);
    }

    const totalWeight = candidates.reduce((sum, [, count]) => sum + count, 0);
    let r = rng() * totalWeight;
    let chosen = candidates[0][0];
    for (const [code, count] of candidates) {
      r -= count;
      if (r <= 0) {
        chosen = code;
        break;
      }
    }

    schedule.push(chosen);
    remaining[chosen] -= 1;
  }

  return schedule;
}

/**
 * Build an interleaved discipline order of length sum(quotas),
 * avoiding >2 consecutive items from the same discipline whenever alternatives exist.
 * When `options.firstHalfDisciplines` is provided, the first `floor(total * firstHalfRatio)`
 * items are drawn exclusively from those disciplines, and the remainder of all quotas
 * is interleaved in the second half.
 */
export function buildInterleavedDisciplineSchedule(
  quotas: Record<string, number>,
  rng: () => number = Math.random,
  options?: InterleavedScheduleOptions,
): string[] {
  const firstHalfList = options?.firstHalfDisciplines;
  if (!firstHalfList || firstHalfList.length === 0) {
    return interleaveFromQuotas(quotas, rng);
  }

  const firstHalfSet = new Set(firstHalfList);
  let total = 0;
  let eligibleTotal = 0;
  for (const [code, count] of Object.entries(quotas)) {
    if (count > 0) {
      total += count;
      if (firstHalfSet.has(code)) {
        eligibleTotal += count;
      }
    }
  }

  const ratio = options?.firstHalfRatio ?? 0.5;
  const firstHalfTarget = Math.floor(total * ratio);
  const firstHalfCount = Math.min(firstHalfTarget, eligibleTotal);
  if (firstHalfCount <= 0) {
    return interleaveFromQuotas(quotas, rng);
  }

  // Allocate firstHalfCount proportionally across eligible first-half disciplines via Hamilton largest-remainder
  const eligibleEntries = Object.entries(quotas).filter(
    ([code, count]) => count > 0 && firstHalfSet.has(code),
  );
  const exactShares = eligibleEntries.map(([code, maxCount]) => {
    const exact = (maxCount / eligibleTotal) * firstHalfCount;
    const floor = Math.min(maxCount, Math.floor(exact));
    return {
      code,
      maxCount,
      floor,
      remainder: exact - floor,
      tieBreaker: rng(),
    };
  });

  const firstHalfQuotas: Record<string, number> = {};
  let assigned = 0;
  for (const item of exactShares) {
    firstHalfQuotas[item.code] = item.floor;
    assigned += item.floor;
  }

  let remaining = firstHalfCount - assigned;
  if (remaining > 0) {
    const sorted = [...exactShares].sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-9) {
        return b.remainder - a.remainder;
      }
      return b.tieBreaker - a.tieBreaker;
    });
    for (const target of sorted) {
      if (remaining <= 0) break;
      if (firstHalfQuotas[target.code] < target.maxCount) {
        firstHalfQuotas[target.code] += 1;
        remaining -= 1;
      }
    }
  }

  const secondHalfQuotas: Record<string, number> = {};
  for (const [code, count] of Object.entries(quotas)) {
    if (count > 0) {
      const rem = count - (firstHalfQuotas[code] ?? 0);
      if (rem > 0) {
        secondHalfQuotas[code] = rem;
      }
    }
  }

  const firstHalf = interleaveFromQuotas(firstHalfQuotas, rng);
  const last1 = firstHalf[firstHalf.length - 1];
  const last2 = firstHalf[firstHalf.length - 2];
  const secondHalf = interleaveFromQuotas(secondHalfQuotas, rng, last1, last2);
  return [...firstHalf, ...secondHalf];
}

export interface DifficultyPreference {
  currentDifficulty: number;
  mode: 'easier_first' | 'same_then_easier';
}

export interface SelectAdaptiveItemParams {
  pool: ReadonlyArray<AdaptivePoolItem>;
  targetDiscipline: string;
  theta: number;
  usedIds: Set<string>;
  blockedEnemyIds: Set<string>;
  topicCounts: Map<string, number>;
  subtopicCounts: Map<string, number>;
  topK?: number;
  cutDifficulty?: number;
  rng?: () => number;
  difficultyPreference?: DifficultyPreference;
}

interface PreparedPoolItem {
  item: AdaptivePoolItem;
  normBloom: string;
  bloomAdjust: number;
  safeDiff: number;
  normDiff: number;
  subtopicKey: string;
}

interface PreparedAdaptivePool {
  all: PreparedPoolItem[];
  byDiscipline: Map<string, PreparedPoolItem[]>;
  presentBlooms: string[];
  presentDiffs: number[];
  maxBucketLength: number;
}

const preparedPoolCache = new WeakMap<ReadonlyArray<AdaptivePoolItem>, PreparedAdaptivePool>();

function getPreparedPool(pool: ReadonlyArray<AdaptivePoolItem>): PreparedAdaptivePool {
  const cached = preparedPoolCache.get(pool);
  if (cached) return cached;

  const all: PreparedPoolItem[] = Array.from({ length: pool.length });
  const byDiscipline = new Map<string, PreparedPoolItem[]>();
  const bloomSet = new Set<string>();
  const diffSet = new Set<number>();

  for (let i = 0; i < pool.length; i += 1) {
    const item = pool[i];
    const normBloom = normalizePoolBloom(item.bloomLevel);
    const bloomAdjust = BLOOM_OFFSET[normBloom] ?? 0;
    const safeDiff = Number.isFinite(item.difficulty) ? item.difficulty : Number.NaN;
    const normDiff = normalizePoolDifficulty(item.difficulty, SNAPSHOT_DIFF_MU);
    const subtopicKey = `${item.topicCode}::${item.ascpSubtopic}`;

    const entry: PreparedPoolItem = {
      item,
      normBloom,
      bloomAdjust,
      safeDiff,
      normDiff,
      subtopicKey,
    };
    all[i] = entry;

    if (normBloom) bloomSet.add(normBloom);
    diffSet.add(normDiff);

    let bucket = byDiscipline.get(item.disciplineCode);
    if (!bucket) {
      bucket = [];
      byDiscipline.set(item.disciplineCode, bucket);
    }
    bucket.push(entry);
  }

  let maxBucketLength = 0;
  for (const bucket of byDiscipline.values()) {
    if (bucket.length > maxBucketLength) maxBucketLength = bucket.length;
  }

  const prepared: PreparedAdaptivePool = {
    all,
    byDiscipline,
    presentBlooms: Array.from(bloomSet),
    presentDiffs: Array.from(diffSet).sort((a, b) => a - b),
    maxBucketLength,
  };
  preparedPoolCache.set(pool, prepared);
  return prepared;
}

function insertTopKDescending(
  topItems: AdaptivePoolItem[],
  topScores: Float64Array,
  filled: number,
  maxK: number,
  item: AdaptivePoolItem,
  score: number,
): number {
  if (filled === maxK && score <= topScores[filled - 1]) {
    return filled;
  }

  const limit = filled < maxK ? filled : maxK - 1;
  let pos = limit;
  while (pos > 0 && score > topScores[pos - 1]) {
    topScores[pos] = topScores[pos - 1];
    topItems[pos] = topItems[pos - 1];
    pos -= 1;
  }
  topScores[pos] = score;
  topItems[pos] = item;
  return filled < maxK ? filled + 1 : maxK;
}

/**
 * Select the next adaptive item using Maximum Fisher Information, topic/subtopic
 * diversity damping, enemy-item (similarIds) exclusion, and top-K randomization.
 * Optionally filters candidates by `difficultyPreference` when skipping an unanswered item.
 */
export function selectNextAdaptiveItem({
  pool,
  targetDiscipline,
  theta,
  usedIds,
  blockedEnemyIds,
  topicCounts,
  subtopicCounts,
  topK = 8,
  cutDifficulty = 3.5,
  rng = Math.random,
  difficultyPreference,
}: SelectAdaptiveItemParams): AdaptivePoolItem | null {
  const prepared = getPreparedPool(pool);
  const discBucket = prepared.byDiscipline.get(targetDiscipline) ?? [];

  const selectFromBucket = (bucket: ReadonlyArray<PreparedPoolItem>): AdaptivePoolItem | null => {
    const kLimit = Math.max(1, topK);
    const topScoresNonEnemy = new Float64Array(kLimit);
    const topItemsNonEnemy: AdaptivePoolItem[] = Array.from({ length: kLimit });
    let countNonEnemy = 0;

    const topScoresAny = new Float64Array(kLimit);
    const topItemsAny: AdaptivePoolItem[] = Array.from({ length: kLimit });
    let countAny = 0;

    for (let i = 0; i < bucket.length; i += 1) {
      const p = bucket[i];
      const item = p.item;
      if (usedIds.has(item.id)) continue;

      const safeDiff = Number.isFinite(p.safeDiff) ? p.safeDiff : cutDifficulty;
      const b = (safeDiff - cutDifficulty) * 0.7 + p.bloomAdjust;
      const info = fisherInformation(theta, b);
      const topicSeen = topicCounts.get(item.topicCode) ?? 0;
      const subtopicSeen = subtopicCounts.get(p.subtopicKey) ?? 0;
      const diversityFactor = 1 / (1 + 0.15 * topicSeen + 0.25 * subtopicSeen);
      const score = info * diversityFactor;

      if (!blockedEnemyIds.has(item.id)) {
        countNonEnemy = insertTopKDescending(
          topItemsNonEnemy,
          topScoresNonEnemy,
          countNonEnemy,
          kLimit,
          item,
          score,
        );
      } else if (countNonEnemy === 0) {
        countAny = insertTopKDescending(
          topItemsAny,
          topScoresAny,
          countAny,
          kLimit,
          item,
          score,
        );
      }
    }

    if (countNonEnemy > 0) {
      const pickIdx = Math.min(countNonEnemy - 1, Math.floor(rng() * countNonEnemy));
      return topItemsNonEnemy[pickIdx];
    }
    if (countAny > 0) {
      const pickIdx = Math.min(countAny - 1, Math.floor(rng() * countAny));
      return topItemsAny[pickIdx];
    }
    return null;
  };

  if (difficultyPreference) {
    const currentDiff = difficultyPreference.currentDifficulty;
    const itemDiff = (p: PreparedPoolItem) =>
      Number.isFinite(p.safeDiff) ? p.safeDiff : cutDifficulty;

    if (difficultyPreference.mode === 'easier_first') {
      const strictlyEasierDisc = discBucket.filter((p) => itemDiff(p) < currentDiff);
      const strictlyEasierAll = prepared.all.filter((p) => itemDiff(p) < currentDiff);
      const easierOrSameDisc = discBucket.filter((p) => itemDiff(p) <= currentDiff);
      const easierOrSameAll = prepared.all.filter((p) => itemDiff(p) <= currentDiff);
      const picked =
        selectFromBucket(strictlyEasierDisc) ??
        selectFromBucket(strictlyEasierAll) ??
        selectFromBucket(easierOrSameDisc) ??
        selectFromBucket(easierOrSameAll);
      if (picked) return picked;
    } else if (difficultyPreference.mode === 'same_then_easier') {
      const sameDisc = discBucket.filter((p) => itemDiff(p) === currentDiff);
      const sameAll = prepared.all.filter((p) => itemDiff(p) === currentDiff);
      const pickedSame = selectFromBucket(sameDisc) ?? selectFromBucket(sameAll);
      if (pickedSame) return pickedSame;

      const pickClosestEasier = (
        bucket: ReadonlyArray<PreparedPoolItem>,
      ): AdaptivePoolItem | null => {
        let maxEasier = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < bucket.length; i += 1) {
          const p = bucket[i];
          if (usedIds.has(p.item.id)) continue;
          const d = itemDiff(p);
          if (d < currentDiff && d > maxEasier) maxEasier = d;
        }
        if (!Number.isFinite(maxEasier)) return null;
        return selectFromBucket(bucket.filter((p) => itemDiff(p) === maxEasier));
      };

      const pickedEasier =
        pickClosestEasier(discBucket) ?? pickClosestEasier(prepared.all);
      if (pickedEasier) return pickedEasier;
    }
  }

  return selectFromBucket(discBucket) ?? selectFromBucket(prepared.all);
}

/**
 * Select the next question from a fixed endless pool when skipping an unanswered item.
 * Prefers the same difficulty, then the closest strictly easier difficulty, then any candidate.
 * Avoids repeating `lastDeliveredId` whenever more than one candidate exists.
 */
export function selectNextEndlessPoolQuestion<T extends { id: string; difficulty: number }>(
  candidates: ReadonlyArray<T>,
  currentDifficulty: number,
  lastDeliveredId?: string,
  rng: () => number = Math.random,
): T | null {
  if (candidates.length === 0) return null;
  const filtered =
    candidates.length > 1 && lastDeliveredId
      ? candidates.filter((q) => q.id !== lastDeliveredId)
      : candidates;
  const pool = filtered.length > 0 ? filtered : candidates;

  const sameDiff = pool.filter((q) => q.difficulty === currentDifficulty);
  if (sameDiff.length > 0) {
    return sameDiff[Math.min(sameDiff.length - 1, Math.floor(rng() * sameDiff.length))];
  }

  const easier = pool.filter((q) => q.difficulty < currentDifficulty);
  if (easier.length > 0) {
    let closestEasier = Number.NEGATIVE_INFINITY;
    for (const q of easier) {
      if (q.difficulty > closestEasier) closestEasier = q.difficulty;
    }
    const closestPool = easier.filter((q) => q.difficulty === closestEasier);
    return closestPool[Math.min(closestPool.length - 1, Math.floor(rng() * closestPool.length))];
  }

  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

const SNAPSHOT_BLOOM_WEIGHTS: Record<string, number> = {
  RE: 0.08,
  UN: 0.26,
  AP: 0.4,
  AN: 0.26,
};

const SNAPSHOT_BLOOM_INDEX: Record<string, number> = {
  RE: 0,
  UN: 1,
  AP: 2,
  AN: 3,
};

const SNAPSHOT_DIFF_MU = 4.0;
const SNAPSHOT_DIFF_SIGMA = 1.25;

function allocateWeightedQuotas<K extends string | number>(
  total: number,
  entries: ReadonlyArray<{ key: K; weight: number }>,
  rng: () => number,
): Map<K, number> {
  const quotas = new Map<K, number>();
  const active = entries.filter((e) => e.weight > 0);
  if (total <= 0 || active.length === 0) return quotas;

  const weightSum = active.reduce((sum, e) => sum + e.weight, 0);
  const shares = active.map((e) => {
    const exact = (e.weight / weightSum) * total;
    const floor = Math.floor(exact);
    return {
      key: e.key,
      floor,
      remainder: exact - floor,
      tieBreaker: rng(),
    };
  });

  let assigned = 0;
  for (const s of shares) {
    quotas.set(s.key, s.floor);
    assigned += s.floor;
  }

  const remaining = total - assigned;
  if (remaining > 0) {
    shares.sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-9) {
        return b.remainder - a.remainder;
      }
      return b.tieBreaker - a.tieBreaker;
    });
    for (let i = 0; i < remaining; i += 1) {
      const target = shares[i % shares.length];
      quotas.set(target.key, (quotas.get(target.key) ?? 0) + 1);
    }
  }

  return quotas;
}

function normalizePoolBloom(bloomLevel: string): string {
  return bloomLevel.trim().toUpperCase();
}

function normalizePoolDifficulty(difficulty: number, fallbackMu = SNAPSHOT_DIFF_MU): number {
  return Math.min(10, Math.max(1, Math.round(Number(difficulty) || fallbackMu)));
}

function getDefaultBloomIndex(bloomWeights: Record<string, number>): number {
  let weightSum = 0;
  let weightedSum = 0;
  for (const [b, w] of Object.entries(bloomWeights)) {
    if (w > 0 && SNAPSHOT_BLOOM_INDEX[b] !== undefined) {
      weightSum += w;
      weightedSum += SNAPSHOT_BLOOM_INDEX[b] * w;
    }
  }
  return weightSum > 0 ? weightedSum / weightSum : 2;
}

/**
 * Sample a fixed blueprint-balanced, non-enemy static form from the pool
 * for educators who want to clone or export a snapshot to Word/LMS.
 * Defaults to a normal Bloom distribution centered on Apply (AP) and a normal
 * Difficulty distribution centered around 3-5 (mu=4.0, sigma=1.25), or uses
 * the provided `snapshotProfile`.
 */
export function sampleStaticSnapshotForm(
  pool: ReadonlyArray<AdaptivePoolItem>,
  totalQuestions: number,
  weights: ReadonlyArray<AdaptiveDisciplineWeight>,
  rng: () => number = Math.random,
  snapshotProfile?: AdaptiveSnapshotProfile,
): string[] {
  const bloomWeights = snapshotProfile?.bloomWeights ?? SNAPSHOT_BLOOM_WEIGHTS;
  const diffMu = snapshotProfile?.difficultyMu ?? SNAPSHOT_DIFF_MU;
  const diffSigma = snapshotProfile?.difficultySigma ?? SNAPSHOT_DIFF_SIGMA;
  const defaultBloomIdx = getDefaultBloomIndex(bloomWeights);

  const prepared = getPreparedPool(pool);
  const availableDisciplines = new Set(prepared.byDiscipline.keys());
  const quotas = allocateDisciplineQuotas(totalQuestions, weights, availableDisciplines, rng);
  const schedule = buildInterleavedDisciplineSchedule(quotas, rng);

  if (schedule.length === 0) {
    return [];
  }

  const bloomQuotas = allocateWeightedQuotas(
    schedule.length,
    prepared.presentBlooms.map((b) => ({
      key: b,
      weight: bloomWeights[b] ?? 0.05,
    })),
    rng,
  );

  const presentDiffs =
    diffMu === SNAPSHOT_DIFF_MU
      ? prepared.presentDiffs
      : Array.from(
          new Set(prepared.all.map((p) => normalizePoolDifficulty(p.item.difficulty, diffMu))),
        ).sort((a, b) => a - b);
  const diffQuotas = allocateWeightedQuotas(
    schedule.length,
    presentDiffs.map((d) => ({
      key: d,
      weight: Math.exp(-0.5 * ((d - diffMu) / diffSigma) ** 2),
    })),
    rng,
  );

  const usedIds = new Set<string>();
  const blockedEnemyIds = new Set<string>();
  const topicCounts = new Map<string, number>();
  const subtopicCounts = new Map<string, number>();
  const selectedIds: string[] = [];

  const maxCandidates = Math.max(1, prepared.all.length);
  const candidatesBuf: AdaptivePoolItem[] = Array.from({ length: maxCandidates });
  const scoresBuf = new Float64Array(maxCandidates);
  const topScores = new Float64Array(8);
  const topItems: AdaptivePoolItem[] = Array.from({ length: 8 });

  const scoreBucket = (
    bucket: ReadonlyArray<PreparedPoolItem>,
    targetBloomIdx: number,
    targetDiff: number,
    useCustomDiffMu: boolean,
  ): AdaptivePoolItem | null => {
    let countNonEnemy = 0;
    let maxScoreNonEnemy = Number.NEGATIVE_INFINITY;

    // Pass 1: score non-enemy unused items; if none exist, fall back to enemy-allowed pass.
    for (let j = 0; j < bucket.length; j += 1) {
      const p = bucket[j];
      const item = p.item;
      if (usedIds.has(item.id) || blockedEnemyIds.has(item.id)) continue;

      const bloom = p.normBloom;
      const diff = useCustomDiffMu ? normalizePoolDifficulty(item.difficulty, diffMu) : p.normDiff;

      const bloomRem = bloomQuotas.get(bloom) ?? 0;
      const bloomIdx = SNAPSHOT_BLOOM_INDEX[bloom] ?? defaultBloomIdx;
      const bloomFit =
        bloomRem > 0 ? 1 : Math.exp(-0.5 * ((bloomIdx - targetBloomIdx) / 0.9) ** 2) * 0.45;

      const diffRem = diffQuotas.get(diff) ?? 0;
      const diffFit =
        diffRem > 0
          ? 1
          : Math.exp(-0.5 * ((diff - targetDiff) / diffSigma) ** 2) * 0.45;

      const topicSeen = topicCounts.get(item.topicCode) ?? 0;
      const subtopicSeen = subtopicCounts.get(p.subtopicKey) ?? 0;
      const diversityFactor = 1 / (1 + 0.15 * topicSeen + 0.25 * subtopicSeen);
      const score = (1 + 3 * bloomFit) * (1 + 3 * diffFit) * diversityFactor;

      candidatesBuf[countNonEnemy] = item;
      scoresBuf[countNonEnemy] = score;
      if (score > maxScoreNonEnemy) maxScoreNonEnemy = score;
      countNonEnemy += 1;
    }

    let count = countNonEnemy;
    let maxScore = maxScoreNonEnemy;

    if (count === 0) {
      for (let j = 0; j < bucket.length; j += 1) {
        const p = bucket[j];
        const item = p.item;
        if (usedIds.has(item.id)) continue;

        const bloom = p.normBloom;
        const diff = useCustomDiffMu ? normalizePoolDifficulty(item.difficulty, diffMu) : p.normDiff;

        const bloomRem = bloomQuotas.get(bloom) ?? 0;
        const bloomIdx = SNAPSHOT_BLOOM_INDEX[bloom] ?? defaultBloomIdx;
        const bloomFit =
          bloomRem > 0 ? 1 : Math.exp(-0.5 * ((bloomIdx - targetBloomIdx) / 0.9) ** 2) * 0.45;

        const diffRem = diffQuotas.get(diff) ?? 0;
        const diffFit =
          diffRem > 0
            ? 1
            : Math.exp(-0.5 * ((diff - targetDiff) / diffSigma) ** 2) * 0.45;

        const topicSeen = topicCounts.get(item.topicCode) ?? 0;
        const subtopicSeen = subtopicCounts.get(p.subtopicKey) ?? 0;
        const diversityFactor = 1 / (1 + 0.15 * topicSeen + 0.25 * subtopicSeen);
        const score = (1 + 3 * bloomFit) * (1 + 3 * diffFit) * diversityFactor;

        candidatesBuf[count] = item;
        scoresBuf[count] = score;
        if (score > maxScore) maxScore = score;
        count += 1;
      }
    }

    if (count === 0) return null;

    const threshold = maxScore * 0.85;
    let topCount = 0;
    for (let idx = 0; idx < count; idx += 1) {
      const s = scoresBuf[idx];
      if (s >= threshold) {
        topCount = insertTopKDescending(topItems, topScores, topCount, 8, candidatesBuf[idx], s);
      }
    }

    if (topCount <= 0) return null;
    const pickIdx = Math.min(topCount - 1, Math.floor(rng() * topCount));
    return topItems[pickIdx];
  };

  const useCustomDiffMu = diffMu !== SNAPSHOT_DIFF_MU;

  for (let i = 0; i < schedule.length; i += 1) {
    const targetDisc = schedule[i];
    const discBucket = prepared.byDiscipline.get(targetDisc) ?? [];

    let remBloomCount = 0;
    let remBloomWeightedIdx = 0;
    for (const [b, count] of bloomQuotas.entries()) {
      if (count > 0) {
        remBloomCount += count;
        remBloomWeightedIdx += (SNAPSHOT_BLOOM_INDEX[b] ?? defaultBloomIdx) * count;
      }
    }
    const targetBloomIdx = remBloomCount > 0 ? remBloomWeightedIdx / remBloomCount : defaultBloomIdx;

    let remDiffCount = 0;
    let remDiffWeightedSum = 0;
    for (const [d, count] of diffQuotas.entries()) {
      if (count > 0) {
        remDiffCount += count;
        remDiffWeightedSum += d * count;
      }
    }
    const targetDiff = remDiffCount > 0 ? remDiffWeightedSum / remDiffCount : diffMu;

    const picked =
      scoreBucket(discBucket, targetBloomIdx, targetDiff, useCustomDiffMu) ??
      scoreBucket(prepared.all, targetBloomIdx, targetDiff, useCustomDiffMu);
    if (!picked) break;

    selectedIds.push(picked.id);
    usedIds.add(picked.id);

    const pickedBloom = normalizePoolBloom(picked.bloomLevel);
    const curBloom = bloomQuotas.get(pickedBloom) ?? 0;
    if (curBloom > 0) bloomQuotas.set(pickedBloom, curBloom - 1);

    const pickedDiff = normalizePoolDifficulty(picked.difficulty, diffMu);
    const curDiff = diffQuotas.get(pickedDiff) ?? 0;
    if (curDiff > 0) diffQuotas.set(pickedDiff, curDiff - 1);

    for (const enemyId of picked.similarIds) {
      blockedEnemyIds.add(enemyId);
    }
    topicCounts.set(picked.topicCode, (topicCounts.get(picked.topicCode) ?? 0) + 1);
    const subKey = `${picked.topicCode}::${picked.ascpSubtopic}`;
    subtopicCounts.set(subKey, (subtopicCounts.get(subKey) ?? 0) + 1);
  }

  return selectedIds;
}

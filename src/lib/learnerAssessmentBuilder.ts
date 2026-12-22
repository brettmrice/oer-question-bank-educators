import type { QuestionMasteryRecord } from '@/lib/db';
import { shuffleItems } from '@/lib/learnerBuilderEngine';
import type { AdaptiveDisciplineWeight, PreBuiltQuizSummary } from '@/types/question';

export interface CustomBuildGroup {
  id: string;
  title: string;
  query: string;
  matchedIds: string[];
  deliveryMode: 'all' | 'count';
  pickCount: number;
  disciplineBreakdown: Array<{ code: string; count: number }>;
  topicBreakdown: Array<{ code: string; name: string; count: number }>;
  matchSource: 'semantic' | 'lexical';
  weightPct?: number;
}

export interface CustomBuildDeliverySummary {
  requestedTotal: number;
  uniquePoolTotal: number;
  overlapCount: number;
  estimatedDeliverable: number;
}

/**
 * Distributes an integer `total` across `rawWeights` using largest-remainder
 * rounding while guaranteeing every item receives at least `minEach` (when possible).
 */
function distributeIntegerProportionally(
  rawWeights: ReadonlyArray<number>,
  total: number,
  minEach = 1,
): number[] {
  const n = rawWeights.length;
  if (n === 0) return [];
  const safeTotal = Math.max(0, Math.round(total));
  if (n === 1) return [safeTotal];

  const effectiveMin = safeTotal >= n * minEach ? minEach : 0;
  const sanitized = rawWeights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const rawSum = sanitized.reduce((sum, w) => sum + w, 0);
  const effectiveWeights = rawSum > 0 ? sanitized : sanitized.map(() => 1);
  const effectiveSum = effectiveWeights.reduce((sum, w) => sum + w, 0);

  const exactShares = effectiveWeights.map((w) => (w / effectiveSum) * safeTotal);
  const floors = exactShares.map((s) => Math.max(effectiveMin, Math.floor(s)));
  let allocated = floors.reduce((sum, f) => sum + f, 0);

  while (allocated > safeTotal) {
    let maxIdx = 0;
    for (let i = 1; i < n; i += 1) {
      if (floors[i] > floors[maxIdx]) maxIdx = i;
    }
    if (floors[maxIdx] <= effectiveMin) break;
    floors[maxIdx] -= 1;
    allocated -= 1;
  }

  const remainder = safeTotal - allocated;
  if (remainder > 0) {
    const order = exactShares
      .map((exact, idx) => ({ idx, frac: exact - floors[idx] }))
      .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
    for (let k = 0; k < remainder; k += 1) {
      floors[order[k % n].idx] += 1;
    }
  }

  return floors;
}

/**
 * Distributes 100% evenly across `count` groups using largest-remainder rounding
 * (e.g. 2 -> [50, 50], 3 -> [34, 33, 33]).
 */
export function distributeEvenGroupWeights(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [100];
  return distributeIntegerProportionally(
    Array.from({ length: count }, () => 1),
    100,
    1,
  );
}

/**
 * Scales existing custom group weights proportionally when adding a new group.
 * The new group receives ~1/N share and existing groups share the remaining percent.
 */
export function scaleCustomGroupWeightsOnAdd(existingWeights: ReadonlyArray<number>): number[] {
  if (existingWeights.length === 0) return [100];
  const n = existingWeights.length + 1;
  const maxNewWeight = Math.max(1, 100 - existingWeights.length);
  const newWeight = Math.min(maxNewWeight, Math.max(1, Math.round(100 / n)));
  const scaledExisting = distributeIntegerProportionally(existingWeights, 100 - newWeight, 1);
  return [...scaledExisting, newWeight];
}

/**
 * Scales remaining custom group weights proportionally after removing a group.
 */
export function scaleCustomGroupWeightsOnRemove(
  existingWeights: ReadonlyArray<number>,
  removedIndex: number,
): number[] {
  const remaining = existingWeights.filter((_, idx) => idx !== removedIndex);
  if (remaining.length === 0) return [];
  if (remaining.length === 1) return [100];
  return distributeIntegerProportionally(remaining, 100, 1);
}

/**
 * Sets the weight of `changedIndex` to a clamped integer percentage and
 * proportionally rebalances all other groups so the total remains 100%.
 */
export function rebalanceCustomGroupWeightsOnChange(
  existingWeights: ReadonlyArray<number>,
  changedIndex: number,
  nextWeight: number,
): number[] {
  const n = existingWeights.length;
  if (n === 0) return [];
  if (n === 1) return [100];
  if (changedIndex < 0 || changedIndex >= n) {
    return distributeIntegerProportionally(existingWeights, 100, 1);
  }

  const maxAllowed = Math.max(1, 100 - (n - 1));
  const rounded = Number.isFinite(nextWeight) ? Math.round(nextWeight) : existingWeights[changedIndex];
  const clamped = Math.min(maxAllowed, Math.max(1, rounded));

  const otherIndices: number[] = [];
  const otherRawWeights: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i === changedIndex) continue;
    otherIndices.push(i);
    otherRawWeights.push(existingWeights[i]);
  }

  const otherSum = otherRawWeights.reduce((sum, w) => sum + (Number.isFinite(w) && w > 0 ? w : 0), 0);
  const rebalancedOthers = distributeIntegerProportionally(
    otherSum > 0 ? otherRawWeights : otherRawWeights.map(() => 1),
    100 - clamped,
    1,
  );

  const result = Array.from<number>({ length: n });
  result[changedIndex] = clamped;
  for (let j = 0; j < otherIndices.length; j += 1) {
    result[otherIndices[j]] = rebalancedOthers[j];
  }
  return result;
}

/**
 * Proportionally rebalances selected topic/discipline weights so their integer
 * `targetPct` values sum to 100 using largest-remainder rounding.
 * Guarantees every selected weight receives at least 1%.
 */
export function rebalanceTopicWeights(
  weights: AdaptiveDisciplineWeight[],
  selectedCodes: ReadonlySet<string>,
): AdaptiveDisciplineWeight[] {
  if (weights.length === 0) return [];
  const active = weights.filter((w) => selectedCodes.has(w.disciplineCode));
  if (active.length === 0) return weights;

  // If all weights are active, preserve exact official blueprint weights & bounds
  if (active.length === weights.length) {
    return weights.map((w) => ({ ...w }));
  }

  // If only one weight is selected, give it 100%
  if (active.length === 1) {
    return [
      {
        ...active[0],
        targetPct: 100,
        minPct: 100,
        maxPct: 100,
      },
    ];
  }

  const totalRaw = active.reduce((sum, w) => sum + Math.max(0, w.targetPct), 0);
  const effectiveRaw = active.map((w) => (totalRaw > 0 ? Math.max(0, w.targetPct) : 1));
  const effectiveSum = effectiveRaw.reduce((sum, v) => sum + v, 0);

  // Reserve 1% minimum per active bucket, distribute remaining (100 - n) proportionally
  const n = active.length;
  const exactShares = effectiveRaw.map((v) => (v / effectiveSum) * 100);
  const floors = exactShares.map((s) => Math.max(1, Math.floor(s)));
  let allocated = floors.reduce((sum, f) => sum + f, 0);

  // If minimum-1 clamping overshot 100, trim from largest buckets
  while (allocated > 100) {
    let maxIdx = 0;
    for (let i = 1; i < n; i += 1) {
      if (floors[i] > floors[maxIdx]) maxIdx = i;
    }
    if (floors[maxIdx] <= 1) break;
    floors[maxIdx] -= 1;
    allocated -= 1;
  }

  const remainder = 100 - allocated;
  if (remainder > 0) {
    const order = exactShares
      .map((exact, idx) => ({ idx, frac: exact - floors[idx] }))
      .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
    for (let k = 0; k < remainder; k += 1) {
      floors[order[k % n].idx] += 1;
    }
  }

  return active.map((w, idx) => {
    const targetPct = floors[idx];
    return {
      ...w,
      targetPct,
      minPct: Math.max(0, targetPct - 3),
      maxPct: Math.min(100, targetPct + 3),
    };
  });
}

/**
 * Returns a customized clone of an adaptive pre-built summary with rebalanced
 * weights for the selected discipline/topic codes.
 * Returns `base` unchanged when all weights are selected.
 */
export function buildCustomizedAdaptivePrebuilt(
  base: PreBuiltQuizSummary,
  selectedCodes: ReadonlySet<string>,
): PreBuiltQuizSummary {
  const cfg = base.adaptiveConfig;
  if (!cfg) return base;

  const allSelected = cfg.disciplineWeights.every((w) => selectedCodes.has(w.disciplineCode));
  if (allSelected) return base;

  const rebalanced = rebalanceTopicWeights(cfg.disciplineWeights, selectedCodes);
  const selectedWeightCodes = rebalanced.map((w) => w.disciplineCode);
  const selectedCodeSet = new Set(selectedWeightCodes);

  const selectedPoolCount = rebalanced.reduce(
    (sum, w) => sum + (base.disciplineCounts[w.disciplineCode] ?? 0),
    0,
  );

  const allowedDisciplines =
    cfg.quotaDimension === 'discipline' ? selectedWeightCodes : cfg.allowedDisciplines;
  const firstHalfDisciplines =
    cfg.quotaDimension === 'discipline'
      ? cfg.firstHalfDisciplines?.filter((d) => selectedCodeSet.has(d))
      : cfg.firstHalfDisciplines;

  return {
    ...base,
    adaptiveConfig: {
      ...cfg,
      disciplineWeights: rebalanced,
      allowedDisciplines,
      firstHalfDisciplines,
      poolQuestionCount: selectedPoolCount > 0 ? selectedPoolCount : cfg.poolQuestionCount,
    },
  };
}

/**
 * Computes requested, unique, overlap, and estimated deliverable counts
 * across a list of Custom Build groups.
 */
export function computeCustomBuildDeliverySummary(
  groups: ReadonlyArray<CustomBuildGroup>,
): CustomBuildDeliverySummary {
  const uniqueIds = new Set<string>();
  let totalRawMatches = 0;
  let requestedTotal = 0;
  const usedIds = new Set<string>();
  let estimatedDeliverable = 0;

  for (const group of groups) {
    totalRawMatches += group.matchedIds.length;
    for (const id of group.matchedIds) {
      if (id) uniqueIds.add(id);
    }

    const groupWanted =
      group.deliveryMode === 'all'
        ? group.matchedIds.length
        : Math.max(0, Math.min(group.pickCount, group.matchedIds.length));
    requestedTotal += groupWanted;

    const available = group.matchedIds.filter((id) => id && !usedIds.has(id));
    const takeCount =
      group.deliveryMode === 'all'
        ? available.length
        : Math.max(0, Math.min(group.pickCount, available.length));

    estimatedDeliverable += takeCount;
    for (let i = 0; i < takeCount; i += 1) {
      usedIds.add(available[i]);
    }
  }

  return {
    requestedTotal,
    uniquePoolTotal: uniqueIds.size,
    overlapCount: Math.max(0, totalRawMatches - uniqueIds.size),
    estimatedDeliverable,
  };
}

function prioritizeIdsByMastery(
  ids: string[],
  masteryMap: ReadonlyMap<string, QuestionMasteryRecord>,
  nowMs: number,
  rng: () => number,
): string[] {
  const unseen: string[] = [];
  const missedDue: string[] = [];
  const otherSeen: Array<{ id: string; lastSeenMs: number }> = [];

  for (const id of ids) {
    const m = masteryMap.get(id);
    if (!m || m.timesSeen <= 0) {
      unseen.push(id);
      continue;
    }
    const nextReviewMs = Date.parse(m.nextReviewAt);
    if (m.consecutiveCorrect === 0 && Number.isFinite(nextReviewMs) && nextReviewMs <= nowMs) {
      missedDue.push(id);
      continue;
    }
    const lastSeenMs = Date.parse(m.lastSeenAt);
    otherSeen.push({ id, lastSeenMs: Number.isFinite(lastSeenMs) ? lastSeenMs : 0 });
  }

  const shuffledUnseen = shuffleItems(unseen, rng);
  const shuffledMissedDue = shuffleItems(missedDue, rng);
  otherSeen.sort((a, b) => a.lastSeenMs - b.lastSeenMs);

  return [
    ...shuffledUnseen,
    ...shuffledMissedDue,
    ...otherSeen.map((entry) => entry.id),
  ];
}

/**
 * Assembles the final deduplicated list of question IDs from Custom Build groups.
 * When `targetCount` is provided, distributes picks evenly across groups (round-robin
 * with spillover from smaller groups). When `masteryMap` is provided, prioritizes
 * unseen questions first, then missed questions past their review delay, then oldest seen.
 * When `shuffleAll` is true, shuffles the final combined list; otherwise preserves group order.
 */
export function assembleCustomBuildQuestionIds(
  groups: ReadonlyArray<CustomBuildGroup>,
  options: {
    shuffleAll: boolean;
    targetCount?: number;
    masteryMap?: ReadonlyMap<string, QuestionMasteryRecord>;
    nowMs?: number;
    rng?: () => number;
  },
): string[] {
  const rng = options.rng ?? Math.random;
  const nowMs = options.nowMs ?? Date.now();
  const masteryMap = options.masteryMap;

  if (options.targetCount !== undefined) {
    const limit = Math.max(0, Math.floor(options.targetCount));
    if (limit === 0 || groups.length === 0) return [];

    const queues = groups.map((group) => {
      const seenInGroup = new Set<string>();
      const unique: string[] = [];
      for (const id of group.matchedIds) {
        if (!id || seenInGroup.has(id)) continue;
        seenInGroup.add(id);
        unique.push(id);
      }
      return masteryMap ? prioritizeIdsByMastery(unique, masteryMap, nowMs, rng) : unique;
    });

    const hasExplicitWeights = groups.some((g) => typeof g.weightPct === 'number');
    const cursors: number[] = Array.from({ length: groups.length }, () => 0);
    const pickedByGroup: string[][] = groups.map(() => []);
    const usedIds = new Set<string>();
    let totalPicked = 0;

    if (hasExplicitWeights) {
      const rawWeights = groups.map((g) =>
        typeof g.weightPct === 'number' && Number.isFinite(g.weightPct) && g.weightPct > 0
          ? g.weightPct
          : 0,
      );
      const quotas = distributeIntegerProportionally(rawWeights, limit, 0);

      for (let gIdx = 0; gIdx < queues.length; gIdx += 1) {
        const queue = queues[gIdx];
        const quota = quotas[gIdx];
        let cursor = cursors[gIdx];
        while (pickedByGroup[gIdx].length < quota && cursor < queue.length && totalPicked < limit) {
          const id = queue[cursor];
          cursor += 1;
          if (usedIds.has(id)) continue;
          usedIds.add(id);
          pickedByGroup[gIdx].push(id);
          totalPicked += 1;
        }
        cursors[gIdx] = cursor;
      }
    }

    while (totalPicked < limit) {
      let progress = false;
      for (let gIdx = 0; gIdx < queues.length; gIdx += 1) {
        if (totalPicked >= limit) break;
        const queue = queues[gIdx];
        let cursor = cursors[gIdx];
        while (cursor < queue.length && usedIds.has(queue[cursor])) {
          cursor += 1;
        }
        if (cursor < queue.length) {
          const id = queue[cursor];
          usedIds.add(id);
          pickedByGroup[gIdx].push(id);
          cursors[gIdx] = cursor + 1;
          totalPicked += 1;
          progress = true;
        } else {
          cursors[gIdx] = cursor;
        }
      }
      if (!progress) break;
    }

    const combined = pickedByGroup.flat();
    return options.shuffleAll ? shuffleItems(combined, rng) : combined;
  }

  const usedIds = new Set<string>();
  const combined: string[] = [];

  for (const group of groups) {
    const available = group.matchedIds.filter((id) => id && !usedIds.has(id));
    if (available.length === 0) continue;

    const ordered = masteryMap
      ? prioritizeIdsByMastery(available, masteryMap, nowMs, rng)
      : available;

    const picked =
      group.deliveryMode === 'all'
        ? ordered
        : masteryMap
          ? ordered.slice(0, Math.max(0, Math.min(group.pickCount, ordered.length)))
          : shuffleItems(ordered, rng).slice(
              0,
              Math.max(0, Math.min(group.pickCount, ordered.length)),
            );

    for (const id of picked) {
      usedIds.add(id);
      combined.push(id);
    }
  }

  return options.shuffleAll ? shuffleItems(combined, rng) : combined;
}

/**
 * Formats a Date in local time as compact ISO-style `YYYY-MM-DD HH:MM`.
 */
export function formatCompactLocalDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

/**
 * Returns a History-safe title for a custom build: if an existing attempt
 * matches case-insensitively (trimmed), appends `" - YYYY-MM-DD HH:MM"`.
 */
export function resolveCustomBuildHistoryTitle(
  title: string,
  existingTitles: Iterable<string>,
  now: Date = new Date(),
): string {
  const trimmed = title.trim() || 'Custom Build';
  const target = trimmed.toLowerCase();
  for (const existing of existingTitles) {
    if (existing.trim().toLowerCase() === target) {
      return `${trimmed} - ${formatCompactLocalDateTime(now)}`;
    }
  }
  return trimmed;
}

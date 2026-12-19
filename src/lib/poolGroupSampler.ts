import {
  allocateDisciplineQuotas,
  sampleStaticSnapshotForm,
  type AdaptivePoolItem,
} from '@/lib/adaptiveEngine';
import {
  fetchQuestionsByIds,
  queryAdaptivePoolIndex,
  resolveCandidateShards,
} from '@/lib/duckdb';
import {
  createStructureId,
  normalizeQuizStructure,
  type QuizGroupNode,
  type QuizRootItem,
  type QuizSectionChild,
  type QuizStructure,
} from '@/lib/quizStructure';
import { formatDisciplineName } from '@/lib/utils';
import type {
  AdaptivePresetId,
  ManifestData,
  PreBuiltQuizSummary,
  QuestionRecord,
} from '@/types/question';

export interface BuiltAdaptiveGroupStructure {
  structure: QuizStructure;
  targetCount: number;
  presetLabel: string;
}

/**
 * Builds a grouped QuizStructure from an adaptive Pre-Built quiz summary,
 * preserving exact Pick # of # quotas as dynamic pool-backed QuizGroupNodes.
 */
export function buildStructureFromAdaptivePrebuilt(
  prebuilt: PreBuiltQuizSummary,
  manifest: ManifestData,
  presetId?: AdaptivePresetId,
  overrideQuestionCount?: number,
): BuiltAdaptiveGroupStructure {
  const cfg = prebuilt.adaptiveConfig;
  if (!cfg) {
    return {
      structure: { items: [] },
      targetCount: overrideQuestionCount ?? prebuilt.questionCount ?? 0,
      presetLabel: prebuilt.title,
    };
  }

  const preset =
    cfg.presets.find((p) => p.id === presetId) ??
    cfg.presets.find((p) => p.id === cfg.defaultPresetId) ??
    cfg.presets[0];

  const targetCount = overrideQuestionCount ?? preset?.questionCount ?? prebuilt.questionCount ?? 100;
  const quotas = allocateDisciplineQuotas(
    targetCount,
    cfg.disciplineWeights,
    new Set(cfg.disciplineWeights.map((w) => w.disciplineCode)),
    () => 0,
  );

  const items: QuizRootItem[] = [];
  let actualDelivered = 0;

  for (const w of cfg.disciplineWeights) {
    const quota = quotas[w.disciplineCode] ?? 0;
    if (quota <= 0) continue;

    actualDelivered += quota;
    const discName =
      w.label ??
      formatDisciplineName(
        manifest.disciplines?.[w.disciplineCode]?.disciplineName ?? w.disciplineCode,
      );
    const title = w.romanNumeral ? `${w.romanNumeral} | ${discName}` : discName;

    const shardDisciplineCode =
      cfg.quotaDimension === 'topic'
        ? (cfg.allowedDisciplines[0] ?? w.disciplineCode)
        : w.disciplineCode;
    const topicCodes =
      cfg.quotaDimension === 'topic' ? (w.topicCodes ?? [w.disciplineCode]) : undefined;
    const cachedPoolCount = prebuilt.disciplineCounts[w.disciplineCode] ?? 0;

    const group: QuizGroupNode = {
      type: 'group',
      id: createStructureId('grp'),
      title,
      pickCount: quota,
      points: 1,
      questionIds: [],
      poolQuery: {
        disciplineCode: shardDisciplineCode,
        ...(topicCodes && topicCodes.length > 0 ? { topicCodes } : {}),
        ...(cfg.guidelineCode ? { guidelineCode: cfg.guidelineCode } : {}),
        cachedPoolCount,
        ...(cfg.snapshotProfile ? { snapshotProfile: cfg.snapshotProfile } : {}),
      },
    };
    items.push(group);
  }

  return {
    structure: { items },
    targetCount: actualDelivered || targetCount,
    presetLabel: preset?.label ?? `${targetCount} Qs`,
  };
}

function sampleFromPoolItems(
  poolItems: ReadonlyArray<AdaptivePoolItem>,
  group: QuizGroupNode,
  targetCount: number,
  excludeIds?: ReadonlySet<string>,
  rng: () => number = Math.random,
): string[] {
  const pq = group.poolQuery;
  if (!pq || targetCount <= 0) return [];

  const topicSet = pq.topicCodes && pq.topicCodes.length > 0 ? new Set(pq.topicCodes) : null;
  const filtered = poolItems.filter((item) => {
    if (topicSet && !topicSet.has(item.topicCode)) return false;
    if (excludeIds && excludeIds.has(item.id)) return false;
    return true;
  });

  if (filtered.length === 0) return [];

  const targetDisc = pq.disciplineCode;
  const allMatchDisc =
    Boolean(targetDisc) && filtered.every((item) => item.disciplineCode === targetDisc);
  if (allMatchDisc) {
    return sampleStaticSnapshotForm(
      filtered,
      Math.min(targetCount, filtered.length),
      [{ disciplineCode: targetDisc, targetPct: 100, minPct: 100, maxPct: 100 }],
      rng,
      pq.snapshotProfile,
    );
  }

  const normalizedPool: AdaptivePoolItem[] = filtered.map((item) => ({
    ...item,
    disciplineCode: 'POOL',
  }));

  return sampleStaticSnapshotForm(
    normalizedPool,
    Math.min(targetCount, normalizedPool.length),
    [{ disciplineCode: 'POOL', targetPct: 100, minPct: 100, maxPct: 100 }],
    rng,
    pq.snapshotProfile,
  );
}

/**
 * Samples blueprint-balanced, enemy-aware question IDs for a single pool-backed group.
 */
export async function samplePoolGroupQuestionIds(
  manifest: ManifestData,
  group: QuizGroupNode,
  targetCount: number,
  excludeIds?: ReadonlySet<string>,
  rng: () => number = Math.random,
): Promise<string[]> {
  const pq = group.poolQuery;
  if (!pq || targetCount <= 0) return [];

  const { items } = await queryAdaptivePoolIndex(manifest, [pq.disciplineCode], undefined, {
    guidelineCode: pq.guidelineCode,
  });

  return sampleFromPoolItems(items, group, targetCount, excludeIds, rng);
}

/**
 * Materializes all pool-backed groups in a quiz structure into concrete sampled questionIds
 * and fetches their full QuestionRecord objects for Practice or Export.
 */
export async function materializeQuizStructureForDelivery(
  manifest: ManifestData,
  quiz: { questionIds: ReadonlyArray<string>; structure?: QuizStructure | null },
  explicitQuestions: QuestionRecord[],
  options: {
    mode: 'drawn' | 'lms_pool';
    lmsPoolMultiplier?: number;
    rng?: () => number;
  },
): Promise<{ questions: QuestionRecord[]; structure: QuizStructure }> {
  const normalized = normalizeQuizStructure(quiz.questionIds, quiz.structure);
  const rng = options.rng ?? Math.random;
  const multiplier = Math.max(1, Math.floor(options.lmsPoolMultiplier ?? 3));

  const usedIds = new Set<string>();
  for (const qid of quiz.questionIds) {
    if (qid) usedIds.add(qid);
  }
  for (const q of explicitQuestions) {
    if (q.id) usedIds.add(q.id);
  }

  const poolIndexCache = new Map<string, AdaptivePoolItem[]>();
  const getPoolItems = async (disciplineCode: string, guidelineCode?: string) => {
    const key = `${disciplineCode}::${guidelineCode ?? ''}`;
    const cached = poolIndexCache.get(key);
    if (cached) return cached;
    const { items } = await queryAdaptivePoolIndex(manifest, [disciplineCode], undefined, {
      guidelineCode,
    });
    poolIndexCache.set(key, items);
    return items;
  };

  const allSampledIds: string[] = [];
  const sampledTopicCodes = new Set<string>();

  const materializeGroup = async (group: QuizGroupNode): Promise<QuizGroupNode> => {
    const pq = group.poolQuery;
    if (!pq) {
      return { ...group, questionIds: [...group.questionIds] };
    }
    const basePick = Math.max(1, Math.floor(group.pickCount || 1));
    const targetCount = options.mode === 'lms_pool' ? basePick * multiplier : basePick;
    const poolItems = await getPoolItems(pq.disciplineCode, pq.guidelineCode);
    const topicById = new Map<string, string>();
    for (const item of poolItems) {
      if (item.topicCode) topicById.set(item.id, item.topicCode);
    }
    const sampledIds = sampleFromPoolItems(poolItems, group, targetCount, usedIds, rng);
    for (const id of sampledIds) {
      usedIds.add(id);
      allSampledIds.push(id);
      const tc = topicById.get(id);
      if (tc) sampledTopicCodes.add(tc);
    }
    const { poolQuery: _stripped, ...rest } = group;
    return {
      ...rest,
      questionIds: sampledIds,
    };
  };

  const nextItems: QuizRootItem[] = [];
  for (const item of normalized.items) {
    if (item.type === 'question') {
      nextItems.push({ ...item });
    } else if (item.type === 'group') {
      nextItems.push(await materializeGroup(item));
    } else if (item.type === 'section') {
      const nextChildren: QuizSectionChild[] = [];
      for (const child of item.items) {
        if (child.type === 'question') {
          nextChildren.push({ ...child });
        } else {
          nextChildren.push(await materializeGroup(child));
        }
      }
      nextItems.push({ ...item, items: nextChildren });
    }
  }

  const candidateShards =
    allSampledIds.length > 0 && typeof resolveCandidateShards === 'function'
      ? resolveCandidateShards(manifest, { topicCodes: sampledTopicCodes })
      : undefined;
  const fetched =
    allSampledIds.length > 0
      ? await fetchQuestionsByIds(manifest, allSampledIds, candidateShards)
      : [];

  const byId = new Map<string, QuestionRecord>();
  for (const q of explicitQuestions) {
    byId.set(q.id, q);
  }
  for (const q of fetched) {
    if (!byId.has(q.id)) {
      byId.set(q.id, q);
    }
  }

  return {
    questions: Array.from(byId.values()),
    structure: { items: nextItems },
  };
}

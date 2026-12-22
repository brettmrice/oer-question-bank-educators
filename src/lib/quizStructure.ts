import type { AdaptiveSnapshotProfile, ManifestData, QuestionRecord } from '@/types/question';

export interface QuizQuestionNode {
  type: 'question';
  questionId: string;
}

export interface QuizGroupPoolQuery {
  disciplineCode: string;
  topicCodes?: string[];
  guidelineCode?: string;
  cachedPoolCount?: number;
  snapshotProfile?: AdaptiveSnapshotProfile;
}

export interface QuizGroupNode {
  type: 'group';
  id: string;
  title?: string;
  /** Number of random questions delivered from this group per attempt (>= 1). */
  pickCount: number;
  /** Uniform point value assigned to each drawn question from this group (defaults to 1). */
  points?: number;
  questionIds: string[];
  /** Dynamic bank-pool query when this group draws from the question bank instead of explicit questionIds. */
  poolQuery?: QuizGroupPoolQuery;
}

export type QuizSectionChild = QuizQuestionNode | QuizGroupNode;

export interface QuizSectionNode {
  type: 'section';
  id: string;
  title: string;
  description?: string;
  shuffle?: boolean;
  items: QuizSectionChild[];
}

export type QuizRootItem = QuizSectionNode | QuizGroupNode | QuizQuestionNode;

export interface QuizStructure {
  items: QuizRootItem[];
}

export interface QuizAddTarget {
  sectionId?: string | null;
  groupId?: string | null;
  index?: number;
}

export type QuizContainerRef =
  | { type: 'root' }
  | { type: 'section'; sectionId: string }
  | { type: 'group'; groupId: string };

export interface QuizQuestionLocation {
  container: QuizContainerRef;
  sectionId: string | null;
  groupId: string | null;
  index: number;
}

export interface QuizQuestionNumbering {
  label: string;
  start: number;
  end: number;
  sectionId: string | null;
  groupId: string | null;
  poolIndex?: number;
  poolSize?: number;
  pickCount?: number;
}

export interface QuizGroupNumbering {
  slotLabel: string;
  start: number;
  end: number;
  effectivePick: number;
  poolSize: number;
  sectionId: string | null;
}

export interface QuizSectionNumbering {
  deliveredCount: number;
  poolCount: number;
}

export interface QuizNumberingMap {
  deliveredCount: number;
  poolCount: number;
  hasGroups: boolean;
  hasSections: boolean;
  byQuestionId: Record<string, QuizQuestionNumbering>;
  byGroupId: Record<string, QuizGroupNumbering>;
  bySectionId: Record<string, QuizSectionNumbering>;
}

export interface SampledPoolMeta {
  groupId: string;
  groupTitle?: string;
  variantIndex: number;
  poolSize: number;
  pickCount: number;
}

export interface SampledQuestionItem {
  question: QuestionRecord;
  displayNumber: number;
  displayLabel: string;
  points: number;
  poolMeta?: SampledPoolMeta;
}

export interface SampledGroupBlock {
  groupId: string;
  groupTitle?: string;
  slotLabel: string;
  pickCount: number;
  poolSize: number;
  points: number;
  items: SampledQuestionItem[];
}

export interface SampledSectionBlock {
  sectionId: string | null;
  title?: string;
  description?: string;
  shuffle?: boolean;
  items: SampledQuestionItem[];
  /** Groups present in this block (populated for full-pool inspection/export). */
  entries?: Array<
    | { kind: 'question'; item: SampledQuestionItem }
    | { kind: 'group'; group: SampledGroupBlock }
  >;
}

export interface SampledQuizDelivery {
  sections: SampledSectionBlock[];
  questions: SampledQuestionItem[];
  totalDelivered: number;
  totalPool: number;
  hasGroups: boolean;
  hasSections: boolean;
}

export function createStructureId(prefix: 'sec' | 'grp'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizePickCount(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.floor(num);
}

function sanitizePoints(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.round(num * 100) / 100;
}

function clonePoolQuery(poolQuery?: QuizGroupPoolQuery | null): QuizGroupPoolQuery | undefined {
  if (!poolQuery || typeof poolQuery.disciplineCode !== 'string' || !poolQuery.disciplineCode.trim()) {
    return undefined;
  }
  const disciplineCode = poolQuery.disciplineCode.trim();
  const topicCodes = Array.isArray(poolQuery.topicCodes)
    ? poolQuery.topicCodes.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : undefined;
  const guidelineCode =
    typeof poolQuery.guidelineCode === 'string' && poolQuery.guidelineCode.trim()
      ? poolQuery.guidelineCode.trim()
      : undefined;
  const cachedPoolCount =
    typeof poolQuery.cachedPoolCount === 'number' &&
    Number.isFinite(poolQuery.cachedPoolCount) &&
    poolQuery.cachedPoolCount >= 0
      ? Math.floor(poolQuery.cachedPoolCount)
      : undefined;
  const snapshotProfile =
    poolQuery.snapshotProfile &&
    typeof poolQuery.snapshotProfile.difficultyMu === 'number' &&
    Number.isFinite(poolQuery.snapshotProfile.difficultyMu) &&
    typeof poolQuery.snapshotProfile.difficultySigma === 'number' &&
    Number.isFinite(poolQuery.snapshotProfile.difficultySigma) &&
    poolQuery.snapshotProfile.difficultySigma > 0
      ? {
          bloomWeights: { ...poolQuery.snapshotProfile.bloomWeights },
          difficultyMu: poolQuery.snapshotProfile.difficultyMu,
          difficultySigma: poolQuery.snapshotProfile.difficultySigma,
        }
      : undefined;

  return {
    disciplineCode,
    ...(topicCodes && topicCodes.length > 0 ? { topicCodes } : {}),
    ...(guidelineCode !== undefined ? { guidelineCode } : {}),
    ...(cachedPoolCount !== undefined ? { cachedPoolCount } : {}),
    ...(snapshotProfile !== undefined ? { snapshotProfile } : {}),
  };
}

export function isPoolBackedGroup(group: QuizGroupNode): boolean {
  return Boolean(group.poolQuery);
}

export function doesQuestionMatchPoolQuery(
  question: Pick<QuestionRecord, 'id' | 'disciplineCode' | 'topicCode' | 'guidelines'>,
  poolQuery?: QuizGroupPoolQuery | null,
): boolean {
  if (!poolQuery || question.id.startsWith('remix_')) return false;
  if (question.disciplineCode !== poolQuery.disciplineCode) return false;
  if (poolQuery.topicCodes && poolQuery.topicCodes.length > 0) {
    if (!poolQuery.topicCodes.includes(question.topicCode)) return false;
  }
  const guidelineCode = poolQuery.guidelineCode?.trim();
  if (guidelineCode) {
    if (!Array.isArray(question.guidelines) || question.guidelines.length === 0) {
      return false;
    }
    const targetLower = guidelineCode.toLowerCase();
    if (!question.guidelines.some((g) => typeof g === 'string' && g.trim().toLowerCase() === targetLower)) {
      return false;
    }
  }
  return true;
}

export function findMatchingPoolGroupIds(
  structure: QuizStructure | null | undefined,
  question: Pick<QuestionRecord, 'id' | 'disciplineCode' | 'topicCode' | 'guidelines'>,
): Set<string> {
  const matched = new Set<string>();
  if (!structure?.items) return matched;
  for (const item of structure.items) {
    if (item.type === 'group') {
      if (doesQuestionMatchPoolQuery(question, item.poolQuery)) {
        matched.add(item.id);
      }
    } else if (item.type === 'section') {
      for (const child of item.items) {
        if (child.type === 'group' && doesQuestionMatchPoolQuery(question, child.poolQuery)) {
          matched.add(child.id);
        }
      }
    }
  }
  return matched;
}

export function hasPoolBackedGroups(structure?: QuizStructure | null): boolean {
  if (!structure?.items) return false;
  for (const item of structure.items) {
    if (item.type === 'group' && isPoolBackedGroup(item)) {
      return true;
    }
    if (item.type === 'section' && item.items.some((c) => c.type === 'group' && isPoolBackedGroup(c))) {
      return true;
    }
  }
  return false;
}

export function resolveGroupPoolSize(
  group: QuizGroupNode,
  manifest?: ManifestData | null,
): number {
  const pq = group.poolQuery;
  if (!pq) {
    return group.questionIds.length;
  }
  if (!manifest || !Array.isArray(manifest.shards) || manifest.shards.length === 0) {
    return pq.cachedPoolCount ?? 0;
  }

  const topicSet = pq.topicCodes && pq.topicCodes.length > 0 ? new Set(pq.topicCodes) : null;
  const guidelineCode = pq.guidelineCode?.trim();
  let total = 0;

  for (const shard of manifest.shards) {
    if (shard.disciplineCode !== pq.disciplineCode) continue;
    if (topicSet && !topicSet.has(shard.topicCode)) continue;

    if (guidelineCode) {
      const gStats = shard.guidelineStats?.[guidelineCode];
      const gHistCount = shard.guidelineHistogram?.[guidelineCode];
      const hasGuidelineMeta = Boolean(shard.guidelineStats || shard.guidelineHistogram);
      const count = gStats
        ? gStats.questionCount
        : gHistCount !== undefined
          ? gHistCount
          : hasGuidelineMeta
            ? 0
            : shard.questionCount;
      total += count;
    } else {
      total += shard.questionCount;
    }
  }

  return total > 0 ? total : (pq.cachedPoolCount ?? 0);
}

export function indexToLetters(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let out = '';
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/**
 * Normalizes a quiz's hierarchical structure against a flat `questionIds` array:
 * - Deduplicates question IDs globally (first occurrence wins).
 * - Preserves empty sections and empty groups.
 * - Appends any IDs from `questionIds` missing from `structure` as top-level questions.
 */
export function normalizeQuizStructure(
  questionIds: ReadonlyArray<string>,
  structure?: QuizStructure | null,
): QuizStructure {
  const seenQuestions = new Set<string>();
  const seenSections = new Set<string>();
  const seenGroups = new Set<string>();

  const normalizeGroup = (raw: QuizGroupNode): QuizGroupNode => {
    const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : createStructureId('grp');
    const id = seenGroups.has(rawId) ? createStructureId('grp') : rawId;
    seenGroups.add(id);

    const normalizedPoolQuery = clonePoolQuery(raw.poolQuery);
    const groupQuestionIds: string[] = [];
    if (!normalizedPoolQuery) {
      for (const qid of Array.isArray(raw.questionIds) ? raw.questionIds : []) {
        if (typeof qid !== 'string' || !qid || seenQuestions.has(qid)) continue;
        seenQuestions.add(qid);
        groupQuestionIds.push(qid);
      }
    }

    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined;
    const points = sanitizePoints(raw.points);

    return {
      type: 'group',
      id,
      ...(title !== undefined ? { title } : {}),
      pickCount: sanitizePickCount(raw.pickCount),
      ...(points !== undefined ? { points } : {}),
      questionIds: groupQuestionIds,
      ...(normalizedPoolQuery ? { poolQuery: normalizedPoolQuery } : {}),
    };
  };

  const items: QuizRootItem[] = [];

  for (const rawItem of structure?.items ?? []) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    if (rawItem.type === 'question') {
      if (typeof rawItem.questionId !== 'string' || !rawItem.questionId || seenQuestions.has(rawItem.questionId)) {
        continue;
      }
      seenQuestions.add(rawItem.questionId);
      items.push({ type: 'question', questionId: rawItem.questionId });
    } else if (rawItem.type === 'group') {
      items.push(normalizeGroup(rawItem));
    } else if (rawItem.type === 'section') {
      const rawSecId =
        typeof rawItem.id === 'string' && rawItem.id.trim() ? rawItem.id.trim() : createStructureId('sec');
      const secId = seenSections.has(rawSecId) ? createStructureId('sec') : rawSecId;
      seenSections.add(secId);

      const secItems: QuizSectionChild[] = [];
      for (const child of Array.isArray(rawItem.items) ? rawItem.items : []) {
        if (!child || typeof child !== 'object') continue;
        if (child.type === 'question') {
          if (typeof child.questionId !== 'string' || !child.questionId || seenQuestions.has(child.questionId)) {
            continue;
          }
          seenQuestions.add(child.questionId);
          secItems.push({ type: 'question', questionId: child.questionId });
        } else if (child.type === 'group') {
          secItems.push(normalizeGroup(child));
        }
      }

      const description =
        typeof rawItem.description === 'string' && rawItem.description.trim()
          ? rawItem.description.trim()
          : undefined;

      items.push({
        type: 'section',
        id: secId,
        title: typeof rawItem.title === 'string' && rawItem.title.trim() ? rawItem.title.trim() : 'Untitled Section',
        ...(description !== undefined ? { description } : {}),
        ...(rawItem.shuffle ? { shuffle: true } : {}),
        items: secItems,
      });
    }
  }

  for (const qid of questionIds) {
    if (typeof qid !== 'string' || !qid || seenQuestions.has(qid)) continue;
    seenQuestions.add(qid);
    items.push({ type: 'question', questionId: qid });
  }

  return { items };
}

export function flattenStructureQuestionIds(structure: QuizStructure): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const pushId = (id: string) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };

  for (const item of structure.items) {
    if (item.type === 'question') {
      pushId(item.questionId);
    } else if (item.type === 'group') {
      for (const qid of item.questionIds) pushId(qid);
    } else if (item.type === 'section') {
      for (const child of item.items) {
        if (child.type === 'question') {
          pushId(child.questionId);
        } else if (child.type === 'group') {
          for (const qid of child.questionIds) pushId(qid);
        }
      }
    }
  }

  return out;
}

export function hasQuizSectionsOrGroups(structure?: QuizStructure | null): {
  hasSections: boolean;
  hasGroups: boolean;
} {
  if (!structure?.items) return { hasSections: false, hasGroups: false };
  let hasSections = false;
  let hasGroups = false;
  for (const item of structure.items) {
    if (item.type === 'section') {
      hasSections = true;
      if (item.items.some((c) => c.type === 'group')) {
        hasGroups = true;
      }
    } else if (item.type === 'group') {
      hasGroups = true;
    }
  }
  return { hasSections, hasGroups };
}

export function pruneStructureIfFlat(structure: QuizStructure): QuizStructure | undefined {
  if (structure.items.every((item) => item.type === 'question')) {
    return undefined;
  }
  return structure;
}

export function cloneQuizStructure(structure?: QuizStructure | null): QuizStructure | undefined {
  if (!structure || typeof structure !== 'object' || !Array.isArray(structure.items)) {
    return undefined;
  }
  return {
    items: structure.items.map((item) => {
      if (item.type === 'question') {
        return { ...item };
      }
      if (item.type === 'group') {
        const clonedPool = clonePoolQuery(item.poolQuery);
        return {
          ...item,
          id: createStructureId('grp'),
          questionIds: [...item.questionIds],
          ...(clonedPool ? { poolQuery: clonedPool } : {}),
        };
      }
      return {
        ...item,
        id: createStructureId('sec'),
        items: item.items.map((child) => {
          if (child.type === 'question') {
            return { ...child };
          }
          const clonedPool = clonePoolQuery(child.poolQuery);
          return {
            ...child,
            id: createStructureId('grp'),
            questionIds: [...child.questionIds],
            ...(clonedPool ? { poolQuery: clonedPool } : {}),
          };
        }),
      };
    }),
  };
}

export function computeQuizNumbering(
  structure: QuizStructure,
  manifest?: ManifestData | null,
): QuizNumberingMap {
  let cursor = 1;
  let poolCount = 0;
  let hasGroups = false;
  let hasSections = false;

  const byQuestionId: Record<string, QuizQuestionNumbering> = {};
  const byGroupId: Record<string, QuizGroupNumbering> = {};
  const bySectionId: Record<string, QuizSectionNumbering> = {};

  const processGroup = (group: QuizGroupNode, sectionId: string | null): { delivered: number; pool: number } => {
    hasGroups = true;
    const poolSize = resolveGroupPoolSize(group, manifest);
    poolCount += poolSize;
    const pickCount = sanitizePickCount(group.pickCount);
    const effectivePick = poolSize === 0 ? 0 : Math.min(pickCount, poolSize);

    const start = cursor;
    const end = effectivePick > 0 ? cursor + effectivePick - 1 : cursor - 1;
    const slotLabel =
      effectivePick === 0 ? '—' : effectivePick === 1 ? String(start) : `${start}–${end}`;
    cursor += effectivePick;

    byGroupId[group.id] = {
      slotLabel,
      start,
      end,
      effectivePick,
      poolSize,
      sectionId,
    };

    group.questionIds.forEach((qid, idx) => {
      byQuestionId[qid] = {
        label: effectivePick === 0 ? `(${indexToLetters(idx)})` : `${slotLabel}${indexToLetters(idx)}`,
        start,
        end,
        sectionId,
        groupId: group.id,
        poolIndex: idx,
        poolSize,
        pickCount: effectivePick,
      };
    });

    return { delivered: effectivePick, pool: poolSize };
  };

  const processQuestion = (qid: string, sectionId: string | null): { delivered: number; pool: number } => {
    const num = cursor;
    cursor += 1;
    poolCount += 1;
    byQuestionId[qid] = {
      label: String(num),
      start: num,
      end: num,
      sectionId,
      groupId: null,
    };
    return { delivered: 1, pool: 1 };
  };

  for (const item of structure.items) {
    if (item.type === 'question') {
      processQuestion(item.questionId, null);
    } else if (item.type === 'group') {
      processGroup(item, null);
    } else if (item.type === 'section') {
      hasSections = true;
      let secDelivered = 0;
      let secPool = 0;
      for (const child of item.items) {
        const res =
          child.type === 'question'
            ? processQuestion(child.questionId, item.id)
            : processGroup(child, item.id);
        secDelivered += res.delivered;
        secPool += res.pool;
      }
      bySectionId[item.id] = {
        deliveredCount: secDelivered,
        poolCount: secPool,
      };
    }
  }

  return {
    deliveredCount: cursor - 1,
    poolCount,
    hasGroups,
    hasSections,
    byQuestionId,
    byGroupId,
    bySectionId,
  };
}

export function getQuizDeliveredAndPoolCounts(
  quiz: {
    questionIds: ReadonlyArray<string>;
    structure?: QuizStructure | null;
  },
  manifest?: ManifestData | null,
): { deliveredCount: number; poolCount: number; hasGroups: boolean; hasSections: boolean } {
  if (!quiz.structure) {
    return {
      deliveredCount: quiz.questionIds.length,
      poolCount: quiz.questionIds.length,
      hasGroups: false,
      hasSections: false,
    };
  }
  const normalized = normalizeQuizStructure(quiz.questionIds, quiz.structure);
  const numbering = computeQuizNumbering(normalized, manifest);
  return {
    deliveredCount: numbering.deliveredCount,
    poolCount: numbering.poolCount,
    hasGroups: numbering.hasGroups,
    hasSections: numbering.hasSections,
  };
}

export function formatQuizQuestionCount(
  quiz: {
    questionIds: ReadonlyArray<string>;
    structure?: QuizStructure | null;
  },
  manifest?: ManifestData | null,
): string {
  const { deliveredCount, poolCount, hasGroups } = getQuizDeliveredAndPoolCounts(quiz, manifest);
  if (hasGroups && deliveredCount !== poolCount) {
    return `${deliveredCount.toLocaleString()} Qs (${poolCount.toLocaleString()} pool)`;
  }
  return `${poolCount.toLocaleString()} Qs`;
}

export function findQuestionLocation(
  structure: QuizStructure,
  questionId: string,
): QuizQuestionLocation | null {
  for (let i = 0; i < structure.items.length; i++) {
    const item = structure.items[i];
    if (item.type === 'question' && item.questionId === questionId) {
      return {
        container: { type: 'root' },
        sectionId: null,
        groupId: null,
        index: i,
      };
    }
    if (item.type === 'group') {
      const gIdx = item.questionIds.indexOf(questionId);
      if (gIdx !== -1) {
        return {
          container: { type: 'group', groupId: item.id },
          sectionId: null,
          groupId: item.id,
          index: gIdx,
        };
      }
    }
    if (item.type === 'section') {
      for (let j = 0; j < item.items.length; j++) {
        const child = item.items[j];
        if (child.type === 'question' && child.questionId === questionId) {
          return {
            container: { type: 'section', sectionId: item.id },
            sectionId: item.id,
            groupId: null,
            index: j,
          };
        }
        if (child.type === 'group') {
          const gIdx = child.questionIds.indexOf(questionId);
          if (gIdx !== -1) {
            return {
              container: { type: 'group', groupId: child.id },
              sectionId: item.id,
              groupId: child.id,
              index: gIdx,
            };
          }
        }
      }
    }
  }
  return null;
}

export function findGroupNode(
  structure: QuizStructure,
  groupId: string,
): { group: QuizGroupNode; sectionId: string | null; index: number } | null {
  for (let i = 0; i < structure.items.length; i++) {
    const item = structure.items[i];
    if (item.type === 'group' && item.id === groupId) {
      return { group: item, sectionId: null, index: i };
    }
    if (item.type === 'section') {
      for (let j = 0; j < item.items.length; j++) {
        const child = item.items[j];
        if (child.type === 'group' && child.id === groupId) {
          return { group: child, sectionId: item.id, index: j };
        }
      }
    }
  }
  return null;
}

export function getQuestionEffectivePoints(
  questionId: string,
  customPoints: Record<string, number>,
  structure?: QuizStructure | null,
): number {
  if (structure) {
    const loc = findQuestionLocation(structure, questionId);
    if (loc?.groupId) {
      const found = findGroupNode(structure, loc.groupId);
      if (found) {
        return found.group.points ?? 1;
      }
    }
  }
  return Object.hasOwn(customPoints, questionId) ? customPoints[questionId] : 1;
}

export function listQuizSections(structure: QuizStructure): QuizSectionNode[] {
  return structure.items.filter((item): item is QuizSectionNode => item.type === 'section');
}

export function listQuizGroups(
  structure: QuizStructure,
): Array<{ group: QuizGroupNode; sectionId: string | null; sectionTitle: string | null }> {
  const out: Array<{ group: QuizGroupNode; sectionId: string | null; sectionTitle: string | null }> = [];
  for (const item of structure.items) {
    if (item.type === 'group') {
      out.push({ group: item, sectionId: null, sectionTitle: null });
    } else if (item.type === 'section') {
      for (const child of item.items) {
        if (child.type === 'group') {
          out.push({ group: child, sectionId: item.id, sectionTitle: item.title });
        }
      }
    }
  }
  return out;
}

function cloneItemsDeep(items: QuizRootItem[]): QuizRootItem[] {
  return items.map((item) => {
    if (item.type === 'question') return { ...item };
    if (item.type === 'group') {
      const clonedPool = clonePoolQuery(item.poolQuery);
      return {
        ...item,
        questionIds: [...item.questionIds],
        ...(clonedPool ? { poolQuery: clonedPool } : {}),
      };
    }
    return {
      ...item,
      items: item.items.map((child) => {
        if (child.type === 'question') return { ...child };
        const clonedPool = clonePoolQuery(child.poolQuery);
        return {
          ...child,
          questionIds: [...child.questionIds],
          ...(clonedPool ? { poolQuery: clonedPool } : {}),
        };
      }),
    };
  });
}

function removeQuestionIdsFromTree(
  items: QuizRootItem[],
  removeSet: Set<string>,
): QuizRootItem[] {
  const next: QuizRootItem[] = [];
  for (const item of items) {
    if (item.type === 'question') {
      if (!removeSet.has(item.questionId)) next.push(item);
    } else if (item.type === 'group') {
      next.push({
        ...item,
        questionIds: item.questionIds.filter((id) => !removeSet.has(id)),
      });
    } else {
      const nextChildren: QuizSectionChild[] = [];
      for (const child of item.items) {
        if (child.type === 'question') {
          if (!removeSet.has(child.questionId)) nextChildren.push(child);
        } else {
          nextChildren.push({
            ...child,
            questionIds: child.questionIds.filter((id) => !removeSet.has(id)),
          });
        }
      }
      next.push({ ...item, items: nextChildren });
    }
  }
  return next;
}

export function insertSectionInStructure(
  structure: QuizStructure,
  options: {
    id?: string;
    title?: string;
    description?: string;
    shuffle?: boolean;
    insertAt?: number;
  } = {},
): { structure: QuizStructure; sectionId: string } {
  const items = cloneItemsDeep(structure.items);
  const existingCount = items.filter((i) => i.type === 'section').length;
  const sectionId = options.id ?? createStructureId('sec');
  const title = options.title?.trim() || `Section ${existingCount + 1}`;
  const description = options.description?.trim() || undefined;
  const newSection: QuizSectionNode = {
    type: 'section',
    id: sectionId,
    title,
    ...(description ? { description } : {}),
    ...(options.shuffle ? { shuffle: true } : {}),
    items: [],
  };

  const idx =
    options.insertAt !== undefined
      ? Math.max(0, Math.min(items.length, options.insertAt))
      : items.length;
  items.splice(idx, 0, newSection);
  return { structure: { items }, sectionId };
}

export function updateSectionInStructure(
  structure: QuizStructure,
  sectionId: string,
  patch: { title?: string; description?: string; shuffle?: boolean },
): QuizStructure {
  return {
    items: structure.items.map((item) => {
      if (item.type !== 'section' || item.id !== sectionId) return item;
      const nextTitle = patch.title !== undefined ? patch.title.trim() || item.title : item.title;
      const nextDescription =
        patch.description !== undefined
          ? patch.description.trim() || undefined
          : item.description;
      const nextShuffle = patch.shuffle !== undefined ? patch.shuffle : item.shuffle;
      return {
        ...item,
        title: nextTitle,
        ...(nextDescription !== undefined ? { description: nextDescription } : { description: undefined }),
        ...(nextShuffle ? { shuffle: true } : { shuffle: undefined }),
      };
    }),
  };
}

export function removeSectionFromStructure(
  structure: QuizStructure,
  sectionId: string,
  mode: 'keep_items' | 'delete_items' = 'keep_items',
): QuizStructure {
  const next: QuizRootItem[] = [];
  for (const item of structure.items) {
    if (item.type === 'section' && item.id === sectionId) {
      if (mode === 'keep_items') {
        for (const child of item.items) {
          next.push(
            child.type === 'question'
              ? { ...child }
              : { ...child, questionIds: [...child.questionIds] },
          );
        }
      }
    } else {
      next.push(item);
    }
  }
  return { items: cloneItemsDeep(next) };
}

export function insertGroupInStructure(
  structure: QuizStructure,
  options: {
    id?: string;
    sectionId?: string | null;
    title?: string;
    pickCount?: number;
    points?: number;
    questionIds?: string[];
    insertAt?: number;
  } = {},
): { structure: QuizStructure; groupId: string } {
  const groupId = options.id ?? createStructureId('grp');
  const requestedIds = Array.from(new Set(options.questionIds ?? []));
  const targetSectionId = options.sectionId ?? null;

  // Determine natural insertion index from first selected question in target container if insertAt omitted.
  let naturalIndex: number | undefined = options.insertAt;
  if (naturalIndex === undefined && requestedIds.length > 0) {
    const targetContainerItems: Array<QuizRootItem | QuizSectionChild> = targetSectionId
      ? (structure.items.find((i): i is QuizSectionNode => i.type === 'section' && i.id === targetSectionId)?.items ?? [])
      : structure.items;
    const requestedSet = new Set(requestedIds);
    let keptBefore = 0;
    for (const item of targetContainerItems) {
      if (item.type === 'question' && requestedSet.has(item.questionId)) {
        naturalIndex = keptBefore;
        break;
      }
      if (item.type !== 'question' || !requestedSet.has(item.questionId)) {
        keptBefore += 1;
      }
    }
  }

  let items = cloneItemsDeep(structure.items);
  if (requestedIds.length > 0) {
    items = removeQuestionIdsFromTree(items, new Set(requestedIds));
  }

  const title = options.title?.trim() || undefined;
  const points = sanitizePoints(options.points);
  const newGroup: QuizGroupNode = {
    type: 'group',
    id: groupId,
    ...(title !== undefined ? { title } : {}),
    pickCount: sanitizePickCount(options.pickCount ?? 1),
    ...(points !== undefined ? { points } : {}),
    questionIds: requestedIds,
  };

  if (targetSectionId) {
    const secIdx = items.findIndex((i) => i.type === 'section' && i.id === targetSectionId);
    if (secIdx !== -1) {
      const sec = items[secIdx] as QuizSectionNode;
      const secItems = [...sec.items];
      const idx =
        naturalIndex !== undefined
          ? Math.max(0, Math.min(secItems.length, naturalIndex))
          : secItems.length;
      secItems.splice(idx, 0, newGroup);
      items[secIdx] = { ...sec, items: secItems };
      return { structure: { items }, groupId };
    }
  }

  const idx =
    naturalIndex !== undefined
      ? Math.max(0, Math.min(items.length, naturalIndex))
      : items.length;
  items.splice(idx, 0, newGroup);
  return { structure: { items }, groupId };
}

export function updateGroupInStructure(
  structure: QuizStructure,
  groupId: string,
  patch: { title?: string; pickCount?: number; points?: number },
): QuizStructure {
  const applyPatch = (g: QuizGroupNode): QuizGroupNode => {
    const nextTitle =
      patch.title !== undefined ? patch.title.trim() || undefined : g.title;
    const nextPick =
      patch.pickCount !== undefined ? sanitizePickCount(patch.pickCount) : g.pickCount;
    const nextPoints =
      patch.points !== undefined ? sanitizePoints(patch.points) : g.points;
    return {
      ...g,
      ...(nextTitle !== undefined ? { title: nextTitle } : { title: undefined }),
      pickCount: nextPick,
      ...(nextPoints !== undefined ? { points: nextPoints } : { points: undefined }),
    };
  };

  return {
    items: structure.items.map((item) => {
      if (item.type === 'group' && item.id === groupId) {
        return applyPatch(item);
      }
      if (item.type === 'section') {
        return {
          ...item,
          items: item.items.map((child) =>
            child.type === 'group' && child.id === groupId ? applyPatch(child) : child,
          ),
        };
      }
      return item;
    }),
  };
}

export function removeGroupFromStructure(
  structure: QuizStructure,
  groupId: string,
  mode: 'keep_items' | 'delete_items' = 'keep_items',
): QuizStructure {
  const unwrapList = <T extends QuizRootItem | QuizSectionChild>(list: T[]): T[] => {
    const out: T[] = [];
    for (const item of list) {
      if (item.type === 'group' && item.id === groupId) {
        if (mode === 'keep_items') {
          for (const qid of item.questionIds) {
            out.push({ type: 'question', questionId: qid } as T);
          }
        }
      } else {
        out.push(item);
      }
    }
    return out;
  };

  const items = cloneItemsDeep(structure.items);
  return {
    items: unwrapList(items).map((item) =>
      item.type === 'section' ? { ...item, items: unwrapList(item.items) } : item,
    ),
  };
}

export function convertPoolGroupToFixedInStructure(
  structure: QuizStructure,
  groupId: string,
  questionIds: ReadonlyArray<string>,
): QuizStructure {
  const uniqueIds = Array.from(new Set(questionIds.filter(Boolean)));
  let items = removeQuestionIdsFromTree(cloneItemsDeep(structure.items), new Set(uniqueIds));

  const convertGroup = (g: QuizGroupNode): QuizGroupNode => {
    if (g.id !== groupId) return g;
    const { poolQuery: _removed, ...rest } = g;
    return {
      ...rest,
      questionIds: uniqueIds,
    };
  };

  items = items.map((item) => {
    if (item.type === 'group') return convertGroup(item);
    if (item.type === 'section') {
      return {
        ...item,
        items: item.items.map((child) =>
          child.type === 'group' ? convertGroup(child) : child,
        ),
      };
    }
    return item;
  });

  return { items };
}

export function addQuestionsToStructure(
  structure: QuizStructure,
  questionIds: ReadonlyArray<string>,
  target?: QuizAddTarget,
): QuizStructure {
  const uniqueIncoming = Array.from(new Set(questionIds.filter(Boolean)));
  if (uniqueIncoming.length === 0) return structure;

  let items = cloneItemsDeep(structure.items);
  const existingSet = new Set(flattenStructureQuestionIds({ items }));

  const hasExplicitTarget = Boolean(target?.groupId || target?.sectionId || target?.index !== undefined);
  const idsToInsert = hasExplicitTarget
    ? uniqueIncoming
    : uniqueIncoming.filter((id) => !existingSet.has(id));

  if (idsToInsert.length === 0) return structure;

  if (hasExplicitTarget) {
    items = removeQuestionIdsFromTree(items, new Set(idsToInsert));
  }

  if (target?.groupId) {
    let placed = false;
    const insertIntoGroup = (g: QuizGroupNode): QuizGroupNode => {
      if (g.id !== target.groupId || isPoolBackedGroup(g)) return g;
      placed = true;
      const nextIds = [...g.questionIds];
      const idx =
        target.index !== undefined
          ? Math.max(0, Math.min(nextIds.length, target.index))
          : nextIds.length;
      nextIds.splice(idx, 0, ...idsToInsert);
      return { ...g, questionIds: nextIds };
    };
    items = items.map((item) => {
      if (item.type === 'group') return insertIntoGroup(item);
      if (item.type === 'section') {
        return {
          ...item,
          items: item.items.map((child) =>
            child.type === 'group' ? insertIntoGroup(child) : child,
          ),
        };
      }
      return item;
    });
    if (placed) return { items };
  }

  if (target?.sectionId) {
    const secIdx = items.findIndex(
      (item) => item.type === 'section' && item.id === target.sectionId,
    );
    if (secIdx !== -1) {
      const sec = items[secIdx] as QuizSectionNode;
      const nextSecItems = [...sec.items];
      const idx =
        target.index !== undefined
          ? Math.max(0, Math.min(nextSecItems.length, target.index))
          : nextSecItems.length;
      nextSecItems.splice(
        idx,
        0,
        ...idsToInsert.map((questionId): QuizQuestionNode => ({ type: 'question', questionId })),
      );
      items[secIdx] = { ...sec, items: nextSecItems };
      return { items };
    }
  }

  const idx =
    target?.index !== undefined
      ? Math.max(0, Math.min(items.length, target.index))
      : items.length;
  items.splice(
    idx,
    0,
    ...idsToInsert.map((questionId): QuizQuestionNode => ({ type: 'question', questionId })),
  );
  return { items };
}

export function removeQuestionFromStructure(
  structure: QuizStructure,
  questionId: string,
): QuizStructure {
  return {
    items: removeQuestionIdsFromTree(cloneItemsDeep(structure.items), new Set([questionId])),
  };
}

export function swapQuestionInStructure(
  structure: QuizStructure,
  oldQuestionId: string,
  newQuestionId: string,
): QuizStructure {
  if (oldQuestionId === newQuestionId) return structure;
  let items = cloneItemsDeep(structure.items);
  // Remove newQuestionId if it already existed elsewhere (unless it's oldQuestionId).
  items = removeQuestionIdsFromTree(items, new Set([newQuestionId]));

  const replaceInGroup = (g: QuizGroupNode): QuizGroupNode => ({
    ...g,
    questionIds: g.questionIds.map((id) => (id === oldQuestionId ? newQuestionId : id)),
  });

  items = items.map((item) => {
    if (item.type === 'question') {
      return item.questionId === oldQuestionId ? { type: 'question', questionId: newQuestionId } : item;
    }
    if (item.type === 'group') return replaceInGroup(item);
    return {
      ...item,
      items: item.items.map((child) => {
        if (child.type === 'question') {
          return child.questionId === oldQuestionId
            ? { type: 'question', questionId: newQuestionId }
            : child;
        }
        return replaceInGroup(child);
      }),
    };
  });

  return { items };
}

export function moveQuestionInStructure(
  structure: QuizStructure,
  questionId: string,
  target: { sectionId?: string | null; groupId?: string | null; index?: number },
): QuizStructure {
  const existing = findQuestionLocation(structure, questionId);
  if (!existing) return structure;

  let items = removeQuestionIdsFromTree(cloneItemsDeep(structure.items), new Set([questionId]));

  if (target.groupId) {
    const targetGroup = findGroupNode(structure, target.groupId);
    if (targetGroup && isPoolBackedGroup(targetGroup.group)) {
      return structure;
    }
    let placed = false;
    const insertIntoGroup = (g: QuizGroupNode): QuizGroupNode => {
      if (g.id !== target.groupId || isPoolBackedGroup(g)) return g;
      placed = true;
      const nextIds = [...g.questionIds];
      const idx =
        target.index !== undefined
          ? Math.max(0, Math.min(nextIds.length, target.index))
          : nextIds.length;
      nextIds.splice(idx, 0, questionId);
      return { ...g, questionIds: nextIds };
    };
    items = items.map((item) => {
      if (item.type === 'group') return insertIntoGroup(item);
      if (item.type === 'section') {
        return {
          ...item,
          items: item.items.map((child) =>
            child.type === 'group' ? insertIntoGroup(child) : child,
          ),
        };
      }
      return item;
    });
    if (placed) return { items };
  }

  if (target.sectionId) {
    const secIdx = items.findIndex(
      (item) => item.type === 'section' && item.id === target.sectionId,
    );
    if (secIdx !== -1) {
      const sec = items[secIdx] as QuizSectionNode;
      const secItems = [...sec.items];
      const idx =
        target.index !== undefined
          ? Math.max(0, Math.min(secItems.length, target.index))
          : secItems.length;
      secItems.splice(idx, 0, { type: 'question', questionId });
      items[secIdx] = { ...sec, items: secItems };
      return { items };
    }
  }

  const idx =
    target.index !== undefined
      ? Math.max(0, Math.min(items.length, target.index))
      : items.length;
  items.splice(idx, 0, { type: 'question', questionId });
  return { items };
}

export function moveGroupInStructure(
  structure: QuizStructure,
  groupId: string,
  targetSectionId: string | null,
  targetIndex?: number,
): QuizStructure {
  let extracted: QuizGroupNode | null = null;
  const items = cloneItemsDeep(structure.items).reduce<QuizRootItem[]>((acc, item) => {
    if (item.type === 'group' && item.id === groupId) {
      extracted = item;
      return acc;
    }
    if (item.type === 'section') {
      const nextChildren: QuizSectionChild[] = [];
      for (const child of item.items) {
        if (child.type === 'group' && child.id === groupId) {
          extracted = child;
        } else {
          nextChildren.push(child);
        }
      }
      acc.push({ ...item, items: nextChildren });
      return acc;
    }
    acc.push(item);
    return acc;
  }, []);

  if (!extracted) return structure;

  if (targetSectionId) {
    const secIdx = items.findIndex((i) => i.type === 'section' && i.id === targetSectionId);
    if (secIdx !== -1) {
      const sec = items[secIdx] as QuizSectionNode;
      const secItems = [...sec.items];
      const idx =
        targetIndex !== undefined
          ? Math.max(0, Math.min(secItems.length, targetIndex))
          : secItems.length;
      secItems.splice(idx, 0, extracted);
      items[secIdx] = { ...sec, items: secItems };
      return { items };
    }
  }

  const idx =
    targetIndex !== undefined ? Math.max(0, Math.min(items.length, targetIndex)) : items.length;
  items.splice(idx, 0, extracted);
  return { items };
}

export function moveSectionInStructure(
  structure: QuizStructure,
  sectionId: string,
  toIndex: number,
): QuizStructure {
  const fromIndex = structure.items.findIndex(
    (item) => item.type === 'section' && item.id === sectionId,
  );
  if (fromIndex === -1) return structure;
  return reorderContainerItemInStructure(structure, { type: 'root' }, fromIndex, toIndex);
}

export function reorderContainerItemInStructure(
  structure: QuizStructure,
  container: QuizContainerRef,
  fromIndex: number,
  toIndex: number,
): QuizStructure {
  const moveInArray = <T>(arr: T[]): T[] | null => {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= arr.length ||
      toIndex >= arr.length ||
      fromIndex === toIndex
    ) {
      return null;
    }
    const next = [...arr];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
  };

  if (container.type === 'root') {
    const nextRoot = moveInArray(cloneItemsDeep(structure.items));
    return nextRoot ? { items: nextRoot } : structure;
  }

  if (container.type === 'section') {
    let changed = false;
    const nextItems = cloneItemsDeep(structure.items).map((item) => {
      if (item.type !== 'section' || item.id !== container.sectionId) return item;
      const reordered = moveInArray(item.items);
      if (!reordered) return item;
      changed = true;
      return { ...item, items: reordered };
    });
    return changed ? { items: nextItems } : structure;
  }

  let changed = false;
  const reorderGroup = (g: QuizGroupNode): QuizGroupNode => {
    if (g.id !== container.groupId) return g;
    const reordered = moveInArray(g.questionIds);
    if (!reordered) return g;
    changed = true;
    return { ...g, questionIds: reordered };
  };
  const nextItems = cloneItemsDeep(structure.items).map((item) => {
    if (item.type === 'group') return reorderGroup(item);
    if (item.type === 'section') {
      return {
        ...item,
        items: item.items.map((child) => (child.type === 'group' ? reorderGroup(child) : child)),
      };
    }
    return item;
  });
  return changed ? { items: nextItems } : structure;
}

function buildQuestionSectionMap(structure: QuizStructure): Map<string, string | null> {
  const sectionByQuestionId = new Map<string, string | null>();
  for (const item of structure.items) {
    if (item.type === 'question') {
      sectionByQuestionId.set(item.questionId, null);
    } else if (item.type === 'group') {
      for (const qId of item.questionIds) {
        sectionByQuestionId.set(qId, null);
      }
    } else if (item.type === 'section') {
      for (const child of item.items) {
        if (child.type === 'question') {
          sectionByQuestionId.set(child.questionId, item.id);
        } else {
          for (const qId of child.questionIds) {
            sectionByQuestionId.set(qId, item.id);
          }
        }
      }
    }
  }
  return sectionByQuestionId;
}

export function bulkGroupQuestionsInStructure(
  structure: QuizStructure,
  questionIds: ReadonlyArray<string>,
  options: { title?: string; pickCount?: number; points?: number; sectionId?: string | null } = {},
): { structure: QuizStructure; groupId: string } {
  const uniqueIds = Array.from(new Set(questionIds.filter(Boolean)));
  let targetSectionId = options.sectionId;
  if (targetSectionId === undefined && uniqueIds.length > 0) {
    const sectionByQuestionId = buildQuestionSectionMap(structure);
    const firstSectionId = sectionByQuestionId.get(uniqueIds[0]) ?? null;
    if (
      firstSectionId &&
      uniqueIds.every((id) => sectionByQuestionId.get(id) === firstSectionId)
    ) {
      targetSectionId = firstSectionId;
    } else {
      targetSectionId = null;
    }
  }
  return insertGroupInStructure(structure, {
    sectionId: targetSectionId ?? null,
    title: options.title,
    pickCount: options.pickCount ?? 1,
    points: options.points,
    questionIds: uniqueIds,
  });
}

export function bulkMoveQuestionsToSectionInStructure(
  structure: QuizStructure,
  questionIds: ReadonlyArray<string>,
  targetSectionId: string | null,
): QuizStructure {
  const uniqueIds = Array.from(new Set(questionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return structure;

  const existingIds = new Set(flattenStructureQuestionIds(structure));
  const presentIds = uniqueIds.filter((id) => existingIds.has(id));
  if (presentIds.length === 0) return structure;

  const items = removeQuestionIdsFromTree(
    cloneItemsDeep(structure.items),
    new Set(presentIds),
  );
  const nodesToAppend: QuizQuestionNode[] = presentIds.map((questionId) => ({
    type: 'question',
    questionId,
  }));

  if (targetSectionId) {
    const secIdx = items.findIndex(
      (item) => item.type === 'section' && item.id === targetSectionId,
    );
    if (secIdx !== -1) {
      const sec = items[secIdx] as QuizSectionNode;
      items[secIdx] = { ...sec, items: [...sec.items, ...nodesToAppend] };
      return { items };
    }
  }

  items.push(...nodesToAppend);
  return { items };
}

function shuffleWithRng<T>(items: ReadonlyArray<T>, rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const raw = rng();
    const clamped = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
    const j = Math.floor(clamped * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Resolves a quiz structure into a concrete delivered exam attempt:
 * - Honors `section.shuffle` (shuffles order of items inside shuffled sections, keeping groups atomic).
 * - Randomly picks `min(pickCount, pool.length)` unique questions per Group without replacement.
 * - Attaches continuous 1-based `displayNumber`, uniform group points, and `poolMeta`.
 */
export function sampleQuizForDelivery(
  structure: QuizStructure,
  questionsById: Map<string, QuestionRecord>,
  customPoints: Record<string, number> = {},
  rng: () => number = Math.random,
): SampledQuizDelivery {
  const numbering = computeQuizNumbering(structure);
  const blocks: SampledSectionBlock[] = [];
  const flatQuestions: SampledQuestionItem[] = [];
  let displayNum = 1;

  const sampleGroup = (group: QuizGroupNode): SampledQuestionItem[] => {
    const resolved = group.questionIds
      .map((qid, poolIdx) => ({ qid, poolIdx, q: questionsById.get(qid) }))
      .filter((entry): entry is { qid: string; poolIdx: number; q: QuestionRecord } => Boolean(entry.q));
    if (resolved.length === 0) return [];
    const pickCount = Math.min(sanitizePickCount(group.pickCount), resolved.length);
    const drawn = shuffleWithRng(resolved, rng).slice(0, pickCount);
    const pts = group.points ?? 1;

    return drawn.map((entry) => {
      const num = displayNum;
      displayNum += 1;
      const item: SampledQuestionItem = {
        question: entry.q,
        displayNumber: num,
        displayLabel: String(num),
        points: pts,
        poolMeta: {
          groupId: group.id,
          groupTitle: group.title,
          variantIndex: entry.poolIdx + 1,
          poolSize: resolved.length,
          pickCount,
        },
      };
      flatQuestions.push(item);
      return item;
    });
  };

  const buildSingleQuestion = (qid: string): SampledQuestionItem | null => {
    const q = questionsById.get(qid);
    if (!q) return null;
    const num = displayNum;
    displayNum += 1;
    const item: SampledQuestionItem = {
      question: q,
      displayNumber: num,
      displayLabel: String(num),
      points: Object.hasOwn(customPoints, qid) ? customPoints[qid] : 1,
    };
    flatQuestions.push(item);
    return item;
  };

  let pendingUnsectioned: SampledQuestionItem[] = [];
  const flushUnsectioned = () => {
    if (pendingUnsectioned.length > 0) {
      blocks.push({ sectionId: null, items: pendingUnsectioned });
      pendingUnsectioned = [];
    }
  };

  for (const item of structure.items) {
    if (item.type === 'question') {
      const sampled = buildSingleQuestion(item.questionId);
      if (sampled) pendingUnsectioned.push(sampled);
    } else if (item.type === 'group') {
      pendingUnsectioned.push(...sampleGroup(item));
    } else if (item.type === 'section') {
      flushUnsectioned();
      const orderedChildren = item.shuffle ? shuffleWithRng(item.items, rng) : item.items;
      const secItems: SampledQuestionItem[] = [];
      for (const child of orderedChildren) {
        if (child.type === 'question') {
          const sampled = buildSingleQuestion(child.questionId);
          if (sampled) secItems.push(sampled);
        } else {
          secItems.push(...sampleGroup(child));
        }
      }
      if (secItems.length > 0 || item.title) {
        blocks.push({
          sectionId: item.id,
          title: item.title,
          description: item.description,
          shuffle: item.shuffle,
          items: secItems,
        });
      }
    }
  }

  flushUnsectioned();

  return {
    sections: blocks,
    questions: flatQuestions,
    totalDelivered: flatQuestions.length,
    totalPool: numbering.poolCount,
    hasGroups: numbering.hasGroups,
    hasSections: numbering.hasSections,
  };
}

/**
 * Resolves the entire quiz structure (including every pooled variant) with sub-labels (`3a`, `3b`, ...).
 */
export function buildFullPoolDelivery(
  structure: QuizStructure,
  questionsById: Map<string, QuestionRecord>,
  customPoints: Record<string, number> = {},
): SampledQuizDelivery {
  const numbering = computeQuizNumbering(structure);
  const blocks: SampledSectionBlock[] = [];
  const flatQuestions: SampledQuestionItem[] = [];

  const buildGroupEntry = (
    group: QuizGroupNode,
  ): { group: SampledGroupBlock; items: SampledQuestionItem[] } => {
    const groupNum = numbering.byGroupId[group.id];
    const pts = group.points ?? 1;
    const items: SampledQuestionItem[] = [];
    group.questionIds.forEach((qid, idx) => {
      const q = questionsById.get(qid);
      if (!q) return;
      const qNum = numbering.byQuestionId[qid];
      const item: SampledQuestionItem = {
        question: q,
        displayNumber: qNum?.start ?? 1,
        displayLabel: qNum?.label ?? String(idx + 1),
        points: pts,
        poolMeta: {
          groupId: group.id,
          groupTitle: group.title,
          variantIndex: idx + 1,
          poolSize: group.questionIds.length,
          pickCount: groupNum?.effectivePick ?? sanitizePickCount(group.pickCount),
        },
      };
      items.push(item);
      flatQuestions.push(item);
    });
    return {
      group: {
        groupId: group.id,
        groupTitle: group.title,
        slotLabel: groupNum?.slotLabel ?? '—',
        pickCount: groupNum?.effectivePick ?? sanitizePickCount(group.pickCount),
        poolSize: items.length,
        points: pts,
        items,
      },
      items,
    };
  };

  const buildQuestionEntry = (qid: string): SampledQuestionItem | null => {
    const q = questionsById.get(qid);
    if (!q) return null;
    const qNum = numbering.byQuestionId[qid];
    const item: SampledQuestionItem = {
      question: q,
      displayNumber: qNum?.start ?? flatQuestions.length + 1,
      displayLabel: qNum?.label ?? String(flatQuestions.length + 1),
      points: Object.hasOwn(customPoints, qid) ? customPoints[qid] : 1,
    };
    flatQuestions.push(item);
    return item;
  };

  let pendingItems: SampledQuestionItem[] = [];
  let pendingEntries: NonNullable<SampledSectionBlock['entries']> = [];
  const flushUnsectioned = () => {
    if (pendingItems.length > 0 || pendingEntries.length > 0) {
      blocks.push({
        sectionId: null,
        items: pendingItems,
        entries: pendingEntries,
      });
      pendingItems = [];
      pendingEntries = [];
    }
  };

  for (const item of structure.items) {
    if (item.type === 'question') {
      const qItem = buildQuestionEntry(item.questionId);
      if (qItem) {
        pendingItems.push(qItem);
        pendingEntries.push({ kind: 'question', item: qItem });
      }
    } else if (item.type === 'group') {
      const built = buildGroupEntry(item);
      pendingItems.push(...built.items);
      pendingEntries.push({ kind: 'group', group: built.group });
    } else if (item.type === 'section') {
      flushUnsectioned();
      const secItems: SampledQuestionItem[] = [];
      const secEntries: NonNullable<SampledSectionBlock['entries']> = [];
      for (const child of item.items) {
        if (child.type === 'question') {
          const qItem = buildQuestionEntry(child.questionId);
          if (qItem) {
            secItems.push(qItem);
            secEntries.push({ kind: 'question', item: qItem });
          }
        } else {
          const built = buildGroupEntry(child);
          secItems.push(...built.items);
          secEntries.push({ kind: 'group', group: built.group });
        }
      }
      blocks.push({
        sectionId: item.id,
        title: item.title,
        description: item.description,
        shuffle: item.shuffle,
        items: secItems,
        entries: secEntries,
      });
    }
  }

  flushUnsectioned();

  return {
    sections: blocks,
    questions: flatQuestions,
    totalDelivered: numbering.deliveredCount,
    totalPool: numbering.poolCount,
    hasGroups: numbering.hasGroups,
    hasSections: numbering.hasSections,
  };
}

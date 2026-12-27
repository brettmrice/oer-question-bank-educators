import {
  clearWorkspaceDirty,
  db,
  getActiveWorkspaceScope,
  getCurrentLocalSessionId,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  markWorkspaceDirty,
  type AdaptiveAttemptRecord,
  type QuestionRating,
  type QuizRemixProvenance,
  type QuizWorkspaceRecord,
  type RemixedQuestionRecord,
  type SavedQuestionRecord,
  type SemanticSearchHistoryRecord,
} from '@/lib/db';

export {
  clearWorkspaceDirty,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  markWorkspaceDirty,
};
import {
  addQuestionsToStructure,
  bulkGroupQuestionsInStructure,
  bulkMoveQuestionsToSectionInStructure,
  cloneQuizStructure,
  convertPoolGroupToFixedInStructure,
  findQuestionLocation,
  flattenStructureQuestionIds,
  insertGroupInStructure,
  insertSectionInStructure,
  moveGroupInStructure,
  moveQuestionInStructure,
  moveSectionInStructure,
  normalizeQuizStructure,
  pruneStructureIfFlat,
  removeGroupFromStructure,
  removeQuestionFromStructure,
  removeSectionFromStructure,
  reorderContainerItemInStructure,
  swapQuestionInStructure,
  updateGroupInStructure,
  updateSectionInStructure,
  type QuizAddTarget,
  type QuizContainerRef,
  type QuizStructure,
} from '@/lib/quizStructure';
import { sanitizeCustomPoints } from '@/lib/prebuiltShare';
import { sanitizeExternalHttpsUrl, sanitizeGitHubUrl } from '@/lib/urlSafety';
import type { MarkFilterTag, MarkQueryConstraint } from '@/types/question';

export const NOTE_MAX_LENGTH = 280;

function withLocalSessionStamp<T extends object>(record: T): T {
  if (getActiveWorkspaceScope() !== 'local') {
    return record;
  }
  return {
    ...record,
    localSessionId: getCurrentLocalSessionId(),
  };
}

export function isQuestionMarked(record?: SavedQuestionRecord | null): boolean {
  if (!record) return false;
  return Boolean(
    record.rating === 'good' ||
      record.rating === 'bad' ||
      record.personalNote.trim().length > 0,
  );
}

export function buildMarkQueryConstraint(
  selectedMarks: MarkFilterTag[],
  savedById: Map<string, SavedQuestionRecord>,
): MarkQueryConstraint | undefined {
  if (selectedMarks.length === 0) {
    return undefined;
  }

  const goodIds: string[] = [];
  const badIds: string[] = [];
  const noteIds: string[] = [];
  const allMarkedIds: string[] = [];

  for (const [id, rec] of savedById.entries()) {
    if (!isQuestionMarked(rec)) continue;
    allMarkedIds.push(id);
    if (rec.rating === 'good') goodIds.push(id);
    if (rec.rating === 'bad') badIds.push(id);
    if (rec.personalNote.trim().length > 0) noteIds.push(id);
  }

  const includeSet = new Set<string>();
  if (selectedMarks.includes('good')) goodIds.forEach((id) => includeSet.add(id));
  if (selectedMarks.includes('bad')) badIds.forEach((id) => includeSet.add(id));
  if (selectedMarks.includes('notes')) noteIds.forEach((id) => includeSet.add(id));

  const includeUnmarked = selectedMarks.includes('unmarked');
  return {
    includeIds: Array.from(includeSet),
    includeUnmarked,
    allMarkedIds: includeUnmarked ? allMarkedIds : undefined,
  };
}

export interface BackupStatus {
  unsyncedQuizCount: number;
  unsyncedBookmarkCount: number;
  totalQuizzes: number;
  totalBookmarks: number;
  lastBackupAt: string | null;
  lastGistSyncAt: string | null;
  syncMode: 'local_only' | 'gist_synced';
}

export interface WorkspaceBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  license: 'CC0-1.0';
  activeQuizId: string | null;
  quizzes: QuizWorkspaceRecord[];
  savedQuestions: SavedQuestionRecord[];
  semanticSearchHistory?: SemanticSearchHistoryRecord[];
  remixedQuestions?: RemixedQuestionRecord[];
  adaptiveAttempts?: AdaptiveAttemptRecord[];
}

function createUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `quiz_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function listQuizzes(): Promise<QuizWorkspaceRecord[]> {
  return db.quizzes.orderBy('updatedAt').reverse().toArray();
}

export async function getActiveQuizId(): Promise<string | null> {
  const row = await db.appState.get('activeQuizId');
  return typeof row?.value === 'string' ? row.value : null;
}

export async function setActiveQuizId(quizId: string | null): Promise<void> {
  if (quizId === null) {
    await db.appState.delete('activeQuizId');
  } else {
    await db.appState.put({ key: 'activeQuizId', value: quizId });
  }
}

export class DuplicateQuizNameError extends Error {
  constructor(quizName: string, message?: string) {
    super(message ?? `A quiz named "${quizName}" already exists.`);
    this.name = 'DuplicateQuizNameError';
  }
}

export function normalizeQuizName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function hasDuplicateQuizName(
  quizzes: ReadonlyArray<Pick<QuizWorkspaceRecord, 'id' | 'name'>>,
  candidateName: string,
  excludeQuizId?: string,
): boolean {
  const normalized = normalizeQuizName(candidateName);
  if (!normalized) return false;
  return quizzes.some(
    (q) => q.id !== excludeQuizId && normalizeQuizName(q.name) === normalized,
  );
}

export function makeUniqueQuizName(
  baseName: string,
  existingNames: Iterable<string>,
  options?: { suffixLabel?: string },
): string {
  const used = new Set<string>();
  for (const existing of existingNames) {
    const norm = normalizeQuizName(existing);
    if (norm) used.add(norm);
  }

  const trimmedBase = baseName.trim() || 'Untitled Quiz';
  const label = options?.suffixLabel?.trim();

  if (label) {
    const first = `${trimmedBase} (${label})`;
    if (!used.has(normalizeQuizName(first))) {
      return first;
    }
    let counter = 2;
    while (true) {
      const candidate = `${trimmedBase} (${label} ${counter})`;
      if (!used.has(normalizeQuizName(candidate))) {
        return candidate;
      }
      counter += 1;
    }
  }

  if (!used.has(normalizeQuizName(trimmedBase))) {
    return trimmedBase;
  }
  let counter = 2;
  while (true) {
    const candidate = `${trimmedBase} (${counter})`;
    if (!used.has(normalizeQuizName(candidate))) {
      return candidate;
    }
    counter += 1;
  }
}

function mergeUniqueTopicCodes(
  existing: string[] | undefined,
  incoming: string[] | undefined,
): string[] | undefined {
  const merged = new Set<string>();
  if (existing) {
    for (const t of existing) {
      if (t) merged.add(t);
    }
  }
  if (incoming) {
    for (const t of incoming) {
      if (t) merged.add(t);
    }
  }
  return merged.size > 0 ? Array.from(merged) : undefined;
}

export async function createQuiz(
  name: string,
  description = '',
  options: {
    questionIds?: string[];
    topicCodes?: string[];
    customPoints?: Record<string, number>;
    structure?: QuizStructure;
    tags?: string[];
    sourcePrebuiltId?: string;
    remixedFrom?: QuizRemixProvenance;
    activate?: boolean;
  } = {},
): Promise<QuizWorkspaceRecord> {
  const finalName = name.trim() || 'Untitled Quiz';
  const existingQuizzes = await db.quizzes.toArray();
  if (hasDuplicateQuizName(existingQuizzes, finalName)) {
    throw new DuplicateQuizNameError(finalName);
  }

  const now = new Date().toISOString();
  const normalizedStructure = options.structure
    ? normalizeQuizStructure(options.questionIds ?? [], options.structure)
    : undefined;
  const dedupedIds = normalizedStructure
    ? flattenStructureQuestionIds(normalizedStructure)
    : Array.from(new Set(options.questionIds ?? []));
  const prunedStructure = normalizedStructure
    ? pruneStructureIfFlat(normalizedStructure)
    : undefined;

  const mergedTopicCodes = mergeUniqueTopicCodes(undefined, options.topicCodes);
  const record: QuizWorkspaceRecord = withLocalSessionStamp({
    id: createUuid(),
    name: finalName,
    description: description.trim(),
    createdAt: now,
    updatedAt: now,
    questionIds: dedupedIds,
    ...(mergedTopicCodes ? { topicCodes: mergedTopicCodes } : {}),
    customPoints: { ...options.customPoints },
    ...(prunedStructure ? { structure: prunedStructure } : {}),
    tags: options.tags ? [...options.tags] : undefined,
    sourcePrebuiltId: options.sourcePrebuiltId,
    remixedFrom: options.remixedFrom,
  });
  await db.quizzes.put(record);
  if (options.activate !== false) {
    await setActiveQuizId(record.id);
  }
  await markWorkspaceDirty();
  return record;
}

export async function renameQuiz(
  quizId: string,
  name: string,
  description?: string,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;
  const nextName = name.trim() || existing.name;
  const nextDescription = description !== undefined ? description.trim() : existing.description;
  if (nextName === existing.name && nextDescription === existing.description) {
    return existing;
  }
  const existingQuizzes = await db.quizzes.toArray();
  if (hasDuplicateQuizName(existingQuizzes, nextName, quizId)) {
    throw new DuplicateQuizNameError(nextName);
  }

  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    name: nextName,
    description: nextDescription,
    updatedAt: new Date().toISOString(),
  });
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return updated;
}

export async function duplicateQuiz(
  quizId: string,
  newName?: string,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;
  let targetName = newName;
  if (targetName === undefined) {
    const existingQuizzes = await db.quizzes.toArray();
    targetName = makeUniqueQuizName(
      existing.name,
      existingQuizzes.map((q) => q.name),
      { suffixLabel: 'Copy' },
    );
  }
  return createQuiz(targetName, existing.description, {
    questionIds: existing.questionIds,
    topicCodes: existing.topicCodes,
    customPoints: existing.customPoints,
    structure: cloneQuizStructure(existing.structure),
    tags: existing.tags,
    sourcePrebuiltId: existing.sourcePrebuiltId,
    remixedFrom: existing.remixedFrom,
    activate: true,
  });
}

export async function deleteQuiz(quizId: string): Promise<void> {
  await db.quizzes.delete(quizId);
  const active = await getActiveQuizId();
  if (active === quizId) {
    const remaining = await listQuizzes();
    await setActiveQuizId(remaining[0]?.id ?? null);
  }
  const linkedEntries = await db.semanticSearchHistory
    .where('linkedQuizIds')
    .equals(quizId)
    .toArray();
  if (linkedEntries.length > 0) {
    await db.semanticSearchHistory.bulkPut(
      linkedEntries.map((entry) => ({
        ...entry,
        linkedQuizIds: (entry.linkedQuizIds ?? []).filter((id) => id !== quizId),
      })),
    );
  }
  await markWorkspaceDirty();
}

export async function addQuestionsToQuiz(
  quizId: string,
  questionIds: string[],
  target?: QuizAddTarget,
  topicCodes?: string[],
): Promise<{ addedCount: number; quiz: QuizWorkspaceRecord | null }> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return { addedCount: 0, quiz: null };

  const currentSet = new Set(existing.questionIds);
  const uniqueIncoming = Array.from(new Set(questionIds.filter(Boolean)));
  const toAdd = uniqueIncoming.filter((id) => !currentSet.has(id));
  const hasExplicitTarget = Boolean(target?.sectionId || target?.groupId || target?.index !== undefined);

  if (toAdd.length === 0 && !hasExplicitTarget) {
    return { addedCount: 0, quiz: existing };
  }

  const mergedTopicCodes = mergeUniqueTopicCodes(existing.topicCodes, topicCodes);

  if (existing.structure || hasExplicitTarget) {
    const base = normalizeQuizStructure(existing.questionIds, existing.structure);
    const nextStructure = addQuestionsToStructure(base, uniqueIncoming, target);
    const nextQuestionIds = flattenStructureQuestionIds(nextStructure);
    const prunedStructure = pruneStructureIfFlat(nextStructure);

    const updated: QuizWorkspaceRecord = withLocalSessionStamp({
      ...existing,
      questionIds: nextQuestionIds,
      ...(mergedTopicCodes ? { topicCodes: mergedTopicCodes } : {}),
      updatedAt: new Date().toISOString(),
    });
    if (prunedStructure) {
      updated.structure = prunedStructure;
    } else {
      delete updated.structure;
    }
    await db.quizzes.put(updated);
    await markWorkspaceDirty();
    return { addedCount: toAdd.length, quiz: updated };
  }

  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    questionIds: [...existing.questionIds, ...toAdd],
    ...(mergedTopicCodes ? { topicCodes: mergedTopicCodes } : {}),
    updatedAt: new Date().toISOString(),
  });
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return { addedCount: toAdd.length, quiz: updated };
}

/**
 * Silently backfills `topicCodes` on legacy quiz records without bumping `updatedAt`
 * so merely opening an older quiz does not create unsynced backup noise.
 */
export async function recordQuizTopicCodes(
  quizId: string,
  topicCodes: string[],
): Promise<void> {
  if (topicCodes.length === 0) return;
  const existing = await db.quizzes.get(quizId);
  if (!existing) return;
  const merged = mergeUniqueTopicCodes(existing.topicCodes, topicCodes);
  if (!merged) return;
  const prevLen = existing.topicCodes?.length ?? 0;
  if (merged.length === prevLen) return;
  await db.quizzes.put({
    ...existing,
    topicCodes: merged,
  });
}

export async function removeQuestionFromQuiz(
  quizId: string,
  questionId: string,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;

  const nextPoints = { ...existing.customPoints };
  delete nextPoints[questionId];

  if (existing.structure) {
    const base = normalizeQuizStructure(existing.questionIds, existing.structure);
    const nextStructure = removeQuestionFromStructure(base, questionId);
    const pruned = pruneStructureIfFlat(nextStructure);
    const updated: QuizWorkspaceRecord = withLocalSessionStamp({
      ...existing,
      questionIds: flattenStructureQuestionIds(nextStructure),
      customPoints: nextPoints,
      updatedAt: new Date().toISOString(),
    });
    if (pruned) {
      updated.structure = pruned;
    } else {
      delete updated.structure;
    }
    await db.quizzes.put(updated);
    await markWorkspaceDirty();
    return updated;
  }

  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    questionIds: existing.questionIds.filter((id) => id !== questionId),
    customPoints: nextPoints,
    updatedAt: new Date().toISOString(),
  });
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return updated;
}

export async function reorderQuizQuestion(
  quizId: string,
  fromIndex: number,
  toIndex: number,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= existing.questionIds.length ||
    toIndex >= existing.questionIds.length ||
    fromIndex === toIndex
  ) {
    return existing;
  }

  if (existing.structure) {
    const base = normalizeQuizStructure(existing.questionIds, existing.structure);
    const fromId = existing.questionIds[fromIndex];
    const toId = existing.questionIds[toIndex];
    const fromLoc = findQuestionLocation(base, fromId);
    const toLoc = findQuestionLocation(base, toId);
    if (fromLoc && toLoc) {
      let nextStructure = base;
      const sameContainer =
        fromLoc.container.type === toLoc.container.type &&
        fromLoc.sectionId === toLoc.sectionId &&
        fromLoc.groupId === toLoc.groupId;
      if (sameContainer) {
        nextStructure = reorderContainerItemInStructure(
          base,
          fromLoc.container,
          fromLoc.index,
          toLoc.index,
        );
      } else {
        nextStructure = moveQuestionInStructure(base, fromId, {
          sectionId: toLoc.sectionId,
          groupId: toLoc.groupId,
          index: toLoc.index,
        });
      }
      const pruned = pruneStructureIfFlat(nextStructure);
      const updated: QuizWorkspaceRecord = withLocalSessionStamp({
        ...existing,
        questionIds: flattenStructureQuestionIds(nextStructure),
        updatedAt: new Date().toISOString(),
      });
      if (pruned) {
        updated.structure = pruned;
      } else {
        delete updated.structure;
      }
      await db.quizzes.put(updated);
      await markWorkspaceDirty();
      return updated;
    }
  }

  const nextIds = [...existing.questionIds];
  const [moved] = nextIds.splice(fromIndex, 1);
  nextIds.splice(toIndex, 0, moved);

  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    questionIds: nextIds,
    updatedAt: new Date().toISOString(),
  });
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return updated;
}

export async function swapQuizQuestion(
  quizId: string,
  oldQuestionId: string,
  newQuestionId: string,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;
  const idx = existing.questionIds.indexOf(oldQuestionId);
  if (idx === -1 || oldQuestionId === newQuestionId) return existing;

  const nextPoints = { ...existing.customPoints };
  if (nextPoints[oldQuestionId] !== undefined) {
    nextPoints[newQuestionId] = nextPoints[oldQuestionId];
    delete nextPoints[oldQuestionId];
  }

  if (existing.structure) {
    const base = normalizeQuizStructure(existing.questionIds, existing.structure);
    const nextStructure = swapQuestionInStructure(base, oldQuestionId, newQuestionId);
    const pruned = pruneStructureIfFlat(nextStructure);
    const updated: QuizWorkspaceRecord = withLocalSessionStamp({
      ...existing,
      questionIds: flattenStructureQuestionIds(nextStructure),
      customPoints: nextPoints,
      updatedAt: new Date().toISOString(),
    });
    if (pruned) {
      updated.structure = pruned;
    } else {
      delete updated.structure;
    }
    await db.quizzes.put(updated);
    await markWorkspaceDirty();
    return updated;
  }

  const nextIds = existing.questionIds.filter(
    (id, i) => i === idx || id !== newQuestionId,
  );
  const replacedIdx = nextIds.indexOf(oldQuestionId);
  if (replacedIdx !== -1) {
    nextIds[replacedIdx] = newQuestionId;
  }

  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    questionIds: nextIds,
    customPoints: nextPoints,
    updatedAt: new Date().toISOString(),
  });
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return updated;
}

async function applyQuizStructureUpdate(
  quizId: string,
  mutator: (structure: QuizStructure, existing: QuizWorkspaceRecord) => QuizStructure,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;

  const base = normalizeQuizStructure(existing.questionIds, existing.structure);
  const nextStructure = mutator(base, existing);
  const nextQuestionIds = flattenStructureQuestionIds(nextStructure);
  const nextQuestionIdSet = new Set(nextQuestionIds);
  const removedIds = existing.questionIds.filter((id) => !nextQuestionIdSet.has(id));

  const nextPoints = { ...existing.customPoints };
  for (const rid of removedIds) {
    delete nextPoints[rid];
  }

  const pruned = pruneStructureIfFlat(nextStructure);
  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    questionIds: nextQuestionIds,
    customPoints: nextPoints,
    updatedAt: new Date().toISOString(),
  });
  if (pruned) {
    updated.structure = pruned;
  } else {
    delete updated.structure;
  }
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return updated;
}

export async function addQuizSection(
  quizId: string,
  options: { title?: string; description?: string; shuffle?: boolean; insertAt?: number } = {},
): Promise<{ quiz: QuizWorkspaceRecord | null; sectionId: string | null }> {
  let createdSectionId: string | null = null;
  const quiz = await applyQuizStructureUpdate(quizId, (structure) => {
    const res = insertSectionInStructure(structure, options);
    createdSectionId = res.sectionId;
    return res.structure;
  });
  return { quiz, sectionId: createdSectionId };
}

export async function updateQuizSection(
  quizId: string,
  sectionId: string,
  patch: { title?: string; description?: string; shuffle?: boolean },
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    updateSectionInStructure(structure, sectionId, patch),
  );
}

export async function deleteQuizSection(
  quizId: string,
  sectionId: string,
  mode: 'keep_items' | 'delete_items' = 'keep_items',
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    removeSectionFromStructure(structure, sectionId, mode),
  );
}

export async function addQuizGroup(
  quizId: string,
  options: {
    sectionId?: string | null;
    title?: string;
    pickCount?: number;
    points?: number;
    questionIds?: string[];
    insertAt?: number;
  } = {},
): Promise<{ quiz: QuizWorkspaceRecord | null; groupId: string | null }> {
  let createdGroupId: string | null = null;
  const quiz = await applyQuizStructureUpdate(quizId, (structure) => {
    const res = insertGroupInStructure(structure, options);
    createdGroupId = res.groupId;
    return res.structure;
  });
  return { quiz, groupId: createdGroupId };
}

export async function updateQuizGroup(
  quizId: string,
  groupId: string,
  patch: { title?: string; pickCount?: number; points?: number },
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    updateGroupInStructure(structure, groupId, patch),
  );
}

export async function convertPoolGroupToFixed(
  quizId: string,
  groupId: string,
  questionIds: ReadonlyArray<string>,
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    convertPoolGroupToFixedInStructure(structure, groupId, questionIds),
  );
}

export async function deleteQuizGroup(
  quizId: string,
  groupId: string,
  mode: 'keep_items' | 'delete_items' = 'keep_items',
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    removeGroupFromStructure(structure, groupId, mode),
  );
}

export async function moveQuizQuestion(
  quizId: string,
  questionId: string,
  target: { sectionId?: string | null; groupId?: string | null; index?: number },
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    moveQuestionInStructure(structure, questionId, target),
  );
}

export async function moveQuizGroup(
  quizId: string,
  groupId: string,
  targetSectionId: string | null,
  targetIndex?: number,
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    moveGroupInStructure(structure, groupId, targetSectionId, targetIndex),
  );
}

export async function moveQuizSection(
  quizId: string,
  sectionId: string,
  toIndex: number,
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    moveSectionInStructure(structure, sectionId, toIndex),
  );
}

export async function reorderQuizContainerItem(
  quizId: string,
  container: QuizContainerRef,
  fromIndex: number,
  toIndex: number,
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    reorderContainerItemInStructure(structure, container, fromIndex, toIndex),
  );
}

export async function bulkGroupQuizQuestions(
  quizId: string,
  questionIds: string[],
  options: { title?: string; pickCount?: number; points?: number; sectionId?: string | null } = {},
): Promise<{ quiz: QuizWorkspaceRecord | null; groupId: string | null }> {
  let createdGroupId: string | null = null;
  const quiz = await applyQuizStructureUpdate(quizId, (structure) => {
    const res = bulkGroupQuestionsInStructure(structure, questionIds, options);
    createdGroupId = res.groupId;
    return res.structure;
  });
  return { quiz, groupId: createdGroupId };
}

export async function bulkMoveQuizQuestionsToSection(
  quizId: string,
  questionIds: string[],
  targetSectionId: string | null,
): Promise<QuizWorkspaceRecord | null> {
  return applyQuizStructureUpdate(quizId, (structure) =>
    bulkMoveQuestionsToSectionInStructure(structure, questionIds, targetSectionId),
  );
}

export async function setQuestionPoints(
  quizId: string,
  questionId: string,
  points: number,
): Promise<QuizWorkspaceRecord | null> {
  const existing = await db.quizzes.get(quizId);
  if (!existing) return null;
  const clamped = Number.isFinite(points) && points > 0 ? Math.round(points * 100) / 100 : 1;

  const updated: QuizWorkspaceRecord = withLocalSessionStamp({
    ...existing,
    customPoints: { ...existing.customPoints, [questionId]: clamped },
    updatedAt: new Date().toISOString(),
  });
  await db.quizzes.put(updated);
  await markWorkspaceDirty();
  return updated;
}

export async function listSavedQuestions(): Promise<SavedQuestionRecord[]> {
  return db.savedQuestions.orderBy('bookmarkedAt').reverse().toArray();
}

export async function toggleSavedQuestion(questionId: string): Promise<boolean> {
  const existing = await db.savedQuestions.get(questionId);
  if (existing) {
    await db.savedQuestions.delete(questionId);
    await markWorkspaceDirty();
    return false;
  }
  await db.savedQuestions.put(
    withLocalSessionStamp({
      questionId,
      bookmarkedAt: new Date().toISOString(),
      personalNote: '',
    }),
  );
  await markWorkspaceDirty();
  return true;
}

export async function updateSavedNote(
  questionId: string,
  personalNote: string,
): Promise<void> {
  const existing = await db.savedQuestions.get(questionId);
  const now = new Date().toISOString();
  await db.savedQuestions.put(
    withLocalSessionStamp({
      ...existing,
      questionId,
      bookmarkedAt: existing?.bookmarkedAt ?? now,
      updatedAt: now,
      personalNote: personalNote.slice(0, NOTE_MAX_LENGTH),
      rating: existing?.rating ?? null,
    }),
  );
  await markWorkspaceDirty();
}

export async function updateQuestionMark(
  questionId: string,
  patch: {
    rating?: QuestionRating | null;
    personalNote?: string;
  },
): Promise<SavedQuestionRecord | null> {
  const existing = await db.savedQuestions.get(questionId);
  const now = new Date().toISOString();
  const next: SavedQuestionRecord = withLocalSessionStamp({
    ...existing,
    questionId,
    bookmarkedAt: existing?.bookmarkedAt ?? now,
    updatedAt: now,
    personalNote: (patch.personalNote !== undefined
      ? patch.personalNote
      : existing?.personalNote ?? ''
    ).slice(0, NOTE_MAX_LENGTH),
    rating: patch.rating !== undefined ? patch.rating : existing?.rating ?? null,
  });

  if (!isQuestionMarked(next)) {
    await db.savedQuestions.delete(questionId);
    await markWorkspaceDirty();
    return null;
  }

  await db.savedQuestions.put(next);
  await markWorkspaceDirty();
  return next;
}

export async function getBackupStatus(preloaded?: {
  quizzes?: QuizWorkspaceRecord[];
  savedQuestions?: SavedQuestionRecord[];
}): Promise<BackupStatus> {
  const [quizzes, bookmarks, backupRow, gistRow] = await Promise.all([
    preloaded?.quizzes !== undefined ? Promise.resolve(preloaded.quizzes) : db.quizzes.toArray(),
    preloaded?.savedQuestions !== undefined
      ? Promise.resolve(preloaded.savedQuestions)
      : db.savedQuestions.toArray(),
    db.appState.get('lastBackupAt'),
    db.appState.get('lastGistSyncAt'),
  ]);

  const lastBackupAt = typeof backupRow?.value === 'string' ? backupRow.value : null;
  const lastGistSyncAt = typeof gistRow?.value === 'string' ? gistRow.value : null;

  const latestSafeMs = Math.max(
    lastBackupAt ? Date.parse(lastBackupAt) : 0,
    lastGistSyncAt ? Date.parse(lastGistSyncAt) : 0,
  );

  const unsyncedQuizCount = quizzes.filter(
    (q) => Date.parse(q.updatedAt) > latestSafeMs,
  ).length;
  const unsyncedBookmarkCount = bookmarks.filter(
    (b) => Date.parse(b.updatedAt ?? b.bookmarkedAt) > latestSafeMs,
  ).length;

  return {
    unsyncedQuizCount,
    unsyncedBookmarkCount,
    totalQuizzes: quizzes.length,
    totalBookmarks: bookmarks.length,
    lastBackupAt,
    lastGistSyncAt,
    syncMode: lastGistSyncAt ? 'gist_synced' : 'local_only',
  };
}

export async function listSemanticSearchHistory(): Promise<SemanticSearchHistoryRecord[]> {
  return db.semanticSearchHistory.orderBy('timestamp').reverse().toArray();
}

const MAX_UNLOCKED_SEARCH_HISTORY = 200;

export async function upsertSemanticSearchHistory(
  entry: SemanticSearchHistoryRecord,
): Promise<void> {
  await db.semanticSearchHistory.put(withLocalSessionStamp(entry));
  const totalCount = await db.semanticSearchHistory.count();
  if (totalCount > MAX_UNLOCKED_SEARCH_HISTORY) {
    const unlockedUnlinked = await db.semanticSearchHistory
      .orderBy('timestamp')
      .reverse()
      .filter((item) => !item.locked && !(item.linkedQuizIds && item.linkedQuizIds.length > 0))
      .toArray();
    if (unlockedUnlinked.length > MAX_UNLOCKED_SEARCH_HISTORY) {
      const toDelete = unlockedUnlinked.slice(MAX_UNLOCKED_SEARCH_HISTORY).map((item) => item.id);
      await db.semanticSearchHistory.bulkDelete(toDelete);
    }
  }
  await markWorkspaceDirty();
}

export async function deleteSemanticSearchHistory(id: string): Promise<void> {
  const existing = await db.semanticSearchHistory.get(id);
  if (existing?.locked) return;
  await db.semanticSearchHistory.delete(id);
  await markWorkspaceDirty();
}

export async function clearUnlockedSemanticSearchHistory(): Promise<void> {
  const unlocked = await db.semanticSearchHistory
    .filter((item) => !item.locked)
    .toArray();
  if (unlocked.length > 0) {
    await db.semanticSearchHistory.bulkDelete(unlocked.map((item) => item.id));
    await markWorkspaceDirty();
  }
}

export function exportSingleQuizJson(quiz: QuizWorkspaceRecord): string {
  const payload: WorkspaceBackupPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    license: 'CC0-1.0',
    activeQuizId: quiz.id,
    quizzes: [quiz],
    savedQuestions: [],
  };
  return JSON.stringify(payload, null, 2);
}

export async function exportWorkspacePayload(): Promise<WorkspaceBackupPayload> {
  const [quizzes, savedQuestions, activeQuizId, semanticSearchHistory, remixedQuestions, adaptiveAttempts] =
    await Promise.all([
      listQuizzes(),
      listSavedQuestions(),
      getActiveQuizId(),
      listSemanticSearchHistory(),
      db.remixedQuestions.toArray(),
      db.adaptiveAttempts.toArray(),
    ]);
  const exportedAt = new Date().toISOString();

  return {
    schemaVersion: 1,
    exportedAt,
    license: 'CC0-1.0',
    activeQuizId,
    quizzes,
    savedQuestions,
    semanticSearchHistory,
    remixedQuestions,
    adaptiveAttempts,
  };
}

export async function exportWorkspaceBackupJson(): Promise<string> {
  const payload = await exportWorkspacePayload();
  await db.appState.put({ key: 'lastBackupAt', value: payload.exportedAt });
  return JSON.stringify(payload, null, 2);
}

const MAX_BACKUP_JSON_CHARS = 15 * 1024 * 1024;
const MAX_BACKUP_QUIZZES = 500;
const MAX_BACKUP_BOOKMARKS = 20_000;
const MAX_BACKUP_REMIXES = 5_000;
const MAX_BACKUP_SEARCH_HISTORY = 2_000;
const MAX_BACKUP_ADAPTIVE_ATTEMPTS = 1_000;

function sanitizeQuizRemixProvenance(
  provenance: QuizRemixProvenance | undefined,
): QuizRemixProvenance | undefined {
  if (!provenance || typeof provenance !== 'object') return undefined;
  const safeShareUrl = sanitizeExternalHttpsUrl(provenance.shareUrl, undefined, {
    allowLocalhostHttp: true,
  });
  return {
    ...provenance,
    ...(safeShareUrl ? { shareUrl: safeShareUrl } : { shareUrl: undefined }),
  };
}

function sanitizeImportedRemixedQuestion(
  raw: RemixedQuestionRecord,
): RemixedQuestionRecord | null {
  if (!raw || typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (!raw.question || typeof raw.question !== 'object') return null;
  const q = raw.question;
  if (typeof q.id !== 'string' || !q.id.trim()) return null;

  const safeDifficulty =
    typeof q.difficulty === 'number' && Number.isFinite(q.difficulty)
      ? Math.min(10, Math.max(1, Math.round(q.difficulty)))
      : 5;
  const safeOptions = Array.isArray(q.options)
    ? q.options
        .filter((opt) => opt && typeof opt === 'object')
        .map((opt) => ({
          label: typeof opt.label === 'string' ? opt.label : '',
          text: typeof opt.text === 'string' ? opt.text : '',
          weight:
            typeof opt.weight === 'number' && Number.isFinite(opt.weight)
              ? Math.min(100, Math.max(0, opt.weight))
              : 0,
          feedback: typeof opt.feedback === 'string' ? opt.feedback : '',
        }))
    : [];
  const str = (val: unknown, fallback = ''): string => (typeof val === 'string' ? val : fallback);
  const safeIssueUrl = sanitizeGitHubUrl(raw.submittedIssueUrl);

  return {
    ...raw,
    submittedIssueUrl: safeIssueUrl ?? undefined,
    question: {
      ...q,
      displayId: str(q.displayId),
      disciplineCode: str(q.disciplineCode),
      disciplineName: str(q.disciplineName),
      topicCode: str(q.topicCode),
      topicName: str(q.topicName),
      bloomLevel: str(q.bloomLevel),
      ascpPath: str(q.ascpPath),
      objective: str(q.objective),
      questionText: str(q.questionText),
      hint: str(q.hint),
      difficulty: safeDifficulty,
      options: safeOptions,
    },
  };
}

export async function importWorkspaceBackupJson(
  jsonText: string,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{ importedQuizzes: number; importedBookmarks: number }> {
  if (jsonText.length > MAX_BACKUP_JSON_CHARS) {
    throw new Error('Invalid MLS OER backup JSON: payload exceeds 15 MB limit.');
  }
  const parsed = JSON.parse(jsonText) as Partial<WorkspaceBackupPayload>;
  return importWorkspacePayload(parsed, mode);
}

export async function importWorkspacePayload(
  parsed: Partial<WorkspaceBackupPayload>,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{ importedQuizzes: number; importedBookmarks: number }> {
  if (!parsed || !Array.isArray(parsed.quizzes)) {
    throw new Error('Invalid MLS OER backup JSON: missing quizzes array.');
  }
  const rawQuizzes = parsed.quizzes.slice(0, MAX_BACKUP_QUIZZES);
  const bookmarks = (Array.isArray(parsed.savedQuestions) ? parsed.savedQuestions : []).slice(
    0,
    MAX_BACKUP_BOOKMARKS,
  );
  const searchHistory = (
    Array.isArray(parsed.semanticSearchHistory) ? parsed.semanticSearchHistory : []
  ).slice(0, MAX_BACKUP_SEARCH_HISTORY);
  const remixes = (Array.isArray(parsed.remixedQuestions) ? parsed.remixedQuestions : []).slice(
    0,
    MAX_BACKUP_REMIXES,
  );
  const adaptiveAttempts = (
    Array.isArray(parsed.adaptiveAttempts) ? parsed.adaptiveAttempts : []
  ).slice(0, MAX_BACKUP_ADAPTIVE_ATTEMPTS);
  const now = new Date().toISOString();

  let importedQuizzesCount = 0;
  let importedBookmarksCount = 0;

  await db.transaction(
    'rw',
    [
      db.quizzes,
      db.savedQuestions,
      db.semanticSearchHistory,
      db.remixedQuestions,
      db.adaptiveAttempts,
      db.appState,
    ],
    async () => {
      const quizzesToPut: QuizWorkspaceRecord[] = [];
      if (mode === 'replace') {
        await db.quizzes.clear();
        await db.savedQuestions.clear();
        await db.semanticSearchHistory.clear();
        if (parsed.remixedQuestions !== undefined) {
          await db.remixedQuestions.clear();
        }
        if (parsed.adaptiveAttempts !== undefined) {
          await db.adaptiveAttempts.clear();
        }
        for (const quiz of rawQuizzes) {
          if (!quiz?.id || !quiz?.name || !Array.isArray(quiz.questionIds)) continue;
          const normalizedFull = quiz.structure
            ? normalizeQuizStructure(
                quiz.questionIds.filter((id): id is string => typeof id === 'string'),
                quiz.structure,
              )
            : undefined;
          const flattenedIds = normalizedFull
            ? flattenStructureQuestionIds(normalizedFull)
            : Array.from(new Set(quiz.questionIds.filter((id): id is string => typeof id === 'string')));
          const prunedStructure = normalizedFull ? pruneStructureIfFlat(normalizedFull) : undefined;
          const safeProv = sanitizeQuizRemixProvenance(quiz.remixedFrom);
          const recordToPut: QuizWorkspaceRecord = {
            ...withLocalSessionStamp(quiz),
            questionIds: flattenedIds,
            customPoints: sanitizeCustomPoints(quiz.customPoints) ?? {},
            ...(safeProv ? { remixedFrom: safeProv } : {}),
          };
          if (!safeProv) {
            delete recordToPut.remixedFrom;
          }
          if (prunedStructure) {
            recordToPut.structure = prunedStructure;
          } else {
            delete recordToPut.structure;
          }
          quizzesToPut.push(recordToPut);
        }
      } else {
        const existingQuizzes = await db.quizzes.toArray();
        const existingById = new Map(existingQuizzes.map((q) => [q.id, q] as const));
        const nameOwnerByNorm = new Map<string, string>();
        const allNames: string[] = [];
        for (const q of existingQuizzes) {
          nameOwnerByNorm.set(normalizeQuizName(q.name), q.id);
          allNames.push(q.name);
        }

        for (const quiz of rawQuizzes) {
          if (!quiz?.id || !quiz?.name || !Array.isArray(quiz.questionIds)) continue;
          const prevOwner = existingById.get(quiz.id);
          if (prevOwner) {
            const prevNorm = normalizeQuizName(prevOwner.name);
            if (nameOwnerByNorm.get(prevNorm) === quiz.id) {
              nameOwnerByNorm.delete(prevNorm);
            }
          }
          const desiredNorm = normalizeQuizName(quiz.name);
          const ownerId = nameOwnerByNorm.get(desiredNorm);
          const resolvedName =
            ownerId !== undefined && ownerId !== quiz.id
              ? makeUniqueQuizName(quiz.name, allNames)
              : quiz.name;

          const normalizedFull = quiz.structure
            ? normalizeQuizStructure(quiz.questionIds, quiz.structure)
            : undefined;
          const flattenedIds = normalizedFull
            ? flattenStructureQuestionIds(normalizedFull)
            : Array.from(new Set(quiz.questionIds));
          const prunedStructure = normalizedFull ? pruneStructureIfFlat(normalizedFull) : undefined;
          const safeProv = sanitizeQuizRemixProvenance(quiz.remixedFrom);
          const recordToPut: QuizWorkspaceRecord = {
            ...withLocalSessionStamp(quiz),
            name: resolvedName,
            questionIds: flattenedIds,
            customPoints: sanitizeCustomPoints(quiz.customPoints) ?? {},
            ...(safeProv ? { remixedFrom: safeProv } : {}),
          };
          if (prunedStructure) {
            recordToPut.structure = prunedStructure;
          } else {
            delete recordToPut.structure;
          }
          quizzesToPut.push(recordToPut);
          existingById.set(recordToPut.id, recordToPut);
          nameOwnerByNorm.set(normalizeQuizName(resolvedName), recordToPut.id);
          allNames.push(resolvedName);
        }
      }
      if (quizzesToPut.length > 0) {
        await db.quizzes.bulkPut(quizzesToPut);
      }
      importedQuizzesCount = quizzesToPut.length;

      const bookmarksToPut: SavedQuestionRecord[] = [];
      for (const bm of bookmarks) {
        if (!bm || typeof bm.questionId !== 'string' || !bm.questionId.trim()) continue;
        const safeRating: QuestionRating | null =
          bm.rating === 'good' || bm.rating === 'bad' ? bm.rating : null;
        const safeNote =
          typeof bm.personalNote === 'string'
            ? bm.personalNote.trim().slice(0, NOTE_MAX_LENGTH)
            : '';
        bookmarksToPut.push({
          questionId: bm.questionId.trim(),
          bookmarkedAt:
            typeof bm.bookmarkedAt === 'string' && bm.bookmarkedAt.trim()
              ? bm.bookmarkedAt
              : now,
          ...(typeof bm.updatedAt === 'string' && bm.updatedAt.trim()
            ? { updatedAt: bm.updatedAt }
            : {}),
          personalNote: safeNote,
          rating: safeRating,
          ...(typeof bm.localSessionId === 'string' ? { localSessionId: bm.localSessionId } : {}),
          ...(typeof bm.importedFromLocalAt === 'string'
            ? { importedFromLocalAt: bm.importedFromLocalAt }
            : {}),
          ...(typeof bm.importBatchId === 'string' ? { importBatchId: bm.importBatchId } : {}),
        });
      }
      if (bookmarksToPut.length > 0) {
        await db.savedQuestions.bulkPut(bookmarksToPut);
      }
      importedBookmarksCount = bookmarksToPut.length;

      const historyToPut: SemanticSearchHistoryRecord[] = [];
      for (const entry of searchHistory) {
        if (
          !entry ||
          typeof entry.id !== 'string' ||
          !entry.id.trim() ||
          typeof entry.prompt !== 'string' ||
          !entry.prompt.trim() ||
          !entry.filters ||
          typeof entry.filters !== 'object' ||
          Array.isArray(entry.filters)
        ) {
          continue;
        }
        historyToPut.push({
          id: entry.id.trim(),
          ...(entry.kind === 'keyword' || entry.kind === 'semantic' ? { kind: entry.kind } : {}),
          prompt: entry.prompt.slice(0, 500),
          resultCount:
            typeof entry.resultCount === 'number' &&
            Number.isFinite(entry.resultCount) &&
            entry.resultCount >= 0
              ? Math.floor(entry.resultCount)
              : 0,
          filters: entry.filters,
          activeSemanticShards: Array.isArray(entry.activeSemanticShards)
            ? entry.activeSemanticShards
                .filter((s): s is string => typeof s === 'string')
                .slice(0, 200)
            : [],
          timestamp:
            typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
              ? entry.timestamp
              : Date.now(),
          ...(typeof entry.locked === 'boolean' ? { locked: entry.locked } : {}),
          ...(Array.isArray(entry.linkedQuizIds)
            ? {
                linkedQuizIds: entry.linkedQuizIds
                  .filter((id): id is string => typeof id === 'string')
                  .slice(0, 200),
              }
            : {}),
          ...(typeof entry.note === 'string'
            ? { note: entry.note.trim().slice(0, NOTE_MAX_LENGTH) }
            : {}),
          ...(typeof entry.localSessionId === 'string'
            ? { localSessionId: entry.localSessionId }
            : {}),
          ...(typeof entry.importedFromLocalAt === 'string'
            ? { importedFromLocalAt: entry.importedFromLocalAt }
            : {}),
          ...(typeof entry.importBatchId === 'string' ? { importBatchId: entry.importBatchId } : {}),
        });
      }
      if (historyToPut.length > 0) {
        await db.semanticSearchHistory.bulkPut(historyToPut);
      }

      const remixesToPut = remixes
        .map(sanitizeImportedRemixedQuestion)
        .filter((r): r is RemixedQuestionRecord => r !== null);
      if (remixesToPut.length > 0) {
        await db.remixedQuestions.bulkPut(remixesToPut);
      }

      const adaptiveToPut = adaptiveAttempts.filter((a) => Boolean(a?.id && a?.catalogId));
      if (adaptiveToPut.length > 0) {
        await db.adaptiveAttempts.bulkPut(adaptiveToPut);
      }

      if (parsed.activeQuizId && quizzesToPut.some((q) => q.id === parsed.activeQuizId)) {
        const existingActive = await db.appState.get('activeQuizId');
        if (mode === 'replace' || !existingActive?.value) {
          await db.appState.put({ key: 'activeQuizId', value: parsed.activeQuizId });
        }
      }
      await db.appState.put({ key: 'lastBackupAt', value: now });
      if (mode === 'replace') {
        await clearWorkspaceDirty();
      } else if (
        importedQuizzesCount > 0 ||
        importedBookmarksCount > 0 ||
        historyToPut.length > 0 ||
        remixesToPut.length > 0 ||
        adaptiveToPut.length > 0
      ) {
        await markWorkspaceDirty();
      }
    },
  );

  return {
    importedQuizzes: importedQuizzesCount,
    importedBookmarks: importedBookmarksCount,
  };
}

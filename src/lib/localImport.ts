import {
  getActiveDb,
  getActiveWorkspaceScope,
  getCurrentLocalSessionId,
  localDb,
  type AdaptiveAttemptRecord,
  type QuizWorkspaceRecord,
  type RemixedQuestionRecord,
  type SavedQuestionRecord,
  type SemanticSearchHistoryRecord,
} from '@/lib/db';
import { makeUniqueQuizName, normalizeQuizName } from '@/lib/quizStore';

const LAST_LOCAL_IMPORT_BATCH_KEY = 'lastLocalImportBatch';

export interface LocalGuestSnapshot {
  currentSessionId: string;
  quizzes: QuizWorkspaceRecord[];
  savedQuestions: SavedQuestionRecord[];
  remixedQuestions: RemixedQuestionRecord[];
  semanticSearchHistory: SemanticSearchHistoryRecord[];
  adaptiveAttempts: AdaptiveAttemptRecord[];
  totalCount: number;
  currentSessionCount: number;
  earlierSessionCount: number;
}

export interface LocalImportSelection {
  quizIds: string[];
  savedQuestionIds: string[];
  remixIds: string[];
  searchHistoryIds: string[];
  adaptiveAttemptIds: string[];
  clearImportedFromLocal: boolean;
}

export interface LocalImportResult {
  importBatchId: string;
  importedAt: string;
  importedQuizzes: number;
  importedBookmarks: number;
  importedRemixes: number;
  importedSearchHistory: number;
  importedAdaptiveAttempts: number;
}

export interface LastLocalImportBatch {
  batchId: string;
  importedAt: string;
  totalImported: number;
}

function generateImportBatchId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function isFromCurrentLocalSession(
  record: { localSessionId?: string } | null | undefined,
  currentSessionId: string,
): boolean {
  return Boolean(record?.localSessionId && record.localSessionId === currentSessionId);
}

export async function inspectLocalGuestWorkspace(): Promise<LocalGuestSnapshot> {
  const currentSessionId = getCurrentLocalSessionId();
  const [quizzes, savedQuestions, remixedQuestions, semanticSearchHistory, adaptiveAttempts] =
    await Promise.all([
      localDb.quizzes.orderBy('updatedAt').reverse().toArray(),
      localDb.savedQuestions.orderBy('bookmarkedAt').reverse().toArray(),
      localDb.remixedQuestions.orderBy('updatedAt').reverse().toArray(),
      localDb.semanticSearchHistory.orderBy('timestamp').reverse().toArray(),
      localDb.adaptiveAttempts.orderBy('updatedAt').reverse().toArray(),
    ]);

  const allItems: Array<{ localSessionId?: string }> = [
    ...quizzes,
    ...savedQuestions,
    ...remixedQuestions,
    ...semanticSearchHistory,
    ...adaptiveAttempts,
  ];
  const currentSessionCount = allItems.filter((item) =>
    isFromCurrentLocalSession(item, currentSessionId),
  ).length;
  const totalCount = allItems.length;

  return {
    currentSessionId,
    quizzes,
    savedQuestions,
    remixedQuestions,
    semanticSearchHistory,
    adaptiveAttempts,
    totalCount,
    currentSessionCount,
    earlierSessionCount: totalCount - currentSessionCount,
  };
}

export async function importSelectedLocalDataToActiveUser(
  selection: LocalImportSelection,
): Promise<LocalImportResult> {
  if (getActiveWorkspaceScope() === 'local') {
    throw new Error('Sign in with GitHub before importing Local Only data into a synced account.');
  }

  const targetDb = getActiveDb();
  const importBatchId = generateImportBatchId();
  const importedAt = new Date().toISOString();

  const quizSet = new Set(selection.quizIds);
  const bookmarkSet = new Set(selection.savedQuestionIds);
  const remixSet = new Set(selection.remixIds);
  const searchSet = new Set(selection.searchHistoryIds);
  const attemptSet = new Set(selection.adaptiveAttemptIds);

  const [
    localQuizzes,
    localBookmarks,
    localRemixes,
    localSearches,
    localAttempts,
  ] = await Promise.all([
    quizSet.size > 0
      ? localDb.quizzes.bulkGet(Array.from(quizSet))
      : Promise.resolve([] as Array<QuizWorkspaceRecord | undefined>),
    bookmarkSet.size > 0
      ? localDb.savedQuestions.bulkGet(Array.from(bookmarkSet))
      : Promise.resolve([] as Array<SavedQuestionRecord | undefined>),
    remixSet.size > 0
      ? localDb.remixedQuestions.bulkGet(Array.from(remixSet))
      : Promise.resolve([] as Array<RemixedQuestionRecord | undefined>),
    searchSet.size > 0
      ? localDb.semanticSearchHistory.bulkGet(Array.from(searchSet))
      : Promise.resolve([] as Array<SemanticSearchHistoryRecord | undefined>),
    attemptSet.size > 0
      ? localDb.adaptiveAttempts.bulkGet(Array.from(attemptSet))
      : Promise.resolve([] as Array<AdaptiveAttemptRecord | undefined>),
  ]);

  const validQuizzes: QuizWorkspaceRecord[] = localQuizzes.filter(
    (q): q is QuizWorkspaceRecord => q !== undefined,
  );
  const validBookmarks: SavedQuestionRecord[] = localBookmarks.filter(
    (b): b is SavedQuestionRecord => b !== undefined,
  );
  const validRemixes: RemixedQuestionRecord[] = localRemixes.filter(
    (r): r is RemixedQuestionRecord => r !== undefined,
  );
  const validSearches: SemanticSearchHistoryRecord[] = localSearches.filter(
    (s): s is SemanticSearchHistoryRecord => s !== undefined,
  );
  const validAttempts: AdaptiveAttemptRecord[] = localAttempts.filter(
    (a): a is AdaptiveAttemptRecord => a !== undefined,
  );

  const totalImported =
    validQuizzes.length +
    validBookmarks.length +
    validRemixes.length +
    validSearches.length +
    validAttempts.length;

  await targetDb.transaction(
    'rw',
    [
      targetDb.quizzes,
      targetDb.savedQuestions,
      targetDb.remixedQuestions,
      targetDb.semanticSearchHistory,
      targetDb.adaptiveAttempts,
      targetDb.appState,
    ],
    async () => {
      if (validQuizzes.length > 0) {
        const existingQuizzes = await targetDb.quizzes.toArray();
        const existingById = new Map(existingQuizzes.map((q) => [q.id, q] as const));
        const nameOwnerByNorm = new Map<string, string>();
        const allNames: string[] = [];
        for (const q of existingQuizzes) {
          nameOwnerByNorm.set(normalizeQuizName(q.name), q.id);
          allNames.push(q.name);
        }

        const quizzesToPut: QuizWorkspaceRecord[] = [];
        for (const quiz of validQuizzes) {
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
          const importedQuiz: QuizWorkspaceRecord = {
            ...quiz,
            name: resolvedName,
            importedFromLocalAt: importedAt,
            importBatchId,
          };
          quizzesToPut.push(importedQuiz);
          existingById.set(importedQuiz.id, importedQuiz);
          nameOwnerByNorm.set(normalizeQuizName(resolvedName), importedQuiz.id);
          allNames.push(resolvedName);
        }
        await targetDb.quizzes.bulkPut(quizzesToPut);
      }

      if (validBookmarks.length > 0) {
        await targetDb.savedQuestions.bulkPut(
          validBookmarks.map((bm) => ({
            ...bm,
            importedFromLocalAt: importedAt,
            importBatchId,
          })),
        );
      }

      if (validRemixes.length > 0) {
        await targetDb.remixedQuestions.bulkPut(
          validRemixes.map((remix) => ({
            ...remix,
            importedFromLocalAt: importedAt,
            importBatchId,
          })),
        );
      }

      if (validSearches.length > 0) {
        await targetDb.semanticSearchHistory.bulkPut(
          validSearches.map((entry) => ({
            ...entry,
            importedFromLocalAt: importedAt,
            importBatchId,
          })),
        );
      }

      if (validAttempts.length > 0) {
        await targetDb.adaptiveAttempts.bulkPut(
          validAttempts.map((attempt) => ({
            ...attempt,
            importedFromLocalAt: importedAt,
            importBatchId,
          })),
        );
      }

      if (totalImported > 0) {
        const batchMeta: LastLocalImportBatch = {
          batchId: importBatchId,
          importedAt,
          totalImported,
        };
        await targetDb.appState.put({
          key: LAST_LOCAL_IMPORT_BATCH_KEY,
          value: batchMeta,
        });
      }
    },
  );

  if (selection.clearImportedFromLocal && totalImported > 0) {
    await Promise.all([
      validQuizzes.length > 0
        ? localDb.quizzes.bulkDelete(validQuizzes.map((q) => q.id))
        : Promise.resolve(),
      validBookmarks.length > 0
        ? localDb.savedQuestions.bulkDelete(validBookmarks.map((b) => b.questionId))
        : Promise.resolve(),
      validRemixes.length > 0
        ? localDb.remixedQuestions.bulkDelete(validRemixes.map((r) => r.id))
        : Promise.resolve(),
      validSearches.length > 0
        ? localDb.semanticSearchHistory.bulkDelete(validSearches.map((s) => s.id))
        : Promise.resolve(),
      validAttempts.length > 0
        ? localDb.adaptiveAttempts.bulkDelete(validAttempts.map((a) => a.id))
        : Promise.resolve(),
    ]);
  }

  return {
    importBatchId,
    importedAt,
    importedQuizzes: validQuizzes.length,
    importedBookmarks: validBookmarks.length,
    importedRemixes: validRemixes.length,
    importedSearchHistory: validSearches.length,
    importedAdaptiveAttempts: validAttempts.length,
  };
}

export async function getLastLocalImportBatch(): Promise<LastLocalImportBatch | null> {
  if (getActiveWorkspaceScope() === 'local') {
    return null;
  }
  const row = await getActiveDb().appState.get(LAST_LOCAL_IMPORT_BATCH_KEY);
  if (!row || typeof row.value !== 'object' || row.value === null) {
    return null;
  }
  const val = row.value as Partial<LastLocalImportBatch>;
  if (!val.batchId || !val.importedAt || typeof val.totalImported !== 'number') {
    return null;
  }
  return {
    batchId: val.batchId,
    importedAt: val.importedAt,
    totalImported: val.totalImported,
  };
}

export async function undoLastLocalImport(): Promise<{
  removedCount: number;
  batchId: string | null;
}> {
  if (getActiveWorkspaceScope() === 'local') {
    return { removedCount: 0, batchId: null };
  }
  const batch = await getLastLocalImportBatch();
  if (!batch) {
    return { removedCount: 0, batchId: null };
  }

  const targetDb = getActiveDb();
  let removedCount = 0;

  await targetDb.transaction(
    'rw',
    [
      targetDb.quizzes,
      targetDb.savedQuestions,
      targetDb.remixedQuestions,
      targetDb.semanticSearchHistory,
      targetDb.adaptiveAttempts,
      targetDb.appState,
    ],
    async () => {
      const [quizIds, bookmarkIds, remixIds, searchIds, attemptIds] = await Promise.all([
        targetDb.quizzes.where('importBatchId').equals(batch.batchId).primaryKeys(),
        targetDb.savedQuestions.where('importBatchId').equals(batch.batchId).primaryKeys(),
        targetDb.remixedQuestions.where('importBatchId').equals(batch.batchId).primaryKeys(),
        targetDb.semanticSearchHistory.where('importBatchId').equals(batch.batchId).primaryKeys(),
        targetDb.adaptiveAttempts.where('importBatchId').equals(batch.batchId).primaryKeys(),
      ]);

      removedCount =
        quizIds.length +
        bookmarkIds.length +
        remixIds.length +
        searchIds.length +
        attemptIds.length;

      await Promise.all([
        quizIds.length > 0 ? targetDb.quizzes.bulkDelete(quizIds) : Promise.resolve(),
        bookmarkIds.length > 0
          ? targetDb.savedQuestions.bulkDelete(bookmarkIds)
          : Promise.resolve(),
        remixIds.length > 0 ? targetDb.remixedQuestions.bulkDelete(remixIds) : Promise.resolve(),
        searchIds.length > 0
          ? targetDb.semanticSearchHistory.bulkDelete(searchIds)
          : Promise.resolve(),
        attemptIds.length > 0
          ? targetDb.adaptiveAttempts.bulkDelete(attemptIds)
          : Promise.resolve(),
      ]);

      const activeQuizRow = await targetDb.appState.get('activeQuizId');
      if (
        typeof activeQuizRow?.value === 'string' &&
        quizIds.includes(activeQuizRow.value)
      ) {
        const remaining = await targetDb.quizzes.orderBy('updatedAt').reverse().toArray();
        await targetDb.appState.put({
          key: 'activeQuizId',
          value: remaining[0]?.id ?? null,
        });
      }

      await targetDb.appState.delete(LAST_LOCAL_IMPORT_BATCH_KEY);
    },
  );

  return { removedCount, batchId: batch.batchId };
}

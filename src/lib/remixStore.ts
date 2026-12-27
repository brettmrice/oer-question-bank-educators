import type { QuestionRecord } from '@/types/question';
import {
  flattenStructureQuestionIds,
  normalizeQuizStructure,
  pruneStructureIfFlat,
  removeQuestionFromStructure,
} from '@/lib/quizStructure';
import { sanitizeGitHubUrl } from './urlSafety';
import {
  clearWorkspaceDirty,
  db,
  getActiveWorkspaceScope,
  getCurrentLocalSessionId,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  markWorkspaceDirty,
  type RemixedQuestionRecord,
} from './db';

export {
  clearWorkspaceDirty,
  getLastSyncedRemoteAt,
  hasUnsyncedWorkspaceEdits,
  markWorkspaceDirty,
};

function generateRemixId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `remix_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `remix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function listAllRemixes(): Promise<RemixedQuestionRecord[]> {
  return db.remixedQuestions.orderBy('updatedAt').toArray();
}

export async function listRemixesForParent(
  parentQuestionId: string,
): Promise<RemixedQuestionRecord[]> {
  return db.remixedQuestions
    .where('parentQuestionId')
    .equals(parentQuestionId)
    .sortBy('createdAt');
}

export async function getRemixedQuestionsByIds(ids: string[]): Promise<QuestionRecord[]> {
  if (ids.length === 0) return [];
  const records = await db.remixedQuestions.bulkGet(ids);
  return records
    .filter((rec): rec is RemixedQuestionRecord => Boolean(rec))
    .map((rec) => rec.question);
}

export interface SaveRemixInput {
  existingId?: string;
  parentQuestionId: string;
  remixedFromId: string;
  question: Omit<QuestionRecord, 'id'> & { id?: string };
  rationaleNote?: string;
  submittedIssueUrl?: string;
  submittedIssueNumber?: number;
}

export async function saveRemixedQuestion(
  input: SaveRemixInput,
): Promise<RemixedQuestionRecord> {
  const now = new Date().toISOString();
  const existing = input.existingId
    ? await db.remixedQuestions.get(input.existingId)
    : undefined;

  const id = existing?.id ?? generateRemixId();
  const displayId = input.question.displayId.includes('REMIX')
    ? input.question.displayId
    : `${input.question.displayId}-REMIX`;

  const question: QuestionRecord = {
    ...input.question,
    id,
    displayId,
  };

  const localSessionStamp =
    getActiveWorkspaceScope() === 'local'
      ? { localSessionId: getCurrentLocalSessionId() }
      : existing?.localSessionId
        ? { localSessionId: existing.localSessionId }
        : {};

  const record: RemixedQuestionRecord = {
    id,
    parentQuestionId: input.parentQuestionId,
    remixedFromId: input.remixedFromId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    rationaleNote: input.rationaleNote?.trim() || existing?.rationaleNote,
    submittedIssueUrl:
      sanitizeGitHubUrl(input.submittedIssueUrl) ??
      sanitizeGitHubUrl(existing?.submittedIssueUrl),
    submittedIssueNumber: input.submittedIssueNumber ?? existing?.submittedIssueNumber,
    question,
    ...localSessionStamp,
    ...(existing?.importedFromLocalAt
      ? { importedFromLocalAt: existing.importedFromLocalAt }
      : {}),
    ...(existing?.importBatchId ? { importBatchId: existing.importBatchId } : {}),
  };

  await db.remixedQuestions.put(record);
  await markWorkspaceDirty();
  return record;
}

export async function deleteRemixedQuestion(id: string): Promise<void> {
  await db.transaction('rw', [db.remixedQuestions, db.quizzes], async () => {
    await db.remixedQuestions.delete(id);
    const quizzes = await db.quizzes.toArray();
    const toUpdate = [];
    for (const quiz of quizzes) {
      const inIds = quiz.questionIds.includes(id);
      const inPoints = Object.prototype.hasOwnProperty.call(quiz.customPoints ?? {}, id);
      if (!inIds && !inPoints && !quiz.structure) continue;
      const nextIds = quiz.questionIds.filter((qid) => qid !== id);
      let nextStructure = quiz.structure;
      let structureChanged = false;
      if (quiz.structure) {
        const removed = removeQuestionFromStructure(
          normalizeQuizStructure(quiz.questionIds, quiz.structure),
          id,
        );
        const flat = flattenStructureQuestionIds(removed);
        if (flat.length !== quiz.questionIds.length || inIds) {
          structureChanged = true;
          nextStructure = pruneStructureIfFlat(removed);
        }
      }
      if (!inIds && !inPoints && !structureChanged) continue;
      const nextPoints = { ...quiz.customPoints };
      delete nextPoints[id];
      const nextQuiz = {
        ...quiz,
        questionIds: nextStructure ? flattenStructureQuestionIds(nextStructure) : nextIds,
        customPoints: nextPoints,
        updatedAt: new Date().toISOString(),
      };
      if (nextStructure) {
        nextQuiz.structure = nextStructure;
      } else {
        delete nextQuiz.structure;
      }
      toUpdate.push(nextQuiz);
    }
    if (toUpdate.length > 0) {
      await db.quizzes.bulkPut(toUpdate);
    }
  });
  await markWorkspaceDirty();
}

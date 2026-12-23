import {
  db,
  getActiveDb,
  getCurrentLocalSessionId,
  localDb,
  type AdaptiveAttemptRecord,
  type LearnerAttemptItemRecord,
  type LearnerAttemptRecord,
  type LearnerAttemptShareRef,
  type QuestionMasteryRecord,
} from './db';
import {
  bulkImportRemoteAttempts,
  contributeGuestBenchmarks,
  deleteRemoteAttempt,
  enqueueSyncMutation,
  fetchRemoteAttempts,
  flushSyncQueue,
  isLearnerApiConfigured,
  isRetryableSyncError,
  serializeAttemptForApi,
  upsertRemoteAttempt,
} from './learnerApi';
import { readTelemetryPrefs } from './telemetryStore';

const SR_INTERVAL_DAYS = [1, 3, 7, 14, 30];

export function computeNextReviewIso(consecutiveCorrect: number, fromIso: string): string {
  const baseMs = Date.parse(fromIso);
  const start = Number.isFinite(baseMs) ? baseMs : Date.now();
  const idx = Math.max(0, Math.min(SR_INTERVAL_DAYS.length - 1, consecutiveCorrect - 1));
  const days = consecutiveCorrect <= 0 ? 1 : SR_INTERVAL_DAYS[idx];
  return new Date(start + days * 24 * 60 * 60 * 1000).toISOString();
}

export async function listLearnerAttempts(): Promise<LearnerAttemptRecord[]> {
  return db.learnerAttempts.orderBy('updatedAt').reverse().toArray();
}

export async function getLearnerAttempt(id: string): Promise<LearnerAttemptRecord | undefined> {
  return db.learnerAttempts.get(id);
}

export async function listQuestionMastery(): Promise<QuestionMasteryRecord[]> {
  return db.questionMastery.toArray();
}

export async function toggleQuestionBookmark(
  questionId: string,
  meta: { disciplineCode: string; topicCode: string; guidelineCode?: string },
): Promise<boolean> {
  const existing = await db.questionMastery.get(questionId);
  const now = new Date().toISOString();
  const nextBookmarked = !existing?.bookmarked;
  await db.questionMastery.put({
    questionId,
    disciplineCode: existing?.disciplineCode ?? meta.disciplineCode,
    topicCode: existing?.topicCode ?? meta.topicCode,
    guidelineCode: existing?.guidelineCode ?? meta.guidelineCode,
    timesSeen: existing?.timesSeen ?? 0,
    timesCorrect: existing?.timesCorrect ?? 0,
    consecutiveCorrect: existing?.consecutiveCorrect ?? 0,
    lastSeenAt: existing?.lastSeenAt ?? now,
    lastMissedAt: existing?.lastMissedAt ?? null,
    nextReviewAt: existing?.nextReviewAt ?? now,
    bookmarked: nextBookmarked,
  });
  return nextBookmarked;
}

export async function updateMasteryForItems(
  items: LearnerAttemptItemRecord[],
  completedAtIso: string,
  targetDb = getActiveDb(),
): Promise<void> {
  for (const item of items) {
    if (!item.selectedOption || item.isCorrect === null) continue;
    const prev = await targetDb.questionMastery.get(item.questionId);
    const timesSeen = (prev?.timesSeen ?? 0) + 1;
    const timesCorrect = (prev?.timesCorrect ?? 0) + (item.isCorrect ? 1 : 0);
    const consecutiveCorrect = item.isCorrect ? (prev?.consecutiveCorrect ?? 0) + 1 : 0;
    const lastMissedAt = item.isCorrect ? (prev?.lastMissedAt ?? null) : completedAtIso;
    const nextReviewAt = computeNextReviewIso(consecutiveCorrect, completedAtIso);

    await targetDb.questionMastery.put({
      questionId: item.questionId,
      disciplineCode: item.disciplineCode || prev?.disciplineCode || 'UNKNOWN',
      topicCode: item.topicCode || prev?.topicCode || 'UNKNOWN',
      guidelineCode: item.guidelineCode ?? prev?.guidelineCode,
      timesSeen,
      timesCorrect,
      consecutiveCorrect,
      lastSeenAt: completedAtIso,
      lastMissedAt,
      nextReviewAt,
      bookmarked: prev?.bookmarked ?? false,
    });
  }
}

export async function saveLearnerAttempt(
  attempt: LearnerAttemptRecord,
  options: { githubToken?: string | null; syncRemote?: boolean } = {},
): Promise<LearnerAttemptRecord> {
  const targetDb = getActiveDb();
  const prevRow = await targetDb.learnerAttempts.get(attempt.id);
  const now = new Date().toISOString();
  const isCompleted = attempt.status === 'completed';
  const record: LearnerAttemptRecord = {
    ...attempt,
    updatedAt: now,
    completedAt: isCompleted ? (attempt.completedAt ?? now) : null,
    localSessionId: attempt.localSessionId ?? getCurrentLocalSessionId(),
  };

  await targetDb.learnerAttempts.put(record);

  if (isCompleted) {
    await updateMasteryForItems(record.items, record.completedAt ?? now, targetDb);
  }

  if (options.syncRemote !== false && options.githubToken && isLearnerApiConfigured()) {
    try {
      if (isCompleted && record.assignmentId) {
        await flushSyncQueue(options.githubToken).catch(() => undefined);
      }
      const res = await upsertRemoteAttempt(options.githubToken, record);
      if (res.graded) {
        record.totalQuestions = res.graded.totalQuestions;
        record.correctCount = res.graded.correctCount;
        record.scorePct = res.graded.scorePct;
      }
      record.syncedAt = new Date().toISOString();
      await targetDb.learnerAttempts.put(record);
    } catch (err) {
      if (isRetryableSyncError(err)) {
        await enqueueSyncMutation(
          `/api/attempts/${encodeURIComponent(record.id)}`,
          'PUT',
          serializeAttemptForApi(record),
        );
      } else if (record.assignmentId) {
        // Revert local state on authoritative server rejection (4xx) for assigned attempts.
        if (prevRow) {
          await targetDb.learnerAttempts.put(prevRow);
        } else {
          await targetDb.learnerAttempts.delete(record.id);
        }
        throw err;
      }
    }
  } else if (
    isCompleted &&
    (!prevRow || prevRow.status !== 'completed') &&
    options.syncRemote !== false &&
    !options.githubToken &&
    isLearnerApiConfigured()
  ) {
    const telemetryPrefs = readTelemetryPrefs();
    if (telemetryPrefs.cloudConsent === 'opted_in' && telemetryPrefs.participantId) {
      void contributeGuestBenchmarks(telemetryPrefs.participantId, record).catch(() => undefined);
    }
  }

  return record;
}

export async function recordAdaptiveAttemptAsLearnerAttempt(
  adaptive: AdaptiveAttemptRecord,
  options: { githubToken?: string | null } = {},
): Promise<LearnerAttemptRecord> {
  const isCompleted = adaptive.status === 'completed';
  const answered = adaptive.items.filter((i) => i.selectedOption !== null);
  const correctCount = answered.filter((i) => i.isCorrect === true).length;
  const totalQuestions = isCompleted
    ? adaptive.items.length || adaptive.totalQuestions
    : adaptive.totalQuestions || adaptive.items.length;
  const scorePct = isCompleted
    ? totalQuestions > 0
      ? Number(((correctCount / totalQuestions) * 100).toFixed(1))
      : 0
    : null;

  const items: LearnerAttemptItemRecord[] = adaptive.items.map((item) => ({
    index: item.index,
    questionId: item.questionId,
    disciplineCode: item.disciplineCode,
    topicCode: item.topicCode,
    bloomLevel: item.bloomLevel,
    difficulty: item.difficulty,
    selectedOption: item.selectedOption,
    correctOption: item.correctOption,
    isCorrect: item.isCorrect,
    flagged: item.flagged,
    eliminatedOptions: item.eliminatedOptions ?? [],
    timeSpentMs: Math.round((adaptive.elapsedSeconds * 1000) / Math.max(1, adaptive.items.length || totalQuestions)),
  }));

  const unified: LearnerAttemptRecord = {
    id: `l_adp_${adaptive.id}`,
    kind: 'adaptive',
    sourceType: 'adaptive',
    sourceId: adaptive.catalogId,
    title: adaptive.title,
    mode: adaptive.mode,
    status: adaptive.status,
    totalQuestions,
    correctCount,
    scorePct,
    adaptiveScore: isCompleted ? (adaptive.finalScore ?? null) : null,
    adaptiveTheta: adaptive.currentTheta,
    timeLimitSeconds: adaptive.timeLimitSeconds,
    remainingSeconds: adaptive.remainingSeconds,
    elapsedSeconds: adaptive.elapsedSeconds,
    currentIndex: adaptive.currentIndex,
    items,
    startedAt: adaptive.startedAt,
    completedAt: isCompleted ? (adaptive.completedAt ?? new Date().toISOString()) : null,
    updatedAt: new Date().toISOString(),
  };

  return saveLearnerAttempt(unified, { githubToken: options.githubToken });
}

export async function recordAdaptiveCompletionAsLearnerAttempt(
  adaptive: AdaptiveAttemptRecord,
  options: { githubToken?: string | null } = {},
): Promise<LearnerAttemptRecord> {
  return recordAdaptiveAttemptAsLearnerAttempt(adaptive, options);
}

export async function syncAttemptsFromRemote(token: string): Promise<LearnerAttemptRecord[]> {
  if (!isLearnerApiConfigured()) return listLearnerAttempts();
  await flushSyncQueue(token);
  const { attempts: remoteRows } = await fetchRemoteAttempts(token);
  for (const raw of remoteRows) {
    const id = String(raw.id);
    const payload = (raw.payload ?? {}) as Record<string, unknown>;
    const existing = await db.learnerAttempts.get(id);
    const remoteUpdated = String(raw.updatedAt ?? '');
    const record: LearnerAttemptRecord = {
      id,
      kind: raw.kind === 'adaptive' ? 'adaptive' : 'fixed',
      sourceType: (raw.sourceType as LearnerAttemptRecord['sourceType']) ?? 'custom',
      sourceId: (raw.sourceId as string | null) ?? null,
      assignmentId: (raw.assignmentId as string | null) ?? null,
      courseId: (payload.courseId as string | null) ?? existing?.courseId ?? null,
      courseTitle: (payload.courseTitle as string | null) ?? existing?.courseTitle ?? null,
      feedbackPolicy:
        (payload.feedbackPolicy as LearnerAttemptRecord['feedbackPolicy']) ??
        existing?.feedbackPolicy,
      dueAt: (payload.dueAt as string | null) ?? existing?.dueAt ?? null,
      title: String(raw.title ?? 'Assessment'),
      mode: raw.mode === 'exam' ? 'exam' : 'tutor',
      status: raw.status === 'completed' ? 'completed' : 'in_progress',
      totalQuestions: Number(raw.totalQuestions ?? 0),
      correctCount: Number(raw.correctCount ?? 0),
      scorePct: typeof raw.scorePct === 'number' ? raw.scorePct : null,
      adaptiveScore: typeof raw.adaptiveScore === 'number' ? raw.adaptiveScore : null,
      adaptiveTheta: typeof raw.adaptiveTheta === 'number' ? raw.adaptiveTheta : null,
      timeLimitSeconds: (payload.timeLimitSeconds as number | null) ?? null,
      remainingSeconds: (payload.remainingSeconds as number | null) ?? null,
      elapsedSeconds: Number(raw.elapsedSeconds ?? 0),
      currentIndex: Number(payload.currentIndex ?? 0),
      items: Array.isArray(payload.items)
        ? (payload.items as LearnerAttemptItemRecord[])
        : (existing?.items ?? []),
      startedAt: String(raw.startedAt ?? new Date().toISOString()),
      completedAt: (raw.completedAt as string | null) ?? null,
      archivedAt: (payload.archivedAt as string | null) ?? existing?.archivedAt ?? null,
      updatedAt: remoteUpdated || new Date().toISOString(),
      syncedAt: new Date().toISOString(),
      shares: (raw.shares as LearnerAttemptShareRef[] | undefined) ?? [],
    };
    const isAuthoritativeAssigned = Boolean(record.assignmentId);
    if (
      isAuthoritativeAssigned ||
      !existing ||
      remoteUpdated >= existing.updatedAt ||
      (record.shares?.length ?? 0) !== (existing.shares?.length ?? 0)
    ) {
      await db.learnerAttempts.put(record);
      if (record.status === 'completed' && (!existing || existing.status !== 'completed')) {
        await updateMasteryForItems(record.items, record.completedAt ?? record.updatedAt);
      }
    }
  }
  return listLearnerAttempts();
}

const DUE_DATE_GRACE_MS = 60_000;

export function canRevealAttemptFeedback(
  feedbackPolicy?: 'immediate' | 'after_due_date' | 'score_only' | string | null,
  dueAt?: string | null,
  nowMs = Date.now(),
): boolean {
  if (feedbackPolicy === 'score_only') return false;
  if (feedbackPolicy === 'after_due_date') {
    if (!dueAt || !dueAt.trim()) return false;
    const dueMs = Date.parse(dueAt);
    return Number.isFinite(dueMs) && nowMs > dueMs + DUE_DATE_GRACE_MS;
  }
  if (!feedbackPolicy) return true;
  return feedbackPolicy === 'immediate';
}

export async function setLearnerAttemptArchived(
  attemptId: string,
  archived: boolean,
  options: { githubToken?: string | null } = {},
): Promise<LearnerAttemptRecord | null> {
  const existing = await db.learnerAttempts.get(attemptId);
  if (!existing) return null;
  const now = new Date().toISOString();
  const next: LearnerAttemptRecord = {
    ...existing,
    archivedAt: archived ? now : null,
    updatedAt: now,
  };
  await db.learnerAttempts.put(next);

  if (options.githubToken && isLearnerApiConfigured()) {
    try {
      await upsertRemoteAttempt(options.githubToken, next);
      next.syncedAt = new Date().toISOString();
      await db.learnerAttempts.put(next);
    } catch {
      await enqueueSyncMutation(
        `/api/attempts/${encodeURIComponent(next.id)}`,
        'PUT',
        serializeAttemptForApi(next),
      );
    }
  }

  return next;
}

export async function deleteLearnerAttempt(
  attemptId: string,
  options: { githubToken?: string | null } = {},
): Promise<void> {
  await db.learnerAttempts.delete(attemptId);
  if (attemptId.startsWith('l_adp_')) {
    await db.adaptiveAttempts.delete(attemptId.slice('l_adp_'.length));
  }
  if (options.githubToken && isLearnerApiConfigured()) {
    try {
      await deleteRemoteAttempt(options.githubToken, attemptId);
    } catch {
      await enqueueSyncMutation(`/api/attempts/${encodeURIComponent(attemptId)}`, 'DELETE', {});
    }
  }
}

export function mergeQuestionMasteryRecord(
  existing: QuestionMasteryRecord | undefined,
  incoming: QuestionMasteryRecord,
): QuestionMasteryRecord {
  if (!existing) return incoming;
  const incomingNewer = String(incoming.lastSeenAt ?? '') >= String(existing.lastSeenAt ?? '');
  return {
    questionId: existing.questionId,
    disciplineCode: existing.disciplineCode || incoming.disciplineCode,
    topicCode: existing.topicCode || incoming.topicCode,
    guidelineCode: existing.guidelineCode ?? incoming.guidelineCode,
    timesSeen: existing.timesSeen + incoming.timesSeen,
    timesCorrect: existing.timesCorrect + incoming.timesCorrect,
    consecutiveCorrect: incomingNewer ? incoming.consecutiveCorrect : existing.consecutiveCorrect,
    lastSeenAt: incomingNewer ? incoming.lastSeenAt : existing.lastSeenAt,
    lastMissedAt:
      String(incoming.lastMissedAt ?? '') >= String(existing.lastMissedAt ?? '')
        ? (incoming.lastMissedAt ?? existing.lastMissedAt)
        : existing.lastMissedAt,
    nextReviewAt: incomingNewer ? incoming.nextReviewAt : existing.nextReviewAt,
    bookmarked: existing.bookmarked || incoming.bookmarked,
  };
}

export async function getLocalGuestLearnerAttemptCount(): Promise<number> {
  const [attCount, bookmarkCount] = await Promise.all([
    localDb.learnerAttempts.count(),
    localDb.questionMastery.filter((m) => m.bookmarked).count(),
  ]);
  return attCount + bookmarkCount;
}

export async function importLocalLearnerAttemptsToAccount(
  githubToken: string,
): Promise<{ imported: number }> {
  const localAttempts = await localDb.learnerAttempts.toArray();
  const localMastery = await localDb.questionMastery.toArray();
  if (localAttempts.length === 0 && localMastery.length === 0) {
    return { imported: 0 };
  }
  const batchId = `imp_${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const stamped = localAttempts.map((a) => ({
    ...a,
    importedFromLocalAt: now,
    importBatchId: batchId,
  }));
  await db.learnerAttempts.bulkPut(stamped);
  if (localMastery.length > 0) {
    const mergedMastery: QuestionMasteryRecord[] = [];
    for (const incoming of localMastery) {
      const existing = await db.questionMastery.get(incoming.questionId);
      mergedMastery.push(mergeQuestionMasteryRecord(existing, incoming));
    }
    await db.questionMastery.bulkPut(mergedMastery);
  }
  if (isLearnerApiConfigured() && stamped.length > 0) {
    try {
      await bulkImportRemoteAttempts(githubToken, stamped);
    } catch {
      for (const att of stamped) {
        await enqueueSyncMutation(
          `/api/attempts/${encodeURIComponent(att.id)}`,
          'PUT',
          serializeAttemptForApi(att),
        );
      }
    }
  }
  // Clear imported guest rows so the import prompt does not loop on every reload.
  await Promise.all([
    localAttempts.length > 0
      ? localDb.learnerAttempts.bulkDelete(localAttempts.map((a) => a.id))
      : Promise.resolve(),
    localMastery.length > 0
      ? localDb.questionMastery.bulkDelete(localMastery.map((m) => m.questionId))
      : Promise.resolve(),
  ]);
  return { imported: stamped.length };
}

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  db,
  localDb,
  resetCurrentLocalSessionIdForTests,
  setActiveWorkspaceScope,
  type AdaptiveAttemptRecord,
} from '@/lib/db';
import {
  computeNextReviewIso,
  deleteLearnerAttempt,
  exportLearnerBackupJson,
  getLocalGuestLearnerAttemptCount,
  importLearnerBackupJson,
  importLocalLearnerAttemptsToAccount,
  recordAdaptiveAttemptAsLearnerAttempt,
} from '@/lib/learnerAttemptStore';

describe('learnerAttemptStore spaced repetition scheduling', () => {
  beforeEach(async () => {
    await db.learnerAttempts.clear();
    await db.adaptiveAttempts.clear();
  });

  it('resets missed items to 1 day and advances intervals on streaks', () => {
    const base = '2026-12-19T00:00:00.000Z';
    expect(computeNextReviewIso(0, base)).toBe('2026-12-20T00:00:00.000Z');
    expect(computeNextReviewIso(1, base)).toBe('2026-12-20T00:00:00.000Z');
    expect(computeNextReviewIso(2, base)).toBe('2026-12-22T00:00:00.000Z');
    expect(computeNextReviewIso(3, base)).toBe('2026-12-26T00:00:00.000Z');
    expect(computeNextReviewIso(4, base)).toBe('2027-01-02T00:00:00.000Z');
    expect(computeNextReviewIso(5, base)).toBe('2027-01-18T00:00:00.000Z');
  });

  it('persists paused adaptive attempts, updates the same record on completion, and deletes both on discard', async () => {
    const paused: AdaptiveAttemptRecord = {
      id: 'adp_1',
      catalogId: 'cat_1',
      title: 'ASCP MLS Adaptive',
      mode: 'exam',
      presetId: 'full',
      totalQuestions: 100,
      timeLimitSeconds: 9000,
      remainingSeconds: 8500,
      elapsedSeconds: 500,
      status: 'in_progress',
      disciplineSchedule: ['BB'],
      items: [
        {
          index: 0,
          questionId: 'q1',
          topicCode: 'BB_01',
          disciplineCode: 'BB',
          bloomLevel: 'AP',
          difficulty: 3,
          b: 0,
          selectedOption: 'B',
          correctOption: 'B',
          isCorrect: true,
          flagged: false,
          eliminatedOptions: [],
          locked: false,
          thetaAfter: 0.2,
          seAfter: 0.5,
          scaledAfter: 420,
          ciLowAfter: 322,
          ciHighAfter: 518,
        },
      ],
      currentIndex: 0,
      currentTheta: 0.2,
      currentSe: 0.5,
      startedAt: '2026-12-20T12:00:00.000Z',
      updatedAt: '2026-12-20T12:08:20.000Z',
    };

    await db.adaptiveAttempts.put(paused);
    const savedPaused = await recordAdaptiveAttemptAsLearnerAttempt(paused);
    expect(savedPaused.id).toBe('l_adp_adp_1');
    expect(savedPaused.status).toBe('in_progress');
    expect(savedPaused.completedAt).toBeNull();
    expect(savedPaused.scorePct).toBeNull();
    expect(savedPaused.totalQuestions).toBe(100);

    const completed: AdaptiveAttemptRecord = {
      ...paused,
      status: 'completed',
      finalScore: 480,
      completedAt: '2026-12-20T12:30:00.000Z',
    };
    const savedCompleted = await recordAdaptiveAttemptAsLearnerAttempt(completed);
    expect(savedCompleted.id).toBe('l_adp_adp_1');
    expect(savedCompleted.status).toBe('completed');
    expect(savedCompleted.scorePct).toBe(100);
    expect(savedCompleted.adaptiveScore).toBe(480);
    expect(await db.learnerAttempts.count()).toBe(1);

    await deleteLearnerAttempt(savedCompleted.id);
    expect(await db.learnerAttempts.get('l_adp_adp_1')).toBeUndefined();
    expect(await db.adaptiveAttempts.get('adp_1')).toBeUndefined();
  });
});

describe('flushSyncQueue resilience', () => {
  it('drops permanent 4xx errors and flushes subsequent valid items while retaining 5xx failures', async () => {
    const { vi } = await import('vitest');
    const { enqueueSyncMutation, flushSyncQueue } = await import('@/lib/learnerApi');
    const origUrl = import.meta.env.VITE_LEARNER_API_URL;
    import.meta.env.VITE_LEARNER_API_URL = 'https://api.example.com';
    await db.learnerSyncQueue.clear();

    try {
      await enqueueSyncMutation('/api/attempts/bad_1', 'PUT', { a: 1 });
      await new Promise((r) => setTimeout(r, 5));
      await enqueueSyncMutation('/api/attempts/good_2', 'PUT', { a: 2 });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'completed_assignment_immutable' }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      vi.stubGlobal('fetch', fetchMock);

      const res = await flushSyncQueue('tok_test');
      expect(res.flushed).toBe(1);
      expect(res.remaining).toBe(0);

      await enqueueSyncMutation('/api/attempts/retry_3', 'PUT', { a: 3 });
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'service_unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      const res2 = await flushSyncQueue('tok_test');
      expect(res2.flushed).toBe(0);
      expect(res2.remaining).toBe(1);
    } finally {
      vi.unstubAllGlobals();
      import.meta.env.VITE_LEARNER_API_URL = origUrl;
      await db.learnerSyncQueue.clear();
    }
  });
});

describe('learner backup export and merge import', () => {
  beforeEach(async () => {
    await db.learnerAttempts.clear();
    await db.questionMastery.clear();
    await db.adaptiveAttempts.clear();
  });

  it('round-trips learner attempts, mastery/bookmarks, and adaptive attempts non-destructively', async () => {
    await db.learnerAttempts.put({
      id: 'att_1',
      kind: 'fixed',
      sourceType: 'custom',
      title: 'Quiz 1',
      mode: 'tutor',
      status: 'in_progress',
      totalQuestions: 2,
      correctCount: 0,
      scorePct: null,
      timeLimitSeconds: null,
      remainingSeconds: null,
      elapsedSeconds: 10,
      currentIndex: 0,
      items: [],
      startedAt: '2026-12-20T10:00:00.000Z',
      completedAt: null,
      updatedAt: '2026-12-20T10:05:00.000Z',
    });
    await db.questionMastery.put({
      questionId: 'q_1',
      disciplineCode: 'HE',
      topicCode: 'HE_01',
      timesSeen: 2,
      timesCorrect: 1,
      consecutiveCorrect: 0,
      lastSeenAt: '2026-12-20T10:00:00.000Z',
      lastMissedAt: '2026-12-20T10:00:00.000Z',
      nextReviewAt: '2026-12-21T10:00:00.000Z',
      bookmarked: true,
    });

    const exported = await exportLearnerBackupJson();
    const parsed = JSON.parse(exported) as {
      kind: string;
      learnerAttempts: Array<{ id: string; status: string; updatedAt: string }>;
      questionMastery: Array<{
        questionId: string;
        timesSeen: number;
        timesCorrect: number;
        lastSeenAt: string;
        consecutiveCorrect: number;
        bookmarked: boolean;
      }>;
    };
    expect(parsed.kind).toBe('mls-oer-learner-backup');
    expect(parsed.learnerAttempts).toHaveLength(1);
    expect(parsed.questionMastery).toHaveLength(1);

    // Mutate incoming backup to represent a newer completed attempt and stronger mastery
    parsed.learnerAttempts[0].status = 'completed';
    parsed.learnerAttempts[0].updatedAt = '2026-12-20T11:00:00.000Z';
    parsed.questionMastery[0].timesSeen = 5;
    parsed.questionMastery[0].timesCorrect = 4;
    parsed.questionMastery[0].consecutiveCorrect = 2;
    parsed.questionMastery[0].lastSeenAt = '2026-12-20T11:00:00.000Z';
    parsed.questionMastery[0].bookmarked = false; // must NOT overwrite existing true bookmark

    const res = await importLearnerBackupJson(JSON.stringify(parsed));
    expect(res.importedAttempts).toBe(1);
    expect(res.importedMastery).toBe(1);

    const mergedAttempt = await db.learnerAttempts.get('att_1');
    expect(mergedAttempt?.status).toBe('completed');

    const mergedMastery = await db.questionMastery.get('q_1');
    expect(mergedMastery?.timesSeen).toBe(5);
    expect(mergedMastery?.timesCorrect).toBe(4);
    expect(mergedMastery?.consecutiveCorrect).toBe(2);
    expect(mergedMastery?.bookmarked).toBe(true);
  });
});

describe('current-session-only local guest import', () => {
  beforeEach(async () => {
    setActiveWorkspaceScope('local');
    await localDb.learnerAttempts.clear();
    await localDb.questionMastery.clear();
    resetCurrentLocalSessionIdForTests('ls_current');
  });

  it('counts, imports, and clears only current-session attempts and bookmarks', async () => {
    await localDb.learnerAttempts.bulkPut([
      {
        id: 'att_old',
        kind: 'fixed',
        sourceType: 'custom',
        title: 'Old Session Quiz',
        mode: 'tutor',
        status: 'in_progress',
        totalQuestions: 5,
        correctCount: 1,
        scorePct: null,
        timeLimitSeconds: null,
        remainingSeconds: null,
        elapsedSeconds: 30,
        currentIndex: 1,
        items: [],
        startedAt: '2026-12-19T10:00:00.000Z',
        updatedAt: '2026-12-19T10:01:00.000Z',
        localSessionId: 'ls_previous',
      },
      {
        id: 'att_curr',
        kind: 'fixed',
        sourceType: 'custom',
        title: 'Current Session Quiz',
        mode: 'tutor',
        status: 'in_progress',
        totalQuestions: 5,
        correctCount: 2,
        scorePct: null,
        timeLimitSeconds: null,
        remainingSeconds: null,
        elapsedSeconds: 60,
        currentIndex: 2,
        items: [],
        startedAt: '2026-12-24T10:00:00.000Z',
        updatedAt: '2026-12-24T10:01:00.000Z',
        localSessionId: 'ls_current',
      },
    ]);
    await localDb.questionMastery.bulkPut([
      {
        questionId: 'q_old',
        disciplineCode: 'HE',
        topicCode: 'HE_01',
        timesSeen: 1,
        timesCorrect: 1,
        consecutiveCorrect: 1,
        lastSeenAt: '2026-12-19T10:01:00.000Z',
        nextReviewAt: '2026-12-20T10:01:00.000Z',
        bookmarked: true,
        localSessionId: 'ls_previous',
      },
      {
        questionId: 'q_curr',
        disciplineCode: 'CH',
        topicCode: 'CH_01',
        timesSeen: 1,
        timesCorrect: 0,
        consecutiveCorrect: 0,
        lastSeenAt: '2026-12-24T10:01:00.000Z',
        nextReviewAt: '2026-12-25T10:01:00.000Z',
        bookmarked: true,
        localSessionId: 'ls_current',
      },
    ]);

    expect(await getLocalGuestLearnerAttemptCount()).toBe(4);
    expect(await getLocalGuestLearnerAttemptCount({ currentSessionOnly: true })).toBe(2);

    setActiveWorkspaceScope('user:gh_id_999');
    await db.learnerAttempts.clear();
    await db.questionMastery.clear();

    const res = await importLocalLearnerAttemptsToAccount('tok_test', {
      currentSessionOnly: true,
    });
    expect(res.imported).toBe(1);

    // Current-session items imported and removed from localDb
    expect(await db.learnerAttempts.get('att_curr')).toBeDefined();
    expect(await db.questionMastery.get('q_curr')).toBeDefined();
    expect(await localDb.learnerAttempts.get('att_curr')).toBeUndefined();
    expect(await localDb.questionMastery.get('q_curr')).toBeUndefined();

    // Earlier-session items NOT imported and still untouched in localDb
    expect(await db.learnerAttempts.get('att_old')).toBeUndefined();
    expect(await db.questionMastery.get('q_old')).toBeUndefined();
    expect(await localDb.learnerAttempts.get('att_old')).toBeDefined();
    expect(await localDb.questionMastery.get('q_old')).toBeDefined();
  });
});

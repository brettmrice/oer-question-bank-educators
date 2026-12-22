import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, type AdaptiveAttemptRecord } from '@/lib/db';
import {
  computeNextReviewIso,
  deleteLearnerAttempt,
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

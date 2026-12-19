import { describe, expect, it } from 'vitest';
import type { LearnerAttemptRecord } from '@/lib/db';
import {
  computeLearnerStats,
  computeStudyStreakDays,
  exportLearnerTranscriptCsv,
} from '@/lib/learnerStatsEngine';

const makeAttempt = (
  id: string,
  completedAt: string,
  isCorrect: boolean,
  shared = false,
): LearnerAttemptRecord => ({
  id,
  kind: 'fixed',
  sourceType: shared ? 'assigned' : 'custom',
  assignmentId: shared ? 'asg_1' : null,
  title: `Attempt ${id}`,
  mode: 'exam',
  status: 'completed',
  totalQuestions: 1,
  correctCount: isCorrect ? 1 : 0,
  scorePct: isCorrect ? 100 : 0,
  timeLimitSeconds: null,
  remainingSeconds: null,
  elapsedSeconds: 30,
  currentIndex: 0,
  startedAt: completedAt,
  completedAt,
  updatedAt: completedAt,
  items: [
    {
      index: 0,
      questionId: `q_${id}`,
      disciplineCode: 'HE',
      topicCode: 'HE_01',
      bloomLevel: 'Apply',
      difficulty: 3,
      selectedOption: isCorrect ? 'A' : 'B',
      correctOption: 'A',
      isCorrect,
      flagged: false,
      eliminatedOptions: [],
      timeSpentMs: 30000,
    },
  ],
});

describe('learnerStatsEngine', () => {
  const attempts = [
    makeAttempt('1', '2026-12-19T10:00:00Z', true, false),
    makeAttempt('2', '2026-12-18T10:00:00Z', false, true),
    makeAttempt('3', '2026-12-17T10:00:00Z', true, false),
  ];

  it('computes study streak across consecutive days', () => {
    expect(computeStudyStreakDays(attempts, '2026-12-19T12:00:00Z')).toBe(3);
  });

  it('filters visibility (all/private/shared) and computes peer deltas', () => {
    const allStats = computeLearnerStats(
      attempts,
      { visibility: 'all', kind: 'all', dateRangeDays: null },
      null,
      {
        minSample: 10,
        disciplines: { HE: { attemptCount: 50, meanPct: 60, histogram: {} } },
        prebuilts: {},
        adaptives: {},
      },
      '2026-12-19T12:00:00Z',
    );
    expect(allStats.attemptCount).toBe(3);
    expect(allStats.overallAccuracyPct).toBe(66.7);
    expect(allStats.overallPeerDelta).toBe(6.7);

    const privStats = computeLearnerStats(
      attempts,
      { visibility: 'private', kind: 'all', dateRangeDays: null },
      null,
      null,
      '2026-12-19T12:00:00Z',
    );
    expect(privStats.attemptCount).toBe(2);
    expect(privStats.overallAccuracyPct).toBe(100);
  });

  it('exports CSV transcript rows', () => {
    const csv = exportLearnerTranscriptCsv(attempts);
    expect(csv).toContain('Attempt ID,Completed At,Title');
    expect(csv).toContain('Shared');
    expect(csv).toContain('Private');
  });
});

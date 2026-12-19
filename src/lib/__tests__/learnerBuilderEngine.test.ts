import { describe, expect, it } from 'vitest';
import type { LearnerAttemptRecord, QuestionMasteryRecord } from '@/lib/db';
import {
  computeWeakestTopics,
  countSpacedRepetitionDue,
  selectBookmarkedQuestionIds,
  selectMissedQuestionIds,
  selectSemanticRankedIds,
  selectSpacedRepetitionDueIds,
  selectTopicGuidelineQuestions,
} from '@/lib/learnerBuilderEngine';
import type { QuestionRecord } from '@/types/question';

const mkQ = (id: string, disc: string, topic: string, diff: number, bloom = 'Apply'): QuestionRecord => ({
  id,
  displayId: id,
  disciplineCode: disc,
  disciplineName: disc,
  topicCode: topic,
  topicName: topic,
  taxonomicCode: '1.1',
  ascpSubtopic: 'Sub',
  leafTopic: 'Leaf',
  ascpPath: 'Path',
  guidelines: ['MLS-G1'],
  subsetTags: [],
  bloomLevel: bloom,
  difficulty: diff,
  difficultyRationale: '',
  questionType: 'MC',
  objective: '',
  questionText: `Question ${id}`,
  options: [
    { label: 'A', text: 'Opt A', weight: 100, feedback: 'Good' },
    { label: 'B', text: 'Opt B', weight: 0, feedback: 'Wrong' },
  ],
  hint: '',
  similarIds: [],
  sourceFiles: [],
});

describe('learnerBuilderEngine', () => {
  const mastery: QuestionMasteryRecord[] = [
    {
      questionId: 'q1',
      disciplineCode: 'HE',
      topicCode: 'HE_01',
      timesSeen: 2,
      timesCorrect: 0,
      consecutiveCorrect: 0,
      lastSeenAt: '2026-12-10T00:00:00Z',
      lastMissedAt: '2026-12-10T00:00:00Z',
      nextReviewAt: '2026-12-11T00:00:00Z',
      bookmarked: true,
    },
    {
      questionId: 'q2',
      disciplineCode: 'CH',
      topicCode: 'CH_01',
      timesSeen: 2,
      timesCorrect: 2,
      consecutiveCorrect: 2,
      lastSeenAt: '2026-12-18T00:00:00Z',
      lastMissedAt: null,
      nextReviewAt: '2026-12-25T00:00:00Z',
      bookmarked: false,
    },
  ];

  it('filters by topic, bloom, difficulty, and unseenOnly', () => {
    const pool = [mkQ('q1', 'HE', 'HE_01', 3), mkQ('q3', 'HE', 'HE_01', 3), mkQ('q4', 'CH', 'CH_01', 5)];
    const masteryMap = new Map(mastery.map((m) => [m.questionId, m]));
    const selected = selectTopicGuidelineQuestions(
      pool,
      {
        disciplines: ['HE'],
        topicCodes: ['HE_01'],
        guidelines: [],
        bloomLevels: ['apply'],
        difficultyMin: 2,
        difficultyMax: 4,
        unseenOnly: true,
        questionCount: 10,
      },
      masteryMap,
      () => 0,
    );
    expect(selected.map((q) => q.id)).toEqual(['q3']);
  });

  it('selects missed questions, bookmarks, semantic ranked, and spaced-repetition due items', () => {
    expect(selectMissedQuestionIds(mastery, {}, () => 0)).toEqual(['q1']);
    expect(selectBookmarkedQuestionIds(mastery, 10, () => 0)).toEqual(['q1']);
    expect(selectSpacedRepetitionDueIds(mastery, '2026-12-19T00:00:00Z', 10)).toEqual(['q1']);
    expect(countSpacedRepetitionDue(mastery, '2026-12-19T00:00:00Z')).toBe(1);

    const masteryMap = new Map(mastery.map((m) => [m.questionId, m]));
    expect(
      selectSemanticRankedIds(['q2', 'q9', 'q9', 'q10'], 2, { unseenOnly: true, masteryMap }),
    ).toEqual(['q9', 'q10']);
  });

  it('identifies weakest topics from completed attempts', () => {
    const attempts: LearnerAttemptRecord[] = [
      {
        id: 'a1',
        kind: 'fixed',
        sourceType: 'custom',
        title: 'Test',
        mode: 'tutor',
        status: 'completed',
        totalQuestions: 2,
        correctCount: 1,
        scorePct: 50,
        timeLimitSeconds: null,
        remainingSeconds: null,
        elapsedSeconds: 60,
        currentIndex: 0,
        startedAt: '2026-12-18T00:00:00Z',
        completedAt: '2026-12-18T00:01:00Z',
        updatedAt: '2026-12-18T00:01:00Z',
        items: [
          {
            index: 0,
            questionId: 'q1',
            disciplineCode: 'HE',
            topicCode: 'HE_01',
            bloomLevel: 'Apply',
            difficulty: 3,
            selectedOption: 'B',
            correctOption: 'A',
            isCorrect: false,
            flagged: false,
            eliminatedOptions: [],
            timeSpentMs: 10000,
          },
          {
            index: 1,
            questionId: 'q2',
            disciplineCode: 'CH',
            topicCode: 'CH_01',
            bloomLevel: 'Apply',
            difficulty: 3,
            selectedOption: 'A',
            correctOption: 'A',
            isCorrect: true,
            flagged: false,
            eliminatedOptions: [],
            timeSpentMs: 8000,
          },
        ],
      },
    ];
    const weak = computeWeakestTopics(attempts);
    expect(weak[0].topicCode).toBe('HE_01');
    expect(weak[0].accuracyPct).toBe(0);
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AdaptiveScoreReport } from '@/components/AdaptiveScoreReport';
import { StudentPracticeView } from '@/components/StudentPracticeView';
import { buildBuiltinAdaptivePrebuilts } from '@/lib/adaptiveCatalog';
import type { AdaptiveAttemptRecord } from '@/lib/db';
import type { QuizStructure } from '@/lib/quizStructure';
import type { ManifestData, QuestionRecord } from '@/types/question';

const PRACTICE_QUESTIONS: QuestionRecord[] = [
  {
    id: 'q_1',
    displayId: 'BB_01-AN-0001',
    disciplineCode: 'BB',
    disciplineName: 'Blood Banking',
    topicCode: 'BB_01',
    topicName: 'Blood Products',
    taxonomicCode: 'BB_01-A-01',
    ascpSubtopic: 'Donors',
    leafTopic: 'Qualification',
    ascpPath: 'Blood Banking > Blood Products > Donors > Qualification',
    subsetTags: ['Core_Pool'],
    bloomLevel: 'AN',
    difficulty: 5,
    difficultyRationale: '',
    questionType: 'MC',
    objective: 'Assess athlete pulse rules.',
    questionText: 'An athlete has a resting pulse of 46 bpm. What is required?',
    options: [
      { label: 'A', text: 'Permanent deferral', weight: 0, feedback: 'Incorrect: Physiological adaptation.' },
      { label: 'B', text: 'Medical director approval', weight: 100, feedback: 'Correct: Requires medical director sign-off.' },
    ],
    hint: 'High vagal tone in marathon runners.',
    similarIds: [],
    sourceFiles: [],
  },
];

describe('StudentPracticeView', () => {
  it('delivers distraction-free Review mode with hints, Check Answer, and score report', async () => {
    const user = userEvent.setup();
    render(
      <StudentPracticeView
        title="BB Practice Set"
        questions={PRACTICE_QUESTIONS}
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByText('Question 1 of 1')).toBeInTheDocument();
    expect(screen.queryByText('BB Practice Set')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exit Practice' })).toBeInTheDocument();
    expect(screen.queryByText(/Requires medical director sign-off/)).not.toBeInTheDocument();
    expect(screen.queryByText(/High vagal tone in marathon runners/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show Hint/i }));
    expect(screen.getByText(/High vagal tone in marathon runners/)).toBeInTheDocument();

    const optB = screen.getByRole('radio', { name: /Medical director approval/i });
    await user.click(optB);

    await user.click(screen.getByRole('button', { name: /Check Answer/i }));
    expect(screen.getByText(/Requires medical director sign-off/)).toBeInTheDocument();
    expect(screen.getByText('Correct answer')).toBeInTheDocument();
    expect(screen.getByText('Your answer')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Finish & View Score Report/i }));

    expect(screen.getByText(/Attempt Score: 1 \/ 1 \(100%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Requires medical director sign-off/)).toBeInTheDocument();
  });

  it('allows skipping unanswered questions and shows Incorrect on wrong checked answer', async () => {
    const user = userEvent.setup();
    render(
      <StudentPracticeView
        title="BB Practice Set"
        questions={PRACTICE_QUESTIONS}
        onExit={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('radio', { name: /Permanent deferral/i }));
    await user.click(screen.getByRole('button', { name: /Check Answer/i }));
    await user.click(screen.getByRole('button', { name: /Finish & View Score Report/i }));

    expect(screen.getByText('Incorrect')).toBeInTheDocument();
    expect(screen.getByText('Your answer')).toBeInTheDocument();
    expect(screen.getByText('Correct answer')).toBeInTheDocument();
  });

  it('delivers sampled structured pool one question at a time without pool-mode switcher in Educator Preview', async () => {
    const user = userEvent.setup();
    const onExit = vi.fn();
    const q1 = PRACTICE_QUESTIONS[0];
    const q2: QuestionRecord = {
      ...q1,
      id: 'q_2',
      displayId: 'BB_01-AN-0002',
      questionText: 'Variant A pool stem?',
    };
    const q3: QuestionRecord = {
      ...q1,
      id: 'q_3',
      displayId: 'BB_01-AN-0003',
      questionText: 'Variant B pool stem?',
    };
    const structure: QuizStructure = {
      items: [
        {
          type: 'section',
          id: 'sec_1',
          title: 'Donor Qualification',
          description: 'Select the best answer for each scenario.',
          items: [
            { type: 'question', questionId: q1.id },
            {
              type: 'group',
              id: 'grp_1',
              title: 'Pulse Variants',
              pickCount: 1,
              points: 2,
              questionIds: [q2.id, q3.id],
            },
          ],
        },
      ],
    };

    render(
      <StudentPracticeView
        title="Structured Preview"
        questions={[q1, q2, q3]}
        structure={structure}
        isEducatorPreview={true}
        onExit={onExit}
      />,
    );

    // Strictly distraction-free: no title, section banner, or pool-mode switcher during delivery
    expect(screen.queryByText('Donor Qualification')).not.toBeInTheDocument();
    expect(screen.queryByText(/Show All Pool Variants/i)).not.toBeInTheDocument();
    expect(screen.getByText('Question 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exit Preview' })).toBeInTheDocument();

    // Can advance without answering in Review mode
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Question 2 of 2')).toBeInTheDocument();

    // Exit Preview calls onExit
    await user.click(screen.getByRole('button', { name: 'Exit Preview' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('paginates AdaptiveScoreReport review cards when more than 100 items are present', async () => {
    const user = userEvent.setup();
    const base = PRACTICE_QUESTIONS[0];
    const manyQuestions: QuestionRecord[] = Array.from({ length: 105 }, (_, i) => ({
      ...base,
      id: `q_many_${i + 1}`,
      displayId: `BB_01-AN-${String(i + 1).padStart(4, '0')}`,
      questionText: `Paginated stem #${i + 1}`,
    }));
    const questionsById = new Map(manyQuestions.map((q) => [q.id, q]));
    const manifest = {
      version: '1.0.0',
      generatedAt: '2026-12-01T00:00:00Z',
      license: 'CC0-1.0',
      totalQuestions: 105,
      questionsWithSiblings: 0,
      similarityThreshold: 0.9,
      embeddingModel: 'm',
      sourceEmbeddingModel: 'm',
      embeddingDim: 384,
      vectorQuantization: 'int8',
      centroids: { path: 'c', bytes: 0, sha256: '', dtype: 'float32', dim: 384, shardOrder: [] },
      prebuiltCatalog: { path: 'p', bytes: 0, sha256: '', count: 0 },
      disciplines: {
        BB: {
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          blueprintWeights: {},
          totalMappedTopics: 1,
          level2Topics: {},
        },
      },
      shards: [
        {
          shardId: 'BB_01',
          topicCode: 'BB_01',
          topicName: 'Blood Products',
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          questionCount: 105,
          parquet: { path: 'topics/BB_01.parquet', bytes: 10, sha256: '1' },
          vectors: { path: 'vectors/BB_01.vec.bin', bytes: 10, sha256: '2' },
          ids: { path: 'vectors/BB_01.ids.json', bytes: 10, sha256: '3' },
          bloomHistogram: { AN: 105 },
          difficultyHistogram: { '5': 105 },
          questionTypeHistogram: { MC: 105 },
          topKeywords: [],
        },
      ],
      subsetTags: [],
      parseSummary: {},
    } as unknown as ManifestData;

    const adaptiveConfig = buildBuiltinAdaptivePrebuilts(manifest)[0].adaptiveConfig!;
    const attempt: AdaptiveAttemptRecord = {
      id: 'att_many',
      catalogId: 'cat_1',
      title: 'Large Adaptive Exam',
      mode: 'exam',
      presetId: 'full',
      totalQuestions: 105,
      endless: false,
      timeLimitSeconds: 9000,
      remainingSeconds: 1000,
      elapsedSeconds: 8000,
      status: 'completed',
      disciplineSchedule: manyQuestions.map(() => 'BB'),
      items: manyQuestions.map((q, idx) => ({
        index: idx,
        questionId: q.id,
        topicCode: 'BB_01',
        disciplineCode: 'BB',
        bloomLevel: 'AN',
        difficulty: 5,
        b: 0,
        selectedOption: 'B',
        correctOption: 'B',
        isCorrect: true,
        flagged: false,
        eliminatedOptions: [],
        locked: true,
        thetaAfter: 0.5,
        seAfter: 0.25,
        scaledAfter: 550,
        ciLowAfter: 480,
        ciHighAfter: 620,
      })),
      currentIndex: 104,
      currentTheta: 0.5,
      currentSe: 0.25,
      startedAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T01:00:00Z',
      completedAt: '2026-12-01T01:00:00Z',
    };

    render(
      <AdaptiveScoreReport
        attempt={attempt}
        questionsById={questionsById}
        manifest={manifest}
        adaptiveConfig={adaptiveConfig}
        onStartNew={vi.fn()}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByText(/Showing 1–50 of 105/i)).toBeInTheDocument();
    expect(screen.getByText('Paginated stem #1')).toBeInTheDocument();
    expect(screen.queryByText('Paginated stem #51')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(screen.getByText(/Showing 51–100 of 105/i)).toBeInTheDocument();
    expect(screen.getByText('Paginated stem #51')).toBeInTheDocument();
    expect(screen.queryByText('Paginated stem #1')).not.toBeInTheDocument();
  });
});

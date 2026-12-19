import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdaptiveExamView } from '@/components/AdaptiveExamView';
import { buildBuiltinAdaptivePrebuilts } from '@/lib/adaptiveCatalog';
import type { AdaptivePoolItem } from '@/lib/adaptiveEngine';
import { db } from '@/lib/db';
import * as duckdb from '@/lib/duckdb';
import type { ManifestData, QuestionRecord } from '@/types/question';

vi.mock('@/lib/duckdb', () => ({
  queryAdaptivePoolIndex: vi.fn(),
  fetchQuestionsByIds: vi.fn(),
}));

function buildMockQuestions(count: number): QuestionRecord[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `q_${idx + 1}`,
    displayId: `BB_01-AP-000${idx + 1}`,
    disciplineCode: 'BB',
    disciplineName: 'Blood Banking',
    topicCode: 'BB_01',
    topicName: 'Blood Products',
    taxonomicCode: 'BB_01-A-01',
    ascpSubtopic: 'Donors',
    leafTopic: 'Qualification',
    ascpPath: 'Blood Banking > Blood Products > Donors > Qualification',
    subsetTags: ['Core_Pool'],
    bloomLevel: 'AP',
    difficulty: (idx % 5) + 2,
    difficultyRationale: '',
    questionType: 'MC',
    objective: 'Assess blood donor criteria.',
    questionText: `Adaptive stem question ${idx + 1}?`,
    options: [
      { label: 'A', text: 'Incorrect choice A', weight: 0, feedback: 'Rationale A: Incorrect.' },
      { label: 'B', text: 'Correct choice B', weight: 100, feedback: 'Rationale B: Correct.' },
    ],
    hint: `Hint for question ${idx + 1}`,
    similarIds: [],
    sourceFiles: [],
  }));
}

const MOCK_MANIFEST: ManifestData = {
  version: '1.0.0',
  generatedAt: '2026-12-01T00:00:00Z',
  license: 'CC0-1.0',
  totalQuestions: 2,
  questionsWithSiblings: 0,
  similarityThreshold: 0.9,
  embeddingModel: 'm',
  sourceEmbeddingModel: 'm',
  embeddingDim: 384,
  vectorQuantization: 'int8',
  centroids: { path: 'c', bytes: 1, sha256: 'a', dtype: 'float32', dim: 384, shardOrder: [] },
  prebuiltCatalog: { path: 'prebuilt_quizzes.json', bytes: 2, sha256: 'b', count: 0 },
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
      questionCount: 2,
      parquet: { path: 'topics/BB_01.parquet', bytes: 10, sha256: '1' },
      vectors: { path: 'vectors/BB_01.vec.bin', bytes: 10, sha256: '2' },
      ids: { path: 'vectors/BB_01.ids.json', bytes: 10, sha256: '3' },
      bloomHistogram: { AP: 2 },
      difficultyHistogram: { '4': 2 },
      questionTypeHistogram: { MC: 2 },
      topKeywords: [],
    },
  ],
  subsetTags: [],
  parseSummary: {},
};

describe('AdaptiveExamView', () => {
  const mockQuestions = buildMockQuestions(2);
  const mockPool: AdaptivePoolItem[] = mockQuestions.map((q) => ({
    id: q.id,
    disciplineCode: q.disciplineCode,
    topicCode: q.topicCode,
    ascpSubtopic: q.ascpSubtopic,
    bloomLevel: q.bloomLevel,
    difficulty: q.difficulty,
    similarIds: [],
  }));

  beforeEach(async () => {
    await db.adaptiveAttempts.clear();
    vi.mocked(duckdb.queryAdaptivePoolIndex).mockResolvedValue({
      items: mockPool,
      shardsByTopic: new Map([['BB_01', MOCK_MANIFEST.shards[0]]]),
    });
    vi.mocked(duckdb.fetchQuestionsByIds).mockImplementation(async (_m, ids) =>
      mockQuestions.filter((q) => ids.includes(q.id)),
    );
  });

  it('runs Exam Simulation with flagging, answer revision, review screen, 95% CI report, and remediation quiz', async () => {
    const user = userEvent.setup();
    const onCreateRemediation = vi.fn().mockResolvedValue(undefined);
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        onExit={vi.fn()}
        onCreateRemediationQuiz={onCreateRemediation}
        onNotice={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Web-Only Adaptive Delivery/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Adaptive CAT/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rasch 1PL-IRT/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Live pool: 2 questions across Blood Banking/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '100 Qs | 150 min' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '50 Qs | 75 min' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '25 Qs | 38 min' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Exit Preview/i }).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: /Begin Preview/i })[0]);

    await waitFor(() => {
      expect(screen.getByText(/Question 1 of 2/i)).toBeInTheDocument();
    });

    expect(screen.queryByText('Exam Simulation')).not.toBeInTheDocument();
    expect(screen.getByText(/Question 1 of 2/i)).not.toHaveClass('font-mono');
    expect(screen.getByRole('button', { name: /Hide timer/i })).toBeInTheDocument();

    // Next is disabled and no helper cue is shown
    expect(screen.getByRole('button', { name: /^Next$/i })).toBeDisabled();
    expect(screen.queryByText(/Select an answer to continue/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Review Screen/i })).not.toBeInTheDocument();

    // Answer Q1 incorrectly first and flag it
    expect(screen.queryByText(/^A\)$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^B\)$/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Incorrect choice A/i }));
    expect(screen.getByRole('button', { name: /^Next$/i })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /^Flag$/i }));
    expect(screen.getByRole('button', { name: /Flagged/i })).toBeInTheDocument();

    // Advance to Q2
    await user.click(screen.getByRole('button', { name: /^Next$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Question 2 of 2/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Review & Submit/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Review Screen/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Incorrect choice A/i }));
    expect(screen.getByRole('button', { name: /Review & Submit/i })).toBeEnabled();

    // Go to Review Screen, jump back to Q1 and change answer to B
    await user.click(screen.getByRole('button', { name: /Review & Submit/i }));
    expect(screen.getByText(/Pre-Submission Exam Review/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^1$/ }));
    await user.click(screen.getByRole('radio', { name: /Correct choice B/i }));

    // Return to Review Screen and submit
    await user.click(screen.getByRole('button', { name: /Review Screen/i }));
    await user.click(screen.getByRole('button', { name: /Submit Exam for Scoring/i }));

    await waitFor(() => {
      expect(screen.getByText(/Adaptive CAT Score Report/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Simulated Practice Score:/i)).toBeInTheDocument();
    expect(screen.getByText(/1 \/ 2 \(50%\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('Incorrect').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Selected A • Answer B/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^A\)$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^B\)$/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Correct answer').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Your answer').length).toBeGreaterThanOrEqual(2);

    // Create remediation quiz from the 1 missed question
    await user.click(
      screen.getByRole('button', { name: /Create Remediation Quiz \(1 Missed\)/i }),
    );
    expect(onCreateRemediation).toHaveBeenCalledTimes(1);
    expect(onCreateRemediation.mock.calls[0][0]).toHaveLength(1);
  });

  it('supports Adaptive Tutor immediate rationale reveal, answer locking, and Pause & Resume', async () => {
    const user = userEvent.setup();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    const { unmount } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await user.click(screen.getByText(/Tutor Mode/i));
    await user.click(screen.getAllByRole('button', { name: /Begin Preview/i })[0]);

    await waitFor(() => {
      expect(screen.getByText(/Question 1 of 2/i)).toBeInTheDocument();
    });

    expect(screen.queryByText('Adaptive Tutor')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hide timer|Show timer/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/^00:00$/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Show Hint/i }));
    expect(screen.getByText(/Hint for question/i)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /Correct choice B/i }));
    await user.click(screen.getByRole('button', { name: /Check Answer/i }));

    expect(screen.queryByText(/Diff \d+/i)).not.toBeInTheDocument();

    expect(screen.getByText(/Rationale B: Correct\./i)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Correct choice B/i })).toBeDisabled();
    expect(screen.getByText('Correct answer')).toBeInTheDocument();
    expect(screen.getByText('Your answer')).toBeInTheDocument();
    expect(screen.queryByText(/^A\)$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^B\)$/)).not.toBeInTheDocument();

    // Pause & Save, then remount and verify Resume card appears
    await user.click(screen.getByRole('button', { name: /Pause & Save/i }));
    unmount();

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Saved In-Progress Attempt Available/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Resume Attempt/i })).toBeInTheDocument();
  });

  it('renders Exit Exam when not in educator preview and omits the Local Only card', () => {
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    const { rerender } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isEducatorPreview={false}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('button', { name: /Exit Exam/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Exit Preview/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Begin Assessment/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Begin Preview/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Local Only — GitHub Login/i })).not.toBeInTheDocument();

    rerender(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isEducatorPreview={true}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('button', { name: /Exit Preview/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Begin Preview/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Begin Assessment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Local Only — GitHub Login/i })).not.toBeInTheDocument();
  });

  it('shows "Loading all questions..." with 0-100% progress bar until the first question is ready', async () => {
    const user = userEvent.setup();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    let onPoolProgress: ((loaded: number, total: number, shardId: string) => void) | undefined;
    let resolvePool!: (value: { items: AdaptivePoolItem[]; shardsByTopic: Map<string, ManifestData['shards'][number]> }) => void;
    let resolveFirstQuestion!: (value: QuestionRecord[]) => void;

    vi.mocked(duckdb.queryAdaptivePoolIndex).mockImplementation(
      (_manifest, _allowed, onProgress) => {
        onPoolProgress = onProgress;
        return new Promise((resolve) => {
          resolvePool = resolve;
        });
      },
    );
    vi.mocked(duckdb.fetchQuestionsByIds).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFirstQuestion = resolve;
        }),
    );

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await user.click(screen.getAllByRole('button', { name: /Begin Preview/i })[0]);

    expect(screen.getByText('Loading all questions...')).toBeInTheDocument();
    expect(screen.queryByText(/Loading MLS question bank shards/i)).not.toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Loading all questions' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );

    onPoolProgress?.(10, 20, 'BB_01');
    await waitFor(() => {
      expect(screen.getByText('48%')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', { name: 'Loading all questions' })).toHaveAttribute(
      'aria-valuenow',
      '48',
    );

    onPoolProgress?.(20, 20, 'BB_01');
    resolvePool({
      items: mockPool,
      shardsByTopic: new Map([['BB_01', MOCK_MANIFEST.shards[0]]]),
    });

    await waitFor(() => {
      expect(screen.getByText('95%')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', { name: 'Loading all questions' })).toHaveAttribute(
      'aria-valuenow',
      '95',
    );
    expect(screen.getByText('Loading all questions...')).toBeInTheDocument();

    resolveFirstQuestion([mockQuestions[0]]);
    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', { name: 'Loading all questions' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    expect(screen.getByText('Loading all questions...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Question 1 of 2/i)).toBeInTheDocument();
    });
    expect(screen.queryByText('Loading all questions...')).not.toBeInTheDocument();
  });
});

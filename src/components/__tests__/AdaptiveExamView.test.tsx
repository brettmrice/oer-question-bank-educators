import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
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
  resolveCandidateShards: vi.fn(() => undefined),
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

    // Sidebar Exit button is removed during active question delivery
    expect(screen.queryByRole('button', { name: /Exit Exam/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Exit Preview/i })).not.toBeInTheDocument();

    // Pause & Save (left), Flag + Navigator (right), and progress bar live in the fixed bottom-center dock
    const bottomDock = screen.getByTestId('adaptive-runner-bottom-dock');
    expect(bottomDock).toHaveClass('fixed', 'inset-x-0', 'bottom-4');
    expect(bottomDock).not.toContainElement(screen.getByText(/Question 1 of 2/i));
    expect(within(bottomDock).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Pause & Save',
      'Flag',
      'Navigator',
    ]);
    expect(bottomDock.querySelector('.bg-indigo-600')).toBeInTheDocument();

    // Clicking Navigator expands the question grid inside the bottom dock
    await user.click(screen.getByRole('button', { name: /^Navigator$/i }));
    expect(bottomDock).toContainElement(screen.getByText(/Administered Questions \(1 of 2\)/i));
    await user.click(screen.getByRole('button', { name: /^Navigator$/i }));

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

    // Pause & Save, then remount and verify History bar + slide-in History panel
    await user.click(screen.getByRole('button', { name: /Pause & Save/i }));
    unmount();

    const { container } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isAuthenticated={true}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('1 in progress')).toBeInTheDocument();
    });
    // Standalone top amber banner is no longer rendered on initial setup
    expect(screen.queryByText(/Saved In-Progress Attempt Available/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Resume Attempt/i })).not.toBeInTheDocument();

    // Open slide-in History pane using dual-track horizontal transition inside 820px middle column
    await user.click(screen.getByRole('button', { name: /^View$/i }));
    const trackEl = container.querySelector('[data-setup-track]');
    expect(trackEl).toBeInTheDocument();
    expect(trackEl?.parentElement).toHaveClass('overflow-x-hidden');
    expect(trackEl?.parentElement?.parentElement).toHaveClass('max-w-[820px]');
    await waitFor(() => {
      expect(screen.queryByText(/Exam Length & Timing Preset/i)).not.toBeInTheDocument();
    });
    expect(screen.getByText('In Progress (1)')).toBeInTheDocument();
    expect(screen.getByText('Completed (0)')).toBeInTheDocument();
    expect(screen.getByText('No completed attempts.')).toBeInTheDocument();
    expect(screen.getByText('Saved In-Progress Attempt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resume Attempt/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Discard/i })).toBeInTheDocument();
    expect(screen.queryByText(/Live pool:/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Exit Preview/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Begin Preview/i })).not.toBeInTheDocument();

    // Return to setup config pane
    await user.click(screen.getByRole('button', { name: /^Return$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Return$/i })).not.toBeInTheDocument();
    });
    expect(container.querySelector('[data-setup-track="config"]')).toBeInTheDocument();
    expect(screen.getByText(/Exam Length & Timing Preset/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exit Preview/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Begin Preview/i })).toBeInTheDocument();
  });

  it('renders auth-aware History bar and educator preview labels', async () => {
    const user = userEvent.setup();
    const onOpenLocalOnlyModal = vi.fn();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    const { rerender } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isEducatorPreview={false}
        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('button', { name: /Exit Exam/i }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Exit Preview/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Begin Assessment/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Begin Preview/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Sign in to view attempt history for this assessment/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^View$/i })).not.toBeInTheDocument();
    const loginBtn = screen.getByRole('button', { name: /Local Only — GitHub Login/i });
    await user.click(loginBtn);
    expect(onOpenLocalOnlyModal).toHaveBeenCalledTimes(1);

    rerender(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isEducatorPreview={true}
        isAuthenticated={true}
        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('button', { name: /Exit Preview/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Begin Preview/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Begin Assessment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Local Only — GitHub Login/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('No attempts yet')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /^View$/i })).not.toBeInTheDocument();
  });

  it('lists multiple in-progress attempts before completed attempts and updates stats on discard', async () => {
    const user = userEvent.setup();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    await db.adaptiveAttempts.bulkPut([
      {
        id: 'att_inprog_older',
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: 'tutor',
        presetId: catalogItem.adaptiveConfig!.defaultPresetId,
        totalQuestions: 25,
        timeLimitSeconds: null,
        remainingSeconds: null,
        elapsedSeconds: 120,
        status: 'in_progress',
        disciplineSchedule: ['BB'],
        items: [],
        currentIndex: 0,
        currentTheta: 0,
        currentSe: 1.25,
        startedAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:05:00Z',
      },
      {
        id: 'att_inprog_newer',
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: 'exam',
        presetId: catalogItem.adaptiveConfig!.defaultPresetId,
        totalQuestions: 50,
        timeLimitSeconds: 4500,
        remainingSeconds: 4200,
        elapsedSeconds: 300,
        status: 'in_progress',
        disciplineSchedule: ['BB'],
        items: [],
        currentIndex: 0,
        currentTheta: 0,
        currentSe: 1.25,
        startedAt: '2026-12-02T10:00:00Z',
        updatedAt: '2026-12-02T10:10:00Z',
      },
      {
        id: 'att_completed',
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: 'exam',
        presetId: catalogItem.adaptiveConfig!.defaultPresetId,
        totalQuestions: 25,
        timeLimitSeconds: 2280,
        remainingSeconds: 900,
        elapsedSeconds: 1380,
        status: 'completed',
        disciplineSchedule: ['BB'],
        items: [],
        currentIndex: 0,
        currentTheta: 0.5,
        currentSe: 0.4,
        finalScore: 510,
        finalCiLow: 460,
        finalCiHigh: 560,
        finalBand: 'clear_pass',
        startedAt: '2026-12-03T10:00:00Z',
        updatedAt: '2026-12-03T10:25:00Z',
        completedAt: '2026-12-03T10:25:00Z',
      },
    ]);

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isAuthenticated={true}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('2 in progress • 1 completed')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^View$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Exam Length & Timing Preset/i)).not.toBeInTheDocument();
    });

    expect(screen.getByText('In Progress (2)')).toBeInTheDocument();
    expect(screen.getByText('Completed (1)')).toBeInTheDocument();

    const inProgHeadings = screen.getAllByText('Saved In-Progress Attempt');
    expect(inProgHeadings).toHaveLength(2);
    const completedScore = screen.getByText(/Score: 510/i);
    // Verify both in-progress pills appear before the completed pill in DOM order
    expect(
      inProgHeadings[0].compareDocumentPosition(inProgHeadings[1]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      inProgHeadings[1].compareDocumentPosition(completedScore) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Discard one in-progress attempt and verify stats update
    await user.click(screen.getAllByRole('button', { name: /Discard/i })[0]);
    await waitFor(() => {
      expect(screen.getByText('1 in progress • 1 completed')).toBeInTheDocument();
    });
    expect(screen.getByText('In Progress (1)')).toBeInTheDocument();
    expect(screen.getAllByText('Saved In-Progress Attempt')).toHaveLength(1);
  });

  it('supports Local Only history viewing after creating an attempt while logged out and pins the History bar', async () => {
    const user = userEvent.setup();
    const onOpenLocalOnlyModal = vi.fn();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    const { container } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isAuthenticated={false}
        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    // Initially logged out with 0 local attempts: sign-in notice + button in pinned footer
    await waitFor(() => {
      expect(
        screen.getByText(/Sign in to view attempt history for this assessment/i),
      ).toBeInTheDocument();
    });
    const footerEl = screen
      .getByText(/Sign in to view attempt history for this assessment/i)
      .closest('.shrink-0') as HTMLElement | null;
    expect(footerEl).toBeInTheDocument();
    expect(container.querySelector('.overflow-y-auto')).not.toContainElement(footerEl);
    expect(screen.getByRole('button', { name: /Local Only — GitHub Login/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^View$/i })).not.toBeInTheDocument();

    // Start a Tutor Mode attempt and pause & save while still logged out
    await user.click(screen.getByText(/Tutor Mode/i));
    await user.click(screen.getAllByRole('button', { name: /Begin Preview/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Question 1 of 2/i)).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Pause & Save/i }));

    // Bottom bar now shows local stats and View button (login button removed from bottom bar)
    await waitFor(() => {
      expect(screen.getByText('1 in progress')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /^View$/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Local Only — GitHub Login/i })).not.toBeInTheDocument();

    // Open slide-in History panel: shows Local Only History notice + login button
    await user.click(screen.getByRole('button', { name: /^View$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Exam Length & Timing Preset/i)).not.toBeInTheDocument();
    });
    expect(container.querySelector('[data-setup-track="history"]')).toBeInTheDocument();
    expect(screen.getByText('Local Only History')).toBeInTheDocument();
    expect(
      screen.getByText(/Viewing local attempts only\. Sign in with GitHub to view all attempts\./i),
    ).toBeInTheDocument();
    expect(screen.getByText('In Progress (1)')).toBeInTheDocument();
    expect(screen.getByText('Completed (0)')).toBeInTheDocument();
    expect(screen.getByText('Saved In-Progress Attempt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resume Attempt/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Local Only — GitHub Login/i }));
    expect(onOpenLocalOnlyModal).toHaveBeenCalledTimes(1);

    // Resuming from History shows the Resuming card and transitions to Question 1 of 2
    await user.click(screen.getByRole('button', { name: /Resume Attempt/i }));
    await waitFor(() => {
      expect(screen.getByText(/Question 1 of 2/i)).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Pause & Save/i }));
    await waitFor(() => {
      expect(screen.getByText('In Progress (1)')).toBeInTheDocument();
    });
    expect(container.querySelector('[data-setup-track="history"]')).toBeInTheDocument();
    expect(screen.queryByText(/Exam Length & Timing Preset/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Return$/i })).toBeInTheDocument();

    // Discard the only local attempt and Return to setup -> sign-in bar returns
    await user.click(screen.getByRole('button', { name: /Discard/i }));
    await waitFor(() => {
      expect(screen.getByText('No attempts yet')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /^Return$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Return$/i })).not.toBeInTheDocument();
    });
    expect(
      screen.getByText(/Sign in to view attempt history for this assessment/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Local Only — GitHub Login/i })).toBeInTheDocument();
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

    const prepHeading = `Preparing ${catalogItem.title}...`;
    const prepAriaLabel = `Preparing ${catalogItem.title}`;
    expect(screen.getByText(prepHeading)).toBeInTheDocument();
    expect(screen.queryByText(/Loading MLS question bank shards/i)).not.toBeInTheDocument();
    expect(screen.getByText('0% loaded')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: prepAriaLabel })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );

    onPoolProgress?.(10, 20, 'BB_01');
    await waitFor(() => {
      expect(screen.getByText('48% loaded')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', { name: prepAriaLabel })).toHaveAttribute(
      'aria-valuenow',
      '48',
    );

    onPoolProgress?.(20, 20, 'BB_01');
    resolvePool({
      items: mockPool,
      shardsByTopic: new Map([['BB_01', MOCK_MANIFEST.shards[0]]]),
    });

    await waitFor(() => {
      expect(screen.getByText('95% loaded')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', { name: prepAriaLabel })).toHaveAttribute(
      'aria-valuenow',
      '95',
    );
    expect(screen.getByText(prepHeading)).toBeInTheDocument();

    resolveFirstQuestion([mockQuestions[0]]);
    await waitFor(() => {
      expect(screen.getByText('100% loaded')).toBeInTheDocument();
    });
    expect(screen.getByRole('progressbar', { name: prepAriaLabel })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    expect(screen.getByText(prepHeading)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/Question 1 of 2/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(prepHeading)).not.toBeInTheDocument();
  });

  it('disables the Stats button in History view when there are only in-progress attempts', async () => {
    const user = userEvent.setup();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    await db.adaptiveAttempts.put({
      id: 'inprog-only',
      catalogId: catalogItem.id,
      title: catalogItem.title,
      mode: 'exam',
      presetId: 'quick',
      totalQuestions: 25,
      timeLimitSeconds: 2280,
      remainingSeconds: 1800,
      elapsedSeconds: 480,
      status: 'in_progress',
      disciplineSchedule: ['BB'],
      items: [],
      currentIndex: 0,
      currentTheta: 0,
      currentSe: 1.25,
      startedAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:08:00Z',
    });

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isAuthenticated={true}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    const viewButton = await screen.findByRole('button', { name: /^View$/i });
    await user.click(viewButton);

    const statsButton = await screen.findByRole('button', { name: /^Stats$/i });
    expect(statsButton).toBeDisabled();
    expect(statsButton).toHaveAttribute(
      'title',
      'Complete at least one attempt to view progress stats',
    );
  });

  it('slides to Progress Breakdown Stats card, supports mode filtering, and returns cleanly through History list to Config', async () => {
    const user = userEvent.setup();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    await db.adaptiveAttempts.bulkPut([
      {
        id: 'completed-exam-1',
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: 'exam',
        presetId: 'quick',
        totalQuestions: 2,
        timeLimitSeconds: 2280,
        remainingSeconds: 2000,
        elapsedSeconds: 120,
        status: 'completed',
        disciplineSchedule: ['BB', 'BB'],
        items: [
          {
            index: 0,
            questionId: 'q_1',
            topicCode: 'BB_01',
            disciplineCode: 'BB',
            bloomLevel: 'AP',
            difficulty: 3,
            b: -0.2,
            selectedOption: 'A',
            correctOption: 'B',
            isCorrect: false,
            flagged: false,
            eliminatedOptions: [],
            locked: true,
            thetaAfter: -0.4,
            seAfter: 0.8,
            scaledAfter: 360,
            ciLowAfter: 280,
            ciHighAfter: 440,
          },
          {
            index: 1,
            questionId: 'q_2',
            topicCode: 'BB_01',
            disciplineCode: 'BB',
            bloomLevel: 'AP',
            difficulty: 4,
            b: 0.2,
            selectedOption: 'B',
            correctOption: 'B',
            isCorrect: true,
            flagged: false,
            eliminatedOptions: [],
            locked: true,
            thetaAfter: -0.1,
            seAfter: 0.65,
            scaledAfter: 390,
            ciLowAfter: 310,
            ciHighAfter: 470,
          },
        ],
        currentIndex: 1,
        currentTheta: -0.1,
        currentSe: 0.65,
        finalScore: 390,
        finalCiLow: 310,
        finalCiHigh: 470,
        finalBand: 'borderline_fail',
        startedAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-10T10:02:00Z',
        completedAt: '2026-12-10T10:02:00Z',
      },
      {
        id: 'completed-tutor-1',
        catalogId: catalogItem.id,
        title: catalogItem.title,
        mode: 'tutor',
        presetId: 'quick',
        totalQuestions: 2,
        timeLimitSeconds: null,
        remainingSeconds: null,
        elapsedSeconds: 80,
        status: 'completed',
        disciplineSchedule: ['BB', 'BB'],
        items: [
          {
            index: 0,
            questionId: 'q_1',
            topicCode: 'BB_01',
            disciplineCode: 'BB',
            bloomLevel: 'AP',
            difficulty: 3,
            b: -0.2,
            selectedOption: 'B',
            correctOption: 'B',
            isCorrect: true,
            flagged: false,
            eliminatedOptions: [],
            locked: true,
            thetaAfter: 0.4,
            seAfter: 0.7,
            scaledAfter: 460,
            ciLowAfter: 390,
            ciHighAfter: 530,
          },
          {
            index: 1,
            questionId: 'q_2',
            topicCode: 'BB_01',
            disciplineCode: 'BB',
            bloomLevel: 'AP',
            difficulty: 5,
            b: 0.5,
            selectedOption: 'B',
            correctOption: 'B',
            isCorrect: true,
            flagged: false,
            eliminatedOptions: [],
            locked: true,
            thetaAfter: 0.85,
            seAfter: 0.6,
            scaledAfter: 520,
            ciLowAfter: 455,
            ciHighAfter: 585,
          },
        ],
        currentIndex: 1,
        currentTheta: 0.85,
        currentSe: 0.6,
        finalScore: 520,
        finalCiLow: 455,
        finalCiHigh: 585,
        finalBand: 'clear_pass',
        startedAt: '2026-12-11T12:00:00Z',
        updatedAt: '2026-12-11T12:01:20Z',
        completedAt: '2026-12-11T12:01:20Z',
      },
    ]);

    const { container } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        isAuthenticated={true}
        onExit={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    const viewButton = await screen.findByRole('button', { name: /^View$/i });
    await user.click(viewButton);

    await waitFor(() => {
      expect(container.querySelector('[data-setup-track]')).toHaveAttribute(
        'data-setup-track',
        'history',
      );
    });

    const statsButton = await screen.findByRole('button', { name: /^Stats$/i });
    expect(statsButton).toBeEnabled();
    await user.click(statsButton);

    await waitFor(() => {
      expect(container.querySelector('[data-history-track]')).toHaveAttribute(
        'data-history-track',
        'stats',
      );
    });

    // Stats button hidden while in Stats view; Return button and Title Card stay visible
    expect(screen.queryByRole('button', { name: /^Stats$/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: catalogItem.title }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /Return/i })).toBeInTheDocument();

    // Summary KPIs, Trend chart, and Category Mastery rendered
    expect(screen.getByText('Progress Breakdown')).toBeInTheDocument();
    expect(screen.getByText('Latest Score')).toBeInTheDocument();
    expect(screen.getByText('+130')).toBeInTheDocument();
    expect(screen.getByText('Avg: 455')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument(); // Pass rate (1 of 2)
    expect(screen.getAllByText('75%').length).toBeGreaterThanOrEqual(2); // Overall accuracy & Blood Banking mastery (3/4)
    expect(screen.getByText('50s / Q')).toBeInTheDocument(); // 200s / 4 Qs
    expect(screen.getByRole('img', { name: 'Completed attempts score trend' })).toBeInTheDocument();
    expect(screen.getByText('Category Mastery')).toBeInTheDocument();
    expect(screen.getByText('Blood Banking')).toBeInTheDocument();

    // Mode filter slicing
    await user.click(screen.getByRole('button', { name: /Exam Sim \(1\)/i }));
    expect(screen.getByText('Based on 1 completed attempt')).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument(); // Pass rate in Exam Sim

    await user.click(screen.getByRole('button', { name: /Tutor \(1\)/i }));
    expect(screen.getByText('Based on 1 completed attempt')).toBeInTheDocument();
    expect(screen.getAllByText('100%').length).toBeGreaterThanOrEqual(1);

    // Return once -> back to History list, Stats button restored
    await user.click(screen.getByRole('button', { name: /Return/i }));
    await waitFor(() => {
      expect(container.querySelector('[data-history-track]')).toHaveAttribute(
        'data-history-track',
        'list',
      );
    });
    expect(screen.getByRole('button', { name: /^Stats$/i })).toBeEnabled();

    // Return again -> back to Exam Setup config pane
    await user.click(screen.getByRole('button', { name: /Return/i }));
    await waitFor(() => {
      expect(container.querySelector('[data-setup-track]')).toHaveAttribute(
        'data-setup-track',
        'config',
      );
    });
  });

  it('invokes onPause without the saved-locally notice and supports direct resumeAttempt', async () => {
    const user = userEvent.setup();
    const onPause = vi.fn().mockResolvedValue(undefined);
    const onNotice = vi.fn();
    const onExit = vi.fn();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    const { unmount } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        autoStart={true}
        isEducatorPreview={false}
        onPause={onPause}
        onNotice={onNotice}
        onExit={onExit}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Question 1 of/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Pause & Save/i }));

    await waitFor(() => {
      expect(onPause).toHaveBeenCalledTimes(1);
    });
    expect(onPause.mock.calls[0][0].status).toBe('in_progress');
    expect(onNotice).not.toHaveBeenCalledWith(
      'Adaptive exam progress saved locally. You can resume anytime.',
    );
    expect(onExit).toHaveBeenCalledTimes(1);

    const saved = onPause.mock.calls[0][0];
    unmount();

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        autoStart={true}
        resumeAttempt={saved}
        isEducatorPreview={false}
        onExit={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(new RegExp(`Question ${saved.currentIndex + 1} of ${saved.totalQuestions}`, 'i'))).toBeInTheDocument();
    });
  });

  it('cleans up prepare hold timers on unmount and surfaces save/delete errors cleanly', async () => {
    const user = userEvent.setup();
    const onNotice = vi.fn();
    const catalogItem = buildBuiltinAdaptivePrebuilts(MOCK_MANIFEST)[0];

    // Unmount mid-prepare should clear the pending hold timer without throwing or leaking timers
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout');
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const { unmount } = render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        autoStart={true}
        onExit={vi.fn()}
        onNotice={onNotice}
      />,
    );
    await waitFor(() => {
      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 260);
    });
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    setTimeoutSpy.mockRestore();
    clearTimeoutSpy.mockRestore();

    // Error during discard surfaces via onNotice without unhandled rejection
    const adaptiveStore = await import('@/lib/adaptiveStore');
    await adaptiveStore.saveAdaptiveAttempt({
      id: 'att_err_1',
      catalogId: catalogItem.id,
      title: catalogItem.title,
      mode: 'tutor',
      presetId: catalogItem.adaptiveConfig!.defaultPresetId,
      totalQuestions: 2,
      endless: false,
      timeLimitSeconds: null,
      remainingSeconds: null,
      elapsedSeconds: 10,
      status: 'in_progress',
      disciplineSchedule: ['BB', 'BB'],
      items: [],
      currentIndex: 0,
      currentTheta: 0,
      currentSe: 1.25,
      startedAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:01:00Z',
    });

    const deleteSpy = vi
      .spyOn(adaptiveStore, 'deleteAdaptiveAttempt')
      .mockRejectedValueOnce(new Error('IDB delete failed'));

    render(
      <AdaptiveExamView
        manifest={MOCK_MANIFEST}
        catalogItem={catalogItem}
        onExit={vi.fn()}
        onNotice={onNotice}
      />,
    );

    const viewBtn = await screen.findByRole('button', { name: /^View$/i });
    await user.click(viewBtn);
    const discardBtns = await screen.findAllByRole('button', { name: /Discard/i });
    await user.click(discardBtns[0]);

    await waitFor(() => {
      expect(onNotice).toHaveBeenCalledWith('IDB delete failed');
    });
    deleteSpy.mockRestore();
  });
});

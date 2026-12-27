import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LearnerExamRunner } from '@/learner/LearnerExamRunner';
import type { LearnerAttemptRecord } from '@/lib/db';
import type { QuestionRecord } from '@/types/question';

const mockQuestions: QuestionRecord[] = [
  {
    id: 'q_1',
    displayId: 'Q1',
    disciplineCode: 'HE',
    disciplineName: 'Hematology',
    topicCode: 'HE_01',
    topicName: 'Anemias',
    taxonomicCode: '1.1',
    ascpSubtopic: 'Iron',
    leafTopic: 'IDA',
    ascpPath: 'HE > Anemias',
    guidelines: ['MLS-1'],
    subsetTags: [],
    bloomLevel: 'Apply',
    difficulty: 3,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'Which finding is classic for iron deficiency anemia?',
    options: [
      { label: 'A', text: 'Low ferritin', weight: 100, feedback: 'Correct! Ferritin drops early.' },
      { label: 'B', text: 'High ferritin', weight: 0, feedback: 'Ferritin is low in IDA.' },
    ],
    hint: 'Think iron stores.',
    similarIds: [],
    sourceFiles: [],
  },
];

describe('LearnerExamRunner', () => {
  it('shows distraction-free Review mode with immediate feedback after Check Answer', async () => {
    render(
      <LearnerExamRunner
        attemptId="att_1"
        title="IDA Practice"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={mockQuestions}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={vi.fn()}
        onComplete={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByText('Question 1 of 1')).toBeInTheDocument();
    expect(screen.getByTestId('assessment-dock-progress')).toBeInTheDocument();
    expect(screen.queryByText('IDA Practice')).not.toBeInTheDocument();
    expect(screen.queryByText('Hematology')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide timer' })).not.toBeInTheDocument();

    // Before Check Answer: Show Hint reveals hint + Topic Path without Bloom level
    fireEvent.click(screen.getByRole('button', { name: 'Show Hint' }));
    expect(screen.getByText('Think iron stores.')).toBeInTheDocument();
    expect(screen.getAllByText(/Topic Path:/i)).toHaveLength(1);
    expect(screen.getByText(/HE > Anemias/)).toBeInTheDocument();
    expect(screen.queryByText('Apply')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Low ferritin'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Answer' }));
    expect(screen.getByText('Correct! Ferritin drops early.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide Hint' })).toBeInTheDocument();
    expect(screen.getAllByText(/Topic Path:/i)).toHaveLength(1);
    expect(screen.queryByText('Apply')).not.toBeInTheDocument();
  });

  it('uses Pre-Submission Review and hides assignment banner during delivery when feedbackPolicy is score_only', async () => {
    const onComplete = vi.fn();
    render(
      <LearnerExamRunner
        attemptId="att_2"
        title="Graded Quiz"
        mode="exam"
        sourceType="assigned"
        assignmentId="asg_1"
        courseTitle="Hematology 401"
        feedbackPolicy="score_only"
        timeLimitSeconds={600}
        questions={mockQuestions}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={vi.fn()}
        onComplete={onComplete}
        onExit={vi.fn()}
      />,
    );

    // Strictly distraction-free: no assignment banner during active delivery
    expect(screen.queryByText(/automatically shared with the course/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide timer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review & Submit' })).toBeDisabled();

    fireEvent.click(screen.getByText('Low ferritin'));
    fireEvent.click(screen.getByRole('button', { name: 'Review & Submit' }));

    expect(screen.getByText('Pre-Submission Exam Review')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Submit Exam for Scoring' }));

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText(/score-only/i)).toBeInTheDocument();
    expect(screen.queryByText('Correct! Ferritin drops early.')).not.toBeInTheDocument();
  });

  it('allows skipping unanswered questions in Review mode and hides timer', () => {
    const twoQuestions: QuestionRecord[] = [
      mockQuestions[0],
      {
        ...mockQuestions[0],
        id: 'q_2',
        displayId: 'Q2',
        questionText: 'Second review question stem?',
      },
    ];

    render(
      <LearnerExamRunner
        attemptId="att_review_skip"
        title="Review Skip Drill"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={twoQuestions}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={vi.fn()}
        onComplete={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    const nextBtn = screen.getByRole('button', { name: 'Next' });
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    expect(screen.getByText('Question 2 of 2')).toBeInTheDocument();
    expect(screen.getByText('Second review question stem?')).toBeInTheDocument();
  });

  it('cycles endlessly through the pool and prefers same or easier difficulty when skipping', () => {
    const onComplete = vi.fn();
    const threeQuestions: QuestionRecord[] = [
      { ...mockQuestions[0], id: 'q_1', difficulty: 4, questionText: 'First endless (diff 4)?' },
      { ...mockQuestions[0], id: 'q_2', difficulty: 7, questionText: 'Hard endless (diff 7)?' },
      { ...mockQuestions[0], id: 'q_3', difficulty: 3, questionText: 'Easier endless (diff 3)?' },
    ];

    render(
      <LearnerExamRunner
        attemptId="att_endless"
        title="Endless Drill"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={threeQuestions}
        endless={true}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={vi.fn()}
        onComplete={onComplete}
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByText('Question 1 (∞)')).toBeInTheDocument();
    const finishBtn = screen.getByRole('button', { name: 'Finish & Submit' });
    expect(finishBtn).toBeDisabled();

    // Skip Q1 (diff 4) without answering -> should pick closer same/easier (diff 3 over diff 7)
    const nextBtn = screen.getByRole('button', { name: 'Next' });
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);
    expect(screen.getByText('Question 2 (∞)')).toBeInTheDocument();
    expect(screen.getByText('Easier endless (diff 3)?')).toBeInTheDocument();

    // Answer Q2 and advance
    fireEvent.click(screen.getByText('Low ferritin'));
    expect(finishBtn).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Check Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Question 3 (∞)')).toBeInTheDocument();

    // Submit without answering Q3 -> only the 1 answered item is scored & saved
    fireEvent.click(screen.getByRole('button', { name: 'Finish & Submit' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    const saved = onComplete.mock.calls[0][0];
    expect(saved.totalQuestions).toBe(1);
    expect(saved.correctCount).toBe(1);
    expect(saved.scorePct).toBe(100);
    expect(saved.items).toHaveLength(1);
  });

  it('hydrates state from resumeAttempt and saves in-progress state when clicking Pause & Save', async () => {
    const onSaveProgress = vi.fn().mockResolvedValue(undefined);
    const onExit = vi.fn();
    const twoQuestions: QuestionRecord[] = [
      mockQuestions[0],
      {
        ...mockQuestions[0],
        id: 'q_2',
        displayId: 'Q2',
        questionText: 'Second resumed question stem?',
        options: [
          { label: 'A', text: 'Option two A', weight: 100, feedback: 'Correct two.' },
          { label: 'B', text: 'Option two B', weight: 0, feedback: 'Wrong two.' },
        ],
      },
    ];

    const resumeAttempt: LearnerAttemptRecord = {
      id: 'att_resume_1',
      kind: 'fixed',
      sourceType: 'custom',
      sourceId: null,
      title: 'Resumed Custom Drill',
      mode: 'tutor',
      status: 'in_progress',
      totalQuestions: 2,
      correctCount: 1,
      scorePct: null,
      timeLimitSeconds: null,
      remainingSeconds: null,
      elapsedSeconds: 65,
      currentIndex: 1,
      items: [
        {
          index: 0,
          questionId: 'q_1',
          disciplineCode: 'HE',
          topicCode: 'HE_01',
          bloomLevel: 'Apply',
          difficulty: 3,
          selectedOption: 'A',
          correctOption: 'A',
          isCorrect: true,
          flagged: true,
          eliminatedOptions: ['B'],
          timeSpentMs: 15000,
        },
        {
          index: 1,
          questionId: 'q_2',
          disciplineCode: 'HE',
          topicCode: 'HE_01',
          bloomLevel: 'Apply',
          difficulty: 3,
          selectedOption: null,
          correctOption: 'A',
          isCorrect: null,
          flagged: false,
          eliminatedOptions: ['B'],
          timeSpentMs: 5000,
        },
      ],
      startedAt: '2026-12-21T12:00:00.000Z',
      completedAt: null,
      updatedAt: '2026-12-21T12:01:05.000Z',
    };

    render(
      <LearnerExamRunner
        attemptId="att_resume_1"
        title="Resumed Custom Drill"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={twoQuestions}
        resumeAttempt={resumeAttempt}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={onSaveProgress}
        onComplete={vi.fn()}
        onExit={onExit}
      />,
    );

    // Starts on resumed index (Q2)
    expect(screen.getByText('Question 2 of 2')).toBeInTheDocument();
    expect(screen.getByText('Second resumed question stem?')).toBeInTheDocument();

    // Navigating back to Q1 shows checked feedback and flagged state restored
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByText('Correct! Ferritin drops early.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Flagged' })).toBeInTheDocument();

    // Clicking Pause & Save saves progress before invoking onExit
    fireEvent.click(screen.getByRole('button', { name: 'Pause & Save' }));
    await waitFor(() => {
      expect(onExit).toHaveBeenCalledTimes(1);
    });
    expect(onSaveProgress).toHaveBeenCalled();
    const lastSaved = onSaveProgress.mock.calls[onSaveProgress.mock.calls.length - 1][0];
    expect(lastSaved.status).toBe('in_progress');
    expect(lastSaved.id).toBe('att_resume_1');
    expect(lastSaved.items[0].selectedOption).toBe('A');
    expect(lastSaved.items[0].flagged).toBe(true);
    expect(lastSaved.items[0].eliminatedOptions).toEqual(['B']);
    expect(onExit).toHaveBeenCalledWith(
      expect.objectContaining({
        completed: false,
        savedToHistory: true,
        attemptRecord: expect.objectContaining({
          id: 'att_resume_1',
          status: 'in_progress',
        }),
      }),
    );
  });

  it('passes exit metadata with savedToHistory=false when clicking Pause & Save with 0 answers', async () => {
    const onSaveProgress = vi.fn().mockResolvedValue(undefined);
    const onExit = vi.fn();

    render(
      <LearnerExamRunner
        attemptId="att_unstarted_1"
        title="Unstarted Custom Drill"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={mockQuestions}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={onSaveProgress}
        onComplete={vi.fn()}
        onExit={onExit}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Pause & Save' }));
    await waitFor(() => {
      expect(onExit).toHaveBeenCalledTimes(1);
    });
    expect(onSaveProgress).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledWith({
      completed: false,
      savedToHistory: false,
      attemptRecord: expect.objectContaining({
        id: 'att_unstarted_1',
        title: 'Unstarted Custom Drill',
        status: 'in_progress',
      }),
    });
  });

  it('opens upward Navigator showing only administered questions so far', () => {
    const threeQuestions: QuestionRecord[] = [
      mockQuestions[0],
      { ...mockQuestions[0], id: 'q_2', questionText: 'Question two stem' },
      { ...mockQuestions[0], id: 'q_3', questionText: 'Question three stem' },
    ];

    render(
      <LearnerExamRunner
        attemptId="att_nav"
        title="Nav Test"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={threeQuestions}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={vi.fn()}
        onComplete={vi.fn()}
        onExit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Navigator' }));
    expect(screen.getByText('Administered Questions (1 of 3)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Navigator' }));
    expect(screen.getByText('Administered Questions (2 of 3)')).toBeInTheDocument();
  });

  it('opens in read-only reviewMode with Navigator collapsed by default, green/red pills when expanded, rationales, hint toggle, and Back to History', () => {
    const onExit = vi.fn();
    const onSaveProgress = vi.fn();
    const twoQuestions: QuestionRecord[] = [
      mockQuestions[0],
      {
        ...mockQuestions[0],
        id: 'q_2',
        displayId: 'Q2',
        questionText: 'Second review question stem?',
        options: [
          { label: 'A', text: 'Option A', weight: 100, feedback: 'A is right.' },
          { label: 'B', text: 'Option B', weight: 0, feedback: 'B is wrong.' },
        ],
      },
    ];
    const completedAttempt: LearnerAttemptRecord = {
      id: 'att_done_review',
      kind: 'fixed',
      sourceType: 'custom',
      sourceId: null,
      title: 'IDA Review Test',
      mode: 'exam',
      status: 'completed',
      totalQuestions: 2,
      correctCount: 1,
      scorePct: 50,
      timeLimitSeconds: 300,
      remainingSeconds: 120,
      elapsedSeconds: 180,
      currentIndex: 1,
      items: [
        {
          index: 0,
          questionId: 'q_1',
          disciplineCode: 'HE',
          topicCode: 'HE_01',
          bloomLevel: 'Apply',
          difficulty: 3,
          selectedOption: 'A',
          correctOption: 'A',
          isCorrect: true,
          flagged: false,
          eliminatedOptions: [],
          timeSpentMs: 10000,
        },
        {
          index: 1,
          questionId: 'q_2',
          disciplineCode: 'HE',
          topicCode: 'HE_01',
          bloomLevel: 'Apply',
          difficulty: 3,
          selectedOption: 'B',
          correctOption: 'A',
          isCorrect: false,
          flagged: false,
          eliminatedOptions: [],
          timeSpentMs: 15000,
        },
      ],
      startedAt: '2026-12-22T12:00:00.000Z',
      completedAt: '2026-12-22T12:03:00.000Z',
      updatedAt: '2026-12-22T12:03:00.000Z',
    };

    render(
      <LearnerExamRunner
        attemptId={completedAttempt.id}
        title={completedAttempt.title}
        mode="exam"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={twoQuestions}
        resumeAttempt={completedAttempt}
        reviewMode={true}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={onSaveProgress}
        onComplete={vi.fn()}
        onExit={onExit}
      />,
    );

    // Navigator starts collapsed by default with fixed pb-20 clearance
    expect(screen.queryByText('Administered Questions (2 of 2)')).not.toBeInTheDocument();
    const runnerContent = screen.getByTestId('assessment-runner-content');
    expect(runnerContent.className).toContain('pb-20');
    expect(screen.getByText('1/2 (50%)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide timer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Flag/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('assessment-dock-progress')).not.toBeInTheDocument();

    // Rationale and Topic Path revealed immediately on Q1 without Bloom level
    expect(screen.getByText('Correct! Ferritin drops early.')).toBeInTheDocument();
    expect(screen.getAllByText(/Topic Path:/i)).toHaveLength(1);
    expect(screen.queryByText('Apply')).not.toBeInTheDocument();

    // Show Hint is available in completed review without duplicating Topic Path
    fireEvent.click(screen.getByRole('button', { name: 'Show Hint' }));
    expect(screen.getByText('Think iron stores.')).toBeInTheDocument();
    expect(screen.getAllByText(/Topic Path:/i)).toHaveLength(1);

    // Expanding Navigator keeps fixed pb-20 clearance and reveals green/red pills
    fireEvent.click(screen.getByRole('button', { name: 'Navigator' }));
    expect(screen.getByText('Administered Questions (2 of 2)')).toBeInTheDocument();
    expect(runnerContent.className).toContain('pb-20');
    const pill1 = screen.getByRole('button', { name: '1' });
    const pill2 = screen.getByRole('button', { name: '2' });
    expect(pill1.className).toContain('bg-emerald-600');
    expect(pill2.className).toContain('bg-rose-50');

    // Jump to Q2 via navigator keeps navigator expanded and does not call onSaveProgress
    fireEvent.click(pill2);
    expect(screen.getByText('Second review question stem?')).toBeInTheDocument();
    expect(screen.getByText('Administered Questions (2 of 2)')).toBeInTheDocument();
    expect(screen.getByText('B is wrong.')).toBeInTheDocument();
    expect(onSaveProgress).not.toHaveBeenCalled();

    // Back to History calls onExit
    fireEvent.click(screen.getByRole('button', { name: 'Back to History' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('scores multi-select weight > 0 options in submitted local summary and preserves unchanged answeredAt timestamps', async () => {
    const onSaveProgress = vi.fn().mockResolvedValue(undefined);
    const onComplete = vi.fn().mockResolvedValue(undefined);
    const initialAnsweredAt = '2026-12-20T09:00:00.000Z';
    const multiQuestion: QuestionRecord = {
      ...mockQuestions[0],
      id: 'q_multi',
      displayId: 'QM1',
      questionText: 'Select both positive findings.',
      options: [
        { label: 'A', text: 'Finding A', weight: 50, feedback: 'A is part of the key.' },
        { label: 'B', text: 'Finding B', weight: 50, feedback: 'B is part of the key.' },
        { label: 'C', text: 'Finding C', weight: 0, feedback: 'C is incorrect.' },
      ],
    };
    const secondQuestion: QuestionRecord = {
      ...mockQuestions[0],
      id: 'q_second',
      displayId: 'Q2',
      questionText: 'Second question stem?',
    };
    const resumeAttempt: LearnerAttemptRecord = {
      id: 'att_multi_1',
      kind: 'fixed',
      sourceType: 'custom',
      sourceId: null,
      title: 'Multi-Select Quiz',
      mode: 'tutor',
      status: 'in_progress',
      totalQuestions: 2,
      correctCount: 1,
      scorePct: null,
      timeLimitSeconds: null,
      remainingSeconds: null,
      elapsedSeconds: 30,
      currentIndex: 0,
      items: [
        {
          index: 0,
          questionId: 'q_multi',
          disciplineCode: 'HE',
          topicCode: 'HE_01',
          bloomLevel: 'Apply',
          difficulty: 3,
          selectedOption: 'B, A',
          correctOption: 'A,B',
          isCorrect: true,
          flagged: false,
          eliminatedOptions: [],
          timeSpentMs: 10000,
          answeredAt: initialAnsweredAt,
        },
        {
          index: 1,
          questionId: 'q_second',
          disciplineCode: 'HE',
          topicCode: 'HE_01',
          bloomLevel: 'Apply',
          difficulty: 3,
          selectedOption: null,
          correctOption: 'A',
          isCorrect: null,
          flagged: false,
          eliminatedOptions: [],
          timeSpentMs: 0,
        },
      ],
      startedAt: '2026-12-20T08:59:00.000Z',
      completedAt: null,
      updatedAt: '2026-12-20T09:00:10.000Z',
    };

    render(
      <LearnerExamRunner
        attemptId="att_multi_1"
        title="Multi-Select Quiz"
        mode="tutor"
        sourceType="custom"
        timeLimitSeconds={null}
        questions={[multiQuestion, secondQuestion]}
        resumeAttempt={resumeAttempt}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={onSaveProgress}
        onComplete={onComplete}
        onExit={vi.fn()}
      />,
    );

    // Move to Q2 without changing Q1 -> Q1 answeredAt must remain preserved
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onSaveProgress).toHaveBeenCalledTimes(1);
    expect(onSaveProgress.mock.calls[0][0].items[0].answeredAt).toBe(initialAnsweredAt);

    // Answer Q2 and finish -> local fallback summary counts multi-select weight > 0 as correct (2 / 2, 100%)
    fireEvent.click(screen.getByText('Low ferritin'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish & View Score Report' }));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
    const completedRecord = onComplete.mock.calls[0][0] as LearnerAttemptRecord;
    expect(completedRecord.items[0].answeredAt).toBe(initialAnsweredAt);
    expect(completedRecord.items[1].answeredAt).toBeTruthy();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText(/2 \/ 2 correct/)).toBeInTheDocument();
  });
});

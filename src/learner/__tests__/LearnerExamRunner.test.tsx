import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LearnerExamRunner } from '@/learner/LearnerExamRunner';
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
  it('shows immediate feedback in Tutor mode', async () => {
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

    fireEvent.click(screen.getByText('Low ferritin'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Answer' }));
    expect(screen.getByText('Correct! Ferritin drops early.')).toBeInTheDocument();
  });

  it('hides answer key and rationales when assignment feedbackPolicy is score_only', async () => {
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
        timeLimitSeconds={null}
        questions={mockQuestions}
        bookmarkedIds={new Set()}
        onToggleBookmark={vi.fn()}
        onSaveProgress={vi.fn()}
        onComplete={onComplete}
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByText(/automatically shared with the course/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Low ferritin'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText(/score-only/i)).toBeInTheDocument();
    expect(screen.queryByText('Correct! Ferritin drops early.')).not.toBeInTheDocument();
  });
});

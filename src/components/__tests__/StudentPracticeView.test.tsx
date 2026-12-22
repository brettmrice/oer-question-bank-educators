import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StudentPracticeView } from '@/components/StudentPracticeView';
import type { QuizStructure } from '@/lib/quizStructure';
import type { QuestionRecord } from '@/types/question';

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
});

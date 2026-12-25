import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuizSidebarExportPanel } from '@/components/QuizSidebarExportPanel';
import type { QuizWorkspaceRecord } from '@/lib/db';
import type { QuestionRecord } from '@/types/question';

const SAMPLE_QUIZ = {
  id: 'q1',
  name: 'Hematology Midterm',
  description: '',
  questionIds: ['item-1'],
  customPoints: {},
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as unknown as QuizWorkspaceRecord;

const SAMPLE_QUESTIONS = [
  {
    id: 'item-1',
    disciplineCode: 'HE',
    topicCode: 'HE-01',
    questionText: 'Sample stem?',
    options: [
      { id: 'a', text: 'A', weight: 100, feedback: '' },
      { id: 'b', text: 'B', weight: 0, feedback: '' },
    ],
  },
] as unknown as QuestionRecord[];

describe('QuizSidebarExportPanel slide-in My Courses card', () => {
  it('slides in My Courses card from the right when signed out, shows sign-in button, and slides back on Back to Share', async () => {
    const user = userEvent.setup();
    const onOpenLocalOnlyModal = vi.fn();

    render(
      <QuizSidebarExportPanel
        quiz={SAMPLE_QUIZ}
        questions={SAMPLE_QUESTIONS}
        githubSession={null}
        onOpenLocalOnlyModal={onOpenLocalOnlyModal}
      />,
    );

    const assignBtn = screen.getByRole('button', { name: /Assign to Linked Course/i });
    const track = screen.getByLabelText('Export Quiz').firstElementChild as HTMLElement;
    expect(track.className).toContain('translate-x-0');

    await user.click(assignBtn);
    expect(track.className).toContain('-translate-x-1/2');

    const myCoursesPane = screen.getByLabelText('My Courses');
    expect(within(myCoursesPane).getByText('Assign Quiz to Course')).toBeInTheDocument();
    expect(within(myCoursesPane).getByText(/NAACLS-accredited program/i)).toBeInTheDocument();

    const signInBtn = within(myCoursesPane).getByRole('button', {
      name: /Local Only — GitHub Login/i,
    });
    await user.click(signInBtn);
    expect(onOpenLocalOnlyModal).toHaveBeenCalledTimes(1);

    await user.click(within(myCoursesPane).getByRole('button', { name: /Back to Share/i }));
    expect(track.className).toContain('translate-x-0');
  });

  it('shows Clone to My Quizzes inside Share & Backup only when onCloneToMyQuizzes is provided', async () => {
    const user = userEvent.setup();
    const onCloneToMyQuizzes = vi.fn();

    const { rerender } = render(
      <QuizSidebarExportPanel
        quiz={SAMPLE_QUIZ}
        questions={SAMPLE_QUESTIONS}
        githubSession={null}
      />,
    );

    expect(screen.queryByRole('button', { name: /Clone to My Quizzes/i })).not.toBeInTheDocument();

    rerender(
      <QuizSidebarExportPanel
        quiz={SAMPLE_QUIZ}
        questions={SAMPLE_QUESTIONS}
        githubSession={null}
        onCloneToMyQuizzes={onCloneToMyQuizzes}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Clone to My Quizzes/i }));
    expect(onCloneToMyQuizzes).toHaveBeenCalledTimes(1);
  });
});

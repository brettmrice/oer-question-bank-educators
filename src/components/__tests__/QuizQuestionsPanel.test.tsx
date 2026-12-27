import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuizQuestionsPanel } from '@/components/QuizQuestionsPanel';
import type { QuizWorkspaceRecord } from '@/lib/db';
import type { ManifestData, QuestionRecord } from '@/types/question';

const QUIZ: QuizWorkspaceRecord = {
  id: 'quiz-1',
  name: 'Hematology & Blood Bank',
  description: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  questionIds: ['q1', 'q2', 'q3'],
  customPoints: {},
};

const QUESTIONS: QuestionRecord[] = [
  {
    id: 'q1',
    displayId: 'HE_02-AP-0001',
    disciplineCode: 'HE',
    disciplineName: 'Hematology',
    topicCode: 'HE_02',
    topicName: 'Disease States',
    taxonomicCode: 'HE_02-A-01',
    ascpSubtopic: 'Anemias',
    leafTopic: 'Iron Deficiency Anemia',
    ascpPath: 'Hematology > Disease States > Anemias > Iron Deficiency Anemia',
    subsetTags: [],
    bloomLevel: 'AP',
    difficulty: 5,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'First quiz stem on iron deficiency.',
    options: [
      { label: 'A', text: 'Low ferritin', weight: 100, feedback: 'Correct' },
      { label: 'B', text: 'High ferritin', weight: 0, feedback: 'Incorrect' },
    ],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  },
  {
    id: 'q2',
    displayId: 'BB_01-RE-0002',
    disciplineCode: 'BB',
    disciplineName: 'Blood Banking',
    topicCode: 'BB_01',
    topicName: 'Blood Products',
    taxonomicCode: 'BB_01-A-01',
    ascpSubtopic: 'RBCs',
    leafTopic: 'Storage',
    ascpPath: 'Blood Banking > Blood Products > RBCs > Storage',
    subsetTags: [],
    bloomLevel: 'RE',
    difficulty: 3,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'Second quiz stem on RBC storage.',
    options: [
      { label: 'A', text: '1-6 C', weight: 100, feedback: 'Correct' },
      { label: 'B', text: '20-24 C', weight: 0, feedback: 'Incorrect' },
    ],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  },
  {
    id: 'q3',
    displayId: 'HE_04-AN-0003',
    disciplineCode: 'HE',
    disciplineName: 'Hematology',
    topicCode: 'HE_04',
    topicName: 'Hemostasis',
    taxonomicCode: 'HE_04-A-01',
    ascpSubtopic: 'Coagulation',
    leafTopic: 'Factor VIII',
    ascpPath: 'Hematology > Hemostasis > Coagulation > Factor VIII',
    subsetTags: [],
    bloomLevel: 'AN',
    difficulty: 7,
    difficultyRationale: '',
    questionType: 'MC',
    objective: '',
    questionText: 'Third quiz stem on Factor VIII.',
    options: [
      { label: 'A', text: 'Hemophilia A', weight: 100, feedback: 'Correct' },
      { label: 'B', text: 'Hemophilia B', weight: 0, feedback: 'Incorrect' },
    ],
    hint: '',
    similarIds: [],
    sourceFiles: [],
  },
];

describe('QuizQuestionsPanel', () => {
  it('renders quiz questions in saved order with plain-text question numbers, Move Up/Down controls, and no sort dropdown', async () => {
    const user = userEvent.setup();
    const onReorderQuestion = vi.fn();

    const { container } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={onReorderQuestion}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(
      within(container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement).getByText('1'),
    ).toBeInTheDocument();
    expect(
      within(container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement).getByText('2'),
    ).toBeInTheDocument();
    expect(
      within(container.querySelector('[data-quiz-question-id="q3"]') as HTMLElement).getByText('3'),
    ).toBeInTheDocument();
    expect(screen.getByText(/First quiz stem/)).toBeInTheDocument();
    expect(screen.getByText(/Second quiz stem/)).toBeInTheDocument();
    expect(screen.getByText(/Third quiz stem/)).toBeInTheDocument();

    // Boundary disabled states
    expect(screen.getByRole('button', { name: 'Move question #1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move question #3 down' })).toBeDisabled();

    // Reorder middle question up and down
    await user.click(screen.getByRole('button', { name: 'Move question #2 up' }));
    expect(onReorderQuestion).toHaveBeenCalledWith('quiz-1', 1, 0);

    await user.click(screen.getByRole('button', { name: 'Move question #2 down' }));
    expect(onReorderQuestion).toHaveBeenCalledWith('quiz-1', 1, 2);
    await user.unhover(screen.getByRole('button', { name: 'Move question #2 down' }));

    // Bottom status bar shows Question 1 of 3 without a sort dropdown, and cards have no persistent focus border
    expect(screen.queryByRole('combobox', { name: /Sort/i })).not.toBeInTheDocument();
    expect(document.querySelector('[data-focused]')).toBeNull();
    const statusText = screen.getByText(
      (_, node) => node?.tagName === 'SPAN' && node?.textContent === 'Question 1 of 3',
    );
    expect(statusText).toBeInTheDocument();
  });

  it('filters questions by activeTopicFilter while keeping true quiz question numbers and supports clearing filter', async () => {
    const user = userEvent.setup();
    const onClearTopicFilter = vi.fn();

    const { container } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={{ key: 'disc:BB', label: 'Blood Banking' }}
        onClearTopicFilter={onClearTopicFilter}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(screen.queryByText(/First quiz stem/)).not.toBeInTheDocument();
    expect(screen.getByText(/Second quiz stem/)).toBeInTheDocument();
    expect(screen.queryByText(/Third quiz stem/)).not.toBeInTheDocument();

    // Preserves true quiz question number 2 even when filtered to 1 item
    expect(
      within(container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement).getByText('2'),
    ).toBeInTheDocument();
    expect(screen.queryByText('#2')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 3 in quiz')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear topic filter: Blood Banking' }));
    expect(onClearTopicFilter).toHaveBeenCalledTimes(1);
  });

  it('smoothly scrolls to and highlights a requested question, fades out without persistent focus border, and steps faster on subsequent jumps', () => {
    vi.useFakeTimers();
    try {
      const { container, rerender } = render(
        <QuizQuestionsPanel
          quiz={QUIZ}
          questions={QUESTIONS}
          loading={false}
          activeTopicFilter={null}
          onClearTopicFilter={vi.fn()}
          onReturnToBank={vi.fn()}
          onReorderQuestion={vi.fn()}
          scrollToQuestionRequest={null}
          questionCardProps={{
            globalReveal: false,
            quizzes: [QUIZ],
            activeQuizId: QUIZ.id,
          }}
        />,
      );

      expect(container.querySelector('[data-focused]')).toBeNull();

      const q1Wrapper = container.querySelector('[data-quiz-question-id="q1"]') as HTMLDivElement;
      const q2Wrapper = container.querySelector('[data-quiz-question-id="q2"]') as HTMLDivElement;
      const q3Wrapper = container.querySelector('[data-quiz-question-id="q3"]') as HTMLDivElement;
      const scrollSpy = vi.fn();
      q1Wrapper.scrollIntoView = scrollSpy;
      q2Wrapper.scrollIntoView = scrollSpy;
      q3Wrapper.scrollIntoView = scrollSpy;

      // Jump #1: 1000ms hold + 800ms fade
      rerender(
        <QuizQuestionsPanel
          quiz={QUIZ}
          questions={QUESTIONS}
          loading={false}
          activeTopicFilter={null}
          onClearTopicFilter={vi.fn()}
          onReturnToBank={vi.fn()}
          onReorderQuestion={vi.fn()}
          scrollToQuestionRequest={{ questionId: 'q2', seq: 1 }}
          questionCardProps={{
            globalReveal: false,
            quizzes: [QUIZ],
            activeQuizId: QUIZ.id,
          }}
        />,
      );

      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
      const highlightedCard = within(q2Wrapper).getByText('2').closest('[data-highlighted="true"]');
      expect(highlightedCard).not.toBeNull();
      expect(container.querySelector('[data-focused]')).toBeNull();

      act(() => {
        vi.advanceTimersByTime(950);
      });
      expect(q2Wrapper.querySelector('[data-highlighted="true"]')).not.toBeNull();

      act(() => {
        vi.advanceTimersByTime(50);
      });
      expect(q2Wrapper.querySelector('[data-highlighted="true"]')).toBeNull();
      const fade1 = q2Wrapper.querySelector('[data-highlight-fading="true"]') as HTMLElement;
      expect(fade1).not.toBeNull();
      expect(fade1.style.transitionDuration).toBe('800ms');

      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(q2Wrapper.querySelector('[data-highlight-fading="true"]')).toBeNull();

      // Jump #2: faster 700ms hold + 650ms fade
      rerender(
        <QuizQuestionsPanel
          quiz={QUIZ}
          questions={QUESTIONS}
          loading={false}
          activeTopicFilter={null}
          onClearTopicFilter={vi.fn()}
          onReturnToBank={vi.fn()}
          onReorderQuestion={vi.fn()}
          scrollToQuestionRequest={{ questionId: 'q3', seq: 2 }}
          questionCardProps={{
            globalReveal: false,
            quizzes: [QUIZ],
            activeQuizId: QUIZ.id,
          }}
        />,
      );

      expect(q3Wrapper.querySelector('[data-highlighted="true"]')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(700);
      });
      expect(q3Wrapper.querySelector('[data-highlighted="true"]')).toBeNull();
      const fade2 = q3Wrapper.querySelector('[data-highlight-fading="true"]') as HTMLElement;
      expect(fade2.style.transitionDuration).toBe('650ms');
      act(() => {
        vi.advanceTimersByTime(650);
      });
      expect(q3Wrapper.querySelector('[data-highlight-fading="true"]')).toBeNull();

      // Jump #3: faster 450ms hold + 550ms fade
      rerender(
        <QuizQuestionsPanel
          quiz={QUIZ}
          questions={QUESTIONS}
          loading={false}
          activeTopicFilter={null}
          onClearTopicFilter={vi.fn()}
          onReturnToBank={vi.fn()}
          onReorderQuestion={vi.fn()}
          scrollToQuestionRequest={{ questionId: 'q1', seq: 3 }}
          questionCardProps={{
            globalReveal: false,
            quizzes: [QUIZ],
            activeQuizId: QUIZ.id,
          }}
        />,
      );

      expect(q1Wrapper.querySelector('[data-highlighted="true"]')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(450);
      });
      const fade3 = q1Wrapper.querySelector('[data-highlight-fading="true"]') as HTMLElement;
      expect(fade3.style.transitionDuration).toBe('550ms');
      act(() => {
        vi.advanceTimersByTime(550);
      });
      expect(q1Wrapper.querySelector('[data-highlight-fading="true"]')).toBeNull();

      // Switching to another quiz resets jump timing back to Jump #1 (1000ms + 800ms)
      const OTHER_QUIZ: QuizWorkspaceRecord = { ...QUIZ, id: 'quiz-2', name: 'Other Quiz' };
      rerender(
        <QuizQuestionsPanel
          quiz={OTHER_QUIZ}
          questions={QUESTIONS}
          loading={false}
          activeTopicFilter={null}
          onClearTopicFilter={vi.fn()}
          onReturnToBank={vi.fn()}
          onReorderQuestion={vi.fn()}
          scrollToQuestionRequest={{ questionId: 'q2', seq: 4 }}
          questionCardProps={{
            globalReveal: false,
            quizzes: [QUIZ, OTHER_QUIZ],
            activeQuizId: OTHER_QUIZ.id,
          }}
        />,
      );

      expect(q2Wrapper.querySelector('[data-highlighted="true"]')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(950);
      });
      expect(q2Wrapper.querySelector('[data-highlighted="true"]')).not.toBeNull();
      act(() => {
        vi.advanceTimersByTime(50);
      });
      const resetFade = q2Wrapper.querySelector('[data-highlight-fading="true"]') as HTMLElement;
      expect(resetFade.style.transitionDuration).toBe('800ms');
      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(q2Wrapper.querySelector('[data-highlight-fading="true"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows empty state when quiz has 0 questions and calls onReturnToBank', () => {
    const onReturnToBank = vi.fn();
    render(
      <QuizQuestionsPanel
        quiz={{ ...QUIZ, questionIds: [] }}
        questions={[]}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={onReturnToBank}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [{ ...QUIZ, questionIds: [] }],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(screen.getByText(/No questions in this quiz yet\./i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Return to Question Bank' }));
    expect(onReturnToBank).toHaveBeenCalledTimes(1);
  });

  it('defaults to collapsed cards, supports global Expand All / Collapse All and per-card overrides, and resets on quiz change', async () => {
    const user = userEvent.setup();

    const { rerender } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    // Default state: all stems visible, options and action footers hidden
    expect(screen.getByText(/First quiz stem/)).toBeInTheDocument();
    expect(screen.getByText(/Second quiz stem/)).toBeInTheDocument();
    expect(screen.getByText(/Third quiz stem/)).toBeInTheDocument();
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
    expect(screen.queryByText('1-6 C')).not.toBeInTheDocument();
    expect(screen.queryByText('Hemophilia A')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show feedback/i })).not.toBeInTheDocument();

    const globalToggle = screen.getByRole('button', {
      name: /Expand all questions to show full details/i,
    });
    expect(globalToggle).toHaveTextContent('Expand All');
    expect(globalToggle).toHaveAttribute('aria-pressed', 'false');

    // Expand one card individually -> mixed state keeps global button as "Expand All"
    await user.click(screen.getByRole('button', { name: 'Expand question #2' }));
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
    expect(screen.getByText('1-6 C')).toBeInTheDocument();
    expect(screen.queryByText('Hemophilia A')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Expand all questions to show full details/i }),
    ).toHaveTextContent('Expand All');

    // Expanding remaining cards switches global toggle to "Collapse All"
    await user.click(screen.getByRole('button', { name: 'Expand question #1' }));
    await user.click(screen.getByRole('button', { name: 'Expand question #3' }));
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();
    expect(screen.getByText('Hemophilia A')).toBeInTheDocument();
    const collapseAllBtn = screen.getByRole('button', {
      name: /Collapse all questions to stems/i,
    });
    expect(collapseAllBtn).toHaveTextContent('Collapse All');
    expect(collapseAllBtn).toHaveAttribute('aria-pressed', 'true');

    // Global Collapse All hides all below stems again
    await user.click(collapseAllBtn);
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
    expect(screen.queryByText('1-6 C')).not.toBeInTheDocument();
    expect(screen.queryByText('Hemophilia A')).not.toBeInTheDocument();

    // Global Expand All reveals all cards
    await user.click(
      screen.getByRole('button', { name: /Expand all questions to show full details/i }),
    );
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();
    expect(screen.getByText('1-6 C')).toBeInTheDocument();
    expect(screen.getByText('Hemophilia A')).toBeInTheDocument();

    // Switching to another quiz resets all cards back to collapsed
    const OTHER_QUIZ: QuizWorkspaceRecord = { ...QUIZ, id: 'quiz-2', name: 'Coagulation Quiz' };
    rerender(
      <QuizQuestionsPanel
        quiz={OTHER_QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ, OTHER_QUIZ],
          activeQuizId: OTHER_QUIZ.id,
        }}
      />,
    );

    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
    expect(screen.queryByText('1-6 C')).not.toBeInTheDocument();
    expect(screen.queryByText('Hemophilia A')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Expand all questions to show full details/i }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps jumped-to collapsed card collapsed and coexists with topic filter pill in bottom bar', async () => {
    const user = userEvent.setup();
    const onClearTopicFilter = vi.fn();

    const { container, rerender } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={{ key: 'disc:BB', label: 'Blood Banking' }}
        onClearTopicFilter={onClearTopicFilter}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    // Both the global toggle and topic filter pill appear in the bottom bar
    const expandAllBtn = screen.getByRole('button', {
      name: /Expand all questions to show full details/i,
    });
    const clearFilterBtn = screen.getByRole('button', {
      name: 'Clear topic filter: Blood Banking',
    });
    expect(expandAllBtn).toBeInTheDocument();
    expect(clearFilterBtn).toBeInTheDocument();

    const q2Wrapper = container.querySelector('[data-quiz-question-id="q2"]') as HTMLDivElement;
    q2Wrapper.scrollIntoView = vi.fn();

    rerender(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={{ key: 'disc:BB', label: 'Blood Banking' }}
        onClearTopicFilter={onClearTopicFilter}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={{ questionId: 'q2', seq: 1 }}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    // Highlighted, but still collapsed (no auto-expand)
    expect(within(q2Wrapper).getByText('2').closest('[data-highlighted="true"]')).not.toBeNull();
    expect(q2Wrapper.querySelector('[data-collapsed="true"]')).not.toBeNull();
    expect(screen.queryByText('1-6 C')).not.toBeInTheDocument();

    // Expanding all filtered visible items switches button to Collapse All
    await user.click(expandAllBtn);
    expect(screen.getByText('1-6 C')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Collapse all questions to stems/i }),
    ).toHaveTextContent('Collapse All');
  });

  it('expands a collapsed card on stem click and collapses it on non-button space click while keeping button clicks interactive', async () => {
    const user = userEvent.setup();

    render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();

    // Click stem of collapsed card #1 -> expands only #1
    await user.click(screen.getByText(/First quiz stem/));
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();
    expect(screen.queryByText('1-6 C')).not.toBeInTheDocument();

    // Click interactive button inside expanded card #1 -> stays expanded and reveals feedback
    const feedbackBtn = screen.getByRole('button', { name: /Show feedback/i });
    await user.click(feedbackBtn);
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();
    expect(screen.getByText('Correct')).toBeInTheDocument();

    // Click non-button space inside Action Footer -> keeps card expanded
    const actionFooter = feedbackBtn.closest('.border-t') as HTMLElement;
    fireEvent.click(actionFooter);
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // Click non-button option area above Action Footer -> collapses #1 again
    await user.click(screen.getByText('Low ferritin'));
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
  });

  it('closes open quiz dropdown on inside-card click without collapsing, and on outside-card click lets the outside card activate', async () => {
    const user = userEvent.setup();
    const OTHER_QUIZ: QuizWorkspaceRecord = { ...QUIZ, id: 'quiz-2', name: 'Coagulation Quiz' };

    render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ, OTHER_QUIZ],
          activeQuizId: QUIZ.id,
          onAddToQuiz: vi.fn(),
        }}
      />,
    );

    // Expand card #1 and open its quiz dropdown
    await user.click(screen.getByText(/First quiz stem/));
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    const dropdownTrigger = screen.getByRole('button', {
      name: `Add ${QUESTIONS[0].displayId} to another quiz`,
    });
    await user.click(dropdownTrigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    // Clicking non-button space inside card #1 closes dropdown without collapsing card #1
    await user.click(screen.getByText('Low ferritin'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // Re-open card #1 dropdown and click outside onto collapsed card #2 stem -> closes dropdown and expands card #2
    await user.click(dropdownTrigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.click(screen.getByText(/Second quiz stem/));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();
    expect(screen.getByText('1-6 C')).toBeInTheDocument();

    // Subsequent click on non-button space inside card #1 collapses card #1 normally
    await user.click(screen.getByText('Low ferritin'));
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
  });

  it('does not render Quiz Manager button in the bottom status bar', () => {
    const { rerender } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(
      screen.queryByRole('button', { name: 'Open full Quiz Manager' }),
    ).not.toBeInTheDocument();

    rerender(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={{ key: 'disc:BB', label: 'Blood Banking' }}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(
      screen.queryByRole('button', { name: 'Open full Quiz Manager' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('1 of 3 in quiz')).toBeInTheDocument();
  });

  it('supports adding sections/groups, editing metadata, bulk grouping, and auto-expanding collapsed containers on jump', async () => {
    const user = userEvent.setup();
    const onAddSection = vi.fn();
    const onUpdateSection = vi.fn();
    const onDeleteSection = vi.fn();
    const onAddGroup = vi.fn();
    const onUpdateGroup = vi.fn();
    const onDeleteGroup = vi.fn();
    const onBulkGroupQuestions = vi.fn();
    const onAddVariantsToGroup = vi.fn();

    const structuredQuiz: QuizWorkspaceRecord = {
      ...QUIZ,
      structure: {
        items: [
          {
            type: 'section',
            id: 'sec-1',
            title: 'Hematology Section',
            description: 'Read carefully',
            shuffle: false,
            items: [
              { type: 'question', questionId: 'q1' },
              {
                type: 'group',
                id: 'grp-1',
                title: 'Anemia Pool',
                pickCount: 1,
                points: 2,
                questionIds: ['q2', 'q3'],
              },
            ],
          },
        ],
      },
    };

    const { container, rerender } = render(
      <QuizQuestionsPanel
        quiz={structuredQuiz}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onAddSection={onAddSection}
        onUpdateSection={onUpdateSection}
        onDeleteSection={onDeleteSection}
        onAddGroup={onAddGroup}
        onUpdateGroup={onUpdateGroup}
        onDeleteGroup={onDeleteGroup}
        onBulkGroupQuestions={onBulkGroupQuestions}
        onAddVariantsToGroup={onAddVariantsToGroup}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [structuredQuiz],
          activeQuizId: structuredQuiz.id,
        }}
      />,
    );

    // No top authoring toolbar card (2 Qs (3 pool) only appears on the section header badge); bottom status bar remains intact
    expect(screen.getAllByText('2 Qs (3 pool)')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /\+ Section/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Expand all questions to show full details/i })).toBeInTheDocument();
    expect(screen.getByText('Hematology Section')).toBeInTheDocument();
    expect(screen.getByText('Anemia Pool')).toBeInTheDocument();
    expect(within(container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement).getByText('1')).toBeInTheDocument();
    expect(within(container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement).getByText('2a')).toBeInTheDocument();
    expect(within(container.querySelector('[data-quiz-question-id="q3"]') as HTMLElement).getByText('2b')).toBeInTheDocument();

    // Hover insert line (+) above top-level section opens on click and inserts at index 0
    await user.click(
      screen.getByRole('button', {
        name: /Insert section or group before section Hematology Section/i,
      }),
    );
    await user.click(screen.getByRole('button', { name: /\+ Section/i }));
    expect(onAddSection).toHaveBeenCalledWith('quiz-1', 0);

    // Insert line inside a section offers + Group (not + Section), and groups have no inner insert line
    const q1Card = container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement;
    vi.spyOn(q1Card, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 100,
      height: 100,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.mouseMove(q1Card, { clientY: 20 });
    const q1AboveLine = q1Card.querySelector('[data-insert-position="above"]') as HTMLElement;
    const q1BelowLine = q1Card.querySelector('[data-insert-position="below"]') as HTMLElement;
    expect(q1AboveLine).toHaveAttribute('data-insert-visible', 'true');
    expect(q1BelowLine).toHaveAttribute('data-insert-visible', 'false');
    // Line and + button match card hover border/glow styling
    expect(
      within(q1AboveLine).getByRole('button', { name: /Insert group before question #1/i }),
    ).toHaveClass('border-indigo-400', 'ring-[3px]');
    expect(q1AboveLine.querySelector('span.bg-indigo-400')).toBeInTheDocument();

    fireEvent.mouseMove(q1Card, { clientY: 80 });
    expect(q1AboveLine).toHaveAttribute('data-insert-visible', 'false');
    expect(q1BelowLine).toHaveAttribute('data-insert-visible', 'true');

    await user.click(
      screen.getByRole('button', { name: /Insert group after question #1/i }),
    );
    const insertMenu = screen.getByRole('group', { name: 'Insert container options' });
    expect(within(insertMenu).queryByRole('button', { name: /\+ Section/i })).not.toBeInTheDocument();
    await user.click(within(insertMenu).getByRole('button', { name: /\+ Group/i }));
    expect(onAddGroup).toHaveBeenCalledWith('quiz-1', 'sec-1', 1);
    expect(
      within(container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement).queryByRole(
        'button',
        { name: /Insert/i },
      ),
    ).not.toBeInTheDocument();

    // Toggle section shuffle
    await user.click(screen.getByRole('button', { name: /Shuffle/i }));
    expect(onUpdateSection).toHaveBeenCalledWith('quiz-1', 'sec-1', { shuffle: true });

    // Update group pickCount
    const pickInput = screen.getByLabelText(/Questions to pick from Anemia Pool/i);
    fireEvent.change(pickInput, { target: { value: '2' } });
    expect(onUpdateGroup).toHaveBeenCalledWith('quiz-1', 'grp-1', { pickCount: 2 });

    // Non-destructive ungroup
    await user.click(screen.getByRole('button', { name: /Ungroup \(keep questions\)/i }));
    expect(onDeleteGroup).toHaveBeenCalledWith('quiz-1', 'grp-1', 'keep_items');

    // Bottom bulk bar is hidden until 1+ questions are checked, and sits directly above bottom status bar
    expect(screen.queryByRole('button', { name: /Group Selected/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Select question #1/i }));
    await user.click(screen.getByRole('checkbox', { name: /Select question #2a/i }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    const bulkCard = screen.getByText('2 selected').closest('div.rounded-xl') as HTMLElement;
    const statusCard = screen
      .getByRole('button', { name: /Expand all questions to show full details/i })
      .closest('div.rounded-xl') as HTMLElement;
    expect(bulkCard.nextElementSibling).toBe(statusCard);
    await user.click(screen.getByRole('button', { name: /Group Selected/i }));
    expect(onBulkGroupQuestions).toHaveBeenCalledWith('quiz-1', ['q1', 'q2']);

    // Horizontal drag-and-drop placement line instead of ring-2 border (Pointer-Event DnD)
    const q3Card = container.querySelector('[data-quiz-question-id="q3"]') as HTMLElement;
    const q2Card = container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement;
    vi.spyOn(q2Card, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 80,
      height: 80,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(q3Card, 'getBoundingClientRect').mockReturnValue({
      top: 96,
      bottom: 176,
      height: 80,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: 96,
      toJSON: () => ({}),
    });
    const firePointer = (
      target: Element | Document | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };
    firePointer(q3Card, 'pointerdown', 40, 120);
    firePointer(window, 'pointermove', 40, 110);
    expect(document.body.style.cursor).toBe('grabbing');
    expect(document.querySelector('[data-drag-preview="true"]')).toBeInTheDocument();
    expect(q3Card.querySelector('[data-drop-indicator]')).toBeInTheDocument();
    firePointer(window, 'pointermove', 40, 20);
    expect(q2Card.querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(q2Card.className).not.toContain('ring-2');
    firePointer(window, 'pointerup', 40, 20);
    expect(document.body.style.cursor).toBe('');
    expect(document.querySelector('[data-drag-preview="true"]')).not.toBeInTheDocument();

    // Collapse the section, then jump to q3 -> section auto-expands
    await user.click(screen.getByRole('button', { name: /Collapse section Hematology Section/i }));
    expect(screen.queryByText(/Third quiz stem/)).not.toBeInTheDocument();

    rerender(
      <QuizQuestionsPanel
        quiz={structuredQuiz}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onAddSection={onAddSection}
        onUpdateSection={onUpdateSection}
        onDeleteSection={onDeleteSection}
        onAddGroup={onAddGroup}
        onUpdateGroup={onUpdateGroup}
        onDeleteGroup={onDeleteGroup}
        onBulkGroupQuestions={onBulkGroupQuestions}
        onAddVariantsToGroup={onAddVariantsToGroup}
        scrollToQuestionRequest={{ questionId: 'q3', seq: 1 }}
        questionCardProps={{
          globalReveal: false,
          quizzes: [structuredQuiz],
          activeQuizId: structuredQuiz.id,
        }}
      />,
    );

    expect(screen.getByText(/Third quiz stem/)).toBeInTheDocument();
  });

  it('offers Top of Quiz and Bottom of Quiz options in the Move menu for flat quizzes', async () => {
    const user = userEvent.setup();
    const onMoveQuestion = vi.fn();

    render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onMoveQuestion={onMoveQuestion}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    // Question #1: Top of Quiz is disabled, Bottom of Quiz is enabled and moves to end
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    let menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Top of Quiz/i })).toBeDisabled();
    const bottomItem1 = within(menu).getByRole('menuitem', { name: /Bottom of Quiz/i });
    expect(bottomItem1).toBeEnabled();
    await user.click(bottomItem1);
    expect(onMoveQuestion).toHaveBeenCalledWith('quiz-1', 'q1', {
      sectionId: null,
      groupId: null,
    });

    // Question #2: Both Top of Quiz and Bottom of Quiz are enabled
    await user.click(screen.getByRole('button', { name: 'Move question #2' }));
    menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Top of Quiz/i })).toBeEnabled();
    expect(within(menu).getByRole('menuitem', { name: /Bottom of Quiz/i })).toBeEnabled();
    await user.keyboard('{Escape}');

    // Question #3: Bottom of Quiz is disabled, Top of Quiz is enabled and moves to index 0
    await user.click(screen.getByRole('button', { name: 'Move question #3' }));
    menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Bottom of Quiz/i })).toBeDisabled();
    const topItem3 = within(menu).getByRole('menuitem', { name: /Top of Quiz/i });
    expect(topItem3).toBeEnabled();
    await user.click(topItem3);
    expect(onMoveQuestion).toHaveBeenCalledWith('quiz-1', 'q3', {
      sectionId: null,
      groupId: null,
      index: 0,
    });
  });

  it('offers Top of Quiz and Bottom of Quiz options for nested questions and groups in structured quizzes', async () => {
    const user = userEvent.setup();
    const onMoveQuestion = vi.fn();
    const onMoveGroup = vi.fn();

    const structuredQuiz: QuizWorkspaceRecord = {
      ...QUIZ,
      structure: {
        items: [
          {
            type: 'group',
            id: 'grp-top',
            title: 'Top Pool',
            pickCount: 1,
            questionIds: ['q1'],
          },
          {
            type: 'section',
            id: 'sec-1',
            title: 'Hematology Section',
            items: [
              { type: 'question', questionId: 'q2' },
              {
                type: 'group',
                id: 'grp-1',
                title: 'Anemia Pool',
                pickCount: 1,
                questionIds: ['q3'],
              },
            ],
          },
        ],
      },
    };

    render(
      <QuizQuestionsPanel
        quiz={structuredQuiz}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onMoveQuestion={onMoveQuestion}
        onMoveGroup={onMoveGroup}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [structuredQuiz],
          activeQuizId: structuredQuiz.id,
        }}
      />,
    );

    // Nested question in section (#2) has both Top of Quiz and Bottom of Quiz enabled
    await user.click(screen.getByRole('button', { name: 'Move question #2' }));
    let menu = screen.getByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: /Top of Quiz/i }));
    expect(onMoveQuestion).toHaveBeenCalledWith('quiz-1', 'q2', {
      sectionId: null,
      groupId: null,
      index: 0,
    });

    await user.click(screen.getByRole('button', { name: 'Move question #2' }));
    menu = screen.getByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: /Bottom of Quiz/i }));
    expect(onMoveQuestion).toHaveBeenCalledWith('quiz-1', 'q2', {
      sectionId: null,
      groupId: null,
    });

    // Nested group inside section (Anemia Pool) has both Top of Quiz and Bottom of Quiz enabled
    await user.click(screen.getByRole('button', { name: 'Move group Anemia Pool' }));
    menu = screen.getByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: /Top of Quiz/i }));
    expect(onMoveGroup).toHaveBeenCalledWith('quiz-1', 'grp-1', null, 0);

    await user.click(screen.getByRole('button', { name: 'Move group Anemia Pool' }));
    menu = screen.getByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: /Bottom of Quiz/i }));
    expect(onMoveGroup).toHaveBeenCalledWith('quiz-1', 'grp-1', null);

    // Top-level group at root index 0 has Top of Quiz disabled and Bottom of Quiz enabled
    await user.click(screen.getByRole('button', { name: 'Move group Top Pool' }));
    menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Top of Quiz/i })).toBeDisabled();
    expect(within(menu).getByRole('menuitem', { name: /Bottom of Quiz/i })).toBeEnabled();
  });

  it('closes Move dropdown on same-card surface click without toggling card while keeping controls and other cards interactive', async () => {
    const user = userEvent.setup();

    const { container } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onMoveQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    const q1Wrapper = container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement;
    const q1Card = q1Wrapper.querySelector('[data-collapsed]') as HTMLElement;

    // 1. Collapsed card: open Move dropdown -> hover does not activate surface toggle -> click stem closes dropdown without expanding
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.mouseOver(screen.getByText(/First quiz stem/));
    expect(q1Card).not.toHaveAttribute('data-surface-hovered', 'true');

    await user.click(screen.getByText(/First quiz stem/));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();

    // Subsequent click on stem expands card #1 normally
    await user.click(screen.getByText(/First quiz stem/));
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // 2. Expanded card: open Move dropdown -> click non-button option area closes dropdown without collapsing
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByText('Low ferritin'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // Subsequent click on option area collapses card #1
    await user.click(screen.getByText('Low ferritin'));
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();

    // 3. Interactive controls on same card still activate immediately while closing Move dropdown
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand question #1' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // Checkbox on same card activates immediately while closing Move dropdown (and does not collapse card #1)
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    const q1Checkbox = screen.getByRole('checkbox', { name: 'Select question #1' });
    await user.click(q1Checkbox);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(q1Checkbox).toBeChecked();
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // Collapse card #1 again for next check
    await user.click(screen.getByRole('button', { name: 'Collapse question #1' }));
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();

    // 4. Clicking another card's stem closes card #1's Move dropdown AND expands that other card
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.click(screen.getByText(/Second quiz stem/));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByText('1-6 C')).toBeInTheDocument();
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();

    // Card #1 remains immediately expandable afterward (suppressNextCardClickRef reset cleanly)
    await user.click(screen.getByText(/First quiz stem/));
    expect(screen.getByText('Low ferritin')).toBeInTheDocument();

    // 5. Escape closes Move dropdown without suppressing the next surface click on card #1
    await user.click(screen.getByRole('button', { name: 'Move question #1' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await user.click(screen.getByText('Low ferritin'));
    expect(screen.queryByText('Low ferritin')).not.toBeInTheDocument();
  });

  it('uses vertical midpoint across groups/sections for drag preview pill and allows dropping groups and sections at the very top', () => {
    const onReorderContainerItem = vi.fn();
    const onMoveSection = vi.fn();

    const structuredQuiz: QuizWorkspaceRecord = {
      ...QUIZ,
      structure: {
        items: [
          { type: 'question', questionId: 'q1' },
          {
            type: 'group',
            id: 'grp-1',
            title: 'Pool A',
            pickCount: 1,
            questionIds: ['q2'],
          },
          {
            type: 'section',
            id: 'sec-1',
            title: 'Section B',
            items: [{ type: 'question', questionId: 'q3' }],
          },
        ],
      },
    };

    const { container } = render(
      <QuizQuestionsPanel
        quiz={structuredQuiz}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onReorderContainerItem={onReorderContainerItem}
        onMoveSection={onMoveSection}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [structuredQuiz],
          activeQuizId: structuredQuiz.id,
        }}
      />,
    );

    const q1El = container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement;
    const grpEl = container.querySelector('[data-quiz-group-id="grp-1"]') as HTMLElement;
    const secEl = container.querySelector('[data-quiz-section-id="sec-1"]') as HTMLElement;
    const scrollEl = q1El.closest('.overflow-y-auto') as HTMLElement;

    const makeRect = (top: number, height: number): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 100,
        right: 700,
        width: 600,
        height,
        x: 100,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(scrollEl, 'getBoundingClientRect').mockReturnValue(makeRect(0, 800));
    vi.spyOn(q1El, 'getBoundingClientRect').mockReturnValue(makeRect(20, 120));
    vi.spyOn(grpEl, 'getBoundingClientRect').mockReturnValue(makeRect(160, 200));
    vi.spyOn(secEl, 'getBoundingClientRect').mockReturnValue(makeRect(380, 200));

    const firePointer = (
      target: Element | Document | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };

    // 1. Grab grp-1 and move across upper half (35% -> y = 230, well outside 18px edge) and lower half (65% -> y = 290)
    firePointer(grpEl, 'pointerdown', 200, 200);
    firePointer(window, 'pointermove', 200, 230);

    let preview = document.body.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(preview).toBeInTheDocument();
    expect(preview).not.toHaveAttribute('data-out-of-bounds', 'true');
    expect(preview.style.top).toBe('152px'); // 160 - 8 (before grp-1)

    // Moving into the vertical gap between q1 (bottom 140) and grp-1 (top 160) stays in the gap instead of jumping to the bottom
    firePointer(window, 'pointermove', 200, 148);
    preview = document.body.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(preview).not.toHaveAttribute('data-out-of-bounds', 'true');
    expect(preview.style.top).toBe('148px'); // 140 + 8 (after q1)

    firePointer(window, 'pointermove', 200, 290);
    preview = document.body.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(preview).not.toHaveAttribute('data-out-of-bounds', 'true');
    expect(preview.style.top).toBe('368px'); // 360 + 8 (after grp-1)

    // 2. Move grp-1 over top half of leading question q1 (y = 50) and drop -> slot 0
    firePointer(window, 'pointermove', 200, 50);
    preview = document.body.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(preview.style.top).toBe('12px'); // 20 - 8 (before q1)
    firePointer(window, 'pointerup', 200, 50);

    expect(onReorderContainerItem).toHaveBeenCalledWith('quiz-1', { type: 'root' }, 1, 0);

    // 3. Grab sec-1 and drop over top half of leading question q1 (y = 50) -> move section to index 0
    firePointer(secEl, 'pointerdown', 200, 400);
    firePointer(window, 'pointermove', 200, 50);
    preview = document.body.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(preview).not.toHaveAttribute('data-out-of-bounds', 'true');
    expect(preview.style.top).toBe('12px'); // 20 - 8 (before q1)
    firePointer(window, 'pointerup', 200, 50);

    expect(onMoveSection).toHaveBeenCalledWith('quiz-1', 'sec-1', 0);
  });

  it('disables Add to Quiz and Variants/Remix buttons in read-only Pre-Built mode', async () => {
    const user = userEvent.setup();
    render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        readOnlyPrebuilt={{ title: 'Static Pre-Built', tags: ['Pre-Built'] }}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Expand all/i }));

    const addButtons = screen.getAllByRole('button', { name: /In Use|Add to Quiz/i });
    const variantButtons = screen.getAllByRole('button', { name: /Variants\/Remix/i });
    expect(addButtons.length).toBeGreaterThan(0);
    expect(variantButtons.length).toBeGreaterThan(0);
    for (const btn of addButtons) expect(btn).toBeDisabled();
    for (const btn of variantButtons) expect(btn).toBeDisabled();
  });

  it('supports Shift+Click range selection, Ctrl+A select/deselect all toggle, and Escape to clear', async () => {
    const user = userEvent.setup();
    render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onBulkGroupQuestions={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    const cb1 = screen.getByLabelText('Select question #1') as HTMLInputElement;
    const cb2 = screen.getByLabelText('Select question #2') as HTMLInputElement;
    const cb3 = screen.getByLabelText('Select question #3') as HTMLInputElement;

    // Click #1, then Shift+Click #3 -> selects #1, #2, #3
    await user.click(cb1);
    fireEvent.click(cb3, { shiftKey: true });
    expect(cb1.checked).toBe(true);
    expect(cb2.checked).toBe(true);
    expect(cb3.checked).toBe(true);
    expect(screen.getByText('3 selected')).toBeInTheDocument();

    // Escape clears selection
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(cb1.checked).toBe(false);
    expect(cb2.checked).toBe(false);
    expect(cb3.checked).toBe(false);
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

    // Ctrl+A selects all visible cards
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    expect(cb1.checked).toBe(true);
    expect(cb2.checked).toBe(true);
    expect(cb3.checked).toBe(true);
    expect(screen.getByText('3 selected')).toBeInTheDocument();

    // Second Ctrl+A when all are selected deselects all
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true });
    expect(cb1.checked).toBe(false);
    expect(cb2.checked).toBe(false);
    expect(cb3.checked).toBe(false);

    // Ctrl+A inside an editable input is ignored
    const tempInput = document.createElement('input');
    tempInput.type = 'text';
    document.body.appendChild(tempInput);
    tempInput.focus();
    fireEvent.keyDown(tempInput, { key: 'a', ctrlKey: true });
    expect(cb1.checked).toBe(false);
    document.body.removeChild(tempInput);
  });

  it('emits onFocusedQuestionChange on mount and scroll, locks during scrollToQuestionRequest, and resets to null on unmount', async () => {
    const onFocusedQuestionChange = vi.fn();
    const { container, rerender, unmount } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        onFocusedQuestionChange={onFocusedQuestionChange}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q1');

    // Mock scroll container geometry so scrolling to the middle focuses q2
    const scrollContainer = container.querySelector('.overflow-y-auto') as HTMLDivElement | null;
    expect(scrollContainer).not.toBeNull();
    if (!scrollContainer) return;

    Object.defineProperty(scrollContainer, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollContainer, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(scrollContainer, 'scrollTop', {
      value: 300,
      writable: true,
      configurable: true,
    });
    scrollContainer.getBoundingClientRect = () =>
      ({ top: 0, bottom: 300, left: 0, right: 500, width: 500, height: 300 }) as DOMRect;

    const cardQ1 = screen.getByText('First quiz stem on iron deficiency.').closest('.group\\/insert-root');
    const cardQ2 = screen.getByText('Second quiz stem on RBC storage.').closest('.group\\/insert-root');
    const cardQ3 = screen.getByText('Third quiz stem on Factor VIII.').closest('.group\\/insert-root');

    if (cardQ1) {
      cardQ1.getBoundingClientRect = () =>
        ({ top: -250, bottom: -50, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    }
    if (cardQ2) {
      cardQ2.getBoundingClientRect = () =>
        ({ top: 50, bottom: 250, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    }
    if (cardQ3) {
      cardQ3.getBoundingClientRect = () =>
        ({ top: 350, bottom: 550, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    }

    // Trigger jump to q3; intermediate scroll events should keep q3 locked
    onFocusedQuestionChange.mockClear();
    rerender(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={{ questionId: 'q3', seq: 1 }}
        onFocusedQuestionChange={onFocusedQuestionChange}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q3');
    onFocusedQuestionChange.mockClear();

    await act(async () => {
      fireEvent.scroll(scrollContainer);
      await new Promise((r) => window.requestAnimationFrame(r));
    });
    // Still locked to q3 because q2 is in center while jumping to q3
    expect(onFocusedQuestionChange).not.toHaveBeenCalledWith('q2');

    // User wheel interaction clears the jump lock, so scrolling focuses q2
    await act(async () => {
      fireEvent.wheel(scrollContainer);
      fireEvent.scroll(scrollContainer);
      await new Promise((r) => window.requestAnimationFrame(r));
    });
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q2');

    unmount();
    expect(onFocusedQuestionChange).toHaveBeenLastCalledWith(null);
  });

  it('tracks mouse hover over question cards and updates hovered card on scroll under a stationary cursor', async () => {
    const onFocusedQuestionChange = vi.fn();
    const { container, rerender } = render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        onFocusedQuestionChange={onFocusedQuestionChange}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    const scrollContainer = container.querySelector('.overflow-y-auto') as HTMLDivElement | null;
    expect(scrollContainer).not.toBeNull();
    if (!scrollContainer) return;

    Object.defineProperty(scrollContainer, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollContainer, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(scrollContainer, 'scrollTop', {
      value: 300,
      writable: true,
      configurable: true,
    });
    scrollContainer.getBoundingClientRect = () =>
      ({ top: 0, bottom: 300, left: 0, right: 500, width: 500, height: 300 }) as DOMRect;

    const cardQ1 = container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement | null;
    const cardQ2 = container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement | null;
    const cardQ3 = container.querySelector('[data-quiz-question-id="q3"]') as HTMLElement | null;
    expect(cardQ1).not.toBeNull();
    expect(cardQ2).not.toBeNull();
    expect(cardQ3).not.toBeNull();
    if (!cardQ1 || !cardQ2 || !cardQ3) return;

    cardQ1.getBoundingClientRect = () =>
      ({ top: -120, bottom: 80, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    cardQ2.getBoundingClientRect = () =>
      ({ top: 90, bottom: 290, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    cardQ3.getBoundingClientRect = () =>
      ({ top: 300, bottom: 500, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;

    // Scroll settles on q2 (centered in viewport)
    await act(async () => {
      fireEvent.scroll(scrollContainer);
      await new Promise((r) => window.requestAnimationFrame(r));
    });
    expect(onFocusedQuestionChange).toHaveBeenLastCalledWith('q2');

    // Hovering q1 overrides scroll focus and updates the readout
    onFocusedQuestionChange.mockClear();
    fireEvent.mouseEnter(cardQ1);
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q1');
    expect(
      screen.getByText((_, node) => node?.textContent === 'Question 1 of 3'),
    ).toBeInTheDocument();

    // Leaving q1 reverts back to scroll-focused q2
    onFocusedQuestionChange.mockClear();
    fireEvent.mouseLeave(cardQ1);
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q2');

    // Stationary cursor at y=260 while scrolling: q3 moves under cursor while q2 stays centered
    fireEvent.mouseMove(scrollContainer, { clientX: 200, clientY: 260 });
    cardQ1.getBoundingClientRect = () =>
      ({ top: -200, bottom: 0, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    cardQ2.getBoundingClientRect = () =>
      ({ top: 10, bottom: 210, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;
    cardQ3.getBoundingClientRect = () =>
      ({ top: 220, bottom: 420, left: 0, right: 500, width: 500, height: 200 }) as DOMRect;

    onFocusedQuestionChange.mockClear();
    await act(async () => {
      fireEvent.scroll(scrollContainer);
      await new Promise((r) => window.requestAnimationFrame(r));
    });
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q3');

    // Hovering a card during an active jump lock clears the lock and emits the hovered card
    rerender(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={{ questionId: 'q2', seq: 1 }}
        onFocusedQuestionChange={onFocusedQuestionChange}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );
    expect(onFocusedQuestionChange).toHaveBeenLastCalledWith('q2');

    onFocusedQuestionChange.mockClear();
    fireEvent.mouseEnter(cardQ1);
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q1');
  });

  it('updates focused readout, onFocusedQuestionChange, and per-card insert lines on hover and midpoint crossing', () => {
    const onFocusedQuestionChange = vi.fn();
    render(
      <QuizQuestionsPanel
        quiz={QUIZ}
        questions={QUESTIONS}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        onAddSection={vi.fn()}
        onAddGroup={vi.fn()}
        scrollToQuestionRequest={null}
        onFocusedQuestionChange={onFocusedQuestionChange}
        questionCardProps={{
          globalReveal: false,
          quizzes: [QUIZ],
          activeQuizId: QUIZ.id,
        }}
      />,
    );

    const cardQ1 = screen.getByText('First quiz stem on iron deficiency.').closest('.group\\/insert-root') as HTMLElement;
    const cardQ2 = screen.getByText('Second quiz stem on RBC storage.').closest('.group\\/insert-root') as HTMLElement;

    cardQ2.getBoundingClientRect = () =>
      ({ top: 100, bottom: 200, left: 0, right: 500, width: 500, height: 100 }) as DOMRect;

    const q1Above = cardQ1.querySelector('[data-insert-position="above"]') as HTMLElement;
    const q2Above = cardQ2.querySelector('[data-insert-position="above"]') as HTMLElement;
    const q2Below = cardQ2.querySelector('[data-insert-position="below"]') as HTMLElement;

    expect(q1Above).toHaveAttribute('data-insert-visible', 'false');
    expect(q2Above).toHaveAttribute('data-insert-visible', 'false');
    expect(q2Below).toHaveAttribute('data-insert-visible', 'false');

    onFocusedQuestionChange.mockClear();
    fireEvent.mouseEnter(cardQ2);
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q2');
    expect(screen.getByText((_, el) => el?.textContent === 'Question 2 of 3')).toBeInTheDocument();

    // Above midpoint -> above insert line visible
    fireEvent.mouseMove(cardQ2, { clientY: 120 });
    expect(q2Above).toHaveAttribute('data-insert-visible', 'true');
    expect(q2Below).toHaveAttribute('data-insert-visible', 'false');
    expect(q1Above).toHaveAttribute('data-insert-visible', 'false');

    // Below midpoint -> below insert line visible
    fireEvent.mouseMove(cardQ2, { clientY: 180 });
    expect(q2Above).toHaveAttribute('data-insert-visible', 'false');
    expect(q2Below).toHaveAttribute('data-insert-visible', 'true');

    // Leaving cardQ2 clears its insert lines and reverts focus to q1
    onFocusedQuestionChange.mockClear();
    fireEvent.mouseLeave(cardQ2);
    expect(q2Above).toHaveAttribute('data-insert-visible', 'false');
    expect(q2Below).toHaveAttribute('data-insert-visible', 'false');
    expect(onFocusedQuestionChange).toHaveBeenCalledWith('q1');
    expect(screen.getByText((_, el) => el?.textContent === 'Question 1 of 3')).toBeInTheDocument();
  });

  it('does not re-render QuizQuestionsPanel or re-measure card rects on pointermove during drag', () => {
    const onRender = vi.fn();
    const onReorderQuestion = vi.fn();
    const { container } = render(
      <React.Profiler id="quiz-panel" onRender={onRender}>
        <QuizQuestionsPanel
          quiz={QUIZ}
          questions={QUESTIONS}
          loading={false}
          activeTopicFilter={null}
          onClearTopicFilter={vi.fn()}
          onReturnToBank={vi.fn()}
          onReorderQuestion={onReorderQuestion}
          scrollToQuestionRequest={null}
          questionCardProps={{
            globalReveal: false,
            quizzes: [QUIZ],
            activeQuizId: QUIZ.id,
          }}
        />
      </React.Profiler>,
    );

    const q1Card = container.querySelector('[data-quiz-question-id="q1"]') as HTMLElement;
    const q2Card = container.querySelector('[data-quiz-question-id="q2"]') as HTMLElement;
    const q3Card = container.querySelector('[data-quiz-question-id="q3"]') as HTMLElement;

    const makeRect = (top: number, height = 80): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 400,
        width: 400,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    const q1RectSpy = vi.spyOn(q1Card, 'getBoundingClientRect').mockReturnValue(makeRect(0));
    const q2RectSpy = vi.spyOn(q2Card, 'getBoundingClientRect').mockReturnValue(makeRect(96));
    const q3RectSpy = vi.spyOn(q3Card, 'getBoundingClientRect').mockReturnValue(makeRect(192));

    const firePointer = (
      target: Element | Document | Window,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    };

    onRender.mockClear();
    q1RectSpy.mockClear();
    q2RectSpy.mockClear();
    q3RectSpy.mockClear();

    // Start dragging q3
    firePointer(q3Card, 'pointerdown', 40, 220);
    // First move activates drag & snapshots geometry once
    firePointer(window, 'pointermove', 40, 210);

    const preview = document.querySelector('[data-drag-preview="true"]') as HTMLElement;
    expect(preview).toBeInTheDocument();
    expect(q3Card.querySelector('[data-drop-indicator]')).toBeInTheDocument();

    const q1CallsAfterActivate = q1RectSpy.mock.calls.length;
    const q2CallsAfterActivate = q2RectSpy.mock.calls.length;
    const q3CallsAfterActivate = q3RectSpy.mock.calls.length;

    // Move within the same drop slot -> 0 renders and 0 rect reads
    onRender.mockClear();
    firePointer(window, 'pointermove', 40, 220);
    firePointer(window, 'pointermove', 40, 225);
    expect(onRender).not.toHaveBeenCalled();

    // Move repeatedly across q2 and q1 (including multiple moves per slot)
    for (const y of [160, 150, 120, 110, 60, 50, 20, 15]) {
      firePointer(window, 'pointermove', 40, y);
    }

    // Drop indicator and preview updated synchronously
    expect(q1Card.querySelector('[data-drop-indicator="before"]')).toBeInTheDocument();
    expect(preview.style.top).toBe('-8px');

    // Only the 4 slot-transition commits (not 8) and zero extra getBoundingClientRect calls
    expect(onRender).toHaveBeenCalledTimes(4);
    expect(q1RectSpy).toHaveBeenCalledTimes(q1CallsAfterActivate);
    expect(q2RectSpy).toHaveBeenCalledTimes(q2CallsAfterActivate);
    expect(q3RectSpy).toHaveBeenCalledTimes(q3CallsAfterActivate);

    onRender.mockClear();
    firePointer(window, 'pointerup', 40, 15);
    expect(document.querySelector('[data-drag-preview="true"]')).not.toBeInTheDocument();
    expect(onReorderQuestion).toHaveBeenCalledWith('quiz-1', 2, 0);
    expect(onRender).toHaveBeenCalledTimes(1);
  });

  it('renders a two-row group header with full title on Row 1 and controls toolbar on Row 2 for both pool-backed and fixed groups', () => {
    const manifestStub = {
      version: '1',
      generatedAt: '2026-01-01T00:00:00Z',
      license: 'CC-BY-4.0',
      totalQuestions: 500,
      questionsWithSiblings: 0,
      similarityThreshold: 0.9,
      embeddingModel: 'test',
      sourceEmbeddingModel: 'test',
      embeddingDim: 16,
      vectorQuantization: 'int8',
      centroids: { path: '', bytes: 0, sha256: '', dtype: 'float32', dim: 16, shardOrder: [] },
      prebuiltCatalog: { path: '', bytes: 0, sha256: '', count: 0 },
      disciplines: {},
      shards: [
        {
          shardId: 'BB_01',
          topicCode: 'BB_01',
          topicName: 'Blood Products',
          disciplineCode: 'BB',
          disciplineName: 'Blood Banking',
          questionCount: 500,
          parquet: { path: '', bytes: 0, sha256: '' },
          vectors: { path: '', bytes: 0, sha256: '' },
          ids: { path: '', bytes: 0, sha256: '' },
          bloomHistogram: {},
          difficultyHistogram: {},
          questionTypeHistogram: {},
          topKeywords: [],
        },
      ],
      subsetTags: [],
      parseSummary: {},
    } as unknown as ManifestData;

    const mixedQuiz: QuizWorkspaceRecord = {
      ...QUIZ,
      questionIds: ['q1', 'q2'],
      structure: {
        items: [
          {
            type: 'group',
            id: 'grp-pool',
            title: 'Blood Banking',
            pickCount: 19,
            points: 1,
            questionIds: [],
            poolQuery: { disciplineCode: 'BB', cachedPoolCount: 500 },
          },
          {
            type: 'group',
            id: 'grp-fixed',
            title: 'Fixed Hematology Pool',
            pickCount: 1,
            points: 2,
            questionIds: ['q1', 'q2'],
          },
        ],
      },
    };

    const { container } = render(
      <QuizQuestionsPanel
        quiz={mixedQuiz}
        questions={QUESTIONS.slice(0, 2)}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        onUpdateGroup={vi.fn()}
        onDeleteGroup={vi.fn()}
        onMoveGroup={vi.fn()}
        onReorderContainerItem={vi.fn()}
        onAddVariantsToGroup={vi.fn()}
        onConvertPoolGroupToFixed={vi.fn()}
        manifest={manifestStub}
        questionCardProps={{
          globalReveal: false,
          quizzes: [mixedQuiz],
          activeQuizId: mixedQuiz.id,
          manifest: manifestStub,
        }}
      />,
    );

    const poolContainer = container.querySelector('[data-quiz-group-id="grp-pool"]') as HTMLElement;
    const fixedContainer = container.querySelector('[data-quiz-group-id="grp-fixed"]') as HTMLElement;
    expect(poolContainer).toBeInTheDocument();
    expect(fixedContainer).toBeInTheDocument();

    // Pool-backed group: Row 1 has full title, Row 2 has Pick, Pts, Convert to fixed pool, Move, up/down, Ungroup
    expect(within(poolContainer).getByText('Blood Banking')).toBeInTheDocument();
    expect(
      within(poolContainer).getByLabelText('Questions to pick from Blood Banking'),
    ).toHaveValue(19);
    expect(
      within(poolContainer).getByRole('button', { name: /Convert to fixed pool/i }),
    ).toBeInTheDocument();
    expect(within(poolContainer).getByRole('button', { name: 'Move group Blood Banking' })).toBeInTheDocument();
    expect(within(poolContainer).getByRole('button', { name: 'Move group Blood Banking up' })).toBeInTheDocument();
    expect(within(poolContainer).getByRole('button', { name: 'Move group Blood Banking down' })).toBeInTheDocument();
    expect(within(poolContainer).getByRole('button', { name: /Ungroup/i })).toBeInTheDocument();

    // Fixed group: Row 1 has full title, Row 2 has Pick, Pts, + Similar, Move, up/down, Ungroup
    expect(within(fixedContainer).getByText('Fixed Hematology Pool')).toBeInTheDocument();
    expect(
      within(fixedContainer).getByLabelText('Questions to pick from Fixed Hematology Pool'),
    ).toHaveValue(1);
    expect(within(fixedContainer).getByRole('button', { name: /\+ Similar/i })).toBeInTheDocument();
    expect(
      within(fixedContainer).getByRole('button', { name: 'Move group Fixed Hematology Pool' }),
    ).toBeInTheDocument();
  });

  it('PERF-02: computeFocusedQuestion exits early once cards pass containerRect.bottom', () => {
    const manyQuestions: QuestionRecord[] = Array.from({ length: 12 }, (_, idx) => ({
      ...QUESTIONS[0],
      id: `q-perf-${idx + 1}`,
      displayId: `PERF-${idx + 1}`,
      questionText: `Perf Question ${idx + 1}`,
    }));
    const bigQuiz: QuizWorkspaceRecord = {
      ...QUIZ,
      questionIds: manyQuestions.map((q) => q.id),
    };

    const { container } = render(
      <QuizQuestionsPanel
        quiz={bigQuiz}
        questions={manyQuestions}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [bigQuiz],
          activeQuizId: bigQuiz.id,
        }}
      />,
    );

    const scrollContainer = container.querySelector('.overflow-y-auto') as HTMLDivElement;
    expect(scrollContainer).not.toBeNull();
    Object.defineProperty(scrollContainer, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(scrollContainer, 'scrollHeight', { value: 2400, configurable: true });
    Object.defineProperty(scrollContainer, 'scrollTop', { value: 200, configurable: true });
    scrollContainer.getBoundingClientRect = () =>
      ({ top: 0, bottom: 300, left: 0, right: 600, width: 600, height: 300 }) as DOMRect;

    const spies = manyQuestions.map((q, idx) => {
      const el = container.querySelector(`[data-quiz-question-id="${q.id}"]`) as HTMLElement;
      const top = idx * 150 - 150;
      return vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        top,
        bottom: top + 120,
        left: 0,
        right: 600,
        width: 600,
        height: 120,
        x: 0,
        y: top,
        toJSON: () => ({}),
      } as DOMRect);
    });

    vi.useFakeTimers();
    try {
      spies.forEach((s) => s.mockClear());
      fireEvent.scroll(scrollContainer);
      act(() => {
        vi.advanceTimersByTime(50);
      });
      // idx 0 (top -150.. -30), idx 1 (0..120), idx 2 (150..270), idx 3 (300..420), idx 4 (450..570 -> > 300 triggers break)
      // Remaining tail cards (idx 5..11) should not be measured at all.
      expect(spies[4]).toHaveBeenCalled();
      expect(spies[5]).not.toHaveBeenCalled();
      expect(spies[11]).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('PERF-02: virtualizes flat question lists exceeding 100 items', () => {
    const largeQuestions: QuestionRecord[] = Array.from({ length: 140 }, (_, idx) => ({
      ...QUESTIONS[0],
      id: `q-virt-${idx + 1}`,
      displayId: `VIRT-${idx + 1}`,
      questionText: `Virtual Question ${idx + 1}`,
    }));
    const largeQuiz: QuizWorkspaceRecord = {
      ...QUIZ,
      questionIds: largeQuestions.map((q) => q.id),
    };

    const { container } = render(
      <QuizQuestionsPanel
        quiz={largeQuiz}
        questions={largeQuestions}
        loading={false}
        activeTopicFilter={null}
        onClearTopicFilter={vi.fn()}
        onReturnToBank={vi.fn()}
        onReorderQuestion={vi.fn()}
        scrollToQuestionRequest={null}
        questionCardProps={{
          globalReveal: false,
          quizzes: [largeQuiz],
          activeQuizId: largeQuiz.id,
        }}
      />,
    );

    const renderedCards = container.querySelectorAll('[data-quiz-question-id]');
    expect(renderedCards.length).toBeGreaterThan(0);
    expect(renderedCards.length).toBeLessThan(largeQuestions.length);
  });
});

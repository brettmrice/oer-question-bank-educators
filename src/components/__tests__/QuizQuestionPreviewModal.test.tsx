import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { QuizQuestionPreviewModal } from '@/components/QuizQuestionPreviewModal';
import type { QuestionRecord } from '@/types/question';

const sampleQuestion: QuestionRecord = {
  id: 'q1',
  displayId: 'HE-001',
  disciplineCode: 'HE',
  disciplineName: 'Hematology',
  topicCode: 'HE-RBC',
  topicName: 'Erythrocytes',
  taxonomicCode: 'HE-01',
  ascpSubtopic: 'Anemias',
  leafTopic: 'Iron Deficiency Anemia',
  ascpPath: 'Hematology > Anemias > Iron Deficiency Anemia',
  subsetTags: [],
  bloomLevel: 'AP',
  difficulty: 6,
  difficultyRationale: 'Requires clinical correlation.',
  questionType: 'MC',
  objective: 'Evaluate microcytic anemia findings.',
  questionText: 'Which laboratory finding is most consistent with iron deficiency anemia?',
  options: [
    { label: 'A', text: 'Decreased ferritin', weight: 100, feedback: 'Correct!' },
    { label: 'B', text: 'Increased TIBC saturation', weight: 0, feedback: 'Incorrect.' },
  ],
  hint: 'Think about storage iron.',
  similarIds: [],
  sourceFiles: [],
};

describe('QuizQuestionPreviewModal', () => {
  it('renders nothing when closed or question is null', () => {
    const { container } = render(
      <QuizQuestionPreviewModal
        open={false}
        quizName="Hematology Midterm"
        question={sampleQuestion}
        questionIndex={0}
        totalQuestions={3}
        onClose={vi.fn()}
        questionCardProps={{ globalReveal: false }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders QuestionCard, handles Move Up/Down boundaries, Remove, and Escape close', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onMoveUp = vi.fn();
    const onMoveDown = vi.fn();
    const onRemoveFromQuiz = vi.fn();

    const { rerender } = render(
      <QuizQuestionPreviewModal
        open={true}
        quizName="Hematology Midterm"
        question={sampleQuestion}
        questionIndex={0}
        totalQuestions={3}
        onClose={onClose}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
        onRemoveFromQuiz={onRemoveFromQuiz}
        questionCardProps={{ globalReveal: false }}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Question #1 in Hematology Midterm' })).toBeInTheDocument();
    expect(screen.getByText('Question #1 of 3')).toBeInTheDocument();
    expect(
      screen.getByText('Which laboratory finding is most consistent with iron deficiency anemia?'),
    ).toBeInTheDocument();

    const moveUpBtn = screen.getByRole('button', { name: 'Move question up' });
    const moveDownBtn = screen.getByRole('button', { name: 'Move question down' });
    expect(moveUpBtn).toBeDisabled();
    expect(moveDownBtn).toBeEnabled();

    await user.click(moveDownBtn);
    expect(onMoveDown).toHaveBeenCalledTimes(1);

    // Rerender at last position
    rerender(
      <QuizQuestionPreviewModal
        open={true}
        quizName="Hematology Midterm"
        question={sampleQuestion}
        questionIndex={2}
        totalQuestions={3}
        onClose={onClose}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
        onRemoveFromQuiz={onRemoveFromQuiz}
        questionCardProps={{ globalReveal: false }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Move question up' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Move question down' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Move question up' }));
    expect(onMoveUp).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Remove from quiz' }));
    expect(onRemoveFromQuiz).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

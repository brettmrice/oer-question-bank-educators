import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalImportModal } from '@/components/LocalImportModal';
import type { LocalGuestSnapshot } from '@/lib/localImport';

const SAMPLE_SNAPSHOT: LocalGuestSnapshot = {
  currentSessionId: 'session_now',
  totalCount: 3,
  currentSessionCount: 2,
  earlierSessionCount: 1,
  quizzes: [
    {
      id: 'q_curr',
      name: 'My Current Session Quiz',
      description: '',
      createdAt: '2026-12-10T18:00:00.000Z',
      updatedAt: '2026-12-10T18:05:00.000Z',
      questionIds: ['q1', 'q2'],
      customPoints: {},
      localSessionId: 'session_now',
    },
    {
      id: 'q_prev',
      name: 'Earlier Shared Lab Quiz',
      description: '',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:30:00.000Z',
      questionIds: ['q3'],
      customPoints: {},
      localSessionId: 'session_earlier',
    },
  ],
  savedQuestions: [
    {
      questionId: 'bm_1',
      bookmarkedAt: '2026-12-10T18:02:00.000Z',
      personalNote: 'Review this',
      localSessionId: 'session_now',
    },
  ],
  remixedQuestions: [],
  semanticSearchHistory: [],
  adaptiveAttempts: [],
};

describe('LocalImportModal', () => {
  it('pre-selects current-session items, leaves earlier-session items unchecked with warning, and imports selected', () => {
    const onImport = vi.fn();
    const onSkip = vi.fn();

    render(
      <LocalImportModal
        open={true}
        username="brett"
        snapshot={SAMPLE_SNAPSHOT}
        onSkip={onSkip}
        onImport={onImport}
      />,
    );

    expect(screen.getByText(/From this browser session/i)).toBeInTheDocument();
    expect(screen.getByText(/From earlier browser sessions/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Earlier session — verify before importing on a shared computer/i),
    ).toBeInTheDocument();

    const currentQuizCheckbox = screen.getByLabelText(/My Current Session Quiz/i) as HTMLInputElement;
    const earlierQuizCheckbox = screen.getByLabelText(/Earlier Shared Lab Quiz/i) as HTMLInputElement;
    expect(currentQuizCheckbox.checked).toBe(true);
    expect(earlierQuizCheckbox.checked).toBe(false);

    // 1 current quiz + 1 current bookmark = 2 selected
    const importBtn = screen.getByRole('button', { name: /Import Selected \(2\)/i });
    fireEvent.click(importBtn);

    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport).toHaveBeenCalledWith({
      quizIds: ['q_curr'],
      savedQuestionIds: ['bm_1'],
      remixIds: [],
      searchHistoryIds: [],
      adaptiveAttemptIds: [],
      clearImportedFromLocal: true,
    });
  });

  it('calls onSkip when Skip (Keep Separate) is clicked', () => {
    const onSkip = vi.fn();
    render(
      <LocalImportModal
        open={true}
        username="brett"
        snapshot={SAMPLE_SNAPSHOT}
        onSkip={onSkip}
        onImport={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Skip \(Keep Separate\)/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});

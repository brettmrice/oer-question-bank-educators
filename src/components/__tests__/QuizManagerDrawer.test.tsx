import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuizManagerDrawer } from '@/components/QuizManagerDrawer';
import { db, type QuizWorkspaceRecord } from '@/lib/db';
import type { BackupStatus } from '@/lib/quizStore';
import type { ManifestData } from '@/types/question';

const mockManifest = {
  totalQuestions: 0,
  shards: [],
} as unknown as ManifestData;

const defaultBackupStatus: BackupStatus = {
  syncMode: 'local_only',
  unsyncedQuizCount: 0,
  unsyncedBookmarkCount: 0,
  lastGistSyncAt: null,
  lastBackupAt: null,
  totalQuizzes: 2,
  totalBookmarks: 0,
};

function makeQuizzes(): QuizWorkspaceRecord[] {
  return [
    {
      id: 'quiz-1',
      name: 'Hematology Midterm',
      description: 'Week 6 exam',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      questionIds: [],
      customPoints: {},
    },
    {
      id: 'quiz-2',
      name: 'Blood Bank Review',
      description: '',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      questionIds: [],
      customPoints: {},
    },
  ];
}

describe('QuizManagerDrawer duplicate quiz name validation', () => {
  beforeEach(async () => {
    await db.quizzes.clear();
    await db.appState.clear();
    await db.quizzes.bulkPut(makeQuizzes());
  });

  it('prevents duplicate names on Create Quiz and allows unique names', async () => {
    const user = userEvent.setup();
    const onWorkspaceChanged = vi.fn(async () => {});
    const quizzes = makeQuizzes();

    render(
      <QuizManagerDrawer
        open={true}
        manifest={mockManifest}
        quizzes={quizzes}
        activeQuizId="quiz-1"
        backupStatus={defaultBackupStatus}
        githubSession={null}
        onGitHubSessionChange={vi.fn()}
        onClose={vi.fn()}
        onWorkspaceChanged={onWorkspaceChanged}
        onSelectActiveQuiz={vi.fn(async () => {})}
        onLaunchPractice={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    const newQuizInput = screen.getByLabelText('New quiz name');
    const createButton = screen.getByRole('button', { name: /Create Quiz/i });

    await user.type(newQuizInput, '  blood   bank   review ');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A quiz with this name already exists.',
    );
    expect(newQuizInput).toHaveAttribute('aria-invalid', 'true');
    expect(createButton).toBeDisabled();

    await user.clear(newQuizInput);
    await user.type(newQuizInput, 'Microbiology Final');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(createButton).toBeEnabled();

    await user.click(createButton);
    await waitFor(() => {
      expect(onWorkspaceChanged).toHaveBeenCalledTimes(1);
    });
  });

  it('prevents colliding names on Rename while allowing recasing of the active quiz', async () => {
    const user = userEvent.setup();
    const onWorkspaceChanged = vi.fn(async () => {});
    const quizzes = makeQuizzes();

    render(
      <QuizManagerDrawer
        open={true}
        manifest={mockManifest}
        quizzes={quizzes}
        activeQuizId="quiz-1"
        backupStatus={defaultBackupStatus}
        githubSession={null}
        onGitHubSessionChange={vi.fn()}
        onClose={vi.fn()}
        onWorkspaceChanged={onWorkspaceChanged}
        onSelectActiveQuiz={vi.fn(async () => {})}
        onLaunchPractice={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /^Rename$/i }));
    const titleInput = screen.getByLabelText('Edit quiz title');
    const saveButton = screen.getByRole('button', { name: /Save Details/i });

    // Colliding with another quiz shows error and disables save
    await user.clear(titleInput);
    await user.type(titleInput, 'blood   bank review');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A quiz with this name already exists.',
    );
    expect(titleInput).toHaveAttribute('aria-invalid', 'true');
    expect(saveButton).toBeDisabled();

    // Recasing/re-spacing own quiz name is allowed
    await user.clear(titleInput);
    await user.type(titleInput, 'hematology midterm');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(saveButton).toBeEnabled();

    await user.click(saveButton);
    await waitFor(() => {
      expect(onWorkspaceChanged).toHaveBeenCalledWith('quiz-1');
    });
  });

  it('supports adding sections and groups in the Questions tab', async () => {
    const user = userEvent.setup();
    const onWorkspaceChanged = vi.fn(async () => {});
    const quizzes = makeQuizzes();

    render(
      <QuizManagerDrawer
        open={true}
        manifest={mockManifest}
        quizzes={quizzes}
        activeQuizId="quiz-1"
        backupStatus={defaultBackupStatus}
        githubSession={null}
        onGitHubSessionChange={vi.fn()}
        onClose={vi.fn()}
        onWorkspaceChanged={onWorkspaceChanged}
        onSelectActiveQuiz={vi.fn(async () => {})}
        onLaunchPractice={vi.fn()}
        onNotice={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /\+ Section/i }));
    await waitFor(() => {
      expect(onWorkspaceChanged).toHaveBeenCalledWith('quiz-1');
    });
    const updated = await db.quizzes.get('quiz-1');
    expect(updated?.structure?.items[0].type).toBe('section');

    await user.click(screen.getByRole('button', { name: /\+ Group/i }));
    await waitFor(async () => {
      const q = await db.quizzes.get('quiz-1');
      expect(q?.structure?.items.some((i) => i.type === 'group')).toBe(true);
    });
  });
});

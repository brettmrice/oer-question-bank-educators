import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttemptHistoryView, formatRelativeTimeCompact } from '@/learner/AttemptHistoryView';
import type { LearnerAttemptRecord } from '@/lib/db';
import type { LearnerEnrollment } from '@/lib/learnerApi';

function makeAttempt(overrides: Partial<LearnerAttemptRecord> = {}): LearnerAttemptRecord {
  return {
    id: 'att_1',
    kind: 'fixed',
    sourceType: 'custom',
    sourceId: null,
    title: 'Sample Assessment',
    mode: 'tutor',
    status: 'completed',
    totalQuestions: 10,
    correctCount: 8,
    scorePct: 80,
    timeLimitSeconds: null,
    remainingSeconds: null,
    elapsedSeconds: 120,
    currentIndex: 9,
    items: [
      {
        index: 0,
        questionId: 'q1',
        disciplineCode: 'BB',
        topicCode: 'BB_01',
        bloomLevel: 'AP',
        difficulty: 3,
        selectedOption: 'A',
        correctOption: 'A',
        isCorrect: true,
        flagged: false,
        eliminatedOptions: [],
        timeSpentMs: 12000,
      },
      {
        index: 1,
        questionId: 'q2',
        disciplineCode: 'BB',
        topicCode: 'BB_01',
        bloomLevel: 'AP',
        difficulty: 3,
        selectedOption: null,
        correctOption: 'B',
        isCorrect: null,
        flagged: false,
        eliminatedOptions: [],
        timeSpentMs: 0,
      },
    ],
    startedAt: '2026-12-22T12:00:00.000Z',
    completedAt: '2026-12-22T12:10:00.000Z',
    updatedAt: '2026-12-22T12:10:00.000Z',
    ...overrides,
  };
}

const sampleEnrollment: LearnerEnrollment = {
  enrollmentId: 'enr_1',
  courseId: 'course_1',
  courseTitle: 'MLS 4010',
  term: 'Fall 2026',
  educatorLogin: 'prof_smith',
  courseDisplayName: 'Jane Doe',
  studentIdentifier: 's123',
  joinedAt: '2026-12-01T12:00:00.000Z',
  assignments: [],
  sharedAttempts: [],
};

describe('formatRelativeTimeCompact', () => {
  it('formats compact relative times without " ago"', () => {
    const now = Date.parse('2026-12-22T14:00:00.000Z');
    expect(formatRelativeTimeCompact('2026-12-22T13:59:30.000Z', now)).toBe('<1m');
    expect(formatRelativeTimeCompact('2026-12-22T13:45:00.000Z', now)).toBe('15m');
    expect(formatRelativeTimeCompact('2026-12-22T11:00:00.000Z', now)).toBe('3h');
    expect(formatRelativeTimeCompact('2026-12-20T14:00:00.000Z', now)).toBe('2d');
    expect(formatRelativeTimeCompact('2026-12-08T14:00:00.000Z', now)).toBe('2w');
    expect(formatRelativeTimeCompact('2026-09-22T14:00:00.000Z', now)).toBe('3mo');
    expect(formatRelativeTimeCompact('2024-12-22T14:00:00.000Z', now)).toBe('2y');
    expect(formatRelativeTimeCompact('2026-12-20T14:00:00.000Z', now)).not.toMatch(/ago/);
  });
});

describe('AttemptHistoryView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-22T14:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults to In-Progress when in-progress attempts exist and shows Accessed, Assessment, Progress, Resume, and two-step Delete', async () => {
    const user = userEvent.setup();
    const onResumeAttempt = vi.fn();
    const onDiscardAttempt = vi.fn();

    const pausedAttempt = makeAttempt({
      id: 'l_adp_1',
      kind: 'adaptive',
      sourceType: 'adaptive',
      title: 'ASCP MLS Adaptive',
      status: 'in_progress',
      totalQuestions: 100,
      scorePct: null,
      completedAt: null,
      updatedAt: '2026-12-22T12:00:00.000Z',
    });

    render(
      <AttemptHistoryView
        attempts={[pausedAttempt]}
        enrollments={[]}
        isSignedIn={false}
        onShareAttempts={vi.fn()}
        onUnshareAttempt={vi.fn()}
        onRetakeAttempt={vi.fn()}
        onResumeAttempt={onResumeAttempt}
        onDiscardAttempt={onDiscardAttempt}
      />,
    );

    const inProgressTab = screen.getByRole('tab', { name: 'In-Progress' });
    expect(inProgressTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('columnheader', { name: 'Accessed' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Assessment' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Progress' })).toBeInTheDocument();

    expect(screen.getByText('2h')).toBeInTheDocument();
    expect(screen.getByText('ASCP MLS Adaptive')).toBeInTheDocument();
    expect(screen.getByText('1/100')).toBeInTheDocument();

    // Sign-in banner is shown when not signed in
    expect(screen.getByText(/Not signed in/i)).toBeInTheDocument();

    // Resume works
    await user.click(screen.getByRole('button', { name: 'Resume ASCP MLS Adaptive' }));
    expect(onResumeAttempt).toHaveBeenCalledWith(pausedAttempt);

    // Two-step delete confirmation
    await user.click(screen.getByRole('button', { name: 'Delete ASCP MLS Adaptive' }));
    expect(onDiscardAttempt).not.toHaveBeenCalled();

    // Cancel aborts deletion
    await user.click(screen.getByRole('button', { name: 'Cancel delete' }));
    expect(onDiscardAttempt).not.toHaveBeenCalled();

    // Confirm triggers deletion
    await user.click(screen.getByRole('button', { name: 'Delete ASCP MLS Adaptive' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDiscardAttempt).toHaveBeenCalledWith(pausedAttempt);
  });

  it('defaults to Complete when no in-progress attempts exist and shows Review, Retake, Archive, and Trash', async () => {
    const user = userEvent.setup();
    const onRetakeAttempt = vi.fn();
    const onArchiveAttempt = vi.fn();
    const onDiscardAttempt = vi.fn();

    const completed = makeAttempt({
      id: 'att_done_1',
      title: 'Chemistry Practice',
      scorePct: 82,
      completedAt: '2026-12-21T14:00:00.000Z',
    });

    render(
      <AttemptHistoryView
        attempts={[completed]}
        enrollments={[]}
        isSignedIn={true}
        onShareAttempts={vi.fn()}
        onUnshareAttempt={vi.fn()}
        onRetakeAttempt={onRetakeAttempt}
        onArchiveAttempt={onArchiveAttempt}
        onDiscardAttempt={onDiscardAttempt}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Complete' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: 'Archived' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Shared' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Not signed in/i)).not.toBeInTheDocument();

    expect(screen.getByRole('columnheader', { name: 'Completed' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Score' })).toBeInTheDocument();
    expect(screen.getByText('1d')).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();

    // Review opens modal
    await user.click(screen.getByRole('button', { name: 'Review Chemistry Practice' }));
    expect(screen.getByRole('heading', { name: 'Chemistry Practice' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close review modal' }));

    // Retake
    await user.click(screen.getByRole('button', { name: 'Retake Chemistry Practice' }));
    expect(onRetakeAttempt).toHaveBeenCalledWith(completed, false);

    // Archive
    await user.click(screen.getByRole('button', { name: 'Archive Chemistry Practice' }));
    expect(onArchiveAttempt).toHaveBeenCalledWith(completed, true);

    // Two-step delete
    await user.click(screen.getByRole('button', { name: 'Delete Chemistry Practice' }));
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDiscardAttempt).toHaveBeenCalledWith(completed);
  });

  it('shows Archived tab to the right of Complete only when archived attempts exist, and supports Unarchive', async () => {
    const user = userEvent.setup();
    const onArchiveAttempt = vi.fn();

    const activeAttempt = makeAttempt({ id: 'a1', title: 'Active Quiz' });
    const archivedAttempt = makeAttempt({
      id: 'a2',
      title: 'Old Quiz',
      archivedAt: '2026-12-20T14:00:00.000Z',
    });

    render(
      <AttemptHistoryView
        attempts={[activeAttempt, archivedAttempt]}
        enrollments={[]}
        isSignedIn={false}
        onShareAttempts={vi.fn()}
        onUnshareAttempt={vi.fn()}
        onRetakeAttempt={vi.fn()}
        onArchiveAttempt={onArchiveAttempt}
      />,
    );

    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['In-Progress', 'Complete', 'Archived']);

    await user.click(screen.getByRole('tab', { name: 'Archived' }));
    const archivedPanel = screen.getByTestId('history-panel-archived');
    expect(within(archivedPanel).getByText('Old Quiz')).toBeInTheDocument();
    expect(within(archivedPanel).queryByText('Active Quiz')).not.toBeInTheDocument();

    await user.click(within(archivedPanel).getByRole('button', { name: 'Unarchive Old Quiz' }));
    expect(onArchiveAttempt).toHaveBeenCalledWith(archivedAttempt, false);
  });

  it('shows Shared tab when signed in and linked to an educator, and supports per-row Share modal and Unshare', async () => {
    const user = userEvent.setup();
    const onShareAttempts = vi.fn().mockResolvedValue(undefined);
    const onUnshareAttempt = vi.fn().mockResolvedValue(undefined);

    const unshared = makeAttempt({ id: 'u1', title: 'Hematology Drill' });
    const shared = makeAttempt({
      id: 's1',
      title: 'Blood Bank Quiz',
      shares: [
        {
          shareId: 'sh_1',
          courseId: 'course_1',
          courseTitle: 'MLS 4010',
          sharedAt: '2026-12-22T10:00:00.000Z',
          shareSource: 'manual',
        },
      ],
    });

    render(
      <AttemptHistoryView
        attempts={[unshared, shared]}
        enrollments={[sampleEnrollment]}
        isSignedIn={true}
        onShareAttempts={onShareAttempts}
        onUnshareAttempt={onUnshareAttempt}
        onRetakeAttempt={vi.fn()}
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'History View' });
    expect(within(tablist).getByRole('tab', { name: 'Shared' })).toBeInTheDocument();

    // Open share modal from Complete row
    await user.click(screen.getByRole('button', { name: 'Share Hematology Drill' }));
    await user.click(screen.getByRole('checkbox', { name: /MLS 4010/i }));
    await user.click(screen.getByRole('button', { name: 'Share' }));
    expect(onShareAttempts).toHaveBeenCalledWith(['u1'], ['course_1']);

    // Switch to Shared tab and unshare
    await user.click(screen.getByRole('tab', { name: 'Shared' }));
    const sharedPanel = screen.getByTestId('history-panel-shared');
    expect(within(sharedPanel).getByText('Blood Bank Quiz')).toBeInTheDocument();
    expect(within(sharedPanel).getByText('MLS 4010')).toBeInTheDocument();
    await user.click(within(sharedPanel).getByRole('button', { name: 'Unshare Blood Bank Quiz' }));
    expect(onUnshareAttempt).toHaveBeenCalledWith('sh_1');
  });

  it('triggers Resume on In-Progress row click and Review on Complete/Archived/Shared row clicks while action buttons stop propagation', async () => {
    const user = userEvent.setup();
    const onResumeAttempt = vi.fn();
    const onReviewAttempt = vi.fn();
    const onRetakeAttempt = vi.fn();
    const onArchiveAttempt = vi.fn();

    const inProgress = makeAttempt({
      id: 'ip_1',
      title: 'Paused Quiz',
      status: 'in_progress',
      completedAt: null,
      scorePct: null,
    });
    const completed = makeAttempt({
      id: 'c_1',
      title: 'Finished Quiz',
      status: 'completed',
    });
    const archived = makeAttempt({
      id: 'ar_1',
      title: 'Archived Quiz',
      status: 'completed',
      archivedAt: '2026-12-20T14:00:00.000Z',
    });
    const shared = makeAttempt({
      id: 'sh_1',
      title: 'Shared Quiz',
      status: 'completed',
      shares: [
        {
          shareId: 'sh_row_1',
          courseId: 'course_1',
          courseTitle: 'MLS 4010',
          sharedAt: '2026-12-22T10:00:00.000Z',
          shareSource: 'manual',
        },
      ],
    });

    render(
      <AttemptHistoryView
        attempts={[inProgress, completed, archived, shared]}
        enrollments={[sampleEnrollment]}
        isSignedIn={true}
        hideLoginBanner={true}
        onShareAttempts={vi.fn()}
        onUnshareAttempt={vi.fn()}
        onRetakeAttempt={onRetakeAttempt}
        onReviewAttempt={onReviewAttempt}
        onResumeAttempt={onResumeAttempt}
        onArchiveAttempt={onArchiveAttempt}
      />,
    );

    // Click In-Progress row -> Resume
    await user.click(screen.getByText('Paused Quiz'));
    expect(onResumeAttempt).toHaveBeenCalledWith(inProgress);

    // Complete tab -> row click triggers Review; Retake/Archive stop propagation
    await user.click(screen.getByRole('tab', { name: 'Complete' }));
    await user.click(screen.getByRole('button', { name: 'Retake Finished Quiz' }));
    expect(onRetakeAttempt).toHaveBeenCalledWith(completed, false);
    expect(onReviewAttempt).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Archive Finished Quiz' }));
    expect(onArchiveAttempt).toHaveBeenCalledWith(completed, true);
    expect(onReviewAttempt).not.toHaveBeenCalled();

    await user.click(screen.getByText('Finished Quiz'));
    expect(onReviewAttempt).toHaveBeenCalledWith(completed);

    // Archived tab -> row click triggers Review
    await user.click(screen.getByRole('tab', { name: 'Archived' }));
    await user.click(screen.getByText('Archived Quiz'));
    expect(onReviewAttempt).toHaveBeenCalledWith(archived);

    // Shared tab -> row click triggers Review
    await user.click(screen.getByRole('tab', { name: 'Shared' }));
    await user.click(within(screen.getByTestId('history-panel-shared')).getByText('Shared Quiz'));
    expect(onReviewAttempt).toHaveBeenCalledWith(shared);
  });

  it('hides the login banner when hideLoginBanner is true', () => {
    render(
      <AttemptHistoryView
        attempts={[]}
        enrollments={[]}
        isSignedIn={false}
        hideLoginBanner={true}
        onShareAttempts={vi.fn()}
        onUnshareAttempt={vi.fn()}
        onRetakeAttempt={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Not signed in/i)).not.toBeInTheDocument();
  });

  it('sets inert on off-screen carousel panels and opens Share/Review modals as accessible Escape-dismissible ModalDialogs', async () => {
    const user = userEvent.setup();
    const completed = makeAttempt({ id: 'a_modal', title: 'Modal Access Quiz' });
    const archived = makeAttempt({
      id: 'a_arch',
      title: 'Archived Access Quiz',
      archivedAt: '2026-12-20T14:00:00.000Z',
    });

    render(
      <AttemptHistoryView
        attempts={[completed, archived]}
        enrollments={[sampleEnrollment]}
        isSignedIn={true}
        hideLoginBanner={true}
        onShareAttempts={vi.fn().mockResolvedValue(undefined)}
        onUnshareAttempt={vi.fn().mockResolvedValue(undefined)}
        onRetakeAttempt={vi.fn()}
      />,
    );

    const completePanel = screen.getByTestId('history-panel-complete');
    const inProgressPanel = screen.getByTestId('history-panel-in_progress');
    const archivedPanel = screen.getByTestId('history-panel-archived');
    expect(completePanel).not.toHaveAttribute('inert');
    expect(inProgressPanel).toHaveAttribute('inert');
    expect(archivedPanel).toHaveAttribute('inert');

    // Share modal uses role="dialog", aria-modal="true", and closes on Escape
    await user.click(screen.getByRole('button', { name: 'Share Modal Access Quiz' }));
    const shareDialog = screen.getByRole('dialog', { name: /Share .*Modal Access Quiz/i });
    expect(shareDialog).toHaveAttribute('aria-modal', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Review modal uses role="dialog", aria-modal="true", and closes on Escape
    await user.click(screen.getByRole('button', { name: 'Review Modal Access Quiz' }));
    const reviewDialog = screen.getByRole('dialog', { name: 'Modal Access Quiz' });
    expect(reviewDialog).toHaveAttribute('aria-modal', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('paginates lists exceeding 100 attempts', async () => {
    const user = userEvent.setup();
    const manyAttempts = Array.from({ length: 120 }, (_, i) =>
      makeAttempt({
        id: `att_many_${i + 1}`,
        title: `Attempt Row ${i + 1}`,
      }),
    );

    render(
      <AttemptHistoryView
        attempts={manyAttempts}
        enrollments={[]}
        isSignedIn={true}
        hideLoginBanner={true}
        onShareAttempts={vi.fn()}
        onUnshareAttempt={vi.fn()}
        onRetakeAttempt={vi.fn()}
      />,
    );

    expect(screen.getByText('Showing 1–100 of 120')).toBeInTheDocument();
    expect(screen.getByText('Attempt Row 1')).toBeInTheDocument();
    expect(screen.queryByText('Attempt Row 101')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Showing 101–120 of 120')).toBeInTheDocument();
    expect(screen.getByText('Attempt Row 101')).toBeInTheDocument();
    expect(screen.queryByText('Attempt Row 1')).not.toBeInTheDocument();
  });
});

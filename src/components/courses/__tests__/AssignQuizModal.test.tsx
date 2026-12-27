import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssignQuizModal } from '@/components/courses/AssignQuizModal';
import * as learnerApi from '@/lib/learnerApi';

vi.mock('@/lib/learnerApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/learnerApi')>();
  return {
    ...actual,
    isLearnerApiConfigured: vi.fn(() => true),
    fetchEducatorCourses: vi.fn(),
    fetchLearnerProfile: vi.fn(),
  };
});

function AssignModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Assign Modal
      </button>
      <button type="button">Outside Background Button</button>
      <AssignQuizModal
        open={open}
        onClose={() => setOpen(false)}
        githubToken="tok_123"
        quizTitle="Hematology Midterm"
        questionIds={['q_1']}
      />
    </div>
  );
}

describe('AssignQuizModal accessibility (REL-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(learnerApi.fetchEducatorCourses).mockResolvedValue({
      courses: [
        {
          id: 'course_1',
          title: 'Hematology 401',
          term: 'Fall 2026',
          inviteCode: 'HEME-1234',
          archived: false,
          createdAt: '2026-12-01T00:00:00Z',
          learnerCount: 10,
          assignmentCount: 1,
          sharedAttemptCount: 0,
        },
      ],
    });
  });

  it('uses ModalDialog semantics, traps Tab focus, closes on Escape, and restores focus to trigger', async () => {
    const user = userEvent.setup();
    render(<AssignModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Open Assign Modal' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    await user.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    // Focus must move inside the dialog and stay trapped when tabbing
    expect(dialog.contains(document.activeElement)).toBe(true);
    const outsideBtn = screen.getByRole('button', { name: 'Outside Background Button' });
    for (let i = 0; i < 15; i += 1) {
      await user.tab();
      expect(outsideBtn).not.toHaveFocus();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    // Pressing Escape must dismiss the modal and restore focus to the trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

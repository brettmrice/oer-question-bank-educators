import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LearnerHeaderNoticeOverlay,
  type LearnerNotice,
} from '@/learner/LearnerHeaderNoticeOverlay';

describe('LearnerHeaderNoticeOverlay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders nothing when there is no notice and no guest import prompt', () => {
    const { container } = render(
      <LearnerHeaderNoticeOverlay
        notice={null}
        onDismissNotice={vi.fn()}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('renders info, success, and error tones with expected ARIA roles and fixed overlay positioning', () => {
    const tones: Array<{ notice: LearnerNotice; role: string; ariaLive: string }> = [
      { notice: { id: 1, message: 'Info message', tone: 'info' }, role: 'status', ariaLive: 'polite' },
      { notice: { id: 2, message: 'Saved!', tone: 'success' }, role: 'status', ariaLive: 'polite' },
      { notice: { id: 3, message: 'Something failed', tone: 'error' }, role: 'alert', ariaLive: 'assertive' },
    ];

    const { rerender } = render(
      <LearnerHeaderNoticeOverlay
        notice={tones[0].notice}
        onDismissNotice={vi.fn()}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    for (const item of tones) {
      rerender(
        <LearnerHeaderNoticeOverlay
          notice={item.notice}
          onDismissNotice={vi.fn()}
          guestImportCount={0}
          showGuestImport={false}
          onDismissGuestImport={vi.fn()}
          onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
        />,
      );

      const pill = screen.getByTestId('learner-header-notice');
      expect(pill).toHaveTextContent(item.notice.message);
      expect(pill).toHaveAttribute('role', item.role);
      expect(pill).toHaveAttribute('aria-live', item.ariaLive);
      expect(pill).toHaveAttribute('data-tone', item.notice.tone);
      expect(pill.parentElement?.className).toContain('fixed');
      expect(pill.parentElement?.className).toContain('top-2.5');
    }
  });

  it('auto-dismisses info/success after 4500ms + exit animation and error after 6000ms + exit animation', () => {
    const onDismissNotice = vi.fn();

    const { rerender } = render(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 10, message: 'Saved to history.', tone: 'success' }}
        onDismissNotice={onDismissNotice}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(4499);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    // Exit animation started; not yet dismissed until 180ms completes
    expect(screen.getByTestId('learner-header-notice').className).toContain(
      'animate-header-notice-out',
    );
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(onDismissNotice).toHaveBeenCalledWith(10);

    onDismissNotice.mockClear();
    rerender(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 11, message: 'Load failed.', tone: 'error' }}
        onDismissNotice={onDismissNotice}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(5999);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('learner-header-notice').className).toContain(
      'animate-header-notice-out',
    );

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(onDismissNotice).toHaveBeenCalledWith(11);
  });

  it('pauses auto-dismiss while hovered and resumes with remaining time on mouse leave', () => {
    const onDismissNotice = vi.fn();

    render(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 20, message: 'Hover me', tone: 'info' }}
        onDismissNotice={onDismissNotice}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const pill = screen.getByTestId('learner-header-notice');

    // Let 2000ms elapse (2500ms remaining)
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.mouseEnter(pill);

    // Wait longer than the full timeout while hovered
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();
    expect(pill).toBeInTheDocument();

    // Leave hover -> remaining 2500ms resumes
    fireEvent.mouseLeave(pill);

    act(() => {
      vi.advanceTimersByTime(2499);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1 + 180);
    });
    expect(onDismissNotice).toHaveBeenCalledWith(20);
  });

  it('exits and calls onDismissNotice when the close button is clicked', () => {
    const onDismissNotice = vi.fn();

    render(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 30, message: 'Dismissable', tone: 'info' }}
        onDismissNotice={onDismissNotice}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.getByTestId('learner-header-notice').className).toContain(
      'animate-header-notice-out',
    );
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(onDismissNotice).toHaveBeenCalledWith(30);
  });

  it('replaces an active notice with a new id and resets the dismiss timer', () => {
    const onDismissNotice = vi.fn();

    const { rerender } = render(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 40, message: 'First notice', tone: 'info' }}
        onDismissNotice={onDismissNotice}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    rerender(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 41, message: 'Second notice', tone: 'success' }}
        onDismissNotice={onDismissNotice}
        guestImportCount={0}
        showGuestImport={false}
        onDismissGuestImport={vi.fn()}
        onImportGuestAttempts={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByTestId('learner-header-notice')).toHaveTextContent('Second notice');

    // Old timer would have fired after 500ms more; new notice should still be alive
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onDismissNotice).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2500 + 180);
    });
    expect(onDismissNotice).toHaveBeenCalledTimes(1);
    expect(onDismissNotice).toHaveBeenCalledWith(41);
  });

  it('renders guest import prompt in the top slot and stacks transient notice below it', async () => {
    const onDismissGuestImport = vi.fn();
    const onImportGuestAttempts = vi.fn().mockResolvedValue(undefined);

    render(
      <LearnerHeaderNoticeOverlay
        notice={{ id: 50, message: 'Synced.', tone: 'success' }}
        onDismissNotice={vi.fn()}
        guestImportCount={3}
        showGuestImport={true}
        onDismissGuestImport={onDismissGuestImport}
        onImportGuestAttempts={onImportGuestAttempts}
      />,
    );

    const guestPrompt = screen.getByTestId('guest-import-floating-prompt');
    const noticePill = screen.getByTestId('learner-header-notice');
    expect(guestPrompt).toHaveTextContent('Found 3 local guest attempt(s).');
    expect(noticePill).toHaveTextContent('Synced.');

    // Guest prompt precedes transient notice in the shared vertical flex stack
    expect(
      guestPrompt.compareDocumentPosition(noticePill) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismissGuestImport).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import Attempts' }));
    });
    expect(onImportGuestAttempts).toHaveBeenCalledTimes(1);
  });
});

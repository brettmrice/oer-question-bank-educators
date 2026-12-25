import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LearnerStatsView } from '@/learner/LearnerStatsView';

describe('LearnerStatsView login banner', () => {
  it('shows the sign-in banner when signed out and triggers onOpenSignIn', async () => {
    const user = userEvent.setup();
    const onOpenSignIn = vi.fn();

    render(
      <LearnerStatsView
        attempts={[]}
        manifest={null}
        benchmarks={null}
        dailyGoalQuestions={20}
        isSignedIn={false}
        onOpenSignIn={onOpenSignIn}
        onPracticeWeakTopic={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/Not signed in — sign in to sync progress and track trends in Stats\./i),
    ).toBeInTheDocument();

    const btn = screen.getByRole('button', { name: /Local Only — GitHub Login/i });
    await user.click(btn);
    expect(onOpenSignIn).toHaveBeenCalledTimes(1);
  });

  it('shows the sign-in banner by default when isSignedIn is omitted', () => {
    render(
      <LearnerStatsView
        attempts={[]}
        manifest={null}
        benchmarks={null}
        dailyGoalQuestions={20}
        onPracticeWeakTopic={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/Not signed in — sign in to sync progress and track trends in Stats\./i),
    ).toBeInTheDocument();
  });

  it('hides the sign-in banner when isSignedIn is true', () => {
    render(
      <LearnerStatsView
        attempts={[]}
        manifest={null}
        benchmarks={null}
        dailyGoalQuestions={20}
        isSignedIn={true}
        onPracticeWeakTopic={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Not signed in/i)).not.toBeInTheDocument();
  });

  it('hides the sign-in banner when hideLoginBanner is true', () => {
    render(
      <LearnerStatsView
        attempts={[]}
        manifest={null}
        benchmarks={null}
        dailyGoalQuestions={20}
        isSignedIn={false}
        hideLoginBanner={true}
        onPracticeWeakTopic={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Not signed in/i)).not.toBeInTheDocument();
  });

  it('centers header and category-styled filters in a card, conditionally shows Assigned, supports custom days, and floats Export/Print bottom-right', async () => {
    const user = userEvent.setup();

    const { rerender } = render(
      <LearnerStatsView
        attempts={[]}
        manifest={null}
        benchmarks={null}
        dailyGoalQuestions={20}
        hasLinkedCourses={false}
        isSignedIn={true}
        onPracticeWeakTopic={vi.fn()}
      />,
    );

    const headerCard = screen.getByRole('heading', { name: /Stats & Global Benchmarks/i }).closest('[data-tour-id="learner-stats-root"]');
    expect(headerCard).not.toBeNull();
    expect(headerCard?.className).toContain('text-center');
    expect(headerCard?.className).toContain('w-fit');
    expect(headerCard?.className).toContain('mx-auto');

    // Assigned hidden when no linked courses or assigned attempts
    expect(screen.queryByRole('tab', { name: 'Assigned' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Pre-Built' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Custom' })).toBeInTheDocument();

    // Time range unit dropdown adapts preset options
    const unitSelect = screen.getByRole('combobox', { name: 'Time unit' });
    await user.selectOptions(unitSelect, 'weeks');
    const daysSelect = screen.getByRole('combobox', { name: 'Days preset' });
    expect(
      Array.from((daysSelect as HTMLSelectElement).options).map((o) => o.value),
    ).toEqual(['1', '2', '4', '8', 'custom']);

    await user.selectOptions(daysSelect, 'custom');
    const customInput = screen.getByRole('spinbutton', { name: 'Custom days' });
    expect(customInput).toBeInTheDocument();
    await user.clear(customInput);
    await user.type(customInput, '45');
    expect(customInput).toHaveValue(45);

    // Floating Export / Print dock at bottom-right
    const exportDock = screen.getByRole('button', { name: /Export CSV/i }).closest('[data-tour-id="learner-stats-export"]');
    expect(exportDock).not.toBeNull();
    expect(exportDock?.className).toContain('fixed');
    expect(exportDock?.className).toContain('right-4');
    expect(screen.getByRole('button', { name: /Print Report/i })).toBeInTheDocument();

    // Assigned appears when hasLinkedCourses is true
    rerender(
      <LearnerStatsView
        attempts={[]}
        manifest={null}
        benchmarks={null}
        dailyGoalQuestions={20}
        hasLinkedCourses={true}
        isSignedIn={true}
        onPracticeWeakTopic={vi.fn()}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Assigned' })).toBeInTheDocument();
  });

  it('opens Print Report Details modal for guests and renders print-only user info and abbreviated active filters', async () => {
    const user = userEvent.setup();
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    try {
      render(
        <LearnerStatsView
          attempts={[]}
          manifest={null}
          benchmarks={null}
          dailyGoalQuestions={20}
          isSignedIn={false}
          onPracticeWeakTopic={vi.fn()}
        />,
      );

      await user.click(screen.getByRole('tab', { name: 'Pre-Built' }));
      await user.click(screen.getByRole('button', { name: /Print Report/i }));

      const dialog = screen.getByRole('dialog', { name: /Print Report Details/i });
      expect(dialog).toBeInTheDocument();

      await user.type(screen.getByLabelText('Name'), 'Jane Doe');
      await user.type(screen.getByLabelText(/Student ID \/ Course/i), 'MLS-401');
      await user.click(within(dialog).getByRole('button', { name: 'Print Report' }));

      expect(screen.queryByRole('dialog', { name: /Print Report Details/i })).not.toBeInTheDocument();
      expect(screen.getByTestId('stats-print-user-line')).toHaveTextContent('Jane Doe · MLS-401');
      expect(screen.getByTestId('stats-print-filters')).toHaveTextContent('All · Pre-Built · All Time');

      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      printSpy.mockRestore();
    }
  });

  it('opens Print Report Details modal for signed-in learners, toggles sections, and supports Select none / Select all', async () => {
    const user = userEvent.setup();
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    try {
      render(
        <LearnerStatsView
          attempts={[]}
          manifest={null}
          benchmarks={null}
          dailyGoalQuestions={20}
          isSignedIn={true}
          learnerUserInfo={{ name: 'Alex Student', username: 'alex_mls' }}
          onPracticeWeakTopic={vi.fn()}
        />,
      );

      await user.click(screen.getByRole('button', { name: /Print Report/i }));

      const dialog = screen.getByRole('dialog', { name: /Print Report Details/i });
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByText(/Alex Student \(@alex_mls\)/i)).toBeInTheDocument();

      // Toggle off Discipline Mastery & Benchmarks
      const discSwitch = within(dialog).getByRole('switch', {
        name: 'Discipline Mastery & Benchmarks',
      });
      expect(discSwitch).toHaveAttribute('aria-checked', 'true');
      await user.click(discSwitch);
      expect(discSwitch).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByTestId('stats-section-disciplines').className).toContain('print:hidden');

      // Re-select all, then Select none disables Print Report
      await user.click(within(dialog).getByRole('button', { name: 'Select all' }));
      expect(screen.getByTestId('stats-section-disciplines').className).not.toContain('print:hidden');
      await user.click(within(dialog).getByRole('button', { name: 'Select none' }));
      expect(within(dialog).getByRole('button', { name: 'Print Report' })).toBeDisabled();

      // Select all re-enables Print Report
      await user.click(within(dialog).getByRole('button', { name: 'Select all' }));
      expect(within(dialog).getByRole('button', { name: 'Print Report' })).not.toBeDisabled();

      await user.type(within(dialog).getByLabelText(/Student ID \/ Course/i), 'MLS-402');
      await user.click(within(dialog).getByRole('button', { name: 'Print Report' }));

      expect(screen.getByTestId('stats-print-user-line')).toHaveTextContent(
        'Alex Student (@alex_mls) · MLS-402',
      );
      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      printSpy.mockRestore();
    }
  });
});

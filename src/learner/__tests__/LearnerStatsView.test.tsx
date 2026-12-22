import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AssessmentPreparingCard } from '@/components/AssessmentDeliveryShell';

describe('AssessmentPreparingCard', () => {
  it('renders Preparing state with progress bar and percentage text', () => {
    render(
      <AssessmentPreparingCard
        action="preparing"
        title="MLS | Medical Laboratory Scientist"
        progress={64}
      />,
    );

    expect(screen.getByText('Preparing MLS | Medical Laboratory Scientist...')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Preparing MLS | Medical Laboratory Scientist' }),
    ).toHaveAttribute('aria-valuenow', '64');
    expect(screen.getByText('64% loaded')).toBeInTheDocument();
  });

  it('renders Resuming state with fallback loading text when progress is null', () => {
    render(
      <AssessmentPreparingCard
        action="resuming"
        title="Hematology Quiz"
        progress={null}
      />,
    );

    expect(screen.getByText('Resuming Hematology Quiz...')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Resuming Hematology Quiz' })).toHaveAttribute(
      'aria-valuenow',
      '15',
    );
    expect(screen.getByText('Loading question pool...')).toBeInTheDocument();
  });

  it('renders error recovery state with Back and Retry buttons', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    const onRetry = vi.fn();

    render(
      <AssessmentPreparingCard
        action="resuming"
        title="Hematology Quiz"
        progress={null}
        error="Network timeout"
        onBack={onBack}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText('Unable to resume assessment')).toBeInTheDocument();
    expect(screen.getByText('Network timeout')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

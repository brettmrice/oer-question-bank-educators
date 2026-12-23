import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LearnerGuestImportBanner } from '@/learner/LearnerGuestImportBanner';

describe('LearnerGuestImportBanner', () => {
  it('renders nothing when guestImportCount is 0', () => {
    const { container } = render(
      <LearnerGuestImportBanner
        guestImportCount={0}
        onDismiss={vi.fn()}
        onImport={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('renders statically in the bottom banner slot matching the login banner pill styling', () => {
    render(
      <LearnerGuestImportBanner
        guestImportCount={3}
        onDismiss={vi.fn()}
        onImport={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const outer = screen.getByTestId('guest-import-floating-prompt');
    expect(outer).toHaveAttribute('role', 'status');
    expect(outer).toHaveAttribute('aria-live', 'polite');
    expect(outer).toHaveTextContent(
      'Found 3 local guest attempt(s). Import into your signed-in history?',
    );
    expect(outer.className).toContain('fixed');
    expect(outer.className).toContain('bottom-[4.625rem]');
    expect(outer.className).toContain('z-30');
    expect(outer.className).toContain('print:hidden');
    expect(outer.className).not.toContain('animate-header-notice-in');

    const inner = outer.firstElementChild;
    expect(inner?.className).toContain('rounded-2xl');
    expect(inner?.className).not.toContain('animate-header-notice-in');
  });

  it('invokes onDismiss when Dismiss is clicked', () => {
    const onDismiss = vi.fn();
    render(
      <LearnerGuestImportBanner
        guestImportCount={1}
        onDismiss={onDismiss}
        onImport={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('invokes onImport, disables buttons, and shows Importing… while pending', async () => {
    let resolveImport!: () => void;
    const onImport = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveImport = resolve;
        }),
    );

    render(
      <LearnerGuestImportBanner
        guestImportCount={2}
        onDismiss={vi.fn()}
        onImport={onImport}
      />,
    );

    const dismissButton = screen.getByRole('button', { name: 'Dismiss' });
    const importButton = screen.getByRole('button', { name: 'Import Attempts' });

    fireEvent.click(importButton);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(dismissButton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Importing…' })).toBeDisabled();

    await act(async () => {
      resolveImport();
    });

    expect(dismissButton).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import Attempts' })).not.toBeDisabled();
  });
});

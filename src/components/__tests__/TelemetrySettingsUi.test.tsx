import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Navbar, type NavbarProps } from '../Navbar';
import { LearnerNavbar, type LearnerNavbarProps } from '@/learner/LearnerNavbar';
import { TelemetrySettingsModal } from '../TelemetrySettingsModal';
import { updateTelemetryPrefs } from '@/lib/telemetryStore';

const makeNavbarProps = (overrides: Partial<NavbarProps> = {}): NavbarProps => ({
  manifest: null,
  activeView: 'explore',
  activeSemanticShardCount: 0,
  quizCount: 0,
  activeQuizQuestionCount: 0,
  backupStatus: null,
  onSelectView: vi.fn(),
  onOpenSemanticModal: vi.fn(),
  onOpenQuizManager: vi.fn(),
  onOpenFeedback: vi.fn(),
  ...overrides,
});

describe('TelemetrySettingsModal scrollbar & dismiss', () => {
  it('uses an outer overflow-hidden rounded shell and inner overflow-y-auto scroll container', () => {
    const onClose = vi.fn();
    render(<TelemetrySettingsModal open onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: /Settings and Usage Research Study/i });
    const outerShell = dialog.querySelector('div.overflow-hidden.rounded-2xl');
    expect(outerShell).toBeInTheDocument();
    const innerScroll = outerShell?.querySelector('div.overflow-y-auto');
    expect(innerScroll).toBeInTheDocument();
  });

  it('calls onClose when clicking the backdrop', () => {
    const onClose = vi.fn();
    render(<TelemetrySettingsModal open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: /Settings and Usage Research Study/i });
    const backdrop = dialog.firstElementChild as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Navbar flask icon and opt-out toggle', () => {
  beforeEach(() => {
    updateTelemetryPrefs({ cloudConsent: 'undecided' });
  });

  it('shows flask button without toggle when undecided or opted in (signed out)', () => {
    const onOpenSettings = vi.fn();
    const { rerender } = render(<Navbar {...makeNavbarProps({ onOpenSettings })} />);

    expect(screen.getByRole('button', { name: /Settings and usage study/i })).toHaveAttribute(
      'data-telemetry-settings-target',
      'true',
    );
    expect(screen.queryByTestId('study-opt-out-toggle')).not.toBeInTheDocument();

    act(() => {
      updateTelemetryPrefs({ cloudConsent: 'opted_in' });
    });
    rerender(<Navbar {...makeNavbarProps({ onOpenSettings })} />);
    expect(screen.queryByTestId('study-opt-out-toggle')).not.toBeInTheDocument();
  });

  it('shows OFF toggle when opted out, flips ON while modal awaits confirmation, and reverts on close', () => {
    updateTelemetryPrefs({ cloudConsent: 'opted_out' });
    const onOpenSettings = vi.fn();
    const { rerender } = render(
      <Navbar {...makeNavbarProps({ onOpenSettings, settingsModalOpen: false })} />,
    );

    const toggle = screen.getByTestId('study-opt-out-toggle');
    expect(toggle).toHaveAttribute('data-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Settings and usage study/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(<Navbar {...makeNavbarProps({ onOpenSettings, settingsModalOpen: true })} />);
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'true');

    // Dismissed without confirming -> reverts back to OFF
    rerender(<Navbar {...makeNavbarProps({ onOpenSettings, settingsModalOpen: false })} />);
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');
  });

  it('shows flask + OFF toggle inside profile dropdown when signed in and opted out', () => {
    updateTelemetryPrefs({ cloudConsent: 'opted_out' });
    const onOpenSettings = vi.fn();
    render(
      <Navbar
        {...makeNavbarProps({
          githubUsername: 'educator',
          onGitHubLogin: vi.fn(),
          onOpenSettings,
        })}
      />,
    );

    const profileTrigger = screen.getByRole('button', { name: /@educator/i });
    expect(profileTrigger).toHaveAttribute('data-telemetry-settings-target', 'true');
    fireEvent.click(profileTrigger);

    const menuItem = screen.getByRole('menuitem', { name: /Settings & Usage Study/i });
    expect(menuItem).toBeInTheDocument();
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');
  });
});

const makeLearnerNavbarProps = (
  overrides: Partial<LearnerNavbarProps> = {},
): LearnerNavbarProps => ({
  activeTab: 'assessments',
  onSelectTab: vi.fn(),
  pendingAssignmentCount: 0,
  theme: 'light',
  onToggleTheme: vi.fn(),
  githubSession: null,
  githubAuthBusy: false,
  onGitHubLogin: vi.fn(),
  onGitHubLogout: vi.fn(),
  contributeBenchmarks: true,
  onToggleBenchmarks: vi.fn(),
  ...overrides,
});

describe('LearnerNavbar flask icon and opt-out toggle', () => {
  beforeEach(() => {
    updateTelemetryPrefs({ cloudConsent: 'undecided' });
  });

  it('shows flask button without toggle when undecided or opted in (signed out)', () => {
    const onOpenSettings = vi.fn();
    const { rerender } = render(
      <LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings })} />,
    );

    expect(screen.getByRole('button', { name: /Settings and usage study/i })).toHaveAttribute(
      'data-telemetry-settings-target',
      'true',
    );
    expect(screen.queryByTestId('study-opt-out-toggle')).not.toBeInTheDocument();

    act(() => {
      updateTelemetryPrefs({ cloudConsent: 'opted_in' });
    });
    rerender(<LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings })} />);
    expect(screen.queryByTestId('study-opt-out-toggle')).not.toBeInTheDocument();
  });

  it('shows OFF toggle when opted out, flips ON while modal awaits confirmation, and reverts on close', () => {
    updateTelemetryPrefs({ cloudConsent: 'opted_out' });
    const onOpenSettings = vi.fn();
    const { rerender } = render(
      <LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings, settingsModalOpen: false })} />,
    );

    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Settings and usage study/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(
      <LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings, settingsModalOpen: true })} />,
    );
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'true');

    rerender(
      <LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings, settingsModalOpen: false })} />,
    );
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');
  });

  it('shows flask + OFF toggle inside profile dropdown when signed in and opted out', () => {
    updateTelemetryPrefs({ cloudConsent: 'opted_out' });
    render(
      <LearnerNavbar
        {...makeLearnerNavbarProps({
          onOpenSettings: vi.fn(),
          githubSession: {
            accessToken: 'tok',
            username: 'learner1',
            name: 'Learner One',
            avatarUrl: null,
            scopes: ['read:user'],
            authMethod: 'oauth',
            connectedAt: new Date().toISOString(),
            sharedDevice: false,
          },
        })}
      />,
    );

    const profileTrigger = screen.getByRole('button', { name: /@learner1/i });
    expect(profileTrigger).toHaveAttribute('data-telemetry-settings-target', 'true');
    fireEvent.click(profileTrigger);

    expect(screen.getByRole('menuitem', { name: /Settings & Usage Study/i })).toBeInTheDocument();
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');
  });
});

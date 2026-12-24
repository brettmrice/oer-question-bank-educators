import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Navbar, type NavbarProps } from '../Navbar';
import { LearnerNavbar, type LearnerNavbarProps } from '@/learner/LearnerNavbar';
import { TelemetrySettingsModal } from '../TelemetrySettingsModal';
import {
  readTelemetryPrefs,
  reconcileTelemetryConsentFromRemote,
  updateTelemetryPrefs,
} from '@/lib/telemetryStore';

const makeNavbarProps = (overrides: Partial<NavbarProps> = {}): NavbarProps => ({
  manifest: null,
  activeView: 'explore',
  activeSemanticShardCount: 0,
  quizCount: 0,
  activeQuizQuestionCount: 0,
  backupStatus: null,
  onSelectView: vi.fn(),
  onOpenSemanticModal: vi.fn(),
  onOpenSyncBackup: vi.fn(),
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

  it('always shows toggle: OFF when undecided or opted out, ON when opted in (signed out)', () => {
    const onOpenSettings = vi.fn();
    const { rerender } = render(<Navbar {...makeNavbarProps({ onOpenSettings })} />);

    expect(screen.getByRole('button', { name: /Settings and usage study/i })).toHaveAttribute(
      'data-telemetry-settings-target',
      'true',
    );
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');

    act(() => {
      updateTelemetryPrefs({ cloudConsent: 'opted_in' });
    });
    rerender(<Navbar {...makeNavbarProps({ onOpenSettings })} />);
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'true');

    act(() => {
      updateTelemetryPrefs({ cloudConsent: 'opted_out' });
    });
    rerender(<Navbar {...makeNavbarProps({ onOpenSettings })} />);
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');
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

  it('always shows toggle: OFF when undecided or opted out, ON when opted in (signed out)', () => {
    const onOpenSettings = vi.fn();
    const { rerender } = render(
      <LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings })} />,
    );

    expect(screen.getByRole('button', { name: /Settings and usage study/i })).toHaveAttribute(
      'data-telemetry-settings-target',
      'true',
    );
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');

    act(() => {
      updateTelemetryPrefs({ cloudConsent: 'opted_in' });
    });
    rerender(<LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings })} />);
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'true');

    act(() => {
      updateTelemetryPrefs({ cloudConsent: 'opted_out' });
    });
    rerender(<LearnerNavbar {...makeLearnerNavbarProps({ onOpenSettings })} />);
    expect(screen.getByTestId('study-opt-out-toggle')).toHaveAttribute('data-checked', 'false');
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

describe('telemetry consent cross-view inheritance (cookie + remote)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = 'oer_telemetry_consent_v1=; Path=/; Max-Age=0';
  });

  it('inherits newer shared cookie value when localStorage is older or missing', () => {
    window.localStorage.setItem(
      'oer_telemetry_prefs_v1',
      JSON.stringify({
        localEnabled: true,
        cloudConsent: 'opted_out',
        consentVersion: 'v1',
        consentUpdatedAt: '2026-12-01T10:00:00.000Z',
        linkAcrossCycles: false,
        participantId: null,
      }),
    );
    const cookieVal = encodeURIComponent(
      JSON.stringify({ c: 'opted_in', t: '2026-12-24T12:00:00.000Z', v: 'v1' }),
    );
    document.cookie = `oer_telemetry_consent_v1=${cookieVal}; Path=/`;

    const prefs = readTelemetryPrefs();
    expect(prefs.cloudConsent).toBe('opted_in');
    expect(prefs.consentUpdatedAt).toBe('2026-12-24T12:00:00.000Z');
  });

  it('reconciles with remote D1 profile using newest consentUpdatedAt timestamp', () => {
    updateTelemetryPrefs({
      cloudConsent: 'opted_out',
      consentUpdatedAt: '2026-12-24T10:00:00.000Z',
    });

    // Older remote loses to local
    const localWins = reconcileTelemetryConsentFromRemote({
      cloudConsent: 'opted_in',
      consentUpdatedAt: '2026-12-24T09:00:00.000Z',
    });
    expect(localWins.winner).toBe('local');
    expect(readTelemetryPrefs().cloudConsent).toBe('opted_out');

    // Newer remote wins over local
    const remoteWins = reconcileTelemetryConsentFromRemote({
      cloudConsent: 'opted_in',
      consentUpdatedAt: '2026-12-24T11:00:00.000Z',
    });
    expect(remoteWins.winner).toBe('remote');
    expect(readTelemetryPrefs().cloudConsent).toBe('opted_in');
    expect(readTelemetryPrefs().consentUpdatedAt).toBe('2026-12-24T11:00:00.000Z');
  });
});

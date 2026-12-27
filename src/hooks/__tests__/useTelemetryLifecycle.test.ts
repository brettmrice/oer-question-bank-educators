import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTelemetryLifecycle } from '@/hooks/useTelemetryLifecycle';
import type { GitHubSession } from '@/lib/githubAuth';
import * as telemetry from '@/lib/telemetry';
import * as telemetryStore from '@/lib/telemetryStore';

vi.mock('@/lib/googleAnalytics', () => ({
  initGoogleAnalytics: vi.fn(),
  trackGaPageView: vi.fn(),
}));

vi.mock('@/lib/telemetry', async () => {
  const actual = await vi.importActual<typeof import('@/lib/telemetry')>('@/lib/telemetry');
  return {
    ...actual,
    installGlobalTelemetryListeners: vi.fn(() => () => {}),
    setTelemetryViewContext: vi.fn(),
    trackTelemetryEvent: vi.fn(),
    syncTelemetryRepoAccess: vi.fn(async () => ({
      configured: true,
      status: 'active',
      repoUrl: 'https://github.com/org/repo',
    })),
  };
});

const SESSION: GitHubSession = {
  accessToken: 'gho_123',
  username: 'prof_test',
  name: 'Prof Test',
  avatarUrl: null,
  authMethod: 'oauth',
  scopes: ['read:user'],
  connectedAt: '2026-12-27T00:00:00.000Z',
};

describe('useTelemetryLifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(telemetryStore, 'readTelemetryPrefs').mockReturnValue({
      localEnabled: true,
      cloudConsent: 'opted_in',
      consentVersion: '2026-12',
      consentUpdatedAt: '2026-12-27T00:00:00.000Z',
      linkAcrossCycles: true,
      participantId: 'p_123',
    });
  });

  it('defers syncTelemetryRepoAccess(grant) until consentSyncReady is true', () => {
    const { rerender } = renderHook(
      ({ consentSyncReady }: { consentSyncReady: boolean }) =>
        useTelemetryLifecycle({
          viewKey: 'explore',
          githubSession: SESSION,
          consentSyncReady,
        }),
      { initialProps: { consentSyncReady: false } },
    );

    expect(telemetry.syncTelemetryRepoAccess).not.toHaveBeenCalled();

    rerender({ consentSyncReady: true });
    expect(telemetry.syncTelemetryRepoAccess).toHaveBeenCalledTimes(1);
    expect(telemetry.syncTelemetryRepoAccess).toHaveBeenCalledWith('grant', SESSION);
  });
});

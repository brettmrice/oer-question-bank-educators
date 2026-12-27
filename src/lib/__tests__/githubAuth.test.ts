import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEducatorEmailAllowlist } from '@/config/github';
import {
  completeGitHubOAuthCallback,
  hydrateSharedGitHubSession,
  startGitHubOAuthFlow,
} from '@/lib/githubAuth';

describe('githubAuth PKCE fail-closed & sessionStorage cleanup (SEC-08)', () => {
  const originalCrypto = globalThis.crypto;
  const originalLocation = window.location;

  beforeEach(() => {
    window.sessionStorage.clear();
    vi.stubEnv('VITE_GITHUB_CLIENT_ID', 'cid_test');
    vi.stubEnv('VITE_OAUTH_RELAY_URL', 'https://relay.example.com');
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: originalCrypto,
    });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    window.sessionStorage.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fails closed without non-PKCE fallback when crypto.subtle is unavailable', async () => {
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, assign: assignSpy, search: '?join=MLS-123' },
    });
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) },
    });

    const onError = vi.fn();
    await startGitHubOAuthFlow({ sharedDevice: true, onError });

    expect(assignSpy).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toMatch(/PKCE/i);
    expect(window.sessionStorage.getItem('mls_oer_oauth_shared_device')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_github_pkce_verifier')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_github_oauth_state')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_pending_join_code')).toBeNull();

    // Rejects when no onError handler is provided
    await expect(startGitHubOAuthFlow({ sharedDevice: true })).rejects.toThrow(/PKCE/i);
  });

  it('clears all transient OAuth sessionStorage keys on oauthError and state mismatch', async () => {
    const seedTransient = () => {
      window.sessionStorage.setItem('mls_oer_github_oauth_state', 'expected_state');
      window.sessionStorage.setItem('mls_oer_oauth_shared_device', '1');
      window.sessionStorage.setItem('mls_oer_github_pkce_verifier', 'verifier_123');
      window.sessionStorage.setItem('mls_oer_pending_join_code', 'JOIN-999');
    };

    seedTransient();
    const errRes = await completeGitHubOAuthCallback('?error=access_denied&error_description=Cancelled');
    expect(errRes.handled).toBe(true);
    expect(errRes.error).toBe('Cancelled');
    expect(window.sessionStorage.getItem('mls_oer_github_oauth_state')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_oauth_shared_device')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_github_pkce_verifier')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_pending_join_code')).toBeNull();

    seedTransient();
    const mismatchRes = await completeGitHubOAuthCallback('?code=abc&state=wrong_state');
    expect(mismatchRes.handled).toBe(true);
    expect(mismatchRes.error).toMatch(/state mismatch/i);
    expect(window.sessionStorage.getItem('mls_oer_github_oauth_state')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_oauth_shared_device')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_github_pkce_verifier')).toBeNull();
    expect(window.sessionStorage.getItem('mls_oer_pending_join_code')).toBeNull();
  });

  it('reads sharedDevice defensively in hydrateSharedGitHubSession', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const target = String(url);
        if (target.includes('/oauth/session')) {
          return new Response(
            JSON.stringify({
              access_token: 'gho_shared',
              scope: 'read:user user:email',
              sharedDevice: true,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (target.endsWith('/user')) {
          return new Response(
            JSON.stringify({ id: 77, login: 'shared_user', name: 'Shared User', avatar_url: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (target.endsWith('/user/emails')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected URL ${target}`);
      }),
    );

    const session = await hydrateSharedGitHubSession();
    expect(session?.sharedDevice).toBe(true);
    expect(window.sessionStorage.getItem('mls_oer_github_session')).toContain('shared_user');
  });

  it('respects VITE_EDUCATOR_AUTO_ALLOW_EDU=false in parseEducatorEmailAllowlist', () => {
    expect(parseEducatorEmailAllowlist('')).toContain('edu');
    vi.stubEnv('VITE_EDUCATOR_AUTO_ALLOW_EDU', 'false');
    expect(parseEducatorEmailAllowlist('')).not.toContain('edu');
    expect(parseEducatorEmailAllowlist('custom.edu')).toContain('custom.edu');
  });
});

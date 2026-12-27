import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackDrawer } from '@/components/FeedbackDrawer';
import { db } from '@/lib/db';
import * as githubAuth from '@/lib/githubAuth';
import type { GitHubSession } from '@/lib/githubAuth';

describe('FeedbackDrawer', () => {
  beforeEach(async () => {
    await db.appState.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('supports PAT connection, issue submission, Live Tracker +1 display, and My Activity', async () => {
    const user = userEvent.setup();
    const sessionBox: { current: GitHubSession | null } = { current: null };
    const onSessionChange = vi.fn((next: GitHubSession | null) => {
      sessionBox.current = next;
    });

    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target === 'https://api.github.com/user') {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'x-oauth-scopes': 'gist, public_repo' }),
          json: async () => ({ login: 'dr_mls', name: 'Dr. MLS', avatar_url: null }),
        } as Response;
      }
      if (target.includes('/repos/') && target.includes('/issues') && init?.method === 'POST') {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            number: 99,
            html_url: 'https://github.com/mls-oer-question-bank/mls-oer-question-bank/issues/99',
            title: 'Add dark mode toggle',
            state: 'open',
          }),
        } as Response;
      }
      if (target.includes('/search/issues')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                number: 17,
                title: '[Errata] Clarify VDRL titer interpretation',
                state: 'closed',
                html_url: 'https://github.com/mls-oer-question-bank/mls-oer-question-bank/issues/17',
                created_at: '2026-11-19T10:00:00Z',
                updated_at: '2026-11-20T15:00:00Z',
                comments: 2,
                reactions: { '+1': 5 },
                labels: [{ name: 'question-errata' }],
                user: { login: 'dr_mls' },
                body: 'Fixed explanation.',
              },
            ],
          }),
        } as Response;
      }
      if (target.includes('/repos/') && target.includes('/issues')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              number: 99,
              title: 'Add keyboard shortcuts for Student Self-Practice',
              state: 'open',
              html_url: 'https://github.com/mls-oer-question-bank/mls-oer-question-bank/issues/99',
              created_at: '2026-11-21T10:00:00Z',
              updated_at: '2026-11-21T11:00:00Z',
              comments: 3,
              reactions: { '+1': 12 },
              labels: [{ name: 'enhancement' }],
              user: { login: 'dr_mls' },
              body: 'Arrow keys would be great.',
            },
          ],
        } as Response;
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(
      <FeedbackDrawer
        open={true}
        onClose={vi.fn()}
        githubSession={sessionBox.current}
        onSessionChange={onSessionChange}
      />,
    );

    // Connect with PAT
    await user.click(
      screen.getByRole('button', { name: /Use Token \(PAT\)|Connect with GitHub PAT/i }),
    );
    await user.type(screen.getByLabelText(/GitHub Personal Access Token/i), 'ghp_abc_123');
    await user.click(screen.getByRole('button', { name: /Connect Token/i }));

    await waitFor(() => {
      expect(onSessionChange).toHaveBeenCalled();
      expect(sessionBox.current?.username).toBe('dr_mls');
    });

    rerender(
      <FeedbackDrawer
        open={true}
        onClose={vi.fn()}
        githubSession={sessionBox.current}
        onSessionChange={onSessionChange}
      />,
    );

    expect(screen.getByText(/Signed in as @dr_mls/i)).toBeInTheDocument();

    // Submit issue
    await user.type(screen.getByLabelText(/^Title$/i), 'Add dark mode toggle');
    await user.type(screen.getByLabelText(/^Details$/i), 'Helpful for late-night studying.');
    await user.click(screen.getByRole('button', { name: /Submit via GitHub API/i }));
    expect(await screen.findByText(/Submitted Issue #99 successfully/i)).toBeInTheDocument();

    // Live Tracker tab
    await user.click(screen.getByRole('button', { name: /Live Tracker/i }));
    expect(
      await screen.findByText(/#99 Add keyboard shortcuts for Student Self-Practice/i),
    ).toBeInTheDocument();
    expect(screen.getByText('+12')).toBeInTheDocument();

    // My Activity tab
    await user.click(screen.getByRole('button', { name: /My Activity/i }));
    expect(
      await screen.findByText(/#17 \[Errata\] Clarify VDRL titer interpretation/i),
    ).toBeInTheDocument();
  });

  it('escapes @-mentions and backticks, caps fallback issue URL body, and surfaces OAuth onError', async () => {
    const user = userEvent.setup();
    let capturedBody = '';
    let capturedTitle = '';

    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/repos/') && target.includes('/issues') && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { title: string; body: string };
        capturedTitle = parsed.title;
        capturedBody = parsed.body;
        return {
          ok: true,
          status: 201,
          json: async () => ({
            number: 101,
            html_url: 'https://github.com/mls-oer-question-bank/mls-oer-question-bank/issues/101',
            title: parsed.title,
            state: 'open',
          }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const session: GitHubSession = {
      accessToken: 'gho_test',
      username: 'dr_mls',
      name: 'Dr. MLS',
      avatarUrl: null,
      authMethod: 'oauth',
      scopes: ['public_repo'],
      connectedAt: '2026-12-01T00:00:00Z',
    };

    render(
      <FeedbackDrawer
        open={true}
        onClose={vi.fn()}
        githubSession={session}
        onSessionChange={vi.fn()}
      />,
    );

    const longBody = `@everyone check \`alert(1)\` ${'x'.repeat(4200)}`;
    await user.type(screen.getByLabelText(/^Title$/i), 'Ping @admin `code`');
    await user.click(screen.getByLabelText(/^Details$/i));
    await user.paste(longBody);

    const fallbackLink = screen.getByRole('link', { name: /Open Pre-Filled Issue on GitHub/i });
    const href = fallbackLink.getAttribute('href') ?? '';
    const parsedUrl = new URL(href);
    const bodyParam = parsedUrl.searchParams.get('body') ?? '';
    expect(bodyParam).toContain('[@]everyone');
    expect(bodyParam).toContain("'alert(1)'");
    expect(bodyParam).not.toContain('@everyone');
    expect(bodyParam).not.toContain('`');
    expect(bodyParam).toContain('truncated for URL length');
    expect(bodyParam.length).toBeLessThanOrEqual(4050);

    await user.click(screen.getByRole('button', { name: /Submit via GitHub API/i }));
    expect(await screen.findByText(/Submitted Issue #101 successfully/i)).toBeInTheDocument();
    expect(capturedTitle).toBe("Ping [@]admin 'code'");
    expect(capturedBody).toContain('[@]everyone');
    expect(capturedBody).toContain("'alert(1)'");

    // Verify startGitHubOAuthFlow passes onError and surfaces error when PKCE fails
    vi.stubEnv('VITE_GITHUB_CLIENT_ID', 'Iv1.testclientid');
    vi.stubEnv('VITE_OAUTH_RELAY_URL', 'https://auth.mlsascp.prof');
    const oauthSpy = vi
      .spyOn(githubAuth, 'startGitHubOAuthFlow')
      .mockImplementation(async (opts) => {
        opts?.onError?.('WebCrypto PKCE unavailable');
      });

    try {
      const signedOutSession: GitHubSession = {
        ...session,
        scopes: ['read:user'],
      };
      render(
        <FeedbackDrawer
          open={true}
          onClose={vi.fn()}
          githubSession={signedOutSession}
          onSessionChange={vi.fn()}
        />,
      );
      await user.click(screen.getByRole('button', { name: /Grant GitHub Contribution Access/i }));
      expect(await screen.findByText(/WebCrypto PKCE unavailable/i)).toBeInTheDocument();
    } finally {
      oauthSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});

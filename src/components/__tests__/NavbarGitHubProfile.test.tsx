import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '@/components/Navbar';
import { LocalOnlyModal } from '@/components/LocalOnlyModal';
import { db } from '@/lib/db';
import {
  peekOAuthReturnSnapshot,
  registerOAuthReturnSnapshotProvider,
} from '@/lib/authReturnState';
import {
  completeGitHubOAuthCallback,
  hasFullEducatorScopes,
  hasGistScope,
  hasPublicRepoScope,
  isEducatorContributor,
  isEmailAllowed,
  restoreGitHubSession,
  signOutGitHub,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import type { BackupStatus } from '@/lib/quizStore';
import { DEFAULT_FILTERS, type ManifestData } from '@/types/question';

const SAMPLE_SESSION: GitHubSession = {
  accessToken: 'gho_test_token',
  username: 'dr_mls',
  name: 'Dr. MLS',
  avatarUrl: 'https://avatars.githubusercontent.com/u/12345?v=4',
  authMethod: 'oauth',
  scopes: ['gist', 'public_repo'],
  connectedAt: '2026-11-24T12:00:00.000Z',
};

describe('Navbar GitHub profile UI', () => {
  it('shows connected indicator and opens profile popover with account info and actions', async () => {
    const user = userEvent.setup();
    const onOpenSyncBackup = vi.fn();
    const onOpenFeedback = vi.fn();
    const onGitHubLogout = vi.fn();

    render(
      <Navbar
        manifest={
          {
            totalQuestions: 10,
            shards: [],
            license: 'CC0-1.0',
          } as unknown as ManifestData
        }
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={5}
        backupStatus={null}
        githubSession={SAMPLE_SESSION}
        syncStatusLabel="Synced"
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={onOpenSyncBackup}
        onOpenFeedback={onOpenFeedback}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={onGitHubLogout}
      />,
    );

    const profileTrigger = screen.getByRole('button', { name: /@dr_mls/i });
    expect(profileTrigger).toBeInTheDocument();
    expect(screen.getByAltText('@dr_mls')).toHaveAttribute('src', SAMPLE_SESSION.avatarUrl);

    await user.click(profileTrigger);

    const menu = screen.getByRole('menu', { name: /GitHub profile menu/i });
    expect(menu).toBeInTheDocument();
    expect(screen.getByText('Dr. MLS')).toBeInTheDocument();
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(within(menu).getByText('Synced')).toBeInTheDocument();
    expect(within(menu).queryByText('oauth')).not.toBeInTheDocument();
    expect(within(menu).queryByText(/Scopes:/i)).not.toBeInTheDocument();
    expect(within(menu).queryByText(/Signed in:/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Sync & Backup/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Courses & Learners/i })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /View GitHub Profile/i })).toHaveAttribute(
      'href',
      'https://github.com/dr_mls',
    );

    await user.click(screen.getByRole('menuitem', { name: /Feedback & My Activity/i }));
    expect(onOpenFeedback).toHaveBeenCalledTimes(1);

    await user.click(profileTrigger);
    await user.click(screen.getByRole('menuitem', { name: /Sign Out/i }));
    expect(onGitHubLogout).toHaveBeenCalledTimes(1);
  });

  it('shows Signing in... while OAuth callback is in flight', () => {
    render(
      <Navbar
        manifest={null}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={null}
        githubAuthBusy={true}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    const btn = screen.getByRole('button', { name: /Signing in.../i });
    expect(btn).toBeDisabled();
  });

  const makeBackupStatus = (
    unsyncedQuizCount: number,
    unsyncedBookmarkCount: number,
  ): BackupStatus => ({
    syncMode: 'local_only',
    unsyncedQuizCount,
    unsyncedBookmarkCount,
    lastGistSyncAt: null,
    lastBackupAt: null,
    totalQuizzes: 2,
    totalBookmarks: 1,
  });

  const sampleManifest = {
    totalQuestions: 10,
    shards: [],
    license: 'CC0-1.0',
  } as unknown as ManifestData;

  it('omits unsync dot and Sync & Backup item for signed-in users even with local unsaved counts', async () => {
    const user = userEvent.setup();

    render(
      <Navbar
        manifest={sampleManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={2}
        activeQuizQuestionCount={3}
        backupStatus={makeBackupStatus(2, 1)}
        githubSession={SAMPLE_SESSION}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
      />,
    );

    const profileTrigger = screen.getByRole('button', { name: /@dr_mls/i });
    expect(profileTrigger).toHaveAttribute('title', 'Signed in to GitHub as @dr_mls');
    expect(profileTrigger.className).toContain('border-emerald-300/80');
    expect(within(profileTrigger).queryByLabelText(/unsaved changes/i)).toBeNull();

    await user.click(profileTrigger);
    expect(screen.queryByRole('menuitem', { name: /Sync & Backup/i })).not.toBeInTheDocument();
  });

  it('shows unsync indicator on signed-out Local Only | GitHub button', () => {
    render(
      <Navbar
        manifest={sampleManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={makeBackupStatus(1, 1)}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    const loginBtn = screen.getByRole('button', { name: /Local Only — GitHub Login/i });
    expect(loginBtn).toHaveAttribute(
      'title',
      'Local Only — 2 unsaved change(s) since last backup. Click for storage info or GitHub sign-in.',
    );
    expect(loginBtn).toHaveTextContent('Local Only');
    expect(loginBtn).toHaveTextContent('GitHub');
    const dot = within(loginBtn).getByLabelText('2 unsaved changes');
    expect(dot.className).toContain('bg-amber-500');
    const localOnlyText = within(loginBtn).getByText('Local Only');
    expect(localOnlyText.parentElement).toContainElement(dot);
  });

  it('omits unsync indicators when there are no unsaved changes', async () => {
    const user = userEvent.setup();

    const testManifest = {
      totalQuestions: 10,
      shards: [],
      license: 'CC0-1.0',
    } as unknown as ManifestData;

    const { rerender } = render(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={makeBackupStatus(0, 0)}
        githubSession={SAMPLE_SESSION}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    const profileTrigger = screen.getByRole('button', { name: /@dr_mls/i });
    expect(profileTrigger).toHaveAttribute('title', 'Signed in to GitHub as @dr_mls');
    expect(within(profileTrigger).queryByLabelText(/unsaved changes/i)).toBeNull();

    await user.click(profileTrigger);
    expect(screen.queryByRole('menuitem', { name: /Sync & Backup/i })).not.toBeInTheDocument();

    rerender(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={null}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    const loginBtn = screen.getByRole('button', { name: /Local Only — GitHub Login/i });
    expect(loginBtn).toHaveTextContent('Local Only');
    expect(loginBtn).toHaveTextContent('GitHub');
    expect(loginBtn).not.toHaveTextContent(/Login/i);
    expect(loginBtn.querySelectorAll('svg')).toHaveLength(3);
    expect(loginBtn).toHaveAttribute(
      'title',
      'Local Only — click for storage info or GitHub sign-in',
    );
    expect(within(loginBtn).queryByLabelText(/unsaved changes/i)).toBeNull();
  });

  it('omits unsync indicator while GitHub OAuth sign-in is busy', () => {
    render(
      <Navbar
        manifest={sampleManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={makeBackupStatus(2, 0)}
        githubSession={null}
        githubAuthBusy={true}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    const btn = screen.getByRole('button', { name: /Signing in.../i });
    expect(btn).toBeDisabled();
    expect(btn).not.toHaveAttribute('title');
    expect(within(btn).queryByLabelText(/unsaved changes/i)).toBeNull();
  });

  it('opens Local Only modal instead of immediately logging in and triggers onGitHubLogin from modal CTA', async () => {
    const user = userEvent.setup();
    const onGitHubLogin = vi.fn();

    render(
      <Navbar
        manifest={sampleManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={makeBackupStatus(0, 0)}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={onGitHubLogin}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Local Only — GitHub Login/i });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    await user.click(trigger);

    expect(onGitHubLogin).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: /Local Only Mode/i });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(/IndexedDB/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Private GitHub Gist Sync/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Sign in with GitHub/i }));

    expect(onGitHubLogin).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).toBeNull();
  });

  it('displays workspace backup status and inline Backup/Import JSON controls in Local Only modal', async () => {
    const user = userEvent.setup();
    const onOpenSyncBackup = vi.fn();

    const testManifest = {
      totalQuestions: 10,
      shards: [],
      license: 'CC0-1.0',
    } as unknown as ManifestData;

    const { rerender } = render(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={2}
        activeQuizQuestionCount={3}
        backupStatus={makeBackupStatus(2, 1)}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={onOpenSyncBackup}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Local Only — GitHub Login/i }));
    let dialog = screen.getByRole('dialog', { name: /Local Only Mode/i });
    expect(within(dialog).getByText(/3 unsaved change\(s\) since last backup/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Backup JSON$/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Import JSON$/i })).toBeInTheDocument();
    expect(onOpenSyncBackup).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /Continue Local Only/i }));
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).toBeNull();

    rerender(
      <Navbar
        manifest={null}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={2}
        activeQuizQuestionCount={3}
        backupStatus={makeBackupStatus(0, 0)}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={onOpenSyncBackup}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Local Only — GitHub Login/i }));
    dialog = screen.getByRole('dialog', { name: /Local Only Mode/i });
    expect(within(dialog).getByText(/Workspace backed up/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Backup JSON$/i })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /^Import JSON$/i })).toBeInTheDocument();
  });

  it('dismisses Local Only modal via Continue Local Only, close button, Escape, and when signed in', async () => {
    const user = userEvent.setup();
    const onGitHubLogin = vi.fn();

    const testManifest = {
      totalQuestions: 10,
      shards: [],
      license: 'CC0-1.0',
    } as unknown as ManifestData;

    const { rerender } = render(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={null}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={onGitHubLogin}
      />,
    );

    const openModal = async () => {
      await user.click(screen.getByRole('button', { name: /Local Only — GitHub Login/i }));
      return screen.getByRole('dialog', { name: /Local Only Mode/i });
    };

    let dialog = await openModal();
    await user.click(within(dialog).getByRole('button', { name: /Continue Local Only/i }));
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).toBeNull();

    dialog = await openModal();
    await user.click(within(dialog).getByRole('button', { name: /Close modal/i }));
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).toBeNull();

    await openModal();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).toBeNull();

    await openModal();
    rerender(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={1}
        activeQuizQuestionCount={2}
        backupStatus={null}
        githubSession={SAMPLE_SESSION}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={onGitHubLogin}
      />,
    );
    expect(screen.queryByRole('dialog', { name: /Local Only Mode/i })).toBeNull();
    expect(onGitHubLogin).not.toHaveBeenCalled();
  });
});

describe('completeGitHubOAuthCallback', () => {
  beforeEach(async () => {
    await db.appState.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent OAuth callback exchanges for the same code', async () => {
    vi.stubEnv('VITE_GITHUB_CLIENT_ID', 'test_client_id');
    vi.stubEnv('VITE_OAUTH_RELAY_URL', 'https://relay.example.com');
    window.sessionStorage.setItem('mls_oer_github_oauth_state', 'state_123');
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.endsWith('/oauth/exchange')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'gho_abc', scope: 'gist public_repo' }),
        } as Response;
      }
      if (target === 'https://api.github.com/user') {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            login: 'dr_mls',
            name: 'Dr. MLS',
            avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
          }),
        } as Response;
      }
      if (target === 'https://api.github.com/user/emails') {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { email: 'brrice@augusta.edu', primary: true, verified: true },
            { email: 'unverified@augusta.edu', primary: false, verified: false },
          ],
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const [r1, r2] = await Promise.all([
      completeGitHubOAuthCallback('?code=code_xyz&state=state_123'),
      completeGitHubOAuthCallback('?code=code_xyz&state=state_123'),
    ]);

    expect(r1.handled).toBe(true);
    expect(r1.session?.username).toBe('dr_mls');
    expect(r1.session?.verifiedEmails).toEqual(['brrice@augusta.edu']);
    expect(r2).toEqual(r1);
    const exchangeCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).endsWith('/oauth/exchange'),
    );
    expect(exchangeCalls).toHaveLength(1);
  });

  it('handles OAuth error query parameters cleanly', async () => {
    const res = await completeGitHubOAuthCallback(
      '?error=access_denied&error_description=User+cancelled+login',
    );
    expect(res.handled).toBe(true);
    expect(res.error).toBe('User cancelled login');
  });

  it('strips OAuth query params while preserving view/tab and hash on callback', async () => {
    window.history.replaceState(
      null,
      '',
      '/?view=courses&code=code_xyz&state=state_123#prebuilt=cat_9',
    );
    const res = await completeGitHubOAuthCallback();
    expect(res.handled).toBe(true);
    expect(window.location.search).toBe('?view=courses');
    expect(window.location.hash).toBe('#prebuilt=cat_9');
  });

  it('captures OAuth return snapshot before redirecting in startGitHubOAuthFlow', async () => {
    vi.stubEnv('VITE_GITHUB_CLIENT_ID', 'test_client_id');
    vi.stubEnv('VITE_OAUTH_RELAY_URL', 'https://relay.example.com');
    const provider = vi.fn(() => ({
      appMode: 'educator' as const,
      activeView: 'courses' as const,
      sidebarMode: 'explore' as const,
      filtersByMode: {
        explore: DEFAULT_FILTERS,
        search: DEFAULT_FILTERS,
      },
      quizBuilderMode: 'myQuizzes' as const,
      managedQuizId: 'quiz_123',
      managedPrebuiltId: null,
      openModal: { type: 'sync' as const },
    }));
    registerOAuthReturnSnapshotProvider(provider);
    const origLocation = window.location;
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLocation, assign: assignSpy },
    });

    try {
      startGitHubOAuthFlow({ sharedDevice: false });
      expect(provider).toHaveBeenCalledTimes(1);
      const snap = peekOAuthReturnSnapshot('educator');
      expect(snap?.activeView).toBe('courses');
      expect(snap?.managedQuizId).toBe('quiz_123');
      expect(snap?.openModal).toEqual({ type: 'sync' });
      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: origLocation,
      });
      registerOAuthReturnSnapshotProvider(null);
      vi.unstubAllEnvs();
    }
  });
});

describe('educator email allowlist helpers', () => {
  it('supports both exact email addresses and domain entries case-insensitively', () => {
    expect(isEmailAllowed('BRRICE@augusta.edu', ['brrice@augusta.edu'])).toBe(true);
    expect(isEmailAllowed('other@augusta.edu', ['brrice@augusta.edu'])).toBe(false);
    expect(isEmailAllowed('faculty@augusta.edu', ['augusta.edu'])).toBe(true);
    expect(isEmailAllowed('faculty@augusta.edu', ['@augusta.edu'])).toBe(true);
    expect(isEmailAllowed('evilaugusta.edu', ['augusta.edu'])).toBe(false);
  });

  it('checks verifiedEmails on GitHubSession', () => {
    expect(isEducatorContributor(null, ['brrice@augusta.edu'])).toBe(false);
    expect(
      isEducatorContributor({ ...SAMPLE_SESSION, verifiedEmails: [] }, ['brrice@augusta.edu']),
    ).toBe(false);
    expect(
      isEducatorContributor({ ...SAMPLE_SESSION, verifiedEmails: ['brrice@augusta.edu'] }, [
        'brrice@augusta.edu',
      ]),
    ).toBe(true);
  });
});

describe('Navbar brand header', () => {
  it('renders enlarged help icon and Educator label, and opens About dialog on click', async () => {
    const user = userEvent.setup();

    render(
      <Navbar
        manifest={null}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={null}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
      />,
    );

    const brandButton = screen.getByRole('button', { name: /About OER Question Bank/i });
    expect(within(brandButton).getByText('OER Question Bank')).toBeInTheDocument();
    const educatorLabel = within(brandButton).getByText('Educator');
    expect(educatorLabel).toBeInTheDocument();

    const helpIcon = brandButton.querySelector('svg.lucide-circle-help');
    expect(helpIcon).toHaveClass('h-[18px]', 'w-[18px]');

    await user.click(educatorLabel);
    expect(screen.getByRole('dialog', { name: /About OER Question Bank/i })).toBeInTheDocument();
  });
});

describe('Cross-subdomain SSO & scope upgrade helpers', () => {
  beforeEach(async () => {
    await db.appState.clear();
    window.sessionStorage.clear();
    vi.stubEnv('VITE_GITHUB_CLIENT_ID', 'Iv1.educator-test');
    vi.stubEnv('VITE_OAUTH_RELAY_URL', 'https://auth.mlsascp.prof');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('checks gist, public_repo (including repo), and full educator scopes', () => {
    const learnerSession: GitHubSession = {
      ...SAMPLE_SESSION,
      scopes: ['read:user', 'user:email'],
    };
    expect(hasGistScope(learnerSession)).toBe(false);
    expect(hasPublicRepoScope(learnerSession)).toBe(false);
    expect(hasFullEducatorScopes(learnerSession)).toBe(false);

    const repoSession: GitHubSession = {
      ...SAMPLE_SESSION,
      scopes: ['gist', 'repo'],
    };
    expect(hasGistScope(repoSession)).toBe(true);
    expect(hasPublicRepoScope(repoSession)).toBe(true);
    expect(hasFullEducatorScopes(repoSession)).toBe(true);
  });

  it('hydrates session from /oauth/session when local storage is empty and logs out via /oauth/logout', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://auth.mlsascp.prof/oauth/session')) {
        expect(init?.credentials).toBe('include');
        return new Response(
          JSON.stringify({
            access_token: 'gho_inherited',
            scope: 'read:user user:email',
            app: 'learner',
            sso_configured: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({
            id: 42,
            login: 'inherited_user',
            name: 'Inherited User',
            avatar_url: 'https://avatars.githubusercontent.com/u/42?v=4',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(JSON.stringify([{ email: 'u@example.edu', verified: true }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://auth.mlsascp.prof/oauth/logout') {
        expect(init?.method).toBe('POST');
        expect(init?.credentials).toBe('include');
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const restored = await restoreGitHubSession();
    expect(restored.inheritedFromSso).toBe(true);
    expect(restored.session?.username).toBe('inherited_user');
    expect(restored.session?.scopes).toEqual(['read:user', 'user:email']);

    const localAgain = await restoreGitHubSession();
    expect(localAgain.inheritedFromSso).toBe(false);
    expect(localAgain.session?.username).toBe('inherited_user');

    await signOutGitHub();
    expect(
      fetchMock.mock.calls.some(
        ([callUrl]) => callUrl === 'https://auth.mlsascp.prof/oauth/logout',
      ),
    ).toBe(true);
  });

  it('shows Grant Contributor Access and hides Feedback & My Activity until contributor scopes are granted', async () => {
    const user = userEvent.setup();
    const learnerSession: GitHubSession = {
      ...SAMPLE_SESSION,
      scopes: ['read:user', 'user:email'],
    };

    const minimalManifest = {
      totalQuestions: 10,
      shards: [],
      license: 'CC0-1.0',
    } as unknown as ManifestData;

    const { rerender } = render(
      <Navbar
        manifest={minimalManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={learnerSession}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /@dr_mls/i }));
    expect(
      screen.getByRole('button', { name: /Grant Contributor Access/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Enable community contributions to submit feedback, question errata, variants, and shared quiz links on GitHub\./i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: /Feedback & My Activity/i }),
    ).not.toBeInTheDocument();

    rerender(
      <Navbar
        manifest={minimalManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={SAMPLE_SESSION}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('button', { name: /Grant Contributor Access/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: /Feedback & My Activity/i }),
    ).toBeInTheDocument();
  });

  it('renders Explore and Courses toggle to the left of the login button and switches views', async () => {
    const user = userEvent.setup();
    const onSelectView = vi.fn();
    const onOpenCourses = vi.fn();

    const minimalManifest = {
      totalQuestions: 10,
      shards: [],
      license: 'CC0-1.0',
    } as unknown as ManifestData;

    const { rerender } = render(
      <Navbar
        manifest={minimalManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={SAMPLE_SESSION}
        onSelectView={onSelectView}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenCourses={onOpenCourses}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'Educator view' });
    const exploreTab = within(tablist).getByRole('tab', { name: 'Explore' });
    const coursesTab = within(tablist).getByRole('tab', { name: 'Courses' });
    const profileTrigger = screen.getByRole('button', { name: /@dr_mls/i });

    expect(exploreTab).toHaveAttribute('aria-selected', 'true');
    expect(coursesTab).toHaveAttribute('aria-selected', 'false');
    expect(
      tablist.compareDocumentPosition(profileTrigger) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(exploreTab);
    expect(onSelectView).not.toHaveBeenCalled();

    await user.click(coursesTab);
    expect(onOpenCourses).toHaveBeenCalledTimes(1);

    rerender(
      <Navbar
        manifest={minimalManifest}
        activeView="courses"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={SAMPLE_SESSION}
        onSelectView={onSelectView}
        onOpenSemanticModal={vi.fn()}
        onOpenSyncBackup={vi.fn()}
        onOpenCourses={onOpenCourses}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
        onGitHubLogout={vi.fn()}
      />,
    );

    expect(exploreTab).toHaveAttribute('aria-selected', 'false');
    expect(coursesTab).toHaveAttribute('aria-selected', 'true');

    await user.click(exploreTab);
    expect(onSelectView).toHaveBeenCalledTimes(1);
    expect(onSelectView).toHaveBeenCalledWith('explore');
  });

  it('sanitizes untrusted githubSession.avatarUrl and rejects non-GitHub hosts', async () => {
    const user = userEvent.setup();
    const evilSession: GitHubSession = {
      ...SAMPLE_SESSION,
      avatarUrl: 'https://evil.example.com/tracker.png',
    };

    const testManifest = {
      totalQuestions: 10,
      shards: [],
      license: 'CC0-1.0',
    } as unknown as ManifestData;

    const { rerender } = render(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={evilSession}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );

    expect(screen.queryByAltText('@dr_mls')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /@dr_mls/i }));
    expect(screen.queryByAltText('@dr_mls')).not.toBeInTheDocument();

    rerender(
      <Navbar
        manifest={testManifest}
        activeView="explore"
        activeSemanticShardCount={0}
        quizCount={0}
        activeQuizQuestionCount={0}
        backupStatus={null}
        githubSession={{
          ...SAMPLE_SESSION,
          avatarUrl: 'http://avatars.githubusercontent.com/u/12345',
        }}
        onSelectView={vi.fn()}
        onOpenSemanticModal={vi.fn()}
        onOpenFeedback={vi.fn()}
        onGitHubLogin={vi.fn()}
      />,
    );
    expect(screen.queryByAltText('@dr_mls')).not.toBeInTheDocument();
  });

  it('supports LocalOnlyModal mode="learner" with learner counts and custom backup handler', async () => {
    const user = userEvent.setup();
    const onDownloadBackup = vi.fn().mockResolvedValue(undefined);
    const onGitHubLogin = vi.fn();

    render(
      <LocalOnlyModal
        open={true}
        mode="learner"
        localAttemptCount={3}
        localBookmarkCount={4}
        onClose={vi.fn()}
        onGitHubLogin={onGitHubLogin}
        onDownloadBackup={onDownloadBackup}
      />,
    );

    expect(screen.getByText(/Stored locally: 3 attempt\(s\), 4 bookmark\(s\)\./i)).toBeInTheDocument();
    expect(screen.getByText(/Cross-Device History & Mastery Sync/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Backup JSON$/i }));
    expect(onDownloadBackup).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Sign in with GitHub/i }));
    expect(onGitHubLogin).toHaveBeenCalledWith({ sharedDevice: false });
  });
});

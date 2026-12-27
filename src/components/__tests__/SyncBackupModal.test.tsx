import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncBackupModal } from '@/components/SyncBackupModal';
import type { GitHubSession } from '@/lib/githubAuth';
import type { BackupStatus } from '@/lib/quizStore';

const mockSyncWorkspaceToPrivateGist = vi.fn();
const mockRestoreWorkspaceFromPrivateGist = vi.fn();
const mockStartGitHubOAuthFlow = vi.fn();
const mockExportWorkspaceBackupJson = vi.fn();
const mockImportWorkspaceBackupJson = vi.fn();
const mockTriggerTextDownload = vi.fn();

vi.mock('@/lib/githubApi', () => ({
  syncWorkspaceToPrivateGist: (...args: unknown[]) => mockSyncWorkspaceToPrivateGist(...args),
  restoreWorkspaceFromPrivateGist: (...args: unknown[]) => mockRestoreWorkspaceFromPrivateGist(...args),
}));

vi.mock('@/lib/githubAuth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/githubAuth')>('@/lib/githubAuth');
  return {
    ...actual,
    startGitHubOAuthFlow: (...args: unknown[]) => mockStartGitHubOAuthFlow(...args),
  };
});

vi.mock('@/lib/quizStore', async () => {
  const actual = await vi.importActual<typeof import('@/lib/quizStore')>('@/lib/quizStore');
  return {
    ...actual,
    exportWorkspaceBackupJson: (...args: unknown[]) => mockExportWorkspaceBackupJson(...args),
    importWorkspaceBackupJson: (...args: unknown[]) => mockImportWorkspaceBackupJson(...args),
  };
});

vi.mock('@/lib/exporters/download', () => ({
  triggerTextDownload: (...args: unknown[]) => mockTriggerTextDownload(...args),
}));

vi.mock('@/config/github', () => ({
  getGitHubConfig: () => ({
    repo: 'brettmrice/mls-oer-question-bank',
    clientId: 'client_123',
    oauthRelayUrl: 'https://relay.example.com',
    giscusRepoId: null,
    giscusCategory: 'Question Discussions',
    giscusCategoryId: null,
    educatorEmailAllowlist: ['edu'],
    isOAuthConfigured: true,
    isGiscusConfigured: false,
  }),
}));

const GIST_SESSION: GitHubSession = {
  accessToken: 'gho_gist',
  username: 'dr_mls',
  name: 'Dr. MLS',
  avatarUrl: null,
  authMethod: 'oauth',
  scopes: ['gist', 'public_repo'],
  connectedAt: '2026-12-24T12:00:00.000Z',
};

const BASIC_SESSION: GitHubSession = {
  ...GIST_SESSION,
  scopes: ['read:user', 'user:email'],
};

const BACKUP_STATUS: BackupStatus = {
  unsyncedQuizCount: 1,
  unsyncedBookmarkCount: 2,
  totalQuizzes: 3,
  totalBookmarks: 5,
  lastBackupAt: null,
  lastGistSyncAt: '2026-12-24T10:00:00.000Z',
  syncMode: 'gist_synced',
};

describe('SyncBackupModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSyncWorkspaceToPrivateGist.mockResolvedValue({
      gistId: '1234567890abcdef',
      htmlUrl: 'https://gist.github.com/1234567890abcdef',
      syncedAt: '2026-12-24T12:05:00.000Z',
    });
    mockRestoreWorkspaceFromPrivateGist.mockResolvedValue({
      gistId: '1234567890abcdef',
      importedQuizzes: 2,
      importedBookmarks: 1,
      restoredAt: '2026-12-24T12:05:00.000Z',
    });
    mockExportWorkspaceBackupJson.mockResolvedValue('{"quizzes":[]}');
    mockImportWorkspaceBackupJson.mockResolvedValue({
      importedQuizzes: 1,
      importedBookmarks: 2,
    });
  });

  it('shows Sync/Restore controls when gist scope is present and runs them', async () => {
    const user = userEvent.setup();
    const onWorkspaceChanged = vi.fn();
    const onNotice = vi.fn();

    render(
      <SyncBackupModal
        open
        onClose={vi.fn()}
        githubSession={GIST_SESSION}
        onGitHubSessionChange={vi.fn()}
        backupStatus={BACKUP_STATUS}
        onWorkspaceChanged={onWorkspaceChanged}
        onNotice={onNotice}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: /Sync & Backup/i });
    expect(within(dialog).getByText('Auto-sync On')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Sync to Private Gist/i }));
    expect(mockSyncWorkspaceToPrivateGist).toHaveBeenCalledWith('gho_gist');
    expect(onWorkspaceChanged).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole('button', { name: /Restore Gist/i }));
    expect(mockRestoreWorkspaceFromPrivateGist).toHaveBeenCalledWith('gho_gist', 'merge');
    expect(onWorkspaceChanged).toHaveBeenCalledTimes(2);
  });

  it('calls startGitHubOAuthFlow with elevateScopes: true on Authorize Gist Sync', async () => {
    const user = userEvent.setup();

    render(
      <SyncBackupModal
        open
        onClose={vi.fn()}
        githubSession={{ ...BASIC_SESSION, sharedDevice: true }}
        onGitHubSessionChange={vi.fn()}
        backupStatus={BACKUP_STATUS}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Authorize Gist Sync/i }));
    expect(mockStartGitHubOAuthFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        sharedDevice: true,
        elevateScopes: true,
        onError: expect.any(Function),
      }),
    );
  });

  it('supports local JSON backup download and local guest data merge/undo actions', async () => {
    const user = userEvent.setup();
    const onOpenLocalImportModal = vi.fn();
    const onUndoLocalImport = vi.fn();
    const onClose = vi.fn();

    render(
      <SyncBackupModal
        open
        onClose={onClose}
        githubSession={GIST_SESSION}
        onGitHubSessionChange={vi.fn()}
        backupStatus={BACKUP_STATUS}
        localGuestCount={4}
        lastLocalImportBatch={{
          batchId: 'b1',
          importedAt: '2026-12-24T12:00:00.000Z',
          totalImported: 2,
        }}
        onOpenLocalImportModal={onOpenLocalImportModal}
        onUndoLocalImport={onUndoLocalImport}
      />,
    );

    await user.click(screen.getByRole('button', { name: /^Backup JSON$/i }));
    expect(mockExportWorkspaceBackupJson).toHaveBeenCalledTimes(1);
    expect(mockTriggerTextDownload).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Undo last local import/i }));
    expect(onUndoLocalImport).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Review local data \(4\)/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenLocalImportModal).toHaveBeenCalledTimes(1);
  });
});

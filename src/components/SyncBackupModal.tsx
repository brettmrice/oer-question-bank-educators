import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  Download,
  KeyRound,
  RefreshCw,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Badge, Button, Input } from '@/components/ui/primitives';
import { getGitHubConfig } from '@/config/github';
import { triggerTextDownload } from '@/lib/exporters/download';
import {
  restoreWorkspaceFromPrivateGist,
  syncWorkspaceToPrivateGist,
} from '@/lib/githubApi';
import {
  hasGistScope,
  signInWithPersonalToken,
  startGitHubOAuthFlow,
  type GitHubSession,
} from '@/lib/githubAuth';
import type { LastLocalImportBatch } from '@/lib/localImport';
import {
  exportWorkspaceBackupJson,
  importWorkspaceBackupJson,
  type BackupStatus,
} from '@/lib/quizStore';
import { cn } from '@/lib/utils';

export interface SyncBackupModalProps {
  open: boolean;
  onClose: () => void;
  githubSession: GitHubSession | null;
  onGitHubSessionChange: (session: GitHubSession | null) => void;
  backupStatus: BackupStatus | null;
  onWorkspaceChanged?: () => Promise<void> | void;
  onNotice?: (msg: string) => void;
  localGuestCount?: number;
  lastLocalImportBatch?: LastLocalImportBatch | null;
  onOpenLocalImportModal?: () => void;
  onUndoLocalImport?: () => Promise<void> | void;
}

export function SyncBackupModal({
  open,
  onClose,
  githubSession,
  onGitHubSessionChange,
  backupStatus,
  onWorkspaceChanged,
  onNotice,
  localGuestCount = 0,
  lastLocalImportBatch = null,
  onOpenLocalImportModal,
  onUndoLocalImport,
}: SyncBackupModalProps): React.ReactElement | null {
  const [gistSyncBusy, setGistSyncBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [showPatBox, setShowPatBox] = useState(false);
  const [patDraft, setPatDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setShowPatBox(false);
    setPatDraft('');
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const githubConfig = getGitHubConfig();
  const canUseGist = hasGistScope(githubSession);
  const unsyncedQuizCount = backupStatus?.unsyncedQuizCount ?? 0;
  const unsyncedBookmarkCount = backupStatus?.unsyncedBookmarkCount ?? 0;
  const unsyncedCount = unsyncedQuizCount + unsyncedBookmarkCount;
  const totalQuizzes = backupStatus?.totalQuizzes ?? 0;
  const totalBookmarks = backupStatus?.totalBookmarks ?? 0;

  const handleSyncGist = async () => {
    if (!githubSession) return;
    setGistSyncBusy(true);
    setErrorMsg(null);
    try {
      const res = await syncWorkspaceToPrivateGist(githubSession.accessToken);
      await onWorkspaceChanged?.();
      onNotice?.(`Synced workspace to private GitHub Gist (${res.gistId.slice(0, 8)}…).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync to private GitHub Gist.');
    } finally {
      setGistSyncBusy(false);
    }
  };

  const handleRestoreGist = async () => {
    if (!githubSession) return;
    setGistSyncBusy(true);
    setErrorMsg(null);
    try {
      const res = await restoreWorkspaceFromPrivateGist(githubSession.accessToken, 'merge');
      await onWorkspaceChanged?.();
      onNotice?.(
        `Restored ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s) from private GitHub Gist.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to restore from private GitHub Gist.');
    } finally {
      setGistSyncBusy(false);
    }
  };

  const handleConnectPat = async (e: React.FormEvent) => {
    e.preventDefault();
    setGistSyncBusy(true);
    setErrorMsg(null);
    try {
      const session = await signInWithPersonalToken(patDraft, {
        sharedDevice: githubSession?.sharedDevice,
      });
      onGitHubSessionChange(session);
      setPatDraft('');
      setShowPatBox(false);
      onNotice?.(`Connected GitHub Gist Sync as @${session.username}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to connect Personal Access Token.');
    } finally {
      setGistSyncBusy(false);
    }
  };

  const handleBackupJson = async () => {
    setBackupBusy(true);
    setErrorMsg(null);
    try {
      const json = await exportWorkspaceBackupJson();
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerTextDownload(json, `mls-oer-workspace-backup-${dateStr}.json`, 'application/json');
      await onWorkspaceChanged?.();
      onNotice?.('Downloaded full workspace JSON backup.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export JSON backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy(true);
    setErrorMsg(null);
    try {
      const text = await file.text();
      const res = await importWorkspaceBackupJson(text, 'merge');
      await onWorkspaceChanged?.();
      onNotice?.(
        `Imported ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import JSON backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-backup-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-color)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-300">
              <Cloud className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="sync-backup-modal-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                Sync &amp; Backup
              </h2>
              {githubSession && (
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[11px]',
                    canUseGist
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-300',
                  )}
                >
                  {canUseGist ? 'Auto-sync On' : 'Gist Scope Needed'}
                </Badge>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-4 text-sm text-[var(--text-secondary)]">
          {/* Private GitHub Gist Sync */}
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitHubIcon className="h-4 w-4 text-[var(--text-primary)]" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                  Private GitHub Gist Sync
                </h3>
              </div>
              {githubSession && (
                <span className="text-[11px] text-[var(--text-secondary)]">
                  @{githubSession.username}
                </span>
              )}
            </div>

            {backupStatus && (
              <div
                className={cn(
                  'rounded-lg border px-3 py-2 text-xs space-y-0.5',
                  unsyncedCount > 0
                    ? 'border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                )}
              >
                {unsyncedCount > 0 ? (
                  <p className="font-semibold">
                    {unsyncedCount} unsaved change(s) ({unsyncedQuizCount} quiz(zes),{' '}
                    {unsyncedBookmarkCount} bookmark(s))
                  </p>
                ) : (
                  <p className="font-medium text-[var(--text-primary)]">
                    {backupStatus.syncMode === 'gist_synced'
                      ? `Synced — ${totalQuizzes} quiz(zes), ${totalBookmarks} bookmark(s).`
                      : `${totalQuizzes} quiz(zes), ${totalBookmarks} bookmark(s) stored locally.`}
                  </p>
                )}
                {backupStatus.lastGistSyncAt && (
                  <p className="text-[11px] opacity-80">
                    Last Gist sync: {new Date(backupStatus.lastGistSyncAt).toLocaleString()}
                  </p>
                )}
              </div>
            )}

            {canUseGist ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={gistSyncBusy}
                    onClick={() => void handleSyncGist()}
                  >
                    <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                    {gistSyncBusy ? 'Syncing...' : 'Sync to Private Gist'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={gistSyncBusy}
                    onClick={() => void handleRestoreGist()}
                    className="bg-[var(--bg-surface)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restore Gist
                  </Button>
                </div>
                <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                  Quiz and bookmark edits automatically sync to your private GitHub Gist after a
                  short pause.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                  Gist permission is required to sync your workspace across devices with your
                  private GitHub Gist.
                </p>
                <div className="flex flex-wrap gap-2">
                  {githubConfig.isOAuthConfigured && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        try {
                          startGitHubOAuthFlow({
                            sharedDevice: githubSession?.sharedDevice,
                            elevateScopes: true,
                          });
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error ? err.message : 'Unable to start GitHub OAuth flow.',
                          );
                        }
                      }}
                    >
                      <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                      Authorize Gist Sync
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowPatBox((prev) => !prev)}
                    className="bg-[var(--bg-surface)]"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    Connect via Token (PAT)
                  </Button>
                </div>
              </div>
            )}

            {showPatBox && (
              <form onSubmit={(e) => void handleConnectPat(e)} className="flex flex-wrap gap-2 pt-1">
                <Input
                  type="password"
                  value={patDraft}
                  onChange={(e) => setPatDraft(e.target.value)}
                  placeholder="Paste GitHub PAT (with gist scope)..."
                  aria-label="GitHub PAT for private gist sync"
                  className="h-8 flex-1 min-w-[200px] text-xs bg-[var(--bg-surface)]"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={gistSyncBusy || !patDraft.trim()}
                >
                  {gistSyncBusy ? 'Connecting...' : 'Connect'}
                </Button>
              </form>
            )}
          </div>

          {/* Local JSON Backup & Import */}
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
              Local JSON Backup &amp; Import
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={backupBusy}
                  onClick={() => void handleBackupJson()}
                  className="w-full justify-center bg-[var(--bg-surface)]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Backup JSON
                </Button>
                <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                  Download all quizzes, bookmarks, remixes, and history as a portable JSON snapshot.
                </p>
              </div>
              <div className="space-y-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleImportFile(e)}
                  className="hidden"
                  aria-label="Import workspace backup JSON file"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={backupBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full justify-center bg-[var(--bg-surface)]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Import JSON
                </Button>
                <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                  Restore or merge a saved workspace backup JSON file into this account.
                </p>
              </div>
            </div>
            {backupStatus?.lastBackupAt && (
              <p className="text-[11px] text-[var(--text-secondary)]">
                Last JSON backup: {new Date(backupStatus.lastBackupAt).toLocaleString()}
              </p>
            )}
          </div>

          {/* Local Guest Data */}
          {(localGuestCount > 0 || lastLocalImportBatch) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5 dark:border-amber-800/70 dark:bg-amber-950/30">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-950 dark:text-amber-200">
                Local Guest Data
              </h3>
              <div className="flex flex-wrap gap-2">
                {localGuestCount > 0 && onOpenLocalImportModal && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenLocalImportModal();
                    }}
                    className="bg-[var(--bg-surface)]"
                  >
                    Review local data ({localGuestCount})
                  </Button>
                )}
                {lastLocalImportBatch && onUndoLocalImport && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void onUndoLocalImport()}
                    className="bg-[var(--bg-surface)] text-amber-800 border-amber-300 dark:text-amber-300 dark:border-amber-800"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Undo last local import
                  </Button>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-[var(--border-color)] px-6 py-3.5">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

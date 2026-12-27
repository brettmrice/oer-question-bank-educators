import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Cloud,
  Download,
  GraduationCap,
  HardDrive,
  LogIn,
  MessageCircle,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Badge, Button, ModalDialog } from '@/components/ui/primitives';
import { triggerTextDownload } from '@/lib/exporters/download';
import { startGitHubOAuthFlow } from '@/lib/githubAuth';
import {
  exportWorkspaceBackupJson,
  importWorkspaceBackupJson,
  type BackupStatus,
} from '@/lib/quizStore';
import { cn } from '@/lib/utils';

export interface LocalOnlyModalProps {
  open: boolean;
  onClose: () => void;
  mode?: 'educator' | 'learner';
  backupStatus?: BackupStatus | null;
  localAttemptCount?: number;
  localBookmarkCount?: number;
  githubAuthBusy?: boolean;
  onGitHubLogin?: (options?: { sharedDevice?: boolean }) => Promise<void> | void;
  onClearLocalData?: () => Promise<void> | void;
  onWorkspaceChanged?: () => Promise<void> | void;
  onDownloadBackup?: () => Promise<void> | void;
  onRestoreBackupFile?: (file: File) => Promise<void> | void;
  onNotice?: (msg: string) => void;
  onError?: (msg: string) => void;
  title?: string;
  subtitle?: string;
  description?: string;
  backupLabel?: string;
  importLabel?: string;
}

export function LocalOnlyModal({
  open,
  onClose,
  mode = 'educator',
  backupStatus = null,
  localAttemptCount = 0,
  localBookmarkCount = 0,
  githubAuthBusy = false,
  onGitHubLogin,
  onClearLocalData,
  onWorkspaceChanged,
  onDownloadBackup,
  onRestoreBackupFile,
  onNotice,
  onError,
  title = 'Local Only Mode',
  subtitle = 'Browser Storage',
  description,
  backupLabel = 'Backup JSON',
  importLabel = 'Import JSON',
}: LocalOnlyModalProps): React.ReactElement | null {
  const [sharedDevice, setSharedDevice] = useState(false);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSharedDevice(false);
    setConfirmClearLocal(false);
    setImportError(null);
  }, [open]);

  const isLearner = mode === 'learner';
  const unsyncedQuizCount = backupStatus?.unsyncedQuizCount ?? 0;
  const unsyncedBookmarkCount = backupStatus?.unsyncedBookmarkCount ?? 0;
  const unsyncedCount = unsyncedQuizCount + unsyncedBookmarkCount;
  const totalQuizzes = backupStatus?.totalQuizzes ?? 0;
  const totalBookmarks = backupStatus?.totalBookmarks ?? 0;

  const handleBackupJson = async () => {
    setBackupBusy(true);
    setImportError(null);
    try {
      if (onDownloadBackup) {
        await onDownloadBackup();
      } else if (isLearner) {
        const { exportLearnerBackupJson } = await import('@/lib/learnerAttemptStore');
        const json = await exportLearnerBackupJson();
        const dateStr = new Date().toISOString().slice(0, 10);
        triggerTextDownload(json, `mls-oer-learner-backup-${dateStr}.json`, 'application/json');
        onNotice?.('Downloaded learner backup JSON.');
      } else {
        const json = await exportWorkspaceBackupJson();
        const dateStr = new Date().toISOString().slice(0, 10);
        triggerTextDownload(json, `mls-oer-workspace-backup-${dateStr}.json`, 'application/json');
        await onWorkspaceChanged?.();
        onNotice?.('Downloaded full workspace JSON backup.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export JSON backup.';
      setImportError(msg);
      onError?.(msg);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy(true);
    setImportError(null);
    try {
      if (onRestoreBackupFile) {
        await onRestoreBackupFile(file);
      } else if (isLearner) {
        const { importLearnerBackupJson } = await import('@/lib/learnerAttemptStore');
        const text = await file.text();
        const res = await importLearnerBackupJson(text);
        await onWorkspaceChanged?.();
        onNotice?.(
          `Imported ${res.importedAttempts} attempt(s) and ${res.importedMastery} mastery record(s).`,
        );
      } else {
        const text = await file.text();
        const res = await importWorkspaceBackupJson(text, 'merge');
        await onWorkspaceChanged?.();
        onNotice?.(
          `Imported ${res.importedQuizzes} quiz(zes) and ${res.importedBookmarks} bookmark(s).`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import JSON backup.';
      setImportError(msg);
      onError?.(msg);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleLoginClick = () => {
    setImportError(null);
    if (onGitHubLogin) {
      try {
        const res = onGitHubLogin({ sharedDevice });
        if (res && typeof (res as Promise<void>).catch === 'function') {
          void (res as Promise<void>).catch((err) => {
            const msg = err instanceof Error ? err.message : 'Failed to start GitHub sign-in.';
            setImportError(msg);
            onError?.(msg);
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to start GitHub sign-in.';
        setImportError(msg);
        onError?.(msg);
      }
      return;
    }
    void startGitHubOAuthFlow({
      sharedDevice,
      onError: (msg) => {
        setImportError(msg);
        onError?.(msg);
      },
    });
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabelledBy="local-only-modal-title"
      panelClassName="max-w-lg"
    >
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-color)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="local-only-modal-title"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              {title}
            </h2>
            <Badge
              variant="outline"
              className="text-[11px] border-[var(--cream-border)] bg-[var(--cream-icon-surface)] text-[var(--cream-text)]"
            >
              {subtitle}
            </Badge>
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
        <p className="leading-relaxed text-[var(--text-primary)]">
          {description ??
            (isLearner ? (
              <>
                You are currently practicing in <strong>Local Only</strong> mode. Your practice
                attempts, mastery progress, and bookmarked questions are stored strictly in this
                browser&apos;s IndexedDB. Clearing browser data, using private browsing, or
                switching devices will not carry your progress over unless you sign in with GitHub.
              </>
            ) : (
              <>
                You are currently working in <strong>Local Only</strong> mode. Because this $0
                static OER has no central user database, your quizzes, bookmarks, question remixes,
                and notes are stored strictly in this browser&apos;s IndexedDB. Clearing browser
                data, using private browsing, or switching devices will not carry your work over
                unless you export a JSON backup or sync with GitHub.
              </>
            ))}
        </p>

        {isLearner ? (
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            {localAttemptCount === 0 && localBookmarkCount === 0 ? (
              <p className="font-medium text-[var(--text-primary)]">
                No local practice attempts or bookmarks saved yet.
              </p>
            ) : (
              <p className="font-medium text-[var(--text-primary)]">
                Stored locally: {localAttemptCount} attempt(s), {localBookmarkCount} bookmark(s).
              </p>
            )}
          </div>
        ) : (
          backupStatus && (
            <div
              className={cn(
                'rounded-xl border px-3.5 py-2.5 text-xs space-y-1',
                unsyncedCount > 0
                  ? 'border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-[var(--border-color)] bg-[var(--bg-primary)] text-[var(--text-secondary)]',
              )}
            >
              {unsyncedCount > 0 ? (
                <>
                  <p className="font-semibold">
                    {unsyncedCount} unsaved change(s) since last backup ({unsyncedQuizCount}{' '}
                    quiz(zes), {unsyncedBookmarkCount} bookmark(s))
                  </p>
                  <p className="opacity-90">
                    Stored locally: {totalQuizzes} quiz(zes), {totalBookmarks} bookmark(s).
                  </p>
                </>
              ) : totalQuizzes === 0 && totalBookmarks === 0 ? (
                <p className="font-medium text-[var(--text-primary)]">
                  No local quizzes or bookmarks saved yet.
                </p>
              ) : (
                <p className="font-medium text-[var(--text-primary)]">
                  Workspace backed up — {totalQuizzes} quiz(zes), {totalBookmarks} bookmark(s)
                  stored locally.
                </p>
              )}
              {backupStatus.lastBackupAt && (
                <p className="text-[11px] opacity-80">
                  Last JSON backup: {new Date(backupStatus.lastBackupAt).toLocaleString()}
                </p>
              )}
            </div>
          )
        )}

        {/* Local-Only Sync (JSON Backup & Import) */}
        <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3.5 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Local-Only Sync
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
                {backupLabel}
              </Button>
              <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                {isLearner
                  ? 'Download your local attempts, mastery, and bookmarks as a portable JSON file.'
                  : 'Download all quizzes, bookmarks, remixes, and history as a portable JSON snapshot.'}
              </p>
            </div>
            <div className="space-y-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
                aria-label={
                  isLearner
                    ? 'Import learner backup JSON file'
                    : 'Import workspace backup JSON file'
                }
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
                {importLabel}
              </Button>
              <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                {isLearner
                  ? 'Merge a saved learner backup JSON file into this browser without losing progress.'
                  : 'Restore or merge a saved workspace backup JSON file into this browser.'}
              </p>
            </div>
          </div>
          {importError && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {importError}
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Signing in with GitHub unlocks:
          </h3>
          {isLearner ? (
            <ul className="space-y-2 text-xs">
              <li className="flex items-start gap-2.5">
                <Cloud
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">
                    Cross-Device History &amp; Mastery Sync:
                  </strong>{' '}
                  Keep your completed attempts, spaced repetition queue, and topic stats synced
                  across browsers and devices.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <GraduationCap
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">Courses &amp; Assignments:</strong>{' '}
                  Join courses with an invite code, complete assigned quizzes, and share selected
                  attempts with your educator.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <BarChart3
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">
                    Anonymous Global Benchmarks:
                  </strong>{' '}
                  Optionally contribute de-identified scores and compare your progress with peers.
                </span>
              </li>
            </ul>
          ) : (
            <ul className="space-y-2 text-xs">
              <li className="flex items-start gap-2.5">
                <Cloud
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">Private GitHub Gist Sync:</strong>{' '}
                  Back up and restore your quizzes and bookmarks across browsers and devices using
                  your own private Gist.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <MessageCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">
                    Feedback, Errata &amp; Activity:
                  </strong>{' '}
                  Report question errata, submit suggestions, and track your GitHub issues directly
                  in the app.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Share2
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-[var(--text-primary)]">Share Pre-Built Quizzes:</strong>{' '}
                  Publish curated quiz sets as shareable links via public Gists.
                </span>
              </li>
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] px-3.5 py-2.5">
          <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={sharedDevice}
              onChange={(e) => setSharedDevice(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
            />
            <span>
              <strong>This is a shared / public computer</strong>
              <span className="block text-[11px] text-[var(--text-secondary)]">
                Keep your GitHub session in this tab only and clear your cached account data on
                sign-out.
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-color)] px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {!isLearner && onClearLocalData && (totalQuizzes > 0 || totalBookmarks > 0) && (
            !confirmClearLocal ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmClearLocal(true)}
                className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear Local Data
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setConfirmClearLocal(false);
                    void onClearLocalData();
                  }}
                  className="border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                >
                  Confirm Clear
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmClearLocal(false)}
                >
                  Cancel
                </Button>
              </div>
            )
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Continue Local Only
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleLoginClick}
            disabled={githubAuthBusy}
          >
            <GitHubIcon className="h-3.5 w-3.5" />
            <span>Sign in with GitHub</span>
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

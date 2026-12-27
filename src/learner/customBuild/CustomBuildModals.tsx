import React from 'react';
import { Layers, Sparkles } from 'lucide-react';
import { Button, ModalDialog } from '@/components/ui/primitives';
import type { SemanticDownloadSnapshot } from '@/lib/semanticClient';
import { formatBytes } from '@/lib/utils';
import type { ManifestData } from '@/types/question';

export function CustomBuildPostExitModal({
  open,
  title,
  savedToHistory,
  isSavingNewSearch,
  onEditExisting,
  onNewSearch,
}: {
  open: boolean;
  title: string;
  savedToHistory: boolean;
  isSavingNewSearch: boolean;
  onEditExisting: () => void;
  onNewSearch: () => void;
}): React.ReactElement | null {
  return (
    <ModalDialog
      open={open}
      onClose={() => {
        if (!isSavingNewSearch) onEditExisting();
      }}
      ariaLabelledBy="custom-build-post-exit-title"
      closeOnEscape={!isSavingNewSearch}
      closeOnBackdropClick={!isSavingNewSearch}
      panelClassName="max-w-md space-y-4 p-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
          <Layers className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h3
            id="custom-build-post-exit-title"
            className="text-base font-semibold text-[var(--text-primary)]"
          >
            Continue Editing or Start Fresh?
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            You exited{' '}
            <strong className="font-semibold text-[var(--text-primary)]">
              &ldquo;{title}&rdquo;
            </strong>{' '}
            before finishing. Edit your existing groups to adjust this build, or start a new search
            {savedToHistory
              ? ' (your progress is already saved in History).'
              : ' to save this assessment to History and start fresh.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSavingNewSearch}
          onClick={onEditExisting}
        >
          Edit Existing
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSavingNewSearch}
          onClick={onNewSearch}
        >
          {isSavingNewSearch ? 'Saving...' : 'New Search'}
        </Button>
      </div>
    </ModalDialog>
  );
}

export function AiSemanticConsentModal({
  open,
  manifest,
  estimatedDownloadBytes,
  downloadSnapshot,
  downloadError,
  onDeny,
  onAllowDownload,
}: {
  open: boolean;
  manifest: ManifestData | null;
  estimatedDownloadBytes: number;
  downloadSnapshot: SemanticDownloadSnapshot | null;
  downloadError: string | null;
  onDeny: () => void;
  onAllowDownload: () => void;
}): React.ReactElement | null {
  const isDownloading = Boolean(downloadSnapshot?.isDownloading);

  return (
    <ModalDialog
      open={open && Boolean(manifest)}
      onClose={onDeny}
      ariaLabelledBy="ai-semantic-consent-title"
      closeOnEscape={!isDownloading}
      closeOnBackdropClick={!isDownloading}
      panelClassName="max-w-md space-y-4 p-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--cream-icon-surface)] text-[var(--cream-text)]">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="space-y-1">
          <h3
            id="ai-semantic-consent-title"
            className="text-base font-semibold text-[var(--text-primary)]"
          >
            Enable AI Semantic Search?
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            To run AI Semantic search privately on your device, the app needs to download the local
            embedding model and topic vectors (about{' '}
            <strong className="font-semibold text-[var(--text-primary)]">
              {formatBytes(estimatedDownloadBytes)}
            </strong>
            ). No queries leave your browser.
          </p>
        </div>
      </div>

      {downloadSnapshot?.isDownloading && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Downloading model &amp; vectors...</span>
            <span className="font-mono font-medium text-[var(--text-primary)]">
              {downloadSnapshot.overallPercent}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-primary)]">
            <div
              className="h-full rounded-full bg-[var(--cream-text)] transition-all duration-200"
              style={{ width: `${downloadSnapshot.overallPercent}%` }}
            />
          </div>
        </div>
      )}

      {downloadError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {downloadError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {downloadSnapshot?.isDownloading ? (
          <Button type="button" variant="outline" size="sm" onClick={onDeny}>
            Cancel
          </Button>
        ) : downloadError ? (
          <>
            <Button type="button" variant="outline" size="sm" onClick={onDeny}>
              Return to Keyword Search
            </Button>
            <Button type="button" size="sm" onClick={onAllowDownload}>
              Try Again
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="outline" size="sm" onClick={onDeny}>
              Not Now
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={onAllowDownload}
              className="gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Allow &amp; Download
            </Button>
          </>
        )}
      </div>
    </ModalDialog>
  );
}

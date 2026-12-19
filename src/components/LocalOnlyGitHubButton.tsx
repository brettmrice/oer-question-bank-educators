import React from 'react';
import { HardDrive, Loader2, LogIn } from 'lucide-react';
import { GitHubIcon } from '@/components/ui/GitHubIcon';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export interface LocalOnlyGitHubButtonProps {
  onClick?: () => void;
  githubAuthBusy?: boolean;
  unsyncedCount?: number;
  unsyncedTooltip?: string | null;
  className?: string;
}

export function LocalOnlyGitHubButton({
  onClick,
  githubAuthBusy = false,
  unsyncedCount = 0,
  unsyncedTooltip = null,
  className,
}: LocalOnlyGitHubButtonProps): React.ReactElement {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={githubAuthBusy}
      aria-haspopup={githubAuthBusy ? undefined : 'dialog'}
      aria-label={githubAuthBusy ? undefined : 'Local Only — GitHub Login'}
      title={
        githubAuthBusy
          ? undefined
          : unsyncedTooltip
            ? `Local Only — ${unsyncedTooltip}. Click for storage info or GitHub sign-in.`
            : 'Local Only — click for storage info or GitHub sign-in'
      }
      className={cn(className)}
    >
      {githubAuthBusy ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-secondary)]" />
          <span>Signing in...</span>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
            <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Local Only</span>
            {unsyncedCount > 0 && (
              <span
                title={unsyncedTooltip ?? undefined}
                aria-label={`${unsyncedCount} unsaved changes`}
                className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
              />
            )}
          </span>
          <span
            aria-hidden="true"
            className="mx-0.5 h-3.5 w-px shrink-0 bg-[var(--border-color)]"
          />
          <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
            <GitHubIcon className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>GitHub</span>
            <LogIn className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          </span>
        </>
      )}
    </Button>
  );
}

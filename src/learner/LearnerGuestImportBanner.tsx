import React, { useState } from 'react';
import { HardDrive } from 'lucide-react';
import { Button } from '@/components/ui/primitives';

export interface LearnerGuestImportBannerProps {
  guestImportCount: number;
  onDismiss: () => void;
  onImport: () => Promise<void>;
}

export function LearnerGuestImportBanner({
  guestImportCount,
  onDismiss,
  onImport,
}: LearnerGuestImportBannerProps): React.ReactElement | null {
  const [importing, setImporting] = useState(false);

  if (guestImportCount <= 0) {
    return null;
  }

  const handleImport = async () => {
    setImporting(true);
    try {
      await onImport();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="guest-import-floating-prompt"
      className="fixed bottom-[4.625rem] left-1/2 z-30 w-fit max-w-[calc(100vw-2rem)] -translate-x-1/2 print:hidden"
    >
      <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-2 text-xs text-amber-900 shadow-md backdrop-blur-md dark:border-amber-900 dark:bg-amber-950/90 dark:text-amber-200">
        <div className="flex min-w-0 items-center gap-2">
          <HardDrive
            className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden={true}
          />
          <span className="min-w-0 leading-snug">
            Found <strong>{guestImportCount}</strong> local guest attempt(s). Import into your
            signed-in history?
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="ghost" disabled={importing} onClick={onDismiss}>
            Dismiss
          </Button>
          <Button size="sm" disabled={importing} onClick={() => void handleImport()}>
            {importing ? 'Importing…' : 'Import Attempts'}
          </Button>
        </div>
      </div>
    </div>
  );
}

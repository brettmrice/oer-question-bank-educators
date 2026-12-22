import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, HardDrive, Info, X } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export type LearnerNoticeTone = 'success' | 'error' | 'info';

export interface LearnerNotice {
  id: number;
  message: string;
  tone: LearnerNoticeTone;
}

export interface LearnerHeaderNoticeOverlayProps {
  notice: LearnerNotice | null;
  onDismissNotice: (id: number) => void;
  guestImportCount: number;
  showGuestImport: boolean;
  onDismissGuestImport: () => void;
  onImportGuestAttempts: () => Promise<void>;
}

const EXIT_ANIMATION_MS = 180;
const INFO_SUCCESS_DURATION_MS = 4500;
const ERROR_DURATION_MS = 6000;

const TONE_STYLES: Record<
  LearnerNoticeTone,
  {
    container: string;
    icon: string;
    close: string;
    Icon: React.FC<{ className?: string; 'aria-hidden'?: boolean }>;
  }
> = {
  success: {
    container:
      'border-emerald-300/90 bg-emerald-50/95 text-emerald-950 dark:border-emerald-700/80 dark:bg-emerald-950/95 dark:text-emerald-100',
    icon: 'text-emerald-600 dark:text-emerald-400',
    close:
      'text-emerald-700 hover:bg-emerald-100/80 dark:text-emerald-300 dark:hover:bg-emerald-900/60',
    Icon: CheckCircle2,
  },
  error: {
    container:
      'border-rose-300/90 bg-rose-50/95 text-rose-950 dark:border-rose-700/80 dark:bg-rose-950/95 dark:text-rose-100',
    icon: 'text-rose-600 dark:text-rose-400',
    close: 'text-rose-700 hover:bg-rose-100/80 dark:text-rose-300 dark:hover:bg-rose-900/60',
    Icon: AlertCircle,
  },
  info: {
    container:
      'border-indigo-300/90 bg-indigo-50/95 text-indigo-950 dark:border-indigo-700/80 dark:bg-indigo-950/95 dark:text-indigo-100',
    icon: 'text-indigo-600 dark:text-indigo-400',
    close:
      'text-indigo-700 hover:bg-indigo-100/80 dark:text-indigo-300 dark:hover:bg-indigo-900/60',
    Icon: Info,
  },
};

export function LearnerHeaderNoticeOverlay({
  notice,
  onDismissNotice,
  guestImportCount,
  showGuestImport,
  onDismissGuestImport,
  onImportGuestAttempts,
}: LearnerHeaderNoticeOverlayProps): React.ReactElement | null {
  const [renderedNotice, setRenderedNotice] = useState<LearnerNotice | null>(notice);
  const [isExiting, setIsExiting] = useState(false);
  const [importing, setImporting] = useState(false);

  const dismissTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const remainingMsRef = useRef<number>(INFO_SUCCESS_DURATION_MS);
  const timerStartedAtRef = useRef<number | null>(null);
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);
  const activeNoticeIdRef = useRef<number | null>(notice?.id ?? null);
  const onDismissNoticeRef = useRef(onDismissNotice);
  onDismissNoticeRef.current = onDismissNotice;

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    timerStartedAtRef.current = null;
  }, []);

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const beginExit = useCallback(
    (id: number, notifyParent: boolean) => {
      clearDismissTimer();
      clearExitTimer();
      setIsExiting(true);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        if (activeNoticeIdRef.current === id) {
          activeNoticeIdRef.current = null;
          setRenderedNotice(null);
          setIsExiting(false);
        }
        if (notifyParent) {
          onDismissNoticeRef.current(id);
        }
      }, EXIT_ANIMATION_MS);
    },
    [clearDismissTimer, clearExitTimer],
  );

  const startDismissTimer = useCallback(
    (id: number) => {
      clearDismissTimer();
      if (isHoveredRef.current || isFocusedRef.current) return;
      const delay = Math.max(0, remainingMsRef.current);
      timerStartedAtRef.current = Date.now();
      dismissTimerRef.current = window.setTimeout(() => {
        dismissTimerRef.current = null;
        timerStartedAtRef.current = null;
        remainingMsRef.current = 0;
        beginExit(id, true);
      }, delay);
    },
    [beginExit, clearDismissTimer],
  );

  const pauseDismissTimer = useCallback(() => {
    if (timerStartedAtRef.current !== null) {
      const elapsed = Date.now() - timerStartedAtRef.current;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
    }
    clearDismissTimer();
  }, [clearDismissTimer]);

  useEffect(() => {
    if (notice) {
      clearExitTimer();
      clearDismissTimer();
      activeNoticeIdRef.current = notice.id;
      setRenderedNotice(notice);
      setIsExiting(false);
      remainingMsRef.current =
        notice.tone === 'error' ? ERROR_DURATION_MS : INFO_SUCCESS_DURATION_MS;
      startDismissTimer(notice.id);
    } else if (activeNoticeIdRef.current !== null && !isExiting) {
      beginExit(activeNoticeIdRef.current, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice?.id, notice === null]);

  useEffect(() => {
    return () => {
      clearDismissTimer();
      clearExitTimer();
    };
  }, [clearDismissTimer, clearExitTimer]);

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    pauseDismissTimer();
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
    if (!isFocusedRef.current && activeNoticeIdRef.current !== null && !isExiting) {
      startDismissTimer(activeNoticeIdRef.current);
    }
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    pauseDismissTimer();
  };

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
      return;
    }
    isFocusedRef.current = false;
    if (!isHoveredRef.current && activeNoticeIdRef.current !== null && !isExiting) {
      startDismissTimer(activeNoticeIdRef.current);
    }
  };

  const handleImport = async () => {
    setImporting(true);
    try {
      await onImportGuestAttempts();
    } finally {
      setImporting(false);
    }
  };

  const shouldShowGuestImport = showGuestImport && guestImportCount > 0;

  if (!shouldShowGuestImport && !renderedNotice) {
    return null;
  }

  return (
    <div className="fixed top-2.5 left-1/2 z-[60] -translate-x-1/2 pointer-events-none flex w-[min(calc(100vw-1.5rem),36rem)] flex-col items-center gap-2">
      {shouldShowGuestImport && (
        <div
          role="status"
          aria-live="polite"
          data-testid="guest-import-floating-prompt"
          className="pointer-events-auto animate-header-notice-in flex w-full flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-300/90 bg-amber-50/95 px-3.5 py-2 text-xs text-amber-950 shadow-lg backdrop-blur-md dark:border-amber-700/80 dark:bg-amber-950/95 dark:text-amber-100"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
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
            <Button
              size="sm"
              variant="ghost"
              disabled={importing}
              onClick={onDismissGuestImport}
            >
              Dismiss
            </Button>
            <Button size="sm" disabled={importing} onClick={() => void handleImport()}>
              {importing ? 'Importing…' : 'Import Attempts'}
            </Button>
          </div>
        </div>
      )}

      {renderedNotice && (() => {
        const style = TONE_STYLES[renderedNotice.tone];
        const ToneIcon = style.Icon;
        const isError = renderedNotice.tone === 'error';
        return (
          <div
            key={renderedNotice.id}
            role={isError ? 'alert' : 'status'}
            aria-live={isError ? 'assertive' : 'polite'}
            data-testid="learner-header-notice"
            data-tone={renderedNotice.tone}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onFocus={handleFocus}
            onBlur={handleBlur}
            className={cn(
              'pointer-events-auto flex max-w-full items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur-md',
              isExiting ? 'animate-header-notice-out' : 'animate-header-notice-in',
              style.container,
            )}
          >
            <ToneIcon className={cn('h-4 w-4 shrink-0', style.icon)} aria-hidden={true} />
            <span className="min-w-0 flex-1 break-words leading-snug">
              {renderedNotice.message}
            </span>
            <button
              type="button"
              onClick={() => beginExit(renderedNotice.id, true)}
              aria-label="Dismiss notification"
              className={cn(
                'shrink-0 rounded-md p-0.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-current',
                style.close,
              )}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })()}
    </div>
  );
}

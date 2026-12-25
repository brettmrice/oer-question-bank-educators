import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  LineChart,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  STUDY_DISCLOSURE_COPY,
  TELEMETRY_LOCAL_MAX_AGE_DAYS,
  TELEMETRY_LOCAL_MAX_EVENTS,
} from '@/config/telemetry';
import {
  getGoogleAnalyticsConfig,
  isGaOptedOut,
  setGaOptOut,
  subscribeGaOptOut,
} from '@/lib/googleAnalytics';
import type { GitHubSession } from '@/lib/githubAuth';
import {
  formatDiagnosticEventsJson,
  optInToStudy,
  optOutOfStudy,
  syncTelemetryRepoAccess,
  type TelemetryRepoAccessState,
} from '@/lib/telemetry';
import {
  clearLocalTelemetryEvents,
  countLocalTelemetryEvents,
  countUnsyncedLocalTelemetryEvents,
  getRecentLocalTelemetryEvents,
  readTelemetryPrefs,
  subscribeTelemetryPrefs,
  updateTelemetryPrefs,
} from '@/lib/telemetryStore';
import { Badge, Button, Separator } from './ui/primitives';

export interface TelemetrySettingsModalProps {
  open: boolean;
  onClose: () => void;
  githubSession?: GitHubSession | null;
  onNotice?: (message: string) => void;
}

export function TelemetrySettingsModal({
  open,
  onClose,
  githubSession = null,
  onNotice,
}: TelemetrySettingsModalProps): React.ReactElement | null {
  const [prefs, setPrefs] = useState(() => readTelemetryPrefs());
  const [gaOptedOut, setGaOptedOutState] = useState(() => isGaOptedOut());
  const gaConfig = getGoogleAnalyticsConfig();
  const [localCount, setLocalCount] = useState(0);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [includePastLocal, setIncludePastLocal] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [repoAccess, setRepoAccess] = useState<TelemetryRepoAccessState | null>(null);
  const [repoChecking, setRepoChecking] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [closingTransform, setClosingTransform] = useState<{ tx: number; ty: number } | null>(null);
  const modalCardRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const handleDismiss = useCallback(() => {
    if (isClosing) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const modalEl = modalCardRef.current;
    const modalRect = modalEl?.getBoundingClientRect();

    let targetRect: DOMRect | null = null;
    if (typeof document !== 'undefined') {
      const candidates = document.querySelectorAll<HTMLElement>(
        '[data-telemetry-settings-target="true"]',
      );
      for (const el of candidates) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          targetRect = rect;
          break;
        }
      }
    }

    if (
      prefersReducedMotion ||
      !modalRect ||
      modalRect.width === 0 ||
      modalRect.height === 0 ||
      !targetRect
    ) {
      onClose();
      return;
    }

    const tx = targetRect.left + targetRect.width / 2 - (modalRect.left + modalRect.width / 2);
    const ty = targetRect.top + targetRect.height / 2 - (modalRect.top + modalRect.height / 2);
    setClosingTransform({ tx, ty });
    setIsClosing(true);

    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setIsClosing(false);
      setClosingTransform(null);
      onClose();
    }, 280);
  }, [isClosing, onClose]);

  useEffect(() => {
    if (open) {
      setIsClosing(false);
      setClosingTransform(null);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    }
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open]);

  const refreshCounts = useCallback(async () => {
    const [total, unsynced] = await Promise.all([
      countLocalTelemetryEvents(),
      countUnsyncedLocalTelemetryEvents(),
    ]);
    setLocalCount(total);
    setUnsyncedCount(unsynced);
  }, []);

  const refreshRepoAccess = useCallback(async () => {
    if (!githubSession) {
      setRepoAccess(null);
      return;
    }
    setRepoChecking(true);
    try {
      const state = await syncTelemetryRepoAccess('check', githubSession);
      setRepoAccess(state);
    } finally {
      setRepoChecking(false);
    }
  }, [githubSession]);

  useEffect(() => subscribeTelemetryPrefs(setPrefs), []);
  useEffect(() => subscribeGaOptOut(setGaOptedOutState), []);

  useEffect(() => {
    if (!open) return;
    setIncludePastLocal(false);
    void refreshCounts();
    if (githubSession && prefs.cloudConsent === 'opted_in') {
      void refreshRepoAccess();
    }
  }, [open, githubSession, prefs.cloudConsent, refreshCounts, refreshRepoAccess]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleDismiss]);

  if (!open) return null;

  const isOptedIn = prefs.cloudConsent === 'opted_in';

  const handleParticipate = async () => {
    setBusy(true);
    try {
      const result = await optInToStudy({
        includePastLocal: includePastLocal && unsyncedCount > 0,
        linkAcrossCycles: prefs.linkAcrossCycles,
        githubSession,
      });
      setRepoAccess(result.repoAccess);
      setIncludePastLocal(false);
      await refreshCounts();
      onNotice?.(
        result.backfilledCount > 0
          ? `Joined usage research study and included ${result.backfilledCount} past local event(s).`
          : 'Joined usage research study.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOptOut = async () => {
    setBusy(true);
    try {
      const result = await optOutOfStudy({
        linkAcrossCycles: prefs.linkAcrossCycles,
        githubSession,
      });
      setRepoAccess(result.repoAccess);
      await refreshCounts();
      onNotice?.('Paused and opted out of cloud research telemetry.');
    } finally {
      setBusy(false);
    }
  };

  const handleGrantInvite = async () => {
    if (!githubSession) return;
    setRepoChecking(true);
    try {
      const result = await syncTelemetryRepoAccess('grant', githubSession);
      setRepoAccess(result);
    } finally {
      setRepoChecking(false);
    }
  };

  const handleToggleLocal = (next: boolean) => {
    updateTelemetryPrefs({ localEnabled: next });
  };

  const handleToggleLinkAcross = (next: boolean) => {
    updateTelemetryPrefs({ linkAcrossCycles: next });
  };

  const handleDownloadLocalLog = async () => {
    const events = await getRecentLocalTelemetryEvents(TELEMETRY_LOCAL_MAX_EVENTS);
    const json = formatDiagnosticEventsJson(events);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oer-local-telemetry-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearLocalLog = async () => {
    await clearLocalTelemetryEvents();
    await refreshCounts();
    onNotice?.('Local diagnostic log cleared.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Usage Research Study"
    >
      <div
        className={`fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] transition-opacity duration-250 ${
          isClosing ? 'opacity-0' : 'opacity-100'
        }`}
        onClick={handleDismiss}
      />
      <div
        ref={modalCardRef}
        style={
          isClosing && closingTransform
            ? {
                transform: `translate3d(${closingTransform.tx}px, ${closingTransform.ty}px, 0) scale(0.08)`,
                opacity: 0,
                transition:
                  'transform 280ms cubic-bezier(0.4, 0, 0.2, 1), opacity 240ms ease',
              }
            : undefined
        }
        className="relative z-10 flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl will-change-transform"
      >
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Settings &amp; Usage Study
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Manage research study participation, dataset repo access, and your local diagnostic log.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close settings"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="space-y-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Usage Research Study
              </h3>
            </div>
            <Badge
              variant="outline"
              className={
                isOptedIn
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-[var(--border-color)] text-[var(--text-secondary)]'
              }
            >
              {isOptedIn ? 'Participating' : prefs.cloudConsent === 'opted_out' ? 'Opted out' : 'Not decided'}
            </Badge>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            {STUDY_DISCLOSURE_COPY.shortSummary}
          </p>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              checked={prefs.linkAcrossCycles}
              onChange={(e) => handleToggleLinkAcross(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="flex flex-col">
              <span className="font-medium text-[var(--text-primary)]">
                Keep my anonymous study ID linked if I pause and rejoin later
              </span>
              <span className="text-[11px] text-[var(--text-secondary)]">
                Unchecked by default. When off, opting out clears your local anonymous ID.
              </span>
            </span>
          </label>

          {!isOptedIn && unsyncedCount > 0 && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs">
              <input
                type="checkbox"
                checked={includePastLocal}
                onChange={(e) => setIncludePastLocal(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>
                Include my past local activity ({unsyncedCount}{' '}
                {unsyncedCount === 1 ? 'event' : 'events'})
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300 cursor-pointer"
            >
              {detailsOpen ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Hide Study Details
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Study Details
                </>
              )}
            </button>

            {isOptedIn ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleOptOut()}
                disabled={busy}
              >
                {busy ? 'Updating...' : 'Pause & Opt Out'}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => void handleParticipate()}
                disabled={busy}
              >
                {busy ? 'Saving...' : 'Participate'}
              </Button>
            )}
          </div>

          {detailsOpen && (
            <div className="space-y-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 text-[11px] text-[var(--text-secondary)]">
              <p>{STUDY_DISCLOSURE_COPY.purpose}</p>
              <div>
                <p className="font-semibold text-[var(--text-primary)]">Collected metadata:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {STUDY_DISCLOSURE_COPY.collected.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-[var(--text-primary)]">Never collected:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {STUDY_DISCLOSURE_COPY.neverCollected.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <p className="flex items-start gap-1.5 text-[var(--text-primary)]">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{STUDY_DISCLOSURE_COPY.retentionNote}</span>
              </p>
              <p>{STUDY_DISCLOSURE_COPY.repoAccessNote}</p>
            </div>
          )}
        </section>

        {githubSession && isOptedIn && (
          <section className="space-y-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Research Dataset Repo Access
              </h3>
              <Badge variant="outline" className="text-[10px]">
                {repoChecking
                  ? 'Checking...'
                  : repoAccess?.status === 'active'
                    ? 'Active'
                    : repoAccess?.status === 'invited'
                      ? 'Invite sent'
                      : repoAccess?.status === 'none'
                        ? 'Not linked'
                        : repoAccess?.status === 'error'
                          ? 'Error'
                          : 'Not configured'}
              </Badge>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Signed-in participants receive automatic read-only collaborator access to the private
              research dataset repository.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleGrantInvite()}
                disabled={repoChecking}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Access
              </Button>
              {repoAccess?.repoUrl && (
                <a
                  href={repoAccess.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  Open Dataset Repo
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </section>
        )}

        <Separator />

        <section className="space-y-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-primary)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <LineChart className="h-4 w-4 text-[var(--text-secondary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Site Traffic Analytics (Google Analytics)
              </h3>
            </div>
            <Badge
              variant="outline"
              className={
                !gaConfig.configured
                  ? 'border-[var(--border-color)] text-[var(--text-secondary)]'
                  : gaOptedOut
                    ? 'border-[var(--border-color)] text-[var(--text-secondary)]'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              }
            >
              {!gaConfig.configured ? 'Not configured' : gaOptedOut ? 'Opted out' : 'Active'}
            </Badge>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Anonymous page-view and high-level feature metrics help us understand OER reach across
            mlsascp.prof. Google Ads and personalization are permanently disabled, and no personal
            data or typed text is collected. This setting is separate from the Research Study above
            and syncs across mlsascp.prof apps.
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!gaConfig.configured}
              onClick={() => {
                const next = !gaOptedOut;
                setGaOptOut(next);
                onNotice?.(
                  next
                    ? 'Google Analytics opted out across mlsascp.prof.'
                    : 'Google Analytics re-enabled across mlsascp.prof.',
                );
              }}
            >
              {gaOptedOut ? 'Enable' : 'Opt Out'}
            </Button>
          </div>
        </section>

        <Separator />

        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[var(--text-secondary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Local Diagnostic Log
              </h3>
            </div>
            <span className="text-xs tabular-nums text-[var(--text-secondary)]">
              {localCount} / {TELEMETRY_LOCAL_MAX_EVENTS} events
            </span>
          </div>

          <p className="text-[11px] text-[var(--text-secondary)]">
            Stored privately in this browser (up to {TELEMETRY_LOCAL_MAX_EVENTS} events or{' '}
            {TELEMETRY_LOCAL_MAX_AGE_DAYS} days). You can attach recent events when reporting bugs.
          </p>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={prefs.localEnabled}
              onChange={(e) => handleToggleLocal(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Record local diagnostic events on this device</span>
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleDownloadLocalLog()}
              disabled={localCount === 0}
            >
              <Download className="h-3.5 w-3.5" />
              Download JSON
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleClearLocalLog()}
              disabled={localCount === 0}
              className="text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear local log
            </Button>
          </div>
        </section>
        </div>
      </div>
    </div>
  );
}

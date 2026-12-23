import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, FlaskConical, ShieldCheck, X } from 'lucide-react';
import { STUDY_DISCLOSURE_COPY } from '@/config/telemetry';
import type { GitHubSession } from '@/lib/githubAuth';
import { declineStudyPrompt, optInToStudy } from '@/lib/telemetry';
import {
  countUnsyncedLocalTelemetryEvents,
  readTelemetryPrefs,
  subscribeTelemetryPrefs,
} from '@/lib/telemetryStore';
import { Button } from './ui/primitives';

export interface TelemetryConsentBannerProps {
  githubSession?: GitHubSession | null;
  onOpenSettings?: () => void;
  onNotice?: (message: string) => void;
}

export function TelemetryConsentBanner({
  githubSession = null,
  onOpenSettings,
  onNotice,
}: TelemetryConsentBannerProps): React.ReactElement | null {
  const [prefs, setPrefs] = useState(() => readTelemetryPrefs());
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [includePastLocal, setIncludePastLocal] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeTelemetryPrefs(setPrefs), []);

  useEffect(() => {
    if (prefs.cloudConsent !== 'undecided') return;
    let active = true;
    void countUnsyncedLocalTelemetryEvents().then((count) => {
      if (active) setUnsyncedCount(count);
    });
    return () => {
      active = false;
    };
  }, [prefs.cloudConsent]);

  if (prefs.cloudConsent !== 'undecided') {
    return null;
  }

  const handleParticipate = async () => {
    setBusy(true);
    try {
      const result = await optInToStudy({
        includePastLocal: includePastLocal && unsyncedCount > 0,
        githubSession,
      });
      if (result.repoAccess.status === 'invited') {
        onNotice?.('Thanks for participating! Check your GitHub notifications for the dataset repo invite.');
      } else {
        onNotice?.('Thanks for participating in the usage research study.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = () => {
    declineStudyPrompt();
  };

  return (
    <aside
      role="region"
      aria-label="Usage research study invitation"
      className="fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-2xl rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-xl sm:bottom-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
          <FlaskConical className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {STUDY_DISCLOSURE_COPY.title}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {STUDY_DISCLOSURE_COPY.shortSummary}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDecline}
              aria-label="Decline study invitation"
              className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--cream-surface-soft)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {unsyncedCount > 0 && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={includePastLocal}
                onChange={(e) => setIncludePastLocal(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>
                Include my past local activity ({unsyncedCount}{' '}
                {unsyncedCount === 1 ? 'event' : 'events'})
              </span>
            </label>
          )}

          {detailsOpen && (
            <div className="space-y-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] p-3 text-[11px] text-[var(--text-secondary)]">
              <p>{STUDY_DISCLOSURE_COPY.purpose}</p>
              <div>
                <p className="font-semibold text-[var(--text-primary)]">What is collected:</p>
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-3">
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
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                >
                  Settings
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleDecline} disabled={busy}>
                Decline
              </Button>
              <Button size="sm" onClick={() => void handleParticipate()} disabled={busy}>
                {busy ? 'Saving...' : 'Participate'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

import { useEffect, useRef } from 'react';
import type { GitHubSession } from '@/lib/githubAuth';
import {
  initGoogleAnalytics,
  trackGaPageView,
} from '@/lib/googleAnalytics';
import {
  installGlobalTelemetryListeners,
  setTelemetryViewContext,
  syncTelemetryRepoAccess,
  trackTelemetryEvent,
} from '@/lib/telemetry';
import { readTelemetryPrefs } from '@/lib/telemetryStore';

export function useTelemetryLifecycle(options: {
  viewKey: string;
  githubSession: GitHubSession | null;
  consentSyncReady?: boolean;
}): void {
  const { viewKey, githubSession, consentSyncReady = true } = options;
  const lastViewRef = useRef<string | null>(null);
  const syncedUserRef = useRef<string | null>(null);

  useEffect(() => {
    initGoogleAnalytics();
    const cleanup = installGlobalTelemetryListeners();
    return cleanup;
  }, []);

  useEffect(() => {
    setTelemetryViewContext(viewKey);
    if (lastViewRef.current !== viewKey) {
      const prevView = lastViewRef.current;
      lastViewRef.current = viewKey;
      trackGaPageView(viewKey);
      trackTelemetryEvent('workflow', 'view_change', {
        view: viewKey,
        previousView: prevView,
      });
    }
  }, [viewKey]);

  useEffect(() => {
    if (!consentSyncReady) return;
    const username = githubSession?.username ?? null;
    if (!username) {
      syncedUserRef.current = null;
      return;
    }
    const prefs = readTelemetryPrefs();
    if (prefs.cloudConsent !== 'opted_in') return;
    if (syncedUserRef.current === username) return;
    syncedUserRef.current = username;
    void syncTelemetryRepoAccess('grant', githubSession);
  }, [githubSession, consentSyncReady]);
}

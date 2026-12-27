import { getAppMode } from '@/config/appMode';
import {
  getTelemetryConfig,
  TELEMETRY_BATCH_SIZE,
  TELEMETRY_CONSENT_VERSION,
  TELEMETRY_FLUSH_INTERVAL_MS,
} from '@/config/telemetry';
import type { GitHubSession } from '@/lib/githubAuth';
import { isLearnerApiConfigured, updateLearnerSettings } from '@/lib/learnerApi';
import {
  appendLocalTelemetryEvent,
  generateTelemetryId,
  getOrCreateParticipantId,
  getOrCreateTelemetrySessionId,
  getUnsyncedLocalTelemetryEvents,
  markLocalTelemetryEventsUploaded,
  readTelemetryPrefs,
  updateTelemetryPrefs,
  type LocalTelemetryRow,
  type TelemetryEventFamily,
  type TelemetryEventRecord,
  type TelemetryViewportClass,
} from '@/lib/telemetryStore';

const APP_VERSION = '0.1.0';
const MAX_PAYLOAD_STRING_LENGTH = 160;
const MAX_ARRAY_ITEMS = 25;

const FORBIDDEN_KEYS = new Set([
  'email',
  'emails',
  'rawquery',
  'query',
  'searchtext',
  'questiontext',
  'stem',
  'quiztitle',
  'coursetitle',
  'coursename',
  'githublogin',
  'username',
  'displayname',
  'studentidentifier',
  'token',
  'accesstoken',
  'authorization',
  'password',
  'pat',
]);

export interface TelemetryRepoAccessState {
  configured: boolean;
  status: 'active' | 'invited' | 'none' | 'unconfigured' | 'error';
  repoUrl: string | null;
}

export const MAX_CLOUD_QUEUE = 1000;

const cloudQueue: TelemetryEventRecord[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let activeFlushPromise: Promise<number> | null = null;
let rerunFlushRequested = false;
let rerunFlushUseBeacon = false;
let listenersInstalled = false;
let currentViewKey = 'initial';
const scrollMilestonesHit = new Map<string, Set<number>>();
const recentClickPoints: Array<{ ts: number; x: number; y: number; tag: string }> = [];

function pushCloudQueue(event: TelemetryEventRecord): void {
  while (cloudQueue.length >= MAX_CLOUD_QUEUE) {
    cloudQueue.shift();
  }
  cloudQueue.push(event);
}

function detectViewportClass(): TelemetryViewportClass {
  if (typeof window === 'undefined') return 'desktop';
  const width = window.innerWidth;
  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

function detectTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme') === 'dark' ||
    document.documentElement.classList.contains('dark')
    ? 'dark'
    : 'light';
}

export function sanitizeTelemetryPayload(
  input?: Record<string, unknown>,
  depth = 0,
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 3) {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!key || FORBIDDEN_KEYS.has(key.toLowerCase())) continue;
    if (value === null || typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) {
        out[key] = Math.round(value * 1000) / 1000;
      }
    } else if (typeof value === 'string') {
      out[key] = value.slice(0, MAX_PAYLOAD_STRING_LENGTH);
    } else if (Array.isArray(value)) {
      out[key] = value
        .slice(0, MAX_ARRAY_ITEMS)
        .filter(
          (item) =>
            item === null ||
            typeof item === 'boolean' ||
            typeof item === 'number' ||
            typeof item === 'string',
        )
        .map((item) =>
          typeof item === 'string' ? item.slice(0, MAX_PAYLOAD_STRING_LENGTH) : item,
        );
    } else if (typeof value === 'object') {
      out[key] = sanitizeTelemetryPayload(value as Record<string, unknown>, depth + 1);
    }
  }
  return out;
}

export function computeQueryMetadata(raw: string): {
  queryLength: number;
  wordCount: number;
  hasQuotes: boolean;
} {
  const trimmed = raw.trim();
  return {
    queryLength: trimmed.length,
    wordCount: trimmed ? trimmed.split(/\s+/).length : 0,
    hasQuotes: trimmed.includes('"'),
  };
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushTelemetryQueue(false);
  }, TELEMETRY_FLUSH_INTERVAL_MS);
}

function buildWireEvent(event: TelemetryEventRecord): Record<string, unknown> {
  return {
    id: event.id,
    participant_id: event.participantId,
    session_id: event.sessionId,
    app_mode: event.appMode,
    consent_version: event.consentVersion,
    event_name: event.eventName,
    event_family: event.eventFamily,
    client_ts: event.clientTs,
    backfilled: event.backfilled,
    viewport_class: event.viewportClass,
    theme: event.theme,
    app_version: event.appVersion,
    payload: event.payload,
  };
}

async function drainCloudQueueOnce(
  useBeacon: boolean,
): Promise<{ sent: number; stoppedByError: boolean }> {
  if (cloudQueue.length === 0) return { sent: 0, stoppedByError: false };

  const config = getTelemetryConfig();
  if (!config.enabled || !config.apiBaseUrl) {
    cloudQueue.length = 0;
    return { sent: 0, stoppedByError: false };
  }

  const endpoint = `${config.apiBaseUrl}/api/telemetry/events`;
  let totalSent = 0;
  let stoppedByError = false;

  while (cloudQueue.length > 0) {
    const batch = cloudQueue.splice(0, TELEMETRY_BATCH_SIZE);
    const body = JSON.stringify({ events: batch.map(buildWireEvent) });

    if (
      useBeacon &&
      typeof navigator !== 'undefined' &&
      typeof navigator.sendBeacon === 'function'
    ) {
      const blob = new Blob([body], { type: 'application/json' });
      const sent = navigator.sendBeacon(endpoint, blob);
      if (sent) {
        totalSent += batch.length;
        await markLocalTelemetryEventsUploaded(batch.map((e) => e.id));
        continue;
      }
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: useBeacon,
      });
      if (res.ok || res.status === 202) {
        totalSent += batch.length;
        await markLocalTelemetryEventsUploaded(batch.map((e) => e.id));
      } else {
        // Put events back only on transient 5xx / 429
        if (res.status >= 500 || res.status === 429) {
          cloudQueue.unshift(...batch);
          if (cloudQueue.length > MAX_CLOUD_QUEUE) {
            cloudQueue.length = MAX_CLOUD_QUEUE;
          }
        }
        stoppedByError = true;
        break;
      }
    } catch {
      cloudQueue.unshift(...batch);
      if (cloudQueue.length > MAX_CLOUD_QUEUE) {
        cloudQueue.length = MAX_CLOUD_QUEUE;
      }
      stoppedByError = true;
      break;
    }
  }

  return { sent: totalSent, stoppedByError };
}

export async function flushTelemetryQueue(useBeacon = false): Promise<number> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (activeFlushPromise) {
    rerunFlushRequested = true;
    if (useBeacon) {
      rerunFlushUseBeacon = true;
    }
    return activeFlushPromise;
  }

  const run = async (initialBeacon: boolean): Promise<number> => {
    let totalSent = 0;
    let nextBeacon = initialBeacon;
    try {
      let stoppedByError = false;
      do {
        rerunFlushRequested = false;
        rerunFlushUseBeacon = false;
        const result = await drainCloudQueueOnce(nextBeacon);
        totalSent += result.sent;
        stoppedByError = result.stoppedByError;
        nextBeacon = rerunFlushUseBeacon;
      } while (rerunFlushRequested && cloudQueue.length > 0 && !stoppedByError);
    } finally {
      activeFlushPromise = null;
      rerunFlushRequested = false;
      rerunFlushUseBeacon = false;
    }
    return totalSent;
  };

  activeFlushPromise = run(useBeacon);
  return activeFlushPromise;
}

export function setTelemetryViewContext(viewKey: string): void {
  currentViewKey = viewKey || 'unknown';
}

export function trackTelemetryEvent(
  eventFamily: TelemetryEventFamily,
  eventName: string,
  payload?: Record<string, unknown>,
  options?: { backfilled?: boolean; forceCloud?: boolean },
): TelemetryEventRecord | null {
  const prefs = readTelemetryPrefs();
  const shouldStoreLocal = prefs.localEnabled;
  const shouldSendCloud =
    Boolean(options?.forceCloud) || prefs.cloudConsent === 'opted_in';

  if (!shouldStoreLocal && !shouldSendCloud) {
    return null;
  }

  const event: TelemetryEventRecord = {
    id: generateTelemetryId('evt'),
    participantId: prefs.participantId ?? (shouldSendCloud ? getOrCreateParticipantId() : 'local'),
    sessionId: getOrCreateTelemetrySessionId(),
    appMode: getAppMode(),
    consentVersion: prefs.consentVersion ?? TELEMETRY_CONSENT_VERSION,
    eventName: eventName.slice(0, 96),
    eventFamily,
    clientTs: new Date().toISOString(),
    backfilled: Boolean(options?.backfilled),
    viewportClass: detectViewportClass(),
    theme: detectTheme(),
    appVersion: APP_VERSION,
    payload: sanitizeTelemetryPayload(payload),
  };

  if (shouldStoreLocal) {
    void appendLocalTelemetryEvent(event, 0);
  }

  if (shouldSendCloud && getTelemetryConfig().enabled) {
    pushCloudQueue(event);
    if (cloudQueue.length >= TELEMETRY_BATCH_SIZE) {
      void flushTelemetryQueue(false);
    } else {
      scheduleFlush();
    }
  }

  return event;
}

export async function syncTelemetryRepoAccess(
  action: 'check' | 'grant' | 'revoke',
  githubSession: GitHubSession | null | undefined,
): Promise<TelemetryRepoAccessState> {
  const config = getTelemetryConfig();
  if (!config.apiBaseUrl || !githubSession?.accessToken) {
    return {
      configured: Boolean(config.datasetRepoUrl),
      status: 'unconfigured',
      repoUrl: config.datasetRepoUrl,
    };
  }

  const method = action === 'grant' ? 'POST' : action === 'revoke' ? 'DELETE' : 'GET';
  try {
    const res = await fetch(`${config.apiBaseUrl}/api/telemetry/repo-access`, {
      method,
      headers: {
        Authorization: `Bearer ${githubSession.accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return {
        configured: true,
        status: 'error',
        repoUrl: config.datasetRepoUrl,
      };
    }
    const data = (await res.json()) as {
      configured?: boolean;
      status?: TelemetryRepoAccessState['status'];
      repoUrl?: string | null;
    };
    return {
      configured: Boolean(data.configured),
      status: data.status ?? 'none',
      repoUrl: data.repoUrl ?? config.datasetRepoUrl,
    };
  } catch {
    return {
      configured: Boolean(config.datasetRepoUrl),
      status: 'error',
      repoUrl: config.datasetRepoUrl,
    };
  }
}

export async function optInToStudy(options: {
  includePastLocal: boolean;
  linkAcrossCycles?: boolean;
  githubSession?: GitHubSession | null;
}): Promise<{
  participantId: string;
  backfilledCount: number;
  repoAccess: TelemetryRepoAccessState;
}> {
  const prefs = readTelemetryPrefs();
  const participantId = getOrCreateParticipantId();
  const nextLink =
    typeof options.linkAcrossCycles === 'boolean'
      ? options.linkAcrossCycles
      : prefs.linkAcrossCycles;

  updateTelemetryPrefs({
    cloudConsent: 'opted_in',
    consentVersion: TELEMETRY_CONSENT_VERSION,
    linkAcrossCycles: nextLink,
    participantId,
  });

  let backfilledCount = 0;
  if (options.includePastLocal) {
    const unsynced = await getUnsyncedLocalTelemetryEvents();
    const config = getTelemetryConfig();
    for (const row of unsynced) {
      backfilledCount += 1;
      if (config.enabled) {
        pushCloudQueue({
          id: row.id,
          participantId,
          sessionId: row.sessionId,
          appMode: row.appMode,
          consentVersion: TELEMETRY_CONSENT_VERSION,
          eventName: row.eventName,
          eventFamily: row.eventFamily,
          clientTs: row.clientTs,
          backfilled: true,
          viewportClass: row.viewportClass,
          theme: row.theme,
          appVersion: row.appVersion,
          payload: row.payload,
        });
      }
    }
  }

  trackTelemetryEvent(
    'consent',
    'study_opt_in',
    {
      includePastLocal: options.includePastLocal,
      backfilledCount,
      linkAcrossCycles: nextLink,
    },
    { forceCloud: true },
  );

  await flushTelemetryQueue(false);

  if (options.githubSession?.accessToken && isLearnerApiConfigured()) {
    try {
      await updateLearnerSettings(options.githubSession.accessToken, {
        telemetryConsent: 'opted_in',
        telemetryConsentUpdatedAt: new Date().toISOString(),
      });
    } catch {
      // Best-effort remote consent sync before repo-access grant; server still enforces consent.
    }
  }

  const repoAccess = options.githubSession
    ? await syncTelemetryRepoAccess('grant', options.githubSession)
    : {
        configured: Boolean(getTelemetryConfig().datasetRepoUrl),
        status: 'unconfigured' as const,
        repoUrl: getTelemetryConfig().datasetRepoUrl,
      };

  return { participantId, backfilledCount, repoAccess };
}

export async function optOutOfStudy(options: {
  linkAcrossCycles: boolean;
  githubSession?: GitHubSession | null;
}): Promise<{ repoAccess: TelemetryRepoAccessState }> {
  const prefs = readTelemetryPrefs();
  const existingParticipantId = prefs.participantId ?? 'anonymous';

  if (prefs.cloudConsent === 'opted_in') {
    const finalEvent: TelemetryEventRecord = {
      id: generateTelemetryId('evt'),
      participantId: existingParticipantId,
      sessionId: getOrCreateTelemetrySessionId(),
      appMode: getAppMode(),
      consentVersion: prefs.consentVersion ?? TELEMETRY_CONSENT_VERSION,
      eventName: 'study_opt_out',
      eventFamily: 'consent',
      clientTs: new Date().toISOString(),
      backfilled: false,
      viewportClass: detectViewportClass(),
      theme: detectTheme(),
      appVersion: APP_VERSION,
      payload: {
        linkAcrossCycles: options.linkAcrossCycles,
      },
    };
    if (prefs.localEnabled) {
      void appendLocalTelemetryEvent(finalEvent, 0);
    }
    if (getTelemetryConfig().enabled) {
      pushCloudQueue(finalEvent);
      await flushTelemetryQueue(false);
    }
  }

  // Stop all pending cloud events from being uploaded after opt-out.
  cloudQueue.length = 0;

  updateTelemetryPrefs({
    cloudConsent: 'opted_out',
    consentVersion: TELEMETRY_CONSENT_VERSION,
    linkAcrossCycles: options.linkAcrossCycles,
    participantId: options.linkAcrossCycles ? prefs.participantId : null,
  });

  const repoAccess = options.githubSession
    ? await syncTelemetryRepoAccess('revoke', options.githubSession)
    : {
        configured: Boolean(getTelemetryConfig().datasetRepoUrl),
        status: 'unconfigured' as const,
        repoUrl: getTelemetryConfig().datasetRepoUrl,
      };

  return { repoAccess };
}

export function declineStudyPrompt(): void {
  updateTelemetryPrefs({
    cloudConsent: 'opted_out',
    consentVersion: TELEMETRY_CONSENT_VERSION,
    participantId: null,
  });
}

export function clearTelemetryQueueForTests(): void {
  cloudQueue.length = 0;
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  activeFlushPromise = null;
  rerunFlushRequested = false;
  rerunFlushUseBeacon = false;
  scrollMilestonesHit.clear();
  recentClickPoints.length = 0;
}

export function getTelemetryQueueLengthForTests(): number {
  return cloudQueue.length;
}

export function installGlobalTelemetryListeners(): () => void {
  if (typeof window === 'undefined' || listenersInstalled) {
    return () => {};
  }
  listenersInstalled = true;

  let scrollTimer: ReturnType<typeof setTimeout> | null = null;
  const onScroll = () => {
    if (scrollTimer !== null) return;
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      if (maxScroll <= 0) return;
      const pct = Math.min(100, Math.round((window.scrollY / maxScroll) * 100));
      let hit = scrollMilestonesHit.get(currentViewKey);
      if (!hit) {
        hit = new Set<number>();
        scrollMilestonesHit.set(currentViewKey, hit);
      }
      for (const milestone of [25, 50, 75, 100]) {
        if (pct >= milestone && !hit.has(milestone)) {
          hit.add(milestone);
          trackTelemetryEvent('pointer', 'scroll_milestone', {
            view: currentViewKey,
            depthPct: milestone,
          });
        }
      }
    }, 250);
  };

  let hoverTargetId: string | null = null;
  let hoverStartedAt = 0;
  const onPointerOver = (e: Event) => {
    const target = (e.target as HTMLElement | null)?.closest?.('[data-telemetry-hover]');
    const nextId = target?.getAttribute('data-telemetry-hover') ?? null;
    if (nextId === hoverTargetId) return;
    if (hoverTargetId && hoverStartedAt > 0) {
      const dwellMs = Date.now() - hoverStartedAt;
      if (dwellMs >= 500) {
        trackTelemetryEvent('pointer', 'hover_dwell', {
          targetId: hoverTargetId,
          dwellMs,
          view: currentViewKey,
        });
      }
    }
    hoverTargetId = nextId;
    hoverStartedAt = nextId ? Date.now() : 0;
  };

  const onClick = (e: MouseEvent) => {
    const now = Date.now();
    const targetEl = e.target as HTMLElement | null;
    const tag = targetEl?.tagName?.toLowerCase() ?? 'unknown';
    recentClickPoints.push({ ts: now, x: e.clientX, y: e.clientY, tag });
    while (recentClickPoints.length > 0 && now - recentClickPoints[0].ts > 500) {
      recentClickPoints.shift();
    }
    const cluster = recentClickPoints.filter(
      (pt) => Math.hypot(pt.x - e.clientX, pt.y - e.clientY) <= 40,
    );
    if (cluster.length >= 3) {
      recentClickPoints.length = 0;
      trackTelemetryEvent('pointer', 'rage_click', {
        view: currentViewKey,
        tag,
        clicks: cluster.length,
      });
    }
  };

  const onError = (e: ErrorEvent) => {
    trackTelemetryEvent('friction', 'client_error', {
      view: currentViewKey,
      errorName: (e.error?.name ?? 'Error').slice(0, 64),
      messageLength: (e.message ?? '').length,
    });
  };

  const onUnhandledRejection = (e: PromiseRejectionEvent) => {
    const reason = e.reason;
    const errorName =
      reason instanceof Error ? reason.name : typeof reason;
    trackTelemetryEvent('friction', 'unhandled_rejection', {
      view: currentViewKey,
      errorName: String(errorName).slice(0, 64),
    });
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void flushTelemetryQueue(true);
    }
  };

  const onPageHide = () => {
    void flushTelemetryQueue(true);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('pointerover', onPointerOver, { passive: true });
  document.addEventListener('click', onClick, { passive: true });
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);

  return () => {
    listenersInstalled = false;
    if (scrollTimer !== null) {
      clearTimeout(scrollTimer);
      scrollTimer = null;
    }
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('pointerover', onPointerOver);
    document.removeEventListener('click', onClick);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
  };
}

export function formatDiagnosticEventsJson(events: LocalTelemetryRow[]): string {
  const clean = events.map((ev) => ({
    ts: ev.clientTs,
    app: ev.appMode,
    family: ev.eventFamily,
    event: ev.eventName,
    viewport: ev.viewportClass,
    theme: ev.theme,
    payload: ev.payload,
  }));
  return JSON.stringify(clean, null, 2);
}

export function formatDiagnosticTelemetryMarkdown(events: LocalTelemetryRow[]): string {
  if (events.length === 0) return '';
  const json = formatDiagnosticEventsJson(events);
  return [
    '',
    `<details>`,
    `<summary>Diagnostic Telemetry Log (last ${events.length} events)</summary>`,
    '',
    '```json',
    json,
    '```',
    '</details>',
  ].join('\n');
}

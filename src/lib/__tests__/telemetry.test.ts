import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearTelemetryQueueForTests,
  computeQueryMetadata,
  declineStudyPrompt,
  flushTelemetryQueue,
  formatDiagnosticTelemetryMarkdown,
  getTelemetryQueueLengthForTests,
  MAX_CLOUD_QUEUE,
  optInToStudy,
  optOutOfStudy,
  sanitizeTelemetryPayload,
  trackTelemetryEvent,
} from '@/lib/telemetry';
import {
  countLocalTelemetryEvents,
  getRecentLocalTelemetryEvents,
  readTelemetryPrefs,
  resetTelemetryDbForTests,
} from '@/lib/telemetryStore';

describe('client telemetry SDK & local store', () => {
  beforeEach(async () => {
    await resetTelemetryDbForTests();
    clearTelemetryQueueForTests();
    vi.stubEnv('VITE_TELEMETRY_ENABLED', 'true');
    vi.stubEnv('VITE_TELEMETRY_API_URL', 'https://api.example.test');
    vi.stubEnv('VITE_TELEMETRY_ALLOW_DEV', 'true');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ accepted: 1, skipped: 0 }), { status: 202 })),
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    clearTelemetryQueueForTests();
    await resetTelemetryDbForTests();
  });

  it('strips forbidden free-text and PII keys from payloads', () => {
    const clean = sanitizeTelemetryPayload({
      view: 'explore',
      query: 'secret search query',
      rawQuery: 'another secret',
      email: 'user@example.edu',
      quizTitle: 'Midterm 1',
      resultCount: 42,
      nested: {
        questionText: 'do not keep',
        latencyMs: 123.4567,
      },
    });

    expect(clean).toEqual({
      view: 'explore',
      resultCount: 42,
      nested: {
        latencyMs: 123.457,
      },
    });
  });

  it('computes metadata-only query diagnostics', () => {
    expect(computeQueryMetadata('  "cbc" anemia workup  ')).toEqual({
      queryLength: 19,
      wordCount: 3,
      hasQuotes: true,
    });
  });

  it('records locally by default without sending cloud events before opting in', async () => {
    const fetchSpy = globalThis.fetch as ReturnType<typeof vi.fn>;
    trackTelemetryEvent('workflow', 'view_change', { view: 'explore' });
    await new Promise((r) => setTimeout(r, 20));

    expect(await countLocalTelemetryEvents()).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('backfills past local events only when includePastLocal is checked on opt-in', async () => {
    const fetchSpy = globalThis.fetch as ReturnType<typeof vi.fn>;
    trackTelemetryEvent('workflow', 'view_change', { view: 'explore' });
    await new Promise((r) => setTimeout(r, 20));

    const result = await optInToStudy({ includePastLocal: true });
    expect(result.backfilledCount).toBe(1);
    expect(fetchSpy).toHaveBeenCalled();

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
      events: Array<{ event_name: string; backfilled: boolean }>;
    };
    const backfilledEvent = body.events.find((e) => e.event_name === 'view_change');
    expect(backfilledEvent?.backfilled).toBe(true);
    expect(body.events.some((e) => e.event_name === 'study_opt_in')).toBe(true);
  });

  it('logs study_opt_out and clears participantId when linkAcrossCycles is false', async () => {
    const fetchSpy = globalThis.fetch as ReturnType<typeof vi.fn>;
    await optInToStudy({ includePastLocal: false, linkAcrossCycles: false });
    const firstId = readTelemetryPrefs().participantId;
    expect(firstId).toBeTruthy();

    fetchSpy.mockClear();
    await optOutOfStudy({ linkAcrossCycles: false });

    const prefs = readTelemetryPrefs();
    expect(prefs.cloudConsent).toBe('opted_out');
    expect(prefs.participantId).toBeNull();
    expect(fetchSpy).toHaveBeenCalled();

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
      events: Array<{ event_name: string; participant_id: string }>;
    };
    expect(body.events[0].event_name).toBe('study_opt_out');
    expect(body.events[0].participant_id).toBe(firstId);
  });

  it('retains participantId across opt-out when linkAcrossCycles is true', async () => {
    await optInToStudy({ includePastLocal: false, linkAcrossCycles: true });
    const firstId = readTelemetryPrefs().participantId;

    await optOutOfStudy({ linkAcrossCycles: true });
    expect(readTelemetryPrefs().cloudConsent).toBe('opted_out');
    expect(readTelemetryPrefs().participantId).toBe(firstId);
  });

  it('declining sets opted_out without sending any cloud requests', () => {
    const fetchSpy = globalThis.fetch as ReturnType<typeof vi.fn>;
    declineStudyPrompt();
    expect(readTelemetryPrefs().cloudConsent).toBe('opted_out');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('formats recent events as a collapsible diagnostic markdown block', async () => {
    trackTelemetryEvent('friction', 'client_error', { errorName: 'TypeError' });
    await new Promise((r) => setTimeout(r, 20));
    const recent = await getRecentLocalTelemetryEvents(10);
    const md = formatDiagnosticTelemetryMarkdown(recent);
    expect(md).toContain('<details>');
    expect(md).toContain('Diagnostic Telemetry Log (last 1 events)');
    expect(md).toContain('"event": "client_error"');
  });

  it('detects [data-theme="dark"] on documentElement, caps cloudQueue at MAX_CLOUD_QUEUE, and deduplicates concurrent flushes', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    try {
      await optInToStudy({ includePastLocal: false });
      const ev = trackTelemetryEvent('workflow', 'theme_check', {});
      expect(ev?.theme).toBe('dark');
    } finally {
      document.documentElement.removeAttribute('data-theme');
    }

    clearTelemetryQueueForTests();
    // Simulate offline 503 so events stay queued while verifying MAX_CLOUD_QUEUE cap
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'down' }), { status: 503 })),
    );
    for (let i = 0; i < MAX_CLOUD_QUEUE + 50; i += 1) {
      trackTelemetryEvent('workflow', `ev_${i}`, {});
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(getTelemetryQueueLengthForTests()).toBeLessThanOrEqual(MAX_CLOUD_QUEUE);

    // Single-flight mutex: concurrent flushTelemetryQueue calls share one active drain without duplicating batches
    clearTelemetryQueueForTests();
    let inFlight = 0;
    let maxConcurrent = 0;
    const sentBatches: string[][] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        const parsed = JSON.parse(String(init?.body)) as { events: Array<{ id: string }> };
        sentBatches.push(parsed.events.map((e) => e.id));
        inFlight -= 1;
        return new Response(JSON.stringify({ accepted: parsed.events.length }), { status: 202 });
      }),
    );

    const e1 = trackTelemetryEvent('workflow', 'm1', {});
    const e2 = trackTelemetryEvent('workflow', 'm2', {});
    const [r1, r2] = await Promise.all([flushTelemetryQueue(false), flushTelemetryQueue(false)]);
    expect(maxConcurrent).toBe(1);
    expect(r1).toBe(2);
    expect(r2).toBe(2);
    const allIds = sentBatches.flat();
    expect(allIds).toEqual([e1!.id, e2!.id]);
  });

  it('awaits updateLearnerSettings before syncTelemetryRepoAccess(grant) in optInToStudy', async () => {
    vi.stubEnv('VITE_LEARNER_API_URL', 'https://api.example.test');
    const callOrder: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const target = String(url);
        if (target.includes('/api/me/settings')) {
          callOrder.push('settings');
          return new Response(
            JSON.stringify({
              contributeBenchmarks: true,
              displayName: null,
              dailyGoal: { questionsPerDay: 20 },
              telemetryConsent: 'opted_in',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (target.includes('/api/telemetry/repo-access')) {
          callOrder.push('repo-access');
          return new Response(
            JSON.stringify({ configured: true, status: 'invited', repoUrl: 'https://github.com/org/repo' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        callOrder.push('events');
        return new Response(JSON.stringify({ accepted: 1 }), { status: 202 });
      }),
    );

    const res = await optInToStudy({
      includePastLocal: false,
      githubSession: {
        accessToken: 'gho_123',
        username: 'prof',
        name: 'Prof',
        avatarUrl: null,
        authMethod: 'oauth',
        scopes: ['read:user'],
        connectedAt: '2026-12-27T00:00:00.000Z',
      },
    });

    expect(res.repoAccess.status).toBe('invited');
    expect(callOrder.indexOf('settings')).toBeGreaterThan(-1);
    expect(callOrder.indexOf('repo-access')).toBeGreaterThan(callOrder.indexOf('settings'));
  });
});

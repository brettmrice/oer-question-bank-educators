import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearTelemetryQueueForTests,
  computeQueryMetadata,
  declineStudyPrompt,
  formatDiagnosticTelemetryMarkdown,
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
});

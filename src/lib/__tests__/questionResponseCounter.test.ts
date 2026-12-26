import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  flushQuestionResponses,
  recordQuestionResponse,
  resetQuestionResponseCounterForTests,
} from '@/lib/questionResponseCounter';

describe('questionResponseCounter', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_APP_MODE', 'learner');
    vi.stubEnv('VITE_LEARNER_API_URL', 'https://api.example.test');
    vi.stubEnv('VITE_TELEMETRY_ALLOW_DEV', 'false');
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'learners.mlsascp.prof' },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 202 })));
    resetQuestionResponseCounterForTests();
  });

  afterEach(() => {
    resetQuestionResponseCounterForTests();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });

  it('deduplicates repeated selections and updates correctCount if changed before flush', async () => {
    recordQuestionResponse('attempt-1', 'q-1', false);
    recordQuestionResponse('attempt-1', 'q-1', true);
    recordQuestionResponse('attempt-1', 'q-2', true);

    await flushQuestionResponses();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/telemetry/question-responses',
      expect.objectContaining({
        method: 'POST',
        keepalive: true,
        body: JSON.stringify({ count: 2, correctCount: 2 }),
      }),
    );
  });

  it('counts the same question across different attempts', async () => {
    recordQuestionResponse('attempt-1', 'q-1', true);
    recordQuestionResponse('attempt-2', 'q-1', false);

    await flushQuestionResponses();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/telemetry/question-responses',
      expect.objectContaining({
        body: JSON.stringify({ count: 2, correctCount: 1 }),
      }),
    );
  });

  it('batches counts and flushes automatically after debounce timer', async () => {
    recordQuestionResponse('attempt-1', 'q-1', true);
    recordQuestionResponse('attempt-1', 'q-2', false);
    recordQuestionResponse('attempt-1', 'q-3', true);

    expect(fetch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/telemetry/question-responses',
      expect.objectContaining({
        body: JSON.stringify({ count: 3, correctCount: 2 }),
      }),
    );
  });

  it('does not record outside learner mode', async () => {
    vi.stubEnv('VITE_APP_MODE', 'educator');

    recordQuestionResponse('attempt-1', 'q-1', true);
    await flushQuestionResponses();

    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not send on localhost unless VITE_TELEMETRY_ALLOW_DEV is true', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'localhost' },
    });

    recordQuestionResponse('attempt-1', 'q-1', true);
    await flushQuestionResponses();
    expect(fetch).not.toHaveBeenCalled();

    vi.stubEnv('VITE_TELEMETRY_ALLOW_DEV', 'true');
    recordQuestionResponse('attempt-1', 'q-1', true);
    await flushQuestionResponses();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

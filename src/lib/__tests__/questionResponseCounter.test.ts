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

  it('deduplicates repeated selections for the same attemptKey and questionId', async () => {
    recordQuestionResponse('attempt-1', 'q-1');
    recordQuestionResponse('attempt-1', 'q-1');
    recordQuestionResponse('attempt-1', 'q-2');

    await flushQuestionResponses();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/telemetry/question-responses',
      expect.objectContaining({
        method: 'POST',
        keepalive: true,
        body: JSON.stringify({ count: 2 }),
      }),
    );
  });

  it('counts the same question across different attempts', async () => {
    recordQuestionResponse('attempt-1', 'q-1');
    recordQuestionResponse('attempt-2', 'q-1');

    await flushQuestionResponses();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/telemetry/question-responses',
      expect.objectContaining({
        body: JSON.stringify({ count: 2 }),
      }),
    );
  });

  it('batches counts and flushes automatically after debounce timer', async () => {
    recordQuestionResponse('attempt-1', 'q-1');
    recordQuestionResponse('attempt-1', 'q-2');
    recordQuestionResponse('attempt-1', 'q-3');

    expect(fetch).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.test/api/telemetry/question-responses',
      expect.objectContaining({
        body: JSON.stringify({ count: 3 }),
      }),
    );
  });

  it('does not send on localhost unless VITE_TELEMETRY_ALLOW_DEV is true', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'localhost' },
    });

    recordQuestionResponse('attempt-1', 'q-1');
    await flushQuestionResponses();
    expect(fetch).not.toHaveBeenCalled();

    vi.stubEnv('VITE_TELEMETRY_ALLOW_DEV', 'true');
    recordQuestionResponse('attempt-1', 'q-1');
    await flushQuestionResponses();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

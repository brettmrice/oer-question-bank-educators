import type { SSMClient } from '@aws-sdk/client-ssm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPracticeStats, invalidateLearnerTokenCache } from '../learnerApi';

describe('fetchPracticeStats SSM caching and numeric sanitization', () => {
  beforeEach(() => {
    invalidateLearnerTokenCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    invalidateLearnerTokenCache();
  });

  it('caches SSM Bearer token with 20-minute TTL and evicts on 401 responses', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));

    let ssmReads = 0;
    const mockSsm = {
      send: vi.fn(async () => {
        ssmReads += 1;
        return { Parameter: { Value: `token-v${ssmReads}` } };
      }),
    } as unknown as SSMClient;

    const authHeaders: string[] = [];
    let forceUnauthorized = false;
    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      authHeaders.push(headers.Authorization);
      if (forceUnauthorized) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(
        JSON.stringify({
          generatedAt: '2026-12-27T12:00:00Z',
          questionsAnswered: 100,
          distinctQuestionsPracticed: 40,
          completedExams: 5,
          examQuestionsCompleted: 50,
          activeCourses: 2,
          telemetryConfigured: true,
          quizExports: 12,
          telemetrySessions: 30,
          telemetryEvents: 120,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const first = await fetchPracticeStats(
      'https://api.example.test/impact-summary',
      '/stats/token',
      { ssm: mockSsm, fetchFn: mockFetch },
    );
    expect(first?.questionsAnswered).toBe(100);
    expect(ssmReads).toBe(1);

    // Within TTL: reuses cached token
    vi.advanceTimersByTime(10 * 60 * 1000);
    await fetchPracticeStats('https://api.example.test/impact-summary', '/stats/token', {
      ssm: mockSsm,
      fetchFn: mockFetch,
    });
    expect(ssmReads).toBe(1);

    // Past 20-minute TTL: refreshes from SSM
    vi.advanceTimersByTime(11 * 60 * 1000);
    await fetchPracticeStats('https://api.example.test/impact-summary', '/stats/token', {
      ssm: mockSsm,
      fetchFn: mockFetch,
    });
    expect(ssmReads).toBe(2);

    // 401 response evicts cache so subsequent call immediately reads SSM again
    forceUnauthorized = true;
    const unauthorizedRes = await fetchPracticeStats(
      'https://api.example.test/impact-summary',
      '/stats/token',
      { ssm: mockSsm, fetchFn: mockFetch },
    );
    expect(unauthorizedRes).toBeNull();

    forceUnauthorized = false;
    await fetchPracticeStats('https://api.example.test/impact-summary', '/stats/token', {
      ssm: mockSsm,
      fetchFn: mockFetch,
    });
    expect(ssmReads).toBe(3);
    expect(authHeaders).toEqual([
      'Bearer token-v1',
      'Bearer token-v1',
      'Bearer token-v2',
      'Bearer token-v2',
      'Bearer token-v3',
    ]);
  });

  it('guards all numeric PracticeStats fields with Number.isFinite checks', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          generatedAt: '2026-12-27T12:00:00Z',
          questionsAnswered: 'not-a-number',
          questionsAnsweredRanges: {
            '7d': 10,
            '30d': 'bad',
            '90d': 30,
            allTime: 40,
          },
          questionsPercentCorrect: null,
          questionsPercentCorrectRanges: {
            '7d': 72.5,
            '30d': 'NaN',
            '90d': null,
            allTime: 68,
          },
          distinctQuestionsPracticed: -12,
          completedExams: null,
          examQuestionsCompleted: '18',
          activeCourses: {},
          telemetryConfigured: true,
          quizExports: 'invalid',
          telemetrySessions: 7.6,
          telemetryEvents: undefined,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const stats = await fetchPracticeStats(
      'https://api.example.test/impact-summary',
      undefined,
      { fetchFn: mockFetch, tokenOverride: 'override-token' },
    );

    expect(stats).not.toBeNull();
    expect(stats?.questionsAnswered).toBe(0);
    expect(stats?.questionsAnsweredRanges).toBeUndefined();
    expect(stats?.questionsPercentCorrect).toBeNull();
    expect(stats?.questionsPercentCorrectRanges).toEqual({
      '7d': 72.5,
      '30d': null,
      '90d': null,
      allTime: 68,
    });
    expect(stats?.distinctQuestionsPracticed).toBe(0);
    expect(stats?.completedExams).toBe(0);
    expect(stats?.examQuestionsCompleted).toBe(18);
    expect(stats?.activeCourses).toBe(0);
    expect(stats?.quizExports).toBe(0);
    expect(stats?.telemetrySessions).toBe(8);
    expect(stats?.telemetryEvents).toBe(0);
  });

  it('sanitizes and sorts disciplineStats and disciplineStatsByRange', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          generatedAt: '2026-12-28T12:00:00Z',
          questionsAnswered: 60,
          disciplineStats: [
            { disciplineCode: ' ch ', questionsAnswered: 15.6, percentCorrect: 120 },
            { disciplineCode: 'he', questionsAnswered: 44, percentCorrect: 74.6 },
            { disciplineCode: '', questionsAnswered: 10, percentCorrect: 50 },
            { disciplineCode: 'BB', questionsAnswered: 0, percentCorrect: 80 },
            { disciplineCode: 'MI', questionsAnswered: 'bad', percentCorrect: 60 },
            { disciplineCode: 'UA', questionsAnswered: 4, percentCorrect: 'nope' },
          ],
          disciplineStatsByRange: {
            '7d': [{ disciplineCode: 'bb', questionsAnswered: 5, percentCorrect: -10 }],
            '30d': [{ disciplineCode: 'he', questionsAnswered: 12, percentCorrect: 75 }],
            '90d': 'invalid',
            allTime: [{ disciplineCode: 'he', questionsAnswered: 44, percentCorrect: 75 }],
          },
          distinctQuestionsPracticed: 30,
          completedExams: 2,
          examQuestionsCompleted: 60,
          activeCourses: 1,
          telemetryConfigured: true,
          quizExports: 0,
          telemetrySessions: 0,
          telemetryEvents: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const stats = await fetchPracticeStats(
      'https://api.example.test/impact-summary',
      undefined,
      { fetchFn: mockFetch, tokenOverride: 'override-token' },
    );

    expect(stats?.disciplineStats).toEqual([
      { disciplineCode: 'HE', questionsAnswered: 44, percentCorrect: 75 },
      { disciplineCode: 'CH', questionsAnswered: 16, percentCorrect: 100 },
      { disciplineCode: 'UA', questionsAnswered: 4, percentCorrect: null },
    ]);
    expect(stats?.disciplineStatsByRange).toEqual({
      '7d': [{ disciplineCode: 'BB', questionsAnswered: 5, percentCorrect: 0 }],
      '30d': [{ disciplineCode: 'HE', questionsAnswered: 12, percentCorrect: 75 }],
      '90d': [],
      allTime: [{ disciplineCode: 'HE', questionsAnswered: 44, percentCorrect: 75 }],
    });
  });
});

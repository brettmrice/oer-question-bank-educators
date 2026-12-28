import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SSMClient } from '@aws-sdk/client-ssm';
import type { BetaAnalyticsDataClient } from '@google-analytics/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXCLUDE_LOCAL_HOSTS_FILTER,
  fetchHistorySnapshot,
  fetchRealtimeSnapshot,
  getGa4Client,
  invalidateGa4ClientCache,
  type Ga4ClientLike,
  type Ga4RunResponse,
} from '../ga4';

describe('ga4 query hardening, small-cell suppression, and SSM cache', () => {
  beforeEach(() => {
    invalidateGa4ClientCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    invalidateGa4ClientCache();
  });

  it('adds descending orderBys, localhost dimensionFilter, raised limits, and window aggregation metadata', async () => {
    const realtimeRequests: Array<Record<string, unknown>> = [];
    const reportRequests: Array<Record<string, unknown>> = [];

    const mockClient: Ga4ClientLike = {
      runRealtimeReport: vi.fn(async (req): Promise<[Ga4RunResponse]> => {
        realtimeRequests.push(req);
        const dims = (req.dimensions as Array<{ name: string }> | undefined) ?? [];
        if (dims.some((d) => d.name === 'customEvent:app_mode')) {
          return [
            {
              rows: [
                { dimensionValues: [{ value: 'learner' }], metricValues: [{ value: '4' }] },
              ],
            },
          ];
        }
        if (dims.some((d) => d.name === 'minutesAgo')) {
          return [
            {
              rows: [
                { dimensionValues: [{ value: '0' }], metricValues: [{ value: '4' }] },
              ],
            },
          ];
        }
        if (dims.some((d) => d.name === 'country')) {
          return [{ rows: [] }];
        }
        return [{ rows: [{ metricValues: [{ value: '4' }] }] }];
      }),
      runReport: vi.fn(async (req): Promise<[Ga4RunResponse]> => {
        reportRequests.push(req);
        return [{ rows: [] }];
      }),
    };

    const rt = await fetchRealtimeSnapshot(mockClient, '123456', 1);
    expect(rt.windows?.['30m'].aggregation).toBe('deduplicated');
    expect(rt.windows?.['1h'].aggregation).toBe('bucket_sum');
    expect(rt.windows?.['12h'].aggregation).toBe('bucket_sum');
    expect(rt.windows?.['24h'].aggregation).toBe('bucket_sum');

    const hourReq = reportRequests.find((r) => {
      const dims = (r.dimensions as Array<{ name: string }> | undefined) ?? [];
      return dims.some((d) => d.name === 'dateHour');
    });
    expect(hourReq).toBeDefined();
    expect(hourReq?.orderBys).toEqual([
      { dimension: { dimensionName: 'dateHour' }, desc: true },
    ]);
    expect(Number(hourReq?.limit)).toBeGreaterThanOrEqual(500);
    expect(hourReq?.dimensionFilter).toEqual(EXCLUDE_LOCAL_HOSTS_FILTER);
    expect(JSON.stringify(hourReq?.dimensionFilter)).toContain('localhost');
    expect(JSON.stringify(hourReq?.dimensionFilter)).toContain('127.0.0.1');

    const minReq = reportRequests.find((r) => {
      const dims = (r.dimensions as Array<{ name: string }> | undefined) ?? [];
      return dims.some((d) => d.name === 'dateHourMinute');
    });
    expect(minReq).toBeDefined();
    expect(minReq?.orderBys).toEqual([
      { dimension: { dimensionName: 'dateHourMinute' }, desc: true },
    ]);
    expect(Number(minReq?.limit)).toBeGreaterThanOrEqual(2880);
    expect(minReq?.dimensionFilter).toEqual(EXCLUDE_LOCAL_HOSTS_FILTER);

    reportRequests.length = 0;
    await fetchHistorySnapshot(mockClient, '123456', 1, '2024-01-01');

    const dailyPortalsReq = reportRequests.find((r) => {
      const dims = (r.dimensions as Array<{ name: string }> | undefined) ?? [];
      return dims.length === 2 && dims[0].name === 'date' && dims[1].name === 'hostName';
    });
    expect(dailyPortalsReq).toBeDefined();
    expect(dailyPortalsReq?.orderBys).toEqual([
      { dimension: { dimensionName: 'date' }, desc: true },
    ]);
    expect(Number(dailyPortalsReq?.limit)).toBeGreaterThanOrEqual(10000);
    expect(dailyPortalsReq?.dimensionFilter).toEqual(EXCLUDE_LOCAL_HOSTS_FILTER);
    expect(realtimeRequests.length).toBeGreaterThan(0);
  });

  it('suppresses topPages and channels below minCellCount when minCellCount > 1', async () => {
    const mockClient: Ga4ClientLike = {
      runRealtimeReport: vi.fn(async (): Promise<[Ga4RunResponse]> => [{ rows: [] }]),
      runReport: vi.fn(async (req): Promise<[Ga4RunResponse]> => {
        const dims = (req.dimensions as Array<{ name: string }> | undefined) ?? [];
        const dateStart = (req.dateRanges as Array<{ startDate: string }>)[0]?.startDate;
        if (dims[0]?.name === 'hostName' && dims[1]?.name === 'pagePath') {
          return [
            {
              rows: [
                {
                  dimensionValues: [{ value: 'learners.mlsascp.prof' }, { value: '/popular' }],
                  metricValues: [{ value: '80' }, { value: '12' }],
                },
                {
                  dimensionValues: [{ value: 'learners.mlsascp.prof' }, { value: '/rare-leak' }],
                  metricValues: [{ value: '50' }, { value: '3' }],
                },
              ],
            },
          ];
        }
        if (dims[0]?.name === 'sessionDefaultChannelGroup') {
          if (dateStart === '6daysAgo') {
            // Combined small cells = 2 + 2 = 4 (< 5), so Other must be omitted too
            return [
              {
                rows: [
                  {
                    dimensionValues: [{ value: 'Organic Search' }],
                    metricValues: [{ value: '20' }, { value: '25' }],
                  },
                  {
                    dimensionValues: [{ value: 'Email' }],
                    metricValues: [{ value: '2' }, { value: '3' }],
                  },
                  {
                    dimensionValues: [{ value: 'Referral' }],
                    metricValues: [{ value: '2' }, { value: '4' }],
                  },
                ],
              },
            ];
          }
          // Combined small cells = 3 + 3 = 6 (>= 5), so they roll into Other with summed sessions
          return [
            {
              rows: [
                {
                  dimensionValues: [{ value: 'Organic Search' }],
                  metricValues: [{ value: '30' }, { value: '35' }],
                },
                {
                  dimensionValues: [{ value: 'Email' }],
                  metricValues: [{ value: '3' }, { value: '4' }],
                },
                {
                  dimensionValues: [{ value: 'Referral' }],
                  metricValues: [{ value: '3' }, { value: '5' }],
                },
              ],
            },
          ];
        }
        return [{ rows: [] }];
      }),
    };

    const hist = await fetchHistorySnapshot(mockClient, '123456', 5, '2024-01-01');
    expect(hist.topPages).toEqual([
      { host: 'learners.mlsascp.prof', path: '/popular', pageViews: 80, users: 12 },
    ]);
    expect(hist.visitorOrigin?.['7d']?.channels).toEqual([
      { label: 'Organic Search', users: 20, sessions: 25 },
    ]);
    expect(hist.visitorOrigin?.['30d']?.channels).toEqual([
      { label: 'Organic Search', users: 30, sessions: 35 },
      { label: 'Other', users: 6, sessions: 9 },
    ]);
  });

  it('bounds concurrent GA4 runReport calls while parallelizing across ranges', async () => {
    let inFlight = 0;
    let maxInFlight = 0;

    const mockClient: Ga4ClientLike = {
      runRealtimeReport: vi.fn(async (): Promise<[Ga4RunResponse]> => [{ rows: [] }]),
      runReport: vi.fn(async (): Promise<[Ga4RunResponse]> => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight -= 1;
        return [{ rows: [] }];
      }),
    };

    await fetchHistorySnapshot(mockClient, '123456', 1, '2024-01-01');
    expect(maxInFlight).toBeGreaterThan(6);
    expect(maxInFlight).toBeLessThanOrEqual(8);
  });

  it('caches SSM GA4 client with 20-minute TTL and evicts on auth errors', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));

    let ssmCalls = 0;
    const mockSsm = {
      send: vi.fn(async () => {
        ssmCalls += 1;
        return {
          Parameter: {
            Value: JSON.stringify({
              client_email: `sa-${ssmCalls}@example.iam.gserviceaccount.com`,
              private_key: 'fake-key',
            }),
          },
        };
      }),
    } as unknown as SSMClient;

    const factory = vi.fn(
      (creds: { client_email: string; private_key: string }) =>
        ({ creds }) as unknown as BetaAnalyticsDataClient,
    );

    const c1 = await getGa4Client('/stats/ga4', mockSsm, factory);
    const c2 = await getGa4Client('/stats/ga4', mockSsm, factory);
    expect(c1).toBe(c2);
    expect(ssmCalls).toBe(1);

    // Advance 10 minutes: still cached
    vi.advanceTimersByTime(10 * 60 * 1000);
    const c3 = await getGa4Client('/stats/ga4', mockSsm, factory);
    expect(c3).toBe(c1);
    expect(ssmCalls).toBe(1);

    // Advance past 20 minutes: TTL expires and SSM is re-queried
    vi.advanceTimersByTime(11 * 60 * 1000);
    const c4 = await getGa4Client('/stats/ga4', mockSsm, factory);
    expect(c4).not.toBe(c1);
    expect(ssmCalls).toBe(2);

    // Auth failure inside fetchRealtimeSnapshot invalidates cache immediately
    const failingGa4: Ga4ClientLike = {
      runRealtimeReport: vi.fn(async () => {
        const err = new Error('16 UNAUTHENTICATED: invalid credentials');
        (err as Error & { code?: number }).code = 16;
        throw err;
      }),
      runReport: vi.fn(async (): Promise<[Ga4RunResponse]> => [{ rows: [] }]),
    };
    await expect(fetchRealtimeSnapshot(failingGa4, '123456', 1)).rejects.toThrow(
      /UNAUTHENTICATED/,
    );

    const c5 = await getGa4Client('/stats/ga4', mockSsm, factory);
    expect(c5).not.toBe(c4);
    expect(ssmCalls).toBe(3);
  });

  it('configures GA4_TIMEZONE, Timeout: 60, RetryPolicy, and normalized SSM ARNs in template.yaml', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const template = readFileSync(resolve(here, '../../template.yaml'), 'utf8');

    expect(template).toContain('Ga4Timezone:');
    expect(template).toContain('GA4_TIMEZONE: !Ref Ga4Timezone');
    expect(template).toContain('Timeout: 60');
    expect(template).toContain('MaximumRetryAttempts: 0');
    expect(template).toContain('HasLeadingSlashGa4Param');
    expect(template).toContain('HasLeadingSlashLearnerParam');
    expect(template).toContain(':parameter/${Ga4CredentialsParam}');
    expect(template).toContain(':parameter/${LearnerApiTokenParam}');
  });

  it('populates suppressedCountryBucketsByRange and suppressedUsStateBucketsByRange per range', async () => {
    const mockClient: Ga4ClientLike = {
      runRealtimeReport: vi.fn(async (): Promise<[Ga4RunResponse]> => [{ rows: [] }]),
      runReport: vi.fn(async (req): Promise<[Ga4RunResponse]> => {
        const dims = (req.dimensions as Array<{ name: string }> | undefined) ?? [];
        const dateStart = (req.dateRanges as Array<{ startDate: string }>)[0]?.startDate;
        if (dims[0]?.name === 'country') {
          if (dateStart === '6daysAgo') {
            return [
              {
                rows: [
                  { dimensionValues: [{ value: 'United States' }], metricValues: [{ value: '12' }] },
                  { dimensionValues: [{ value: 'Canada' }], metricValues: [{ value: '2' }] },
                ],
              },
            ];
          }
          return [
            {
              rows: [
                { dimensionValues: [{ value: 'United States' }], metricValues: [{ value: '20' }] },
                { dimensionValues: [{ value: 'Canada' }], metricValues: [{ value: '2' }] },
                { dimensionValues: [{ value: 'India' }], metricValues: [{ value: '1' }] },
                { dimensionValues: [{ value: 'Germany' }], metricValues: [{ value: '3' }] },
              ],
            },
          ];
        }
        if (dims[0]?.name === 'region') {
          if (dateStart === '6daysAgo') {
            return [
              {
                rows: [
                  { dimensionValues: [{ value: 'Iowa' }], metricValues: [{ value: '10' }] },
                ],
              },
            ];
          }
          return [
            {
              rows: [
                { dimensionValues: [{ value: 'Iowa' }], metricValues: [{ value: '13' }] },
                { dimensionValues: [{ value: 'Georgia' }], metricValues: [{ value: '2' }] },
                { dimensionValues: [{ value: 'Texas' }], metricValues: [{ value: '1' }] },
              ],
            },
          ];
        }
        return [{ rows: [] }];
      }),
    };

    const suppressed = await fetchHistorySnapshot(mockClient, '123456', 5, '2024-01-01');
    expect(suppressed.suppressedCountryBuckets).toBe(3);
    expect(suppressed.suppressedCountryBucketsByRange).toEqual({
      '7d': 1,
      '30d': 3,
      '90d': 3,
      allTime: 3,
    });
    expect(suppressed.suppressedUsStateBuckets).toBe(2);
    expect(suppressed.suppressedUsStateBucketsByRange).toEqual({
      '7d': 0,
      '30d': 2,
      '90d': 2,
      allTime: 2,
    });

    const unsuppressed = await fetchHistorySnapshot(mockClient, '123456', 1, '2024-01-01');
    expect(unsuppressed.suppressedCountryBuckets).toBe(0);
    expect(unsuppressed.suppressedCountryBucketsByRange).toEqual({
      '7d': 0,
      '30d': 0,
      '90d': 0,
      allTime: 0,
    });
    expect(unsuppressed.suppressedUsStateBuckets).toBe(0);
    expect(unsuppressed.suppressedUsStateBucketsByRange).toEqual({
      '7d': 0,
      '30d': 0,
      '90d': 0,
      allTime: 0,
    });
  });
});

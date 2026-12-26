import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ga4ClientLike, Ga4RunResponse } from '../ga4';
import { runUpdater } from '../handler';

describe('runUpdater handler', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env.STATS_BUCKET = 'test-stats-bucket';
    process.env.GA4_PROPERTY_ID = '123456789';
    process.env.GA4_CREDENTIALS_PARAM = '/test/ga4';
    process.env.MIN_CELL_THRESHOLD = '5';
    delete process.env.LEARNER_API_SUMMARY_URL;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('writes realtime.json and history.json to S3 with proper cache headers', async () => {
    const sent: PutObjectCommand[] = [];
    const mockS3 = {
      send: vi.fn(async (cmd: PutObjectCommand) => {
        sent.push(cmd);
        return {};
      }),
    } as unknown as S3Client;

    const mockGa4: Ga4ClientLike = {
      runRealtimeReport: vi.fn(async (req: Record<string, unknown>): Promise<[Ga4RunResponse]> => {
        const dims = (req.dimensions as Array<{ name: string }> | undefined) ?? [];
        if (dims.some((d) => d.name === 'customEvent:app_mode')) {
          throw new Error('INVALID_ARGUMENT: customEvent:app_mode not registered');
        }
        if (dims.some((d) => d.name === 'minutesAgo')) {
          return [{ rows: [{ dimensionValues: [{ value: '0' }], metricValues: [{ value: '7' }] }] }];
        }
        if (dims.some((d) => d.name === 'country')) {
          return [
            {
              rows: [
                { dimensionValues: [{ value: 'United States' }], metricValues: [{ value: '9' }] },
                { dimensionValues: [{ value: 'Canada' }], metricValues: [{ value: '2' }] },
              ],
            },
          ];
        }
        return [{ rows: [{ metricValues: [{ value: '11' }] }] }];
      }),
      runReport: vi.fn(async (req: Record<string, unknown>): Promise<[Ga4RunResponse]> => {
        const dims = (req.dimensions as Array<{ name: string }> | undefined) ?? [];
        if (dims.length === 0) {
          return [
            {
              rows: [
                {
                  metricValues: [{ value: '200' }, { value: '900' }, { value: '310' }],
                },
              ],
            },
          ];
        }
        if (dims[0].name === 'date' && dims.length === 1) {
          return [
            {
              rows: [
                {
                  dimensionValues: [{ value: '20261224' }],
                  metricValues: [{ value: '25' }, { value: '100' }, { value: '35' }],
                },
              ],
            },
          ];
        }
        if (dims[0].name === 'date' && dims[1]?.name === 'hostName') {
          return [
            {
              rows: [
                {
                  dimensionValues: [{ value: '20261224' }, { value: 'learners.mlsascp.prof' }],
                  metricValues: [{ value: '18' }],
                },
                {
                  dimensionValues: [{ value: '20261224' }, { value: 'educators.mlsascp.prof' }],
                  metricValues: [{ value: '5' }],
                },
                {
                  dimensionValues: [{ value: '20261224' }, { value: 'mlsascp.prof' }],
                  metricValues: [{ value: '2' }],
                },
              ],
            },
          ];
        }
        if (dims[0].name === 'hostName' && dims.length === 1) {
          return [
            {
              rows: [
                {
                  dimensionValues: [{ value: 'learners.mlsascp.prof' }],
                  metricValues: [{ value: '140' }],
                },
                {
                  dimensionValues: [{ value: 'educators.mlsascp.prof' }],
                  metricValues: [{ value: '45' }],
                },
              ],
            },
          ];
        }
        if (dims[0].name === 'country') {
          return [
            {
              rows: [
                { dimensionValues: [{ value: 'United States' }], metricValues: [{ value: '180' }] },
              ],
            },
          ];
        }
        if (dims[0].name === 'region') {
          return [
            {
              rows: [
                { dimensionValues: [{ value: 'Georgia' }], metricValues: [{ value: '60' }] },
              ],
            },
          ];
        }
        if (dims[0].name === 'hostName' && dims[1]?.name === 'pagePath') {
          return [
            {
              rows: [
                {
                  dimensionValues: [
                    { value: 'learners.mlsascp.prof' },
                    { value: '/practice?token=abc' },
                  ],
                  metricValues: [{ value: '50' }, { value: '20' }],
                },
              ],
            },
          ];
        }
        if (dims[0].name === 'eventName') {
          return [
            {
              rows: [
                {
                  dimensionValues: [{ value: 'quiz_export' }],
                  metricValues: [{ value: '19' }, { value: '12' }],
                },
              ],
            },
          ];
        }
        return [{ rows: [] }];
      }),
    };

    const result = await runUpdater({ mode: 'both' }, { s3: mockS3, ga4Client: mockGa4 });
    expect(result).toEqual({ ok: true, updated: ['realtime.json', 'history.json'] });
    expect(sent).toHaveLength(2);

    const rtBody = JSON.parse(String(sent[0].input.Body));
    expect(sent[0].input.Key).toBe('realtime.json');
    expect(sent[0].input.CacheControl).toContain('max-age=60');
    expect(rtBody.activeUsers).toBe(11);
    expect(rtBody.portalSource).toBe('unavailable');
    expect(rtBody.countries).toEqual([{ label: 'United States', users: 9 }]);
    expect(rtBody.suppressedCountryBuckets).toBe(1);

    const histBody = JSON.parse(String(sent[1].input.Body));
    expect(sent[1].input.Key).toBe('history.json');
    expect(sent[1].input.CacheControl).toContain('max-age=900');
    expect(histBody.daily[0].date).toBe('2026-12-24');
    expect(histBody.portals['30d'].learner).toBe(140);
    expect(histBody.topPages[0].path).toBe('/practice');
    expect(histBody.events).toEqual([{ eventName: 'quiz_export', count: 19, users: 12 }]);
  });
});

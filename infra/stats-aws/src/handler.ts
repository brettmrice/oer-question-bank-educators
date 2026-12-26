import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { SSMClient } from '@aws-sdk/client-ssm';
import { fetchHistorySnapshot, fetchRealtimeSnapshot, getGa4Client, type Ga4ClientLike } from './ga4';
import { fetchPracticeStats } from './learnerApi';
import type { HistorySnapshot, UpdaterEvent } from './types';

export interface HandlerDeps {
  s3?: S3Client;
  ssm?: SSMClient;
  ga4Client?: Ga4ClientLike;
  fetchFn?: typeof fetch;
  learnerApiTokenOverride?: string;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

async function putJsonObject(
  s3: S3Client,
  bucket: string,
  key: string,
  payload: unknown,
  cacheControl: string,
): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: JSON.stringify(payload, null, 2),
      ContentType: 'application/json; charset=utf-8',
      CacheControl: cacheControl,
    }),
  );
}

export async function runUpdater(
  event: UpdaterEvent = {},
  deps: HandlerDeps = {},
): Promise<{ ok: true; updated: string[] }> {
  const bucket = process.env.STATS_BUCKET?.trim();
  const propertyId = process.env.GA4_PROPERTY_ID?.trim();
  const ga4CredsParam = process.env.GA4_CREDENTIALS_PARAM?.trim();
  const minCellCount = parsePositiveInt(process.env.MIN_CELL_THRESHOLD, 5);
  const mode = event.mode ?? 'both';

  if (!bucket) throw new Error('STATS_BUCKET environment variable is required.');
  if (!propertyId) throw new Error('GA4_PROPERTY_ID environment variable is required.');
  if (!ga4CredsParam && !deps.ga4Client) {
    throw new Error('GA4_CREDENTIALS_PARAM environment variable is required.');
  }

  const s3 = deps.s3 ?? new S3Client({});
  const ssm = deps.ssm ?? new SSMClient({});
  const ga4Client =
    deps.ga4Client ?? (await getGa4Client(ga4CredsParam as string, ssm));

  const updated: string[] = [];

  if (mode === 'realtime' || mode === 'both') {
    const realtime = await fetchRealtimeSnapshot(ga4Client, propertyId, minCellCount);
    await putJsonObject(
      s3,
      bucket,
      'realtime.json',
      realtime,
      'public, max-age=60, stale-while-revalidate=60',
    );
    updated.push('realtime.json');
  }

  if (mode === 'history' || mode === 'both') {
    const [ga4History, practiceStats] = await Promise.all([
      fetchHistorySnapshot(
        ga4Client,
        propertyId,
        minCellCount,
        process.env.GA4_START_DATE?.trim() || '2024-01-01',
      ),
      fetchPracticeStats(
        process.env.LEARNER_API_SUMMARY_URL,
        process.env.LEARNER_API_TOKEN_PARAM,
        {
          ssm,
          fetchFn: deps.fetchFn,
          tokenOverride: deps.learnerApiTokenOverride,
        },
      ),
    ]);

    const history: HistorySnapshot = {
      ...ga4History,
      practiceStats,
    };

    await putJsonObject(
      s3,
      bucket,
      'history.json',
      history,
      'public, max-age=900, stale-while-revalidate=3600',
    );
    updated.push('history.json');
  }

  console.log(JSON.stringify({ event: 'stats_updated', mode, updated }));
  return { ok: true, updated };
}

export async function handler(event: UpdaterEvent = {}): Promise<{ ok: true; updated: string[] }> {
  return runUpdater(event);
}

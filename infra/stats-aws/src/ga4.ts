import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { BetaAnalyticsDataClient } from '@google-analytics/data';
import { classifyPortal, sanitizeLabel, stripQueryString, suppressSmallCells } from './privacy';
import type {
  DailyPoint,
  EventCount,
  HistorySnapshot,
  MinutePoint,
  PortalBreakdown,
  RangeTotals,
  RealtimeSnapshot,
  TopPage,
} from './types';

const TRACKED_EVENTS = [
  'quiz_export',
  'search_used',
  'practice_exam_start',
  'practice_exam_complete',
  'adaptive_exam_start',
  'adaptive_exam_complete',
  'landing_portal_click',
];

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

export interface Ga4RunResponse {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string | null }> | null;
    metricValues?: Array<{ value?: string | null }> | null;
  }> | null;
}

export interface Ga4ClientLike {
  runRealtimeReport(request: Record<string, unknown>): Promise<[Ga4RunResponse, ...unknown[]]>;
  runReport(request: Record<string, unknown>): Promise<[Ga4RunResponse, ...unknown[]]>;
}

let cachedClient: BetaAnalyticsDataClient | null = null;
let cachedCredentialsParam: string | null = null;

function parseMetricInt(value: string | null | undefined): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}

function emptyPortalBreakdown(): PortalBreakdown {
  return { landing: 0, educator: 0, learner: 0, other: 0 };
}

function formatGa4Date(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

export async function getGa4Client(
  credentialsParamName: string,
  ssm: SSMClient = new SSMClient({}),
): Promise<BetaAnalyticsDataClient> {
  if (cachedClient && cachedCredentialsParam === credentialsParamName) {
    return cachedClient;
  }

  const res = await ssm.send(
    new GetParameterCommand({
      Name: credentialsParamName,
      WithDecryption: true,
    }),
  );
  const raw = res.Parameter?.Value?.trim();
  if (!raw) {
    throw new Error(`SSM parameter ${credentialsParamName} is empty or missing.`);
  }

  const parsed = JSON.parse(raw) as Partial<ServiceAccountCredentials>;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('GA4 service account JSON must contain client_email and private_key.');
  }

  cachedClient = new BetaAnalyticsDataClient({
    credentials: {
      client_email: parsed.client_email,
      private_key: parsed.private_key,
    },
  });
  cachedCredentialsParam = credentialsParamName;
  return cachedClient;
}

export async function fetchRealtimeSnapshot(
  client: Ga4ClientLike,
  propertyId: string,
  minCellCount = 5,
): Promise<RealtimeSnapshot> {
  const property = `properties/${propertyId}`;

  const [[totalRes], [trendRes], [countryRes]] = await Promise.all([
    client.runRealtimeReport({
      property,
      metrics: [{ name: 'activeUsers' }],
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
    }),
    client.runRealtimeReport({
      property,
      dimensions: [{ name: 'minutesAgo' }],
      metrics: [{ name: 'activeUsers' }],
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      limit: 30,
    }),
    client.runRealtimeReport({
      property,
      dimensions: [{ name: 'country' }],
      metrics: [{ name: 'activeUsers' }],
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      limit: 50,
    }),
  ]);

  const activeUsers = parseMetricInt(totalRes.rows?.[0]?.metricValues?.[0]?.value);

  const minutesMap = new Map<number, number>();
  for (const row of trendRes.rows ?? []) {
    const mins = Number(row.dimensionValues?.[0]?.value ?? -1);
    if (Number.isInteger(mins) && mins >= 0 && mins <= 29) {
      minutesMap.set(mins, parseMetricInt(row.metricValues?.[0]?.value));
    }
  }
  const minutesTrend: MinutePoint[] = [];
  for (let m = 29; m >= 0; m -= 1) {
    minutesTrend.push({ minutesAgo: m, activeUsers: minutesMap.get(m) ?? 0 });
  }

  const rawCountries = (countryRes.rows ?? []).map((row) => ({
    label: sanitizeLabel(row.dimensionValues?.[0]?.value, 'Unknown'),
    users: parseMetricInt(row.metricValues?.[0]?.value),
  }));
  const { items: countries, suppressedBuckets: suppressedCountryBuckets } = suppressSmallCells(
    rawCountries,
    minCellCount,
  );

  // Portal breakdown in Realtime requires `app_mode` to be registered as a GA4 custom dimension.
  let portals: PortalBreakdown | null = null;
  let portalSource: 'app_mode' | 'unavailable' = 'unavailable';
  try {
    const [portalRes] = await client.runRealtimeReport({
      property,
      dimensions: [{ name: 'customEvent:app_mode' }],
      metrics: [{ name: 'activeUsers' }],
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      limit: 10,
    });
    const breakdown = emptyPortalBreakdown();
    for (const row of portalRes.rows ?? []) {
      const portal = classifyPortal(row.dimensionValues?.[0]?.value, null);
      breakdown[portal] += parseMetricInt(row.metricValues?.[0]?.value);
    }
    portals = breakdown;
    portalSource = 'app_mode';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(
      JSON.stringify({
        event: 'ga4_realtime_portal_unavailable',
        reason: message,
      }),
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    windowMinutes: 30,
    activeUsers,
    minutesTrend,
    portals,
    portalSource,
    countries,
    suppressedCountryBuckets,
    minCellThreshold: minCellCount,
  };
}

function parseRangeTotals(res: Ga4RunResponse): RangeTotals {
  const row = res.rows?.[0];
  return {
    visitors: parseMetricInt(row?.metricValues?.[0]?.value),
    pageViews: parseMetricInt(row?.metricValues?.[1]?.value),
    sessions: parseMetricInt(row?.metricValues?.[2]?.value),
  };
}

function parsePortalBreakdown(res: Ga4RunResponse): PortalBreakdown {
  const breakdown = emptyPortalBreakdown();
  for (const row of res.rows ?? []) {
    const host = row.dimensionValues?.[0]?.value;
    const portal = classifyPortal(null, host);
    breakdown[portal] += parseMetricInt(row.metricValues?.[0]?.value);
  }
  return breakdown;
}

export async function fetchHistorySnapshot(
  client: Ga4ClientLike,
  propertyId: string,
  minCellCount = 5,
  allTimeStartDate = '2024-01-01',
): Promise<Omit<HistorySnapshot, 'practiceStats'>> {
  const property = `properties/${propertyId}`;

  const [
    [dailyRes],
    [totals7dRes],
    [totals30dRes],
    [totals90dRes],
    [totalsAllRes],
    [portals30dRes],
    [portalsAllRes],
    [countriesRes],
    [usStatesRes],
    [topPagesRes],
    [eventsRes],
  ] = await Promise.all([
    client.runReport({
      property,
      dateRanges: [{ startDate: '89daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'date' }],
      metrics: [
        { name: 'activeUsers' },
        { name: 'screenPageViews' },
        { name: 'sessions' },
      ],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
      limit: 100,
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: '6daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: '89daysAgo', endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'sessions' }],
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }],
      limit: 25,
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'hostName' }],
      metrics: [{ name: 'activeUsers' }],
      limit: 25,
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'country' }],
      metrics: [{ name: 'activeUsers' }],
      orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
      limit: 100,
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'region' }],
      metrics: [{ name: 'activeUsers' }],
      dimensionFilter: {
        filter: {
          fieldName: 'country',
          stringFilter: { matchType: 'EXACT', value: 'United States' },
        },
      },
      orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
      limit: 60,
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: '29daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'hostName' }, { name: 'pagePath' }],
      metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      limit: 40,
    }),
    client.runReport({
      property,
      dateRanges: [{ startDate: allTimeStartDate, endDate: 'today' }],
      dimensions: [{ name: 'eventName' }],
      metrics: [{ name: 'eventCount' }, { name: 'activeUsers' }],
      dimensionFilter: {
        filter: {
          fieldName: 'eventName',
          inListFilter: { values: TRACKED_EVENTS },
        },
      },
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
      limit: 20,
    }),
  ]);

  const daily: DailyPoint[] = (dailyRes.rows ?? []).map((row) => ({
    date: formatGa4Date(row.dimensionValues?.[0]?.value),
    visitors: parseMetricInt(row.metricValues?.[0]?.value),
    pageViews: parseMetricInt(row.metricValues?.[1]?.value),
    sessions: parseMetricInt(row.metricValues?.[2]?.value),
  }));

  const rawCountries = (countriesRes.rows ?? []).map((row) => ({
    label: sanitizeLabel(row.dimensionValues?.[0]?.value, 'Unknown'),
    users: parseMetricInt(row.metricValues?.[0]?.value),
  }));
  const { items: countries, suppressedBuckets: suppressedCountryBuckets } = suppressSmallCells(
    rawCountries,
    minCellCount,
  );

  const rawUsStates = (usStatesRes.rows ?? []).map((row) => ({
    label: sanitizeLabel(row.dimensionValues?.[0]?.value, 'Unknown'),
    users: parseMetricInt(row.metricValues?.[0]?.value),
  }));
  const { items: usStates, suppressedBuckets: suppressedUsStateBuckets } = suppressSmallCells(
    rawUsStates,
    minCellCount,
  );

  // Merge paths after stripping query strings so URL variants collapse cleanly.
  const pageMap = new Map<string, TopPage>();
  for (const row of topPagesRes.rows ?? []) {
    const host = sanitizeLabel(row.dimensionValues?.[0]?.value, 'mlsascp.prof').toLowerCase();
    const path = stripQueryString(row.dimensionValues?.[1]?.value);
    const key = `${host}|${path}`;
    const prev = pageMap.get(key);
    const pageViews = parseMetricInt(row.metricValues?.[0]?.value);
    const users = parseMetricInt(row.metricValues?.[1]?.value);
    if (prev) {
      prev.pageViews += pageViews;
      prev.users += users;
    } else {
      pageMap.set(key, { host, path, pageViews, users });
    }
  }
  const topPages = Array.from(pageMap.values())
    .filter((p) => p.pageViews > 0)
    .sort((a, b) => b.pageViews - a.pageViews)
    .slice(0, 15);

  const events: EventCount[] = (eventsRes.rows ?? [])
    .map((row) => ({
      eventName: sanitizeLabel(row.dimensionValues?.[0]?.value, ''),
      count: parseMetricInt(row.metricValues?.[0]?.value),
      users: parseMetricInt(row.metricValues?.[1]?.value),
    }))
    .filter((e) => e.eventName.length > 0 && e.users >= minCellCount);

  return {
    generatedAt: new Date().toISOString(),
    minCellThreshold: minCellCount,
    ranges: {
      '7d': parseRangeTotals(totals7dRes),
      '30d': parseRangeTotals(totals30dRes),
      '90d': parseRangeTotals(totals90dRes),
      allTime: parseRangeTotals(totalsAllRes),
    },
    daily,
    portals: {
      '30d': parsePortalBreakdown(portals30dRes),
      allTime: parsePortalBreakdown(portalsAllRes),
    },
    countries,
    suppressedCountryBuckets,
    usStates,
    suppressedUsStateBuckets,
    topPages,
    events,
  };
}
